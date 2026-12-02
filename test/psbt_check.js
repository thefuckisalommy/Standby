// PSBT finalization: for every script type the app finalizes itself, a
// signed PSBT is built, finalized with extractTxFromPsbt, and the final
// transaction decoded to check each input's scriptSig and witness are what
// consensus needs (BIP 16, BIP 141, BIP 174). Signatures are placeholders:
// finalization places them, it does not verify them.
//   node test/psbt_check.js
'use strict';
const crypto = require('crypto');
const path = require('path');
const { extractTxFromPsbt, parseTx, inspectInputScripts, checkInputAgainstPrevout, txValidationWarnings, relativeTimelockedUntil } = require(path.join(__dirname, '..', 'standby', 'lib', 'bitcoin', 'tx'));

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

// Placeholder keys and signatures: distinct, structurally valid DER + sighash.
const pubkey = (i) => Buffer.concat([Buffer.from([0x02]), sha256(Buffer.from('key' + i))]);
const sig = (i, sighash = 0x01) => {
  const r = Buffer.concat([Buffer.from([0x01]), sha256(Buffer.from('r' + i)).subarray(1)]);
  const s = Buffer.concat([Buffer.from([0x01]), sha256(Buffer.from('s' + i)).subarray(1)]);
  return Buffer.concat([Buffer.from([0x30, 0x44, 0x02, 0x20]), r, Buffer.from([0x02, 0x20]), s, Buffer.from([sighash])]);
};

// A transaction without witnesses: one input per prevout, one P2WPKH output.
function serTx(ins, outs, version = 2) {
  return Buffer.concat([
    u32(version), varint(ins.length),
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

function expectThrow(name, fn, re) {
  let msg = '';
  try { fn(); } catch (e) { msg = e.message || String(e); }
  check(name, !!msg && re.test(msg), msg || 'did not throw');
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
  expectThrow('P2WSH multisig with 1 of 2 signatures is refused (has 1 of 2)',
    () => extractTxFromPsbt(buildPsbt(spk, [partial(4), [0x05, null, ms]])), /has 1 of 2/);
}
// A witness script that does not hash to the spent output is refused.
{
  const spk = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(Buffer.from('other'))]);
  expectThrow('P2WSH with a mismatched witness script is refused',
    () => extractTxFromPsbt(buildPsbt(spk, [partial(4), partial(5), [0x05, null, ms]])), /does not match the spent output/);
}

// --- Item 4: Strict consensus validation in parseTx() ---
{
  // Non-canonical 0xfd varint (encoding 1 as fd 01 00).
  const badFd = Buffer.concat([
    u32(2), Buffer.from([0xfd, 0x01, 0x00]),
    Buffer.from('aa'.repeat(32), 'hex'), u32(0), Buffer.from([0x01, 0x51]), u32(0xffffffff),
    Buffer.from([0x01]), u64(5000), withLen(P2WPKH_OUT), u32(0),
  ]).toString('hex');
  expectThrow('parseTx rejects non-canonical 0xfd varint', () => parseTx(badFd), /non-canonical varint/);

  // Non-canonical 0xfe varint (encoding 1 as fe 01 00 00 00).
  const badFe = Buffer.concat([
    u32(2), Buffer.from([0xfe, 0x01, 0x00, 0x00, 0x00]),
    Buffer.from('aa'.repeat(32), 'hex'), u32(0), Buffer.from([0x01, 0x51]), u32(0xffffffff),
    Buffer.from([0x01]), u64(5000), withLen(P2WPKH_OUT), u32(0),
  ]).toString('hex');
  expectThrow('parseTx rejects non-canonical 0xfe varint', () => parseTx(badFe), /non-canonical varint/);

  // Non-canonical 0xff varint (encoding 1 as ff 01 00 00 00 00 00 00 00).
  const badFf = Buffer.concat([
    u32(2), Buffer.from([0xff, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
    Buffer.from('aa'.repeat(32), 'hex'), u32(0), Buffer.from([0x01, 0x51]), u32(0xffffffff),
    Buffer.from([0x01]), u64(5000), withLen(P2WPKH_OUT), u32(0),
  ]).toString('hex');
  expectThrow('parseTx rejects non-canonical 0xff varint', () => parseTx(badFf), /non-canonical varint/);

  // Superfluous SegWit marker/flag with 0 witness items on all inputs.
  const emptyWitSegwit = Buffer.concat([
    u32(2), Buffer.from([0x00, 0x01]),
    Buffer.from([0x01]), Buffer.from('aa'.repeat(32), 'hex'), u32(0), Buffer.from([0x01, 0x51]), u32(0xffffffff),
    Buffer.from([0x01]), u64(5000), withLen(P2WPKH_OUT),
    Buffer.from([0x00]), // 0 witness items
    u32(0),
  ]).toString('hex');
  expectThrow('parseTx rejects segwit tx with no witness data', () => parseTx(emptyWitSegwit), /segwit transaction has no witness data/);

  // Duplicate inputs within a single transaction.
  const dupIn = serTx([
    { txid: 'aa'.repeat(32), vout: 1, scriptSig: Buffer.from([0x51]) },
    { txid: 'aa'.repeat(32), vout: 1, scriptSig: Buffer.from([0x51]) },
  ], [{ value: 5000, script: P2WPKH_OUT }]).toString('hex');
  expectThrow('parseTx rejects duplicate inputs', () => parseTx(dupIn), /spends the same input more than once/);

  // Null / coinbase outpoint.
  const coinbase = serTx([
    { txid: '00'.repeat(32), vout: 0xffffffff, scriptSig: Buffer.from([0x51]) },
  ], [{ value: 5000, script: P2WPKH_OUT }]).toString('hex');
  expectThrow('parseTx rejects coinbase / null outpoint', () => parseTx(coinbase), /coinbase transactions cannot be broadcast/);

  // MAX_MONEY single output and sum overflow.
  const tooRichSingle = serTx([
    { txid: 'aa'.repeat(32), vout: 0, scriptSig: Buffer.from([0x51]) },
  ], [{ value: 2100000000000001n, script: P2WPKH_OUT }]).toString('hex');
  expectThrow('parseTx rejects single output > MAX_MONEY', () => parseTx(tooRichSingle), /exceeds maximum bitcoin supply/);

  const tooRichSum = serTx([
    { txid: 'aa'.repeat(32), vout: 0, scriptSig: Buffer.from([0x51]) },
  ], [
    { value: 1500000000000000n, script: P2WPKH_OUT },
    { value: 600000000000001n, script: P2WPKH_OUT },
  ]).toString('hex');
  expectThrow('parseTx rejects total outputs > MAX_MONEY', () => parseTx(tooRichSum), /exceeds maximum bitcoin supply/);

  // Valid legacy and valid segwit txs still pass.
  const validLegacy = serTx([{ txid: 'ab'.repeat(32), vout: 0, scriptSig: Buffer.concat([pushData(sig(1)), pushData(pubkey(1))]) }], [{ value: 2100000000000000n, script: P2WPKH_OUT }]).toString('hex');
  check('parseTx accepts valid legacy tx at exact MAX_MONEY', parseTx(validLegacy).totalOutSats === '2100000000000000');
}

// --- Item 5a: PSBT integrity hardening & P2TR ---
{
  // PSBTv2 explicit error (global key 0xfb = version 2).
  const psbtV2 = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0xfb, null, u32(2)]]),
  ]).toString('base64');
  expectThrow('PSBTv2 rejected with explicit message', () => extractTxFromPsbt(psbtV2), /PSBTv2 is not supported yet/);

  // Duplicate map keys in global map and input map.
  const spkP2wpkh = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(2))]);
  const parent = serTx([{ txid: 'aa'.repeat(32), vout: 0 }], [{ value: 100000, script: spkP2wpkh }]);
  const unsigned = serTx([{ txid: txidOf(parent), vout: 0 }], [{ value: 90000, script: P2WPKH_OUT }]);
  const dupKeyPsbt = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, unsigned], [0x00, null, unsigned]]),
    psbtMap([[0x01, null, Buffer.concat([u64(100000), withLen(spkP2wpkh)])], partial(2)]),
    psbtMap([]),
  ]).toString('base64');
  expectThrow('PSBT with duplicate map key is refused', () => extractTxFromPsbt(dupKeyPsbt), /duplicate key/);

  // Mismatched non_witness_utxo txid.
  const wrongParent = serTx([{ txid: 'bb'.repeat(32), vout: 0 }], [{ value: 100000, script: spkP2wpkh }]);
  const badNonWit = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, unsigned]]),
    psbtMap([[0x00, null, wrongParent], partial(2)]),
    psbtMap([]),
  ]).toString('base64');
  expectThrow('PSBT with mismatched non_witness_utxo txid is refused', () => extractTxFromPsbt(badNonWit), /non_witness_utxo txid does not match/);

  // Trailing garbage in witness_utxo.
  const trailingWitUtxo = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, unsigned]]),
    psbtMap([[0x01, null, Buffer.concat([u64(100000), withLen(spkP2wpkh), Buffer.from([0x99])])], partial(2)]),
    psbtMap([]),
  ]).toString('base64');
  expectThrow('PSBT with trailing bytes in witness_utxo is refused', () => extractTxFromPsbt(trailingWitUtxo), /trailing bytes/);

  // Empty PARTIAL_SIG and malformed DER PARTIAL_SIG and invalid pubkey.
  expectThrow('PSBT with empty PARTIAL_SIG is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2wpkh, [[0x02, pubkey(2), Buffer.alloc(0)]])), /empty partial signature/);
  expectThrow('PSBT with non-DER PARTIAL_SIG is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2wpkh, [[0x02, pubkey(2), Buffer.from('deadbeef', 'hex')]])), /malformed DER/);
  expectThrow('PSBT with invalid pubkey in PARTIAL_SIG is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2wpkh, [[0x02, Buffer.from([0x05, 0x01, 0x02]), sig(2)]])), /invalid public key/);

  // Unsigned tx inside PSBTv0 with non-empty scriptSig is rejected.
  const badUnsigned = serTx([{ txid: txidOf(parent), vout: 0, scriptSig: Buffer.from([0x51]) }], [{ value: 90000, script: P2WPKH_OUT }]);
  const badUnsignedPsbt = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, badUnsigned]]),
    psbtMap([[0x01, null, Buffer.concat([u64(100000), withLen(spkP2wpkh)])], partial(2)]),
    psbtMap([]),
  ]).toString('base64');
  expectThrow('PSBT unsigned tx with non-empty scriptSig is refused', () => extractTxFromPsbt(badUnsignedPsbt), /empty scriptSigs/);

  // Finalized P2TR: valid 64-byte sig accepted, wrong length (32 bytes) rejected, final_scriptSig rejected.
  const spkP2tr = Buffer.concat([Buffer.from([0x51, 0x20]), sha256(Buffer.from('taproot-xonly'))]);
  const schnorr64 = Buffer.concat([sha256(Buffer.from('schnorr1')), sha256(Buffer.from('schnorr2'))]);
  const schnorr65 = Buffer.concat([schnorr64, Buffer.from([0x01])]);
  const serWit = (items) => Buffer.concat([varint(items.length), ...items.map(withLen)]);
  const finP2tr = finalize('P2TR finalized 64B', buildPsbt(spkP2tr, [[0x08, null, serWit([schnorr64])]]));
  check('P2TR finalized 64-byte key-path witness accepted', finP2tr && finP2tr.scriptSig.length === 0 && finP2tr.witness.length === 1 && eq(finP2tr.witness[0], schnorr64));
  expectThrow('P2TR finalized key-path witness with 32-byte sig is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2tr, [[0x08, null, serWit([Buffer.alloc(32, 0x11)])]])), /64 or 65 bytes/);
  expectThrow('P2TR finalized input with final_scriptSig is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2tr, [[0x07, null, Buffer.from([0x51])], [0x08, null, serWit([schnorr64])]])), /final_scriptSig/);

  // Unfinalized P2TR key-path via PSBT_IN_TAP_KEY_SIG (0x13).
  const unfinP2tr = finalize('P2TR unfinalized 65B', buildPsbt(spkP2tr, [[0x13, null, schnorr65]]));
  check('P2TR unfinalized PSBT_IN_TAP_KEY_SIG (65B) finalizes to witness [sig]',
    unfinP2tr && unfinP2tr.scriptSig.length === 0 && unfinP2tr.witness.length === 1 && eq(unfinP2tr.witness[0], schnorr65));
  expectThrow('P2TR unfinalized PSBT_IN_TAP_KEY_SIG with bad length is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2tr, [[0x13, null, Buffer.alloc(63, 0x22)]])), /64 or 65 bytes/);
}

// --- Item 2: checkInputAgainstPrevout ---
{
  const spkP2pkh = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), hash160(pubkey(1)), Buffer.from([0x88, 0xac])]);
  const goodP2pkh = { scriptSig: Buffer.concat([pushData(sig(1)), pushData(pubkey(1))]), witness: [] };
  const badP2pkh = { scriptSig: Buffer.concat([pushData(sig(1)), pushData(pubkey(2))]), witness: [] };
  check('checkInputAgainstPrevout: matching P2PKH has 0 problems', checkInputAgainstPrevout(goodP2pkh, spkP2pkh.toString('hex'), 0).length === 0);
  check('checkInputAgainstPrevout: wrong pubkey P2PKH flagged', checkInputAgainstPrevout(badP2pkh, spkP2pkh.toString('hex'), 0).some((m) => /pubkey hash does not match/.test(m)));

  const spkP2wpkh = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(2))]);
  check('checkInputAgainstPrevout: matching P2WPKH has 0 problems', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [sig(2), pubkey(2)] }, spkP2wpkh.toString('hex'), 0).length === 0);
  check('checkInputAgainstPrevout: wrong witness count P2WPKH flagged', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [sig(2)] }, spkP2wpkh.toString('hex'), 0).some((m) => /instead of 2/.test(m)));

  const redeem = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(3))]);
  const spkP2shWpkh = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeem), Buffer.from([0x87])]);
  check('checkInputAgainstPrevout: matching P2SH-P2WPKH has 0 problems', checkInputAgainstPrevout({ scriptSig: pushData(redeem), witness: [sig(3), pubkey(3)] }, spkP2shWpkh.toString('hex'), 0).length === 0);
  check('checkInputAgainstPrevout: wrong witness pubkey P2SH-P2WPKH flagged', checkInputAgainstPrevout({ scriptSig: pushData(redeem), witness: [sig(3), pubkey(4)] }, spkP2shWpkh.toString('hex'), 0).some((m) => /does not match the redeemScript/.test(m)));

  const spkP2wsh = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(ms)]);
  check('checkInputAgainstPrevout: matching P2WSH multisig has 0 problems', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [Buffer.alloc(0), sig(4), sig(5), ms] }, spkP2wsh.toString('hex'), 0).length === 0);
  check('checkInputAgainstPrevout: P2WSH multisig missing sig flagged', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [Buffer.alloc(0), sig(4), ms] }, spkP2wsh.toString('hex'), 0).some((m) => /expected at least 4/.test(m)));

  const spkP2tr = Buffer.concat([Buffer.from([0x51, 0x20]), sha256(Buffer.from('tr'))]);
  check('checkInputAgainstPrevout: matching P2TR has 0 problems', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [Buffer.alloc(64, 0x33)] }, spkP2tr.toString('hex'), 0).length === 0);
  check('checkInputAgainstPrevout: P2TR bad sig length flagged', checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [Buffer.alloc(10, 0x33)] }, spkP2tr.toString('hex'), 0).some((m) => /instead of 64 or 65/.test(m)));
  check('checkInputAgainstPrevout: missing parentScriptPubKey skipped cleanly', checkInputAgainstPrevout(badP2pkh, '', 0).length === 0);
}

// --- Items 5b-c: txValidationWarnings ---
{
  const op1Tx = parseTx(serTx([{ txid: 'aa'.repeat(32), vout: 0, scriptSig: Buffer.from([0x51]) }], [{ value: 200, script: P2WPKH_OUT }], 99).toString('hex'));
  const w1 = txValidationWarnings(op1Tx, inspectInputScripts(serTx([{ txid: 'aa'.repeat(32), vout: 0, scriptSig: Buffer.from([0x51]) }], [{ value: 200, script: P2WPKH_OUT }], 99).toString('hex')), { feeSats: 15000000 });
  check('txValidationWarnings: warns on placeholder OP_1 signature', w1.some((m) => /does not appear to carry a valid/.test(m)), w1);
  check('txValidationWarnings: warns on sub-dust P2WPKH output (< 294)', w1.some((m) => /dust limit of 294/.test(m)), w1);
  check('txValidationWarnings: warns on nonstandard tx version (99)', w1.some((m) => /version 99 is nonstandard/.test(m)), w1);
  check('txValidationWarnings: warns on fee > 0.1 BTC (maxtxfee)', w1.some((m) => /maxtxfee/.test(m)), w1);

  const sighashNoneHex = serTx(
    [{ txid: 'aa'.repeat(32), vout: 0, scriptSig: Buffer.concat([pushData(sig(1, 0x02)), pushData(pubkey(1))]) }],
    [{ value: 0, script: Buffer.from([0x6a, 0x04, 0x64, 0x61, 0x74, 0x61]) }, { value: 5000, script: Buffer.from([0x51]) }],
    2
  ).toString('hex');
  const w2 = txValidationWarnings(parseTx(sighashNoneHex), null, { feeSats: 500 });
  check('txValidationWarnings: warns on SIGHASH_NONE', w2.some((m) => /SIGHASH_NONE/.test(m)), w2);
  check('txValidationWarnings: does not warn dust on OP_RETURN', !w2.some((m) => /output 1.*dust/.test(m)), w2);
  check('txValidationWarnings: warns on nonstandard output script', w2.some((m) => /output 2 uses a nonstandard script/.test(m)), w2);

  // Audit fixes: coinbase non_witness_utxo, witness/non_witness mismatch, BIP 66 DER,
  // Taproot 65B sighash, uncompressed 65B pubkey in scriptSig, P2SH-P2WPKH/P2WSH symmetry.
  const spkCbP2pkh = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), hash160(pubkey(11)), Buffer.from([0x88, 0xac])]);
  const cbParent = serTx([{ txid: '00'.repeat(32), vout: 0xffffffff, scriptSig: Buffer.from([0x03, 0x01, 0x02, 0x03]) }], [{ value: 100000, script: spkCbP2pkh }]);
  const cbUnsigned = serTx([{ txid: txidOf(cbParent), vout: 0 }], [{ value: 90000, script: P2WPKH_OUT }]);
  const cbPsbt = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, cbUnsigned]]),
    psbtMap([[0x00, null, cbParent], partial(11)]),
    psbtMap([]),
  ]).toString('base64');
  const cbInp = finalize('PSBT spending coinbase non_witness_utxo', cbPsbt);
  check('PSBT spending a coinbase output via non_witness_utxo finalizes cleanly', !!cbInp && cbInp.scriptSig.length > 0);

  // witness_utxo vs non_witness_utxo mismatch is refused.
  const spkW = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(12))]);
  const spkOther = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(pubkey(13))]);
  const pMatch = serTx([{ txid: 'aa'.repeat(32), vout: 0 }], [{ value: 100000, script: spkW }]);
  const uMatch = serTx([{ txid: txidOf(pMatch), vout: 0 }], [{ value: 90000, script: P2WPKH_OUT }]);
  const mismatchBothPsbt = Buffer.concat([
    Buffer.from('psbt\xff', 'latin1'),
    psbtMap([[0x00, null, uMatch]]),
    psbtMap([[0x00, null, pMatch], [0x01, null, Buffer.concat([u64(100000), withLen(spkOther)])], partial(12)]),
    psbtMap([]),
  ]).toString('base64');
  expectThrow('PSBT with mismatched witness_utxo vs non_witness_utxo is refused',
    () => extractTxFromPsbt(mismatchBothPsbt), /witness_utxo does not match non_witness_utxo/);

  // BIP 66 strict DER: negative integer (high bit set) and superfluous leading 0x00 rejected.
  const negDer = Buffer.concat([Buffer.from([0x30, 0x44, 0x02, 0x20, 0x80]), Buffer.alloc(31, 0x01), Buffer.from([0x02, 0x20, 0x01]), Buffer.alloc(31, 0x02), Buffer.from([0x01])]);
  const padDer = Buffer.concat([Buffer.from([0x30, 0x45, 0x02, 0x21, 0x00, 0x01]), Buffer.alloc(31, 0x01), Buffer.from([0x02, 0x20, 0x01]), Buffer.alloc(31, 0x02), Buffer.from([0x01])]);
  expectThrow('PSBT rejects DER PARTIAL_SIG with negative integer (BIP 66)',
    () => extractTxFromPsbt(buildPsbt(spkW, [[0x02, pubkey(12), negDer]])), /malformed DER/);
  expectThrow('PSBT rejects DER PARTIAL_SIG with superfluous leading 0x00 (BIP 66)',
    () => extractTxFromPsbt(buildPsbt(spkW, [[0x02, pubkey(12), padDer]])), /malformed DER/);

  // Taproot 65-byte sig ending in 0x00 is rejected everywhere.
  const spkTr2 = Buffer.concat([Buffer.from([0x51, 0x20]), sha256(Buffer.from('tr2'))]);
  const schnorrBad00 = Buffer.concat([Buffer.alloc(64, 0x44), Buffer.from([0x00])]);
  const serWit2 = (items) => Buffer.concat([varint(items.length), ...items.map(withLen)]);
  expectThrow('P2TR finalized 65-byte sig ending in 0x00 is refused',
    () => extractTxFromPsbt(buildPsbt(spkTr2, [[0x08, null, serWit2([schnorrBad00])]])), /valid sighash/);
  expectThrow('P2TR unfinalized PSBT_IN_TAP_KEY_SIG ending in 0x00 is refused',
    () => extractTxFromPsbt(buildPsbt(spkTr2, [[0x13, null, schnorrBad00]])), /valid sighash/);
  check('checkInputAgainstPrevout: P2TR 65-byte sig ending in 0x00 flagged',
    checkInputAgainstPrevout({ scriptSig: Buffer.alloc(0), witness: [schnorrBad00] }, spkTr2.toString('hex'), 0).some((m) => /invalid sighash byte/.test(m)));

  // Uncompressed 65-byte pubkey (04...) in scriptSig with no signature must NOT fool Schnorr check.
  const uncompPk = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 0x22)]);
  const uncompTxHex = serTx([{ txid: 'aa'.repeat(32), vout: 0, scriptSig: pushData(uncompPk) }], [{ value: 5000, script: P2WPKH_OUT }]).toString('hex');
  check('txValidationWarnings: uncompressed 65-byte pubkey in scriptSig still warns no valid signature',
    txValidationWarnings(parseTx(uncompTxHex), null, { feeSats: 500 }).some((m) => /does not appear to carry a valid/.test(m)));

  // 65-byte Taproot Schnorr signature with SIGHASH_SINGLE (0x83) warns in txValidationWarnings.
  const schnorrSingle = Buffer.concat([Buffer.alloc(64, 0x55), Buffer.from([0x83])]);
  const trSigHex = Buffer.concat([
    u32(2), Buffer.from([0x00, 0x01]),
    Buffer.from([0x01]), Buffer.from('aa'.repeat(32), 'hex'), u32(0), Buffer.from([0x00]), u32(0xffffffff),
    Buffer.from([0x01]), u64(5000), withLen(P2WPKH_OUT),
    serWit2([schnorrSingle]),
    u32(0),
  ]).toString('hex');
  check('txValidationWarnings: warns on 65-byte Taproot SIGHASH_SINGLE',
    txValidationWarnings(parseTx(trSigHex), null, { feeSats: 500 }).some((m) => /SIGHASH_SINGLE/.test(m)));

  // P2SH-P2WPKH uncompressed key & P2SH-P2WSH multisig missing sig symmetry.
  const redeemUncomp = Buffer.concat([Buffer.from([0x00, 0x14]), hash160(uncompPk)]);
  const spkP2shUncomp = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeemUncomp), Buffer.from([0x87])]);
  check('checkInputAgainstPrevout: P2SH-P2WPKH uncompressed pubkey flagged',
    checkInputAgainstPrevout({ scriptSig: pushData(redeemUncomp), witness: [sig(1), uncompPk] }, spkP2shUncomp.toString('hex'), 0).some((m) => /33-byte compressed key/.test(m)));
  const redeemWsh = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(ms)]);
  const spkP2shWsh = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeemWsh), Buffer.from([0x87])]);
  check('checkInputAgainstPrevout: P2SH-P2WSH multisig missing sig flagged',
    checkInputAgainstPrevout({ scriptSig: pushData(redeemWsh), witness: [Buffer.alloc(0), sig(4), ms] }, spkP2shWsh.toString('hex'), 0).some((m) => /expected at least 4/.test(m)));

  // --- BIP 68 relativeTimelockedUntil ---
  const relParsed = (version, seqs) => ({
    version,
    inputs: seqs.map((sequence, idx) => ({ prevTxid: 'aa'.repeat(32), prevVout: idx, sequence })),
  });
  const parentH = { confirmed: true, blockHeight: 899000, blockTime: 1762800000 };
  const rHeightLocked = relativeTimelockedUntil(relParsed(2, [10]), [parentH], 899008, new Date(1762800000 * 1000));
  check('BIP 68 height lock active at H + N - 2',
    rHeightLocked.timelocked === true && rHeightLocked.relative === true && rHeightLocked.until === 899010, JSON.stringify(rHeightLocked));
  const rHeightOpen = relativeTimelockedUntil(relParsed(2, [10]), [parentH], 899009, new Date(1762800000 * 1000));
  check('BIP 68 height lock clears at H + N - 1', rHeightOpen.timelocked === false, JSON.stringify(rHeightOpen));

  const rTimeLocked = relativeTimelockedUntil(relParsed(2, [0x00400000 | 10]), [parentH], 900000, new Date((1762800000 + 5119) * 1000));
  check('BIP 68 time lock active before blockTime + N*512',
    rTimeLocked.timelocked === true && rTimeLocked.relative === true && rTimeLocked.until instanceof Date && rTimeLocked.until.getTime() === (1762800000 + 5120) * 1000,
    JSON.stringify(rTimeLocked));
  const rTimeOpen = relativeTimelockedUntil(relParsed(2, [0x00400000 | 10]), [parentH], 900000, new Date((1762800000 + 5120) * 1000));
  check('BIP 68 time lock clears at blockTime + N*512', rTimeOpen.timelocked === false, JSON.stringify(rTimeOpen));

  const rDisabled = relativeTimelockedUntil(relParsed(2, [0x80000000 | 10]), [parentH], 899000, new Date(1762800000 * 1000));
  check('BIP 68 disable bit (0x80000000) ignores relative lock', rDisabled.timelocked === false, JSON.stringify(rDisabled));
  const rV1 = relativeTimelockedUntil(relParsed(1, [10]), [parentH], 899000, new Date(1762800000 * 1000));
  check('BIP 68 version 1 ignores relative lock', rV1.timelocked === false, JSON.stringify(rV1));

  const rUnconf = relativeTimelockedUntil(relParsed(2, [10]), [{ confirmed: false, blockHeight: null, blockTime: null }], 900000, new Date(1762800000 * 1000));
  check('BIP 68 unconfirmed parent reports timelocked with null until',
    rUnconf.timelocked === true && rUnconf.relative === true && rUnconf.until === null && /parent unconfirmed/.test(rUnconf.reason || ''),
    JSON.stringify(rUnconf));

  const rMulti = relativeTimelockedUntil(relParsed(2, [10, 25]), [parentH, parentH], 899000, new Date(1762800000 * 1000));
  check('BIP 68 multiple inputs returns most restrictive height',
    rMulti.timelocked === true && rMulti.until === 899025, JSON.stringify(rMulti));

  // --- P2SH-P2WSH PSBT finalization & validation ---
  const wshMs2 = Buffer.concat([Buffer.from([0x52]), pushData(pubkey(4)), pushData(pubkey(5)), Buffer.from([0x52, 0xae])]);
  const redeemWsh2 = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(wshMs2)]);
  const spkP2shWsh2 = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeemWsh2), Buffer.from([0x87])]);
  const p2shWshMsInp = finalize('P2SH-P2WSH 2-of-2 multisig', buildPsbt(spkP2shWsh2, [[0x04, null, redeemWsh2], [0x05, null, wshMs2], partial(5), partial(4)]));
  check('P2SH-P2WSH 2-of-2 multisig scriptSig pushes redeem_script',
    !!p2shWshMsInp && eq(p2shWshMsInp.scriptSig, pushData(redeemWsh2)), p2shWshMsInp && p2shWshMsInp.scriptSig.toString('hex'));
  check('P2SH-P2WSH 2-of-2 multisig witness is [empty, sig4, sig5, wscript]',
    !!p2shWshMsInp && p2shWshMsInp.witness.length === 4 && p2shWshMsInp.witness[0].length === 0 && eq(p2shWshMsInp.witness[1], sig(4)) && eq(p2shWshMsInp.witness[2], sig(5)) && eq(p2shWshMsInp.witness[3], wshMs2),
    p2shWshMsInp && hexes(p2shWshMsInp.witness));

  const wshSingle = Buffer.concat([pushData(pubkey(6)), Buffer.from([0xac])]);
  const redeemWshSingle = Buffer.concat([Buffer.from([0x00, 0x20]), sha256(wshSingle)]);
  const spkP2shWshSingle = Buffer.concat([Buffer.from([0xa9, 0x14]), hash160(redeemWshSingle), Buffer.from([0x87])]);
  const p2shWshSingleInp = finalize('P2SH-P2WSH single-key', buildPsbt(spkP2shWshSingle, [[0x04, null, redeemWshSingle], [0x05, null, wshSingle], partial(6)]));
  check('P2SH-P2WSH single-key scriptSig pushes redeem_script',
    !!p2shWshSingleInp && eq(p2shWshSingleInp.scriptSig, pushData(redeemWshSingle)), p2shWshSingleInp && p2shWshSingleInp.scriptSig.toString('hex'));
  check('P2SH-P2WSH single-key witness is [sig6, wscript]',
    !!p2shWshSingleInp && p2shWshSingleInp.witness.length === 2 && eq(p2shWshSingleInp.witness[0], sig(6)) && eq(p2shWshSingleInp.witness[1], wshSingle),
    p2shWshSingleInp && hexes(p2shWshSingleInp.witness));

  expectThrow('P2SH-P2WSH multisig missing signature is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2shWsh2, [[0x04, null, redeemWsh2], [0x05, null, wshMs2], partial(4)])), /has 1 of 2/);
  expectThrow('P2SH-P2WSH single-key missing signature is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2shWshSingle, [[0x04, null, redeemWshSingle], [0x05, null, wshSingle]])), /has 0 of 1/);
  expectThrow('P2SH-P2WSH mismatched witness_script is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2shWsh2, [[0x04, null, redeemWsh2], [0x05, null, wshSingle], partial(6)])), /does not match the redeem_script/);
  expectThrow('P2SH-P2WSH finalized missing final_scriptWitness is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2shWsh2, [[0x04, null, redeemWsh2], [0x07, null, pushData(redeemWsh2)]])), /no final_scriptWitness/);
  expectThrow('P2SH-P2WSH finalized missing final_scriptSig is refused',
    () => extractTxFromPsbt(buildPsbt(spkP2shWsh2, [[0x04, null, redeemWsh2], [0x08, null, serWit2([Buffer.alloc(0), sig(4), sig(5), wshMs2])]])), /no final_scriptSig/);
}

console.log();
console.log('FAILURES: ' + failures.length + (failures.length ? ' ' + JSON.stringify(failures) : ' (none)'));
process.exit(failures.length ? 1 : 0);
