// PSBT finalization: for every script type the app finalizes itself, a
// signed PSBT is built, finalized with extractTxFromPsbt, and the final
// transaction decoded to check each input's scriptSig and witness are what
// consensus needs (BIP 16, BIP 141, BIP 174). Signatures are placeholders:
// finalization places them, it does not verify them.
//   node test/psbt_check.js
'use strict';
const crypto = require('crypto');
const path = require('path');
const { extractTxFromPsbt, parseTx } = require(path.join(__dirname, '..', 'standby', 'lib', 'bitcoin', 'tx'));

const failures = [];
function check(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (cond ? '' : ' | ' + String(detail).slice(0, 300)));
  if (!cond) failures.push(name);
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const hash160 = (b) => crypto.createHash('ripemd160').update(sha256(b)).digest();
function varint(n) {
  if (n < 0xfd) return Buffer.from([n]);
  const b = Buffer.alloc(3); b[0] = 0xfd; b.writeUInt16LE(n, 1); return b;
}
const withLen = (b) => Buffer.concat([varint(b.length), b]);
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }
function u64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }
const pushData = (b) => (b.length < 0x4c ? Buffer.concat([Buffer.from([b.length]), b]) : Buffer.concat([Buffer.from([0x4c, b.length]), b]));

// Placeholder keys and signatures: distinct, well-formed lengths.
const pubkey = (i) => Buffer.concat([Buffer.from([0x02]), sha256(Buffer.from('key' + i))]);
const sig = (i) => Buffer.concat([Buffer.from([0x30, 0x44]), sha256(Buffer.from('r' + i)), sha256(Buffer.from('s' + i)).subarray(0, 32), Buffer.from([0x01])]);

// A transaction without witnesses: one input per prevout, one P2WPKH output.
function serTx(ins, outs) {
  return Buffer.concat([
    u32(2), varint(ins.length),
    ...ins.map((i) => Buffer.concat([Buffer.from(i.txid, 'hex').reverse(), u32(i.vout), withLen(i.scriptSig || Buffer.alloc(0)), u32(0xffffffff)])),
    varint(outs.length),
    ...outs.map((o) => Buffer.concat([u64(o.value), withLen(o.script)])),
    u32(0),
  ]);
}
const txidOf = (raw) => sha256(sha256(raw)).reverse().toString('hex');
const P2WPKH_OUT = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(99))]);

function psbtMap(entries) {
  return Buffer.concat([...entries.map(([type, keydata, value]) => Buffer.concat([
    withLen(Buffer.concat([Buffer.from([type]), keydata || Buffer.alloc(0)])), withLen(value),
  ])), Buffer.from([0x00])]);
}
// One-input PSBT spending `spk` (value 100000), with the given input-map
// entries; nonWitness: carry the whole parent (non_witness_utxo) instead
// of witness_utxo.
function buildPsbt(spk, inputEntries, nonWitness) {
  const parent = serTx([{ txid: 'aa'.repeat(32), vout: 0 }], [{ value: 100000, script: spk }]);
  const unsigned = serTx([{ txid: txidOf(parent), vout: 0 }], [{ value: 90000, script: P2WPKH_OUT }]);
  const utxo = nonWitness ? [0x00, null, parent] : [0x01, null, Buffer.concat([u64(100000), withLen(spk)])];
  return Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, unsigned]]),
    psbtMap([utxo, ...inputEntries]),
    psbtMap([]),
  ]).toString('base64');
}
const partial = (i) => [0x02, pubkey(i), sig(i)];

// The final transaction's input 0: { scriptSig, witness }.
function decodeInput0(hex) {
  const b = Buffer.from(hex, 'hex');
  let off = 4;
  const segwit = b[off] === 0x00 && b[off + 1] === 0x01;
  if (segwit) off += 2;
  const rv = () => { const f = b[off]; if (f < 0xfd) { off += 1; return f; } const v = b.readUInt16LE(off + 1); off += 3; return v; };
  const nIn = rv();
  const ins = [];
  for (let i = 0; i < nIn; i++) {
    off += 36;
    const l = rv(); ins.push({ scriptSig: b.subarray(off, off + l) }); off += l + 4;
  }
  const nOut = rv();
  for (let i = 0; i < nOut; i++) { off += 8; const l = rv(); off += l; }
  if (segwit) {
    for (const inp of ins) {
      const n = rv(); inp.witness = [];
      for (let k = 0; k < n; k++) { const l = rv(); inp.witness.push(b.subarray(off, off + l)); off += l; }
    }
  } else ins.forEach((inp) => { inp.witness = []; });
  return ins[0];
}
const eq = (a, b) => Buffer.compare(a, b) === 0;
const hexes = (arr) => arr.map((x) => x.toString('hex')).join(',');

function finalize(name, b64) {
  try {
    const { hex, txid } = extractTxFromPsbt(b64);
    if (parseTx(hex).txid !== txid) throw new Error('the final transaction does not parse to the same txid');
    return decodeInput0(hex);
  } catch (e) {
    check(name + ': finalizes', false, e.message);
    return null;
  }
}

// P2PKH: scriptSig <sig> <pubkey>, no witness (spent output from the
// whole parent).
{
  const spk = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), hash160(pubkey(1)), Buffer.from([0x88, 0xac])]);
  const inp = finalize('P2PKH', buildPsbt(spk, [partial(1)], true));
  check('P2PKH: scriptSig is <sig> <pubkey>, no witness',
    inp && eq(inp.scriptSig, Buffer.concat([pushData(sig(1)), pushData(pubkey(1))])) && inp.witness.length === 0, inp && inp.scriptSig.toString('hex'));
}
// P2WPKH: empty scriptSig, witness [sig, pubkey].
{
  const spk = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(2))]);
  const inp = finalize('P2WPKH', buildPsbt(spk, [partial(2)]));
  check('P2WPKH: empty scriptSig, witness [sig, pubkey]',
    inp && inp.scriptSig.length === 0 && inp.witness.length === 2 && eq(inp.witness[0], sig(2)) && eq(inp.witness[1], pubkey(2)), inp && hexes(inp.witness));
}
// P2SH-P2WPKH: scriptSig pushes the redeem script, witness [sig, pubkey].
{
  const redeem = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(3))]);
  const spk = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeem), Buffer.from([0x87])]);
  const inp = finalize('P2SH-P2WPKH', buildPsbt(spk, [partial(3), [0x04, null, redeem]]));
  check('P2SH-P2WPKH: scriptSig is the redeem script, witness [sig, pubkey]',
    inp && eq(inp.scriptSig, pushData(redeem)) && inp.witness.length === 2 && eq(inp.witness[0], sig(3)) && eq(inp.witness[1], pubkey(3)), inp && hexes(inp.witness));
}
// 2-of-3 multisig script (sorted as given).
const ms = Buffer.concat([Buffer.from([0x52]), ...[4, 5, 6].map((i) => pushData(pubkey(i))), Buffer.from([0x53, 0xae])]);
// P2SH multisig: scriptSig OP_0 <sig> <sig> <redeem>, no witness.
{
  const spk = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(ms), Buffer.from([0x87])]);
  const inp = finalize('P2SH multisig', buildPsbt(spk, [partial(4), partial(6), [0x04, null, ms]]));
  check('P2SH multisig: scriptSig is OP_0, the signatures in key order, the redeem script; no witness',
    inp && eq(inp.scriptSig, Buffer.concat([Buffer.from([0x00]), pushData(sig(4)), pushData(sig(6)), pushData(ms)])) && inp.witness.length === 0,
    inp && inp.scriptSig.toString('hex'));
}
// P2WSH multisig: witness ['', sig, sig, witnessScript].
{
  const spk = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(ms)]);
  const inp = finalize('P2WSH multisig', buildPsbt(spk, [partial(4), partial(5), [0x05, null, ms]]));
  check('P2WSH multisig: empty scriptSig, witness [empty, sig, sig, witness script]',
    inp && inp.scriptSig.length === 0 && inp.witness.length === 4 && inp.witness[0].length === 0
    && eq(inp.witness[1], sig(4)) && eq(inp.witness[2], sig(5)) && eq(inp.witness[3], ms), inp && hexes(inp.witness));
}
// P2WSH single key (<pubkey> OP_CHECKSIG): witness [sig, witnessScript].
{
  const ws = Buffer.concat([pushData(pubkey(7)), Buffer.from([0xac])]);
  const spk = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(ws)]);
  const inp = finalize('P2WSH single key', buildPsbt(spk, [partial(7), [0x05, null, ws]]));
  check('P2WSH single key: empty scriptSig, witness [sig, witness script]',
    inp && inp.scriptSig.length === 0 && inp.witness.length === 2 && eq(inp.witness[0], sig(7)) && eq(inp.witness[1], ws), inp && hexes(inp.witness));
}
// Not fully signed: a 2-of-3 with one signature is refused, naming the count.
{
  const spk = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(ms)]);
  let msg = '';
  try { extractTxFromPsbt(buildPsbt(spk, [partial(4), [0x05, null, ms]])); } catch (e) { msg = e.message; }
  check('P2WSH multisig with 1 of 2 signatures is refused (has 1 of 2)', /has 1 of 2/.test(msg), msg);
}
// A witness script that does not hash to the spent output is refused.
{
  const spk = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(Buffer.from('other'))]);
  let msg = '';
  try { extractTxFromPsbt(buildPsbt(spk, [partial(4), partial(5), [0x05, null, ms]])); } catch (e) { msg = e.message; }
  check('P2WSH with a mismatched witness script is refused', /does not match the spent output/.test(msg), msg);
}

console.log();
console.log('FAILURES: ' + failures.length + (failures.length ? ' ' + JSON.stringify(failures) : ' (none)'));
process.exit(failures.length ? 1 : 0);
