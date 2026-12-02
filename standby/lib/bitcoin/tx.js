'use strict';

// Transactions: parsing signed hex, extracting a transaction from a
// finalized PSBT, output addresses, and which stored transactions share
// inputs. No network.

const crypto = require('crypto');

const MAX_TX_BYTES = 1000000; // 1 MB, same ceiling as the API body limit

// Absolute locktime only: timelocked while locktime != 0, some input
// sequence is below 0xffffffff, and the locktime (a height below
// 500,000,000, else a Unix time) has not passed. Timestamps are compared
// to wall-clock time, not median time past; the broadcast retry covers the
// gap. Relative and script timelocks are not evaluated. Returns {
// timelocked, until }.
function timelockedUntil(tx, tipHeight, now) {
  const locktime = tx.locktime || 0;
  if (!locktime) return { timelocked: false, until: null };
  const anySeq = (tx.inputs || []).some((i) => (i.sequence >>> 0) !== 0xffffffff);
  if (!anySeq) return { timelocked: false, until: null };
  if (locktime < 500000000) {
    if (tipHeight == null) return { timelocked: false, until: null };
    return tipHeight < locktime ? { timelocked: true, until: locktime } : { timelocked: false, until: null };
  }
  const until = new Date(locktime * 1000);
  return now.getTime() < locktime * 1000 ? { timelocked: true, until } : { timelocked: false, until: null };
}

// BIP 68 relative timelocks (nSequence) for version >= 2 transactions.
// parentStatusByInput[i] is { confirmed, blockHeight, blockTime } or null
// (unknown parents are skipped, fail-open). Returns { timelocked, relative,
// until, reason }.
function relativeTimelockedUntil(parsed, parentStatusByInput, tipHeight, now) {
  const none = { timelocked: false, relative: false, until: null, reason: null };
  if (!parsed || (parsed.version | 0) < 2) return none;
  const inputs = parsed.inputs || [];
  let maxHeight = null;
  let maxTimeMs = null;
  let unconfirmedLock = null;
  for (let i = 0; i < inputs.length; i++) {
    const seq = inputs[i].sequence >>> 0;
    if ((seq & 0x80000000) !== 0) continue; // disable flag set
    const isTime = (seq & 0x00400000) !== 0;
    const val = seq & 0x0000ffff;
    if (val === 0) continue;
    const ps = parentStatusByInput && parentStatusByInput[i];
    if (!ps) continue;
    if (ps.confirmed === false) {
      if (!unconfirmedLock) {
        unconfirmedLock = {
          timelocked: true,
          relative: true,
          until: null,
          reason: isTime
            ? ('parent unconfirmed + ' + (val * 512) + 's relative lock')
            : ('parent unconfirmed + ' + val + ' block(s) relative lock'),
        };
      }
      continue;
    }
    if (!isTime) {
      if (ps.blockHeight != null && tipHeight != null) {
        // Parent confirmed at H with relative lock N is final for next block
        // (tipHeight + 1) once tipHeight >= H + N - 1, i.e. mineable in H + N.
        if (tipHeight < ps.blockHeight + val - 1) {
          const untilH = ps.blockHeight + val;
          if (maxHeight === null || untilH > maxHeight) maxHeight = untilH;
        }
      }
    } else if (ps.blockTime != null) {
      const unlockMs = (ps.blockTime + val * 512) * 1000;
      if (now.getTime() < unlockMs) {
        if (maxTimeMs === null || unlockMs > maxTimeMs) maxTimeMs = unlockMs;
      }
    }
  }
  if (maxHeight !== null && maxTimeMs !== null) {
    // Both a height lock and a time lock are active: pick the one estimated
    // to expire later (~10 min per block).
    const blocksLeft = Math.max(0, maxHeight - tipHeight);
    const estHeightMs = now.getTime() + blocksLeft * 600000;
    if (estHeightMs >= maxTimeMs) {
      return { timelocked: true, relative: true, until: maxHeight, reason: 'block ' + maxHeight };
    }
    const d = new Date(maxTimeMs);
    return { timelocked: true, relative: true, until: d, reason: d.toISOString() };
  }
  if (maxHeight !== null) {
    return { timelocked: true, relative: true, until: maxHeight, reason: 'block ' + maxHeight };
  }
  if (maxTimeMs !== null) {
    const d = new Date(maxTimeMs);
    return { timelocked: true, relative: true, until: d, reason: d.toISOString() };
  }
  if (unconfirmedLock) return unconfirmedLock;
  return none;
}

const MAX_MONEY = 2100000000000000n;
const NULL_TXID = '00'.repeat(32);

function readVarint(buf, off) {
  if (off >= buf.length) throw new Error('truncated varint');
  const first = buf[off];
  if (first < 0xfd) return { value: first, size: 1 };
  if (first === 0xfd) {
    if (off + 3 > buf.length) throw new Error('truncated varint');
    const value = buf.readUInt16LE(off + 1);
    if (value < 0xfd) throw new Error('non-canonical varint');
    return { value, size: 3 };
  }
  if (first === 0xfe) {
    if (off + 5 > buf.length) throw new Error('truncated varint');
    const value = buf.readUInt32LE(off + 1);
    if (value <= 0xffff) throw new Error('non-canonical varint');
    return { value, size: 5 };
  }
  if (off + 9 > buf.length) throw new Error('truncated varint');
  const lo = buf.readUInt32LE(off + 1);
  const hi = buf.readUInt32LE(off + 5);
  if (hi === 0) throw new Error('non-canonical varint');
  const value = hi * 0x100000000 + lo;
  if (!Number.isSafeInteger(value) || value > 1e9) throw new Error('varint too large');
  return { value, size: 9 };
}

// Bounded memoization for parseTx: a given hex string always parses to
// the same immutable structure, and GET /api/state parses every stored
// transaction twice (overlaps + IO detail). Never caches failures.
const PARSE_CACHE_MAX = 500;
const parseCache = new Map();

// Parse a raw signed transaction (legacy or segwit) and compute its txid.
// Throws on anything that is not a well-formed transaction. Returns:
// { txid, version, segwit, inputs, outputs, totalOutSats, locktime, size, vsize }
function parseTxInternal(hex, allowCoinbase) {
  if (!allowCoinbase && typeof hex === 'string') {
    const hit = parseCache.get(hex);
    if (hit) return hit;
  }
  if (typeof hex !== 'string' || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error('transaction must be a hex string');
  }
  if (hex.length % 2 !== 0) throw new Error('transaction hex must have an even length');
  const buf = Buffer.from(hex, 'hex');
  if (buf.length < 10) throw new Error('transaction too short');
  if (buf.length > MAX_TX_BYTES) throw new Error('transaction too large');

  let off = 0;
  const version = buf.readUInt32LE(off); off += 4;

  // Segwit marker (0x00) + flag (0x01) sit between version and inputs.
  let segwit = false;
  let inputsStart = off;
  if (buf[off] === 0x00 && buf[off + 1] === 0x01) {
    segwit = true;
    off += 2;
    inputsStart = off;
  }

  const vin = readVarint(buf, off); off += vin.size;
  if (vin.value === 0 || vin.value > 10000) throw new Error('implausible input count');
  const inputs = [];
  const seenInputs = new Set();
  for (let i = 0; i < vin.value; i++) {
    if (off + 36 > buf.length) throw new Error('truncated input');
    const prevTxid = Buffer.from(buf.subarray(off, off + 32)).reverse().toString('hex');
    off += 32;
    const prevVout = buf.readUInt32LE(off); off += 4;
    if (!allowCoinbase && prevTxid === NULL_TXID && prevVout === 0xffffffff) {
      throw new Error('coinbase transactions cannot be broadcast');
    }
    const outpointKey = prevTxid + ':' + prevVout;
    if (seenInputs.has(outpointKey)) {
      throw new Error('transaction spends the same input more than once');
    }
    seenInputs.add(outpointKey);
    const sl = readVarint(buf, off); off += sl.size;
    if (off + sl.value + 4 > buf.length) throw new Error('truncated input script');
    const scriptSigHex = buf.subarray(off, off + sl.value).toString('hex');
    off += sl.value;
    const sequence = buf.readUInt32LE(off); off += 4;
    inputs.push({ prevTxid, prevVout, sequence, scriptSigBytes: sl.value, scriptSigHex, witness: Object.freeze([]) });
  }

  const vout = readVarint(buf, off); off += vout.size;
  if (vout.value === 0 || vout.value > 10000) throw new Error('implausible output count');
  const outputs = [];
  let totalOut = 0n;
  for (let i = 0; i < vout.value; i++) {
    if (off + 8 > buf.length) throw new Error('truncated output');
    const value = buf.readBigUInt64LE(off); off += 8;
    if (value > MAX_MONEY) throw new Error('output value exceeds maximum bitcoin supply');
    const sl = readVarint(buf, off); off += sl.size;
    if (off + sl.value > buf.length) throw new Error('truncated output script');
    const script = buf.subarray(off, off + sl.value).toString('hex');
    off += sl.value;
    totalOut += value;
    if (totalOut > MAX_MONEY) throw new Error('output value exceeds maximum bitcoin supply');
    outputs.push({ value: value.toString(), script });
  }
  const outputsEnd = off;

  if (segwit) {
    // Witness data: one stack per input. Skipped for the txid, which
    // commits to the non-witness serialization only. BIP 141 requires at
    // least one non-empty witness stack when marker/flag are present.
    let anyWitness = false;
    for (let i = 0; i < vin.value; i++) {
      const n = readVarint(buf, off); off += n.size;
      if (n.value > 10000) throw new Error('implausible witness stack size');
      if (n.value > 0) anyWitness = true;
      let witnessBytes = 0;
      const witness = [];
      for (let j = 0; j < n.value; j++) {
        const l = readVarint(buf, off); off += l.size;
        if (off + l.value > buf.length) throw new Error('truncated witness data');
        witness.push(buf.subarray(off, off + l.value).toString('hex'));
        off += l.value;
        witnessBytes += l.value;
      }
      inputs[i].witnessBytes = witnessBytes;
      inputs[i].witness = Object.freeze(witness);
    }
    if (!anyWitness) throw new Error('segwit transaction has no witness data');
  }

  if (off + 4 !== buf.length) throw new Error('trailing bytes after locktime');
  const locktime = buf.readUInt32LE(off);

  // txid = double-SHA256 of the serialization WITHOUT marker/flag/witness,
  // byte-reversed for display.
  const stripped = Buffer.concat([
    buf.subarray(0, 4),
    buf.subarray(inputsStart, outputsEnd),
    buf.subarray(off, off + 4),
  ]);
  const hash = crypto.createHash('sha256').update(stripped).digest();
  const txid = crypto.createHash('sha256').update(hash).digest().reverse().toString('hex');

  const out = Object.freeze({
    txid,
    version,
    segwit,
    inputs: Object.freeze(inputs.map((i) => Object.freeze(i))),
    outputs: Object.freeze(outputs.map((o) => Object.freeze(o))),
    totalOutSats: totalOut.toString(),
    locktime,
    size: buf.length,
    // vsize: the serialized size, or for segwit ceil((3 * base + total) /
    // 4), where base is the `stripped` serialization without witness data.
    vsize: segwit ? Math.ceil((3 * stripped.length + buf.length) / 4) : buf.length,
  });
  if (!allowCoinbase) {
    if (parseCache.size >= PARSE_CACHE_MAX) parseCache.delete(parseCache.keys().next().value);
    parseCache.set(hex, out);
  }
  return out;
}

function parseTx(hex) {
  return parseTxInternal(hex, false);
}

// Per-input scripts as Buffers: [{ scriptSig: Buffer, witness: Buffer[] }].
function inspectInputScripts(hex) {
  const parsed = parseTx(hex);
  return parsed.inputs.map((inp) => ({
    scriptSig: Buffer.from(inp.scriptSigHex || '', 'hex'),
    witness: (inp.witness || []).map((w) => Buffer.from(w, 'hex')),
  }));
}

// PSBT (BIP 174) import. extractTxFromPsbt(data) takes raw bytes, base64,
// or raw bytes as latin1 (the JSON API carries text) and returns { hex,
// txid } for a fully signed PSBT; anything else throws, naming the inputs
// missing signatures. A partially signed PSBT is never added.
// Finalized from partial signatures: P2PKH, P2WPKH, P2SH-P2WPKH, P2SH and
// P2WSH multisig, P2WSH single-key. Existing final fields are used only
// after they are checked against the spent script type, so an empty final
// field is never accepted. Unknown script types (taproot) need a non-empty
// final field.
const PSBT_MAGIC = Buffer.from([0x70, 0x73, 0x62, 0x74, 0xff]); // 'psbt\xff'
const MAX_PSBT_BYTES = 1024 * 1024; // 1 MB — the API body is capped at 1 MB too

function hash160(buf) {
  const sha = crypto.createHash('sha256').update(buf).digest();
  return crypto.createHash('ripemd160').update(sha).digest();
}

function pushData(buf) {
  if (buf.length < 0x4c) return Buffer.concat([Buffer.from([buf.length]), buf]);
  if (buf.length <= 0xff) return Buffer.concat([Buffer.from([0x4c, buf.length]), buf]);
  if (buf.length > 0xffff) throw new Error('script push exceeds 65535 bytes');
  const len = Buffer.alloc(2); len.writeUInt16LE(buf.length, 0);
  return Buffer.concat([Buffer.from([0x4d]), len, buf]);
}

function isValidPubkey(buf) {
  if (!Buffer.isBuffer(buf)) return false;
  if (buf.length === 33 && (buf[0] === 0x02 || buf[0] === 0x03)) return true;
  if (buf.length === 65 && buf[0] === 0x04) return true;
  return false;
}

const VALID_SIGHASH_TYPES = new Set([0x01, 0x02, 0x03, 0x81, 0x82, 0x83]);

function validDerInt(buf, off, len) {
  if (len <= 0) return false;
  if (buf[off] & 0x80) return false; // negative integers are forbidden (BIP 66)
  if (len > 1 && buf[off] === 0x00 && !(buf[off + 1] & 0x80)) return false; // superfluous leading 0x00
  return true;
}

// Strict BIP 66 DER-encoded ECDSA signature plus 1-byte Bitcoin sighash flag.
// Returns { sighash } if structurally valid, or null.
function parseDerEcdsaSig(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 9 || buf.length > 73) return null;
  if (buf[0] !== 0x30) return null;
  const derLen = buf[1];
  if (derLen + 3 !== buf.length) return null;
  if (buf[2] !== 0x02) return null;
  const rLen = buf[3];
  if (rLen === 0 || 4 + rLen + 2 > buf.length - 1) return null;
  if (!validDerInt(buf, 4, rLen)) return null;
  const sOff = 4 + rLen;
  if (buf[sOff] !== 0x02) return null;
  const sLen = buf[sOff + 1];
  if (sLen === 0 || sOff + 2 + sLen !== buf.length - 1) return null;
  if (!validDerInt(buf, sOff + 2, sLen)) return null;
  const sighash = buf[buf.length - 1];
  if (!VALID_SIGHASH_TYPES.has(sighash)) return null;
  return { sighash };
}

// BIP 341 Taproot Schnorr signature: 64 bytes (SIGHASH_DEFAULT) or 65 bytes
// ending in a valid explicit sighash type (0x00 is consensus-invalid for 65B).
function isValidTaprootSig(buf) {
  if (!Buffer.isBuffer(buf)) return false;
  if (buf.length === 64) return true;
  if (buf.length === 65) return VALID_SIGHASH_TYPES.has(buf[64]);
  return false;
}

function u32le(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; }
function u64le(v) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v), 0); return b; }
function serVarint(n) {
  if (n < 0xfd) return Buffer.from([n]);
  if (n <= 0xffff) { const b = Buffer.alloc(3); b[0] = 0xfd; b.writeUInt16LE(n, 1); return b; }
  if (n <= 0xffffffff) { const b = Buffer.alloc(5); b[0] = 0xfe; b.writeUInt32LE(n, 1); return b; }
  const b = Buffer.alloc(9); b[0] = 0xff; b.writeBigUInt64LE(BigInt(n), 1); return b;
}

// Read one <key,value> map starting at off. Returns { map, next }
// where map is [{ type, keydata, value }] and next is the offset just
// past the 0x00 terminator.
function readPsbtMap(buf, off) {
  const map = [];
  const seenKeys = new Set();
  for (;;) {
    if (off >= buf.length) throw new Error('PSBT is truncated (a map has no terminator)');
    const kl = readVarint(buf, off); off += kl.size;
    if (kl.value === 0) break; // map terminator
    if (off + kl.value > buf.length) throw new Error('PSBT is truncated (a key overruns the buffer)');
    const key = buf.subarray(off, off + kl.value); off += kl.value;
    const vl = readVarint(buf, off); off += vl.size;
    if (off + vl.value > buf.length) throw new Error('PSBT is truncated (a value overruns the buffer)');
    const value = buf.subarray(off, off + vl.value); off += vl.value;
    if (key.length === 0) throw new Error('PSBT has a key with no type byte');
    const keyHex = key.toString('hex');
    if (seenKeys.has(keyHex)) throw new Error('PSBT has a duplicate key');
    seenKeys.add(keyHex);
    map.push({ type: key[0], keydata: Buffer.from(key.subarray(1)), value: Buffer.from(value) });
  }
  return { map, next: off };
}

// A final_script_witness value is a serialized witness stack:
// <count varint> then per item <len varint><bytes>.
function parseWitnessStack(buf) {
  let off = 0;
  const n = readVarint(buf, off); off += n.size;
  if (n.value > 10000) throw new Error('PSBT witness stack is implausibly large');
  const items = [];
  for (let i = 0; i < n.value; i++) {
    const l = readVarint(buf, off); off += l.size;
    if (off + l.value > buf.length) throw new Error('PSBT witness stack is truncated');
    items.push(Buffer.from(buf.subarray(off, off + l.value))); off += l.value;
  }
  if (off !== buf.length) throw new Error('PSBT witness stack has trailing bytes');
  return items;
}

// { m, pubkeys } for OP_M <pubkey>... OP_N OP_CHECKMULTISIG, or null
// when the script is not a multisig. OP_1..OP_16 are 0x51..0x60,
// OP_CHECKMULTISIG is 0xae.
function parseMultisigScript(script) {
  if (script.length < 3) return null;
  const mOp = script[0];
  if (mOp < 0x51 || mOp > 0x60) return null;
  const m = mOp - 0x50;
  let off = 1;
  const pubkeys = [];
  while (off < script.length) {
    const op = script[off];
    if (op >= 0x51 && op <= 0x60) {
      const n = op - 0x50;
      if (off + 2 !== script.length || script[off + 1] !== 0xae) return null;
      if (n < m || n > 16 || pubkeys.length !== n) return null;
      return { m, pubkeys };
    }
    if (op !== 0x21 && op !== 0x41) return null; // 33- or 65-byte pubkey push
    if (off + 1 + op > script.length) return null;
    pubkeys.push(Buffer.from(script.subarray(off + 1, off + 1 + op)));
    off += 1 + op;
  }
  return null;
}

// The scriptPubKey an input spends, from witness_utxo, else the
// non_witness_utxo parent. Null without either: then only final scripts
// can finalize it.
function inputScriptPubKey(inputMap, prevVout, expectedPrevTxid) {
  const wit = inputMap.find((e) => e.type === 0x01);
  let witScript = null;
  let witValue = null;
  if (wit) {
    if (wit.value.length < 8) throw new Error('witness_utxo is truncated');
    witValue = wit.value.readBigUInt64LE(0);
    let off = 8;
    const sl = readVarint(wit.value, off); off += sl.size;
    if (off + sl.value > wit.value.length) throw new Error('witness_utxo script overruns its value');
    if (off + sl.value !== wit.value.length) throw new Error('witness_utxo has trailing bytes');
    witScript = Buffer.from(wit.value.subarray(off, off + sl.value));
  }
  const nonwit = inputMap.find((e) => e.type === 0x00);
  let nonwitScript = null;
  let nonwitValue = null;
  if (nonwit) {
    let prev;
    try { prev = parseTxInternal(nonwit.value.toString('hex'), true); }
    catch (e) { throw new Error('non_witness_utxo does not parse: ' + e.message); }
    if (expectedPrevTxid && prev.txid !== expectedPrevTxid) {
      throw new Error('non_witness_utxo txid does not match input prevTxid');
    }
    const out = prev.outputs[prevVout];
    if (!out) throw new Error('non_witness_utxo has no output ' + prevVout);
    nonwitScript = Buffer.from(out.script, 'hex');
    nonwitValue = BigInt(out.value);
  }
  if (witScript && nonwitScript) {
    if (!witScript.equals(nonwitScript) || witValue !== nonwitValue) {
      throw new Error('witness_utxo does not match non_witness_utxo output');
    }
  }
  return witScript || nonwitScript || null;
}

// Finalize one input: { scriptSig, witness }. Throws a message naming the
// input (and signatures had vs needed) for the not-fully-signed report.
function finalizePsbtInput(inputMap, scriptPubKey, index) {
  const at = 'input ' + index;
  const finalSig = inputMap.find((e) => e.type === 0x07);
  const finalWit = inputMap.find((e) => e.type === 0x08);
  if (finalSig || finalWit) {
    // A final field is only trusted if it matches the spent script type:
    // an empty one would build a transaction the nodes reject.
    let witItems = null;
    if (finalWit) {
      try { witItems = parseWitnessStack(finalWit.value); }
      catch (e) { throw new Error(at + ' has a malformed final_scriptWitness (' + e.message + ')'); }
    }
    const hasSig = !!(finalSig && finalSig.value.length > 0);
    const hasWit = !!(witItems && witItems.length > 0);
    const isP2pkh = scriptPubKey && scriptPubKey.length === 25 && scriptPubKey[0] === 0x76 && scriptPubKey[1] === 0xa9
      && scriptPubKey[2] === 0x14 && scriptPubKey[23] === 0x88 && scriptPubKey[24] === 0xac;
    const isP2wpkh = scriptPubKey && scriptPubKey.length === 22 && scriptPubKey[0] === 0x00 && scriptPubKey[1] === 0x14;
    const isP2sh = scriptPubKey && scriptPubKey.length === 23 && scriptPubKey[0] === 0xa9 && scriptPubKey[1] === 0x14 && scriptPubKey[22] === 0x87;
    const isP2wsh = scriptPubKey && scriptPubKey.length === 34 && scriptPubKey[0] === 0x00 && scriptPubKey[1] === 0x20;
    const isP2tr = scriptPubKey && scriptPubKey.length === 34 && scriptPubKey[0] === 0x51 && scriptPubKey[1] === 0x20;
    if (isP2pkh) {
      if (!hasSig) throw new Error(at + ' is a P2PKH input with no final_scriptSig, so it is not fully signed');
      if (hasWit) throw new Error(at + ' is a P2PKH input with a final_scriptWitness, which it should not have');
    } else if (isP2wpkh) {
      if (!hasWit) throw new Error(at + ' is a P2WPKH input with no final_scriptWitness, so it is not fully signed');
      if (witItems.length !== 2) throw new Error(at + ' is a P2WPKH input whose final_scriptWitness does not have exactly 2 items (signature + pubkey)');
      if (hasSig) throw new Error(at + ' is a P2WPKH input with a final_scriptSig, which it should not have');
    } else if (isP2sh) {
      const redeemEntry = inputMap.find((e) => e.type === 0x04);
      const redeem = redeemEntry ? redeemEntry.value : null;
      if (redeem && redeem.length === 22 && redeem[0] === 0x00 && redeem[1] === 0x14) {
        // P2SH-P2WPKH: the redeem script goes in the scriptSig,
        // the signature + pubkey in the witness.
        if (!hasSig) throw new Error(at + ' is a P2SH-P2WPKH input with no final_scriptSig, so it is not fully signed');
        if (!hasWit) throw new Error(at + ' is a P2SH-P2WPKH input with no final_scriptWitness, so it is not fully signed');
      } else if (redeem && redeem.length === 34 && redeem[0] === 0x00 && redeem[1] === 0x20) {
        // P2SH-P2WSH: the redeem script goes in the scriptSig,
        // the witness stack (ending with witnessScript) in the witness.
        if (!hasSig) throw new Error(at + ' is a P2SH-P2WSH input with no final_scriptSig, so it is not fully signed');
        if (!hasWit) throw new Error(at + ' is a P2SH-P2WSH input with no final_scriptWitness, so it is not fully signed');
      } else if (redeem && parseMultisigScript(redeem)) {
        if (!hasSig) throw new Error(at + ' is a P2SH multisig input with no final_scriptSig, so it is not fully signed');
        if (hasWit) throw new Error(at + ' is a P2SH multisig input with a final_scriptWitness, which it should not have');
      } else {
        // Another redeem type, or no redeem_script: do not guess
        // further — require at least one non-empty final field.
        if (!hasSig && !hasWit) throw new Error(at + ' has no usable final_scriptSig or final_scriptWitness, so it is not fully signed');
      }
    } else if (isP2wsh) {
      if (!hasWit) throw new Error(at + ' is a P2WSH input with no final_scriptWitness, so it is not fully signed');
      if (hasSig) throw new Error(at + ' is a P2WSH input with a final_scriptSig, which it should not have');
    } else if (isP2tr) {
      if (!hasWit) throw new Error(at + ' is a P2TR input with no final_scriptWitness, so it is not fully signed');
      if (hasSig) throw new Error(at + ' is a P2TR input with a final_scriptSig, which it should not have');
      if (witItems.length === 1 && !isValidTaprootSig(witItems[0])) {
        throw new Error(at + ' is a P2TR key-path input whose final_scriptWitness signature is malformed (must be 64 or 65 bytes with a valid sighash)');
      }
    } else {
      // Unknown script type or no spent-output info: accept if
      // at least one final field is non-empty.
      if (!hasSig && !hasWit) throw new Error(at + ' has no usable final_scriptSig or final_scriptWitness, so it is not fully signed');
    }
    return {
      scriptSig: hasSig ? finalSig.value : Buffer.alloc(0),
      witness: hasWit ? witItems : [],
    };
  }
  const partials = new Map(); // pubkey hex -> signature Buffer
  for (const e of inputMap) {
    if (e.type === 0x02) {
      if (!isValidPubkey(e.keydata)) throw new Error(at + ' has a partial signature with an invalid public key');
      if (e.value.length === 0) throw new Error(at + ' has an empty partial signature');
      if (!parseDerEcdsaSig(e.value)) throw new Error(at + ' has a malformed DER partial signature');
      partials.set(e.keydata.toString('hex'), e.value);
    }
  }
  if (!scriptPubKey) {
    throw new Error(at + ' cannot be finalized: no final scripts, and no spent-output info (witness_utxo / non_witness_utxo) to match signatures against');
  }
  const sigFor = (pubkey) => partials.get(pubkey.toString('hex')) || null;
  const sigForHash = (hash20) => {
    for (const [pkHex, sig] of partials) {
      const pk = Buffer.from(pkHex, 'hex');
      if (hash160(pk).equals(hash20)) return { sig, pubkey: pk };
    }
    return null;
  };
  // P2PKH: 76 a9 14 <20-byte hash> 88 ac.
  if (scriptPubKey.length === 25 && scriptPubKey[0] === 0x76 && scriptPubKey[1] === 0xa9
      && scriptPubKey[2] === 0x14 && scriptPubKey[23] === 0x88 && scriptPubKey[24] === 0xac) {
    const found = sigForHash(scriptPubKey.subarray(3, 23));
    if (!found) throw new Error(at + ' is missing its signature (has 0 of 1)');
    return { scriptSig: Buffer.concat([pushData(found.sig), pushData(found.pubkey)]), witness: [] };
  }
  // P2WPKH: 00 14 <20-byte hash>.
  if (scriptPubKey.length === 22 && scriptPubKey[0] === 0x00 && scriptPubKey[1] === 0x14) {
    const found = sigForHash(scriptPubKey.subarray(2, 22));
    if (!found) throw new Error(at + ' is missing its signature (has 0 of 1)');
    return { scriptSig: Buffer.alloc(0), witness: [found.sig, found.pubkey] };
  }
  // P2SH: a9 14 <20-byte hash> 87. The redeem script decides the rest.
  if (scriptPubKey.length === 23 && scriptPubKey[0] === 0xa9 && scriptPubKey[1] === 0x14 && scriptPubKey[22] === 0x87) {
    const redeemEntry = inputMap.find((e) => e.type === 0x04);
    if (!redeemEntry) throw new Error(at + ' is a P2SH input with no redeem_script, so it cannot be finalized');
    const redeem = redeemEntry.value;
    if (!hash160(redeem).equals(scriptPubKey.subarray(2, 22))) {
      throw new Error(at + ' has a redeem_script that does not match the spent output');
    }
    // P2SH-P2WPKH: the redeem script is itself a P2WPKH script.
    if (redeem.length === 22 && redeem[0] === 0x00 && redeem[1] === 0x14) {
      const found = sigForHash(redeem.subarray(2, 22));
      if (!found) throw new Error(at + ' is missing its signature (has 0 of 1)');
      return { scriptSig: pushData(redeem), witness: [found.sig, found.pubkey] };
    }
    // P2SH-P2WSH: the redeem script is itself a P2WSH script (00 20 <32>).
    if (redeem.length === 34 && redeem[0] === 0x00 && redeem[1] === 0x20) {
      const witEntry = inputMap.find((e) => e.type === 0x05);
      if (!witEntry) throw new Error(at + ' is a P2SH-P2WSH input with no witness_script, so it cannot be finalized');
      const wscript = witEntry.value;
      const hash = crypto.createHash('sha256').update(wscript).digest();
      if (!hash.equals(redeem.subarray(2, 34))) {
        throw new Error(at + ' has a witness_script that does not match the redeem_script');
      }
      const wms = parseMultisigScript(wscript);
      if (wms) {
        const sigs = [];
        for (const pk of wms.pubkeys) {
          const sig = sigFor(pk);
          if (sig) sigs.push(sig);
          if (sigs.length === wms.m) break;
        }
        if (sigs.length < wms.m) throw new Error(at + ' is missing ' + (wms.m - sigs.length) + ' of ' + wms.m + ' signatures (has ' + sigs.length + ' of ' + wms.m + ')');
        return { scriptSig: pushData(redeem), witness: [Buffer.alloc(0), ...sigs, wscript] };
      }
      if (wscript.length === 35 && wscript[0] === 0x21 && wscript[34] === 0xac) {
        const pk = wscript.subarray(1, 34);
        const sig = sigFor(pk);
        if (!sig) throw new Error(at + ' is missing its signature (has 0 of 1)');
        return { scriptSig: pushData(redeem), witness: [sig, wscript] };
      }
      throw new Error(at + ' has an unsupported witness_script type, so it cannot be finalized');
    }
    const ms = parseMultisigScript(redeem);
    if (ms) {
      const sigs = [];
      for (const pk of ms.pubkeys) {
        const sig = sigFor(pk);
        if (sig) sigs.push(sig);
        if (sigs.length === ms.m) break;
      }
      if (sigs.length < ms.m) throw new Error(at + ' is missing ' + (ms.m - sigs.length) + ' of ' + ms.m + ' signatures (has ' + sigs.length + ' of ' + ms.m + ')');
      const parts = [Buffer.from([0x00])];
      for (const s of sigs) parts.push(pushData(s));
      parts.push(pushData(redeem));
      return { scriptSig: Buffer.concat(parts), witness: [] };
    }
    throw new Error(at + ' has an unsupported redeem_script type, so it cannot be finalized');
  }
  // P2WSH: 00 20 <32-byte hash>. The witness script decides the rest.
  if (scriptPubKey.length === 34 && scriptPubKey[0] === 0x00 && scriptPubKey[1] === 0x20) {
    const witEntry = inputMap.find((e) => e.type === 0x05);
    if (!witEntry) throw new Error(at + ' is a P2WSH input with no witness_script, so it cannot be finalized');
    const wscript = witEntry.value;
    const hash = crypto.createHash('sha256').update(wscript).digest();
    if (!hash.equals(scriptPubKey.subarray(2, 34))) {
      throw new Error(at + ' has a witness_script that does not match the spent output');
    }
    const ms = parseMultisigScript(wscript);
    if (ms) {
      const sigs = [];
      for (const pk of ms.pubkeys) {
        const sig = sigFor(pk);
        if (sig) sigs.push(sig);
        if (sigs.length === ms.m) break;
      }
      if (sigs.length < ms.m) throw new Error(at + ' is missing ' + (ms.m - sigs.length) + ' of ' + ms.m + ' signatures (has ' + sigs.length + ' of ' + ms.m + ')');
      // The witness script itself is the last item (BIP 141); the empty
      // first item is CHECKMULTISIG's extra pop.
      return { scriptSig: Buffer.alloc(0), witness: [Buffer.alloc(0), ...sigs, wscript] };
    }
    // Single-key P2WSH: <pubkey> OP_CHECKSIG — the signature, then the
    // witness script.
    if (wscript.length === 35 && wscript[0] === 0x21 && wscript[34] === 0xac) {
      const pk = wscript.subarray(1, 34);
      const sig = sigFor(pk);
      if (!sig) throw new Error(at + ' is missing its signature (has 0 of 1)');
      return { scriptSig: Buffer.alloc(0), witness: [sig, wscript] };
    }
    throw new Error(at + ' has an unsupported witness_script type, so it cannot be finalized');
  }
  // P2TR: 51 20 <32-byte x-only pubkey>. Key-path signature is PSBT_IN_TAP_KEY_SIG (0x13).
  if (scriptPubKey.length === 34 && scriptPubKey[0] === 0x51 && scriptPubKey[1] === 0x20) {
    const tapSig = inputMap.find((e) => e.type === 0x13 && e.keydata.length === 0);
    if (!tapSig) throw new Error(at + ' is missing its taproot signature (has 0 of 1)');
    if (!isValidTaprootSig(tapSig.value)) {
      throw new Error(at + ' has a malformed taproot key-path signature (must be 64 or 65 bytes with a valid sighash)');
    }
    return { scriptSig: Buffer.alloc(0), witness: [tapSig.value] };
  }
  throw new Error(at + ' has an unsupported script type, so it cannot be finalized');
}

// The raw hex of a fully signed PSBT; throws a clear error otherwise.
function extractTxFromPsbt(data) {
  let buf;
  if (Buffer.isBuffer(data)) {
    buf = data;
  } else if (typeof data === 'string') {
    const s = data.trim();
    if (!s) throw new Error('empty PSBT');
    const b64 = s.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0) {
      const dec = Buffer.from(b64, 'base64');
      if (dec.length >= 5 && dec.subarray(0, 5).equals(PSBT_MAGIC)) buf = dec;
    }
    if (!buf) buf = Buffer.from(s, 'latin1'); // raw binary PSBT sent as text
  } else {
    throw new Error('PSBT must be a Buffer or a string');
  }
  if (buf.length > MAX_PSBT_BYTES) throw new Error('PSBT too large');
  if (buf.length < 5 || !buf.subarray(0, 5).equals(PSBT_MAGIC)) {
    throw new Error('not a PSBT file — import a fully-signed PSBT (.psbt) or a plain hex file');
  }
  let off = 5;
  const g = readPsbtMap(buf, off); off = g.next;
  // Explicit PSBTv2 detection (BIP 370): key type 0xfb (PSBT_GLOBAL_VERSION).
  const verEntry = g.map.find((e) => e.type === 0xfb && e.keydata.length === 0);
  if (verEntry) {
    if (verEntry.value.length !== 4) throw new Error('PSBT version field is malformed');
    if (verEntry.value.readUInt32LE(0) >= 2) {
      throw new Error('PSBTv2 is not supported yet — export as PSBTv0 or a signed raw transaction hex');
    }
  }
  const unsignedEntry = g.map.find((e) => e.type === 0x00);
  if (!unsignedEntry) throw new Error('PSBT has no unsigned transaction');
  let unsigned;
  try { unsigned = parseTx(unsignedEntry.value.toString('hex')); }
  catch (e) { throw new Error('PSBT unsigned transaction does not parse: ' + e.message); }
  if (unsigned.segwit) throw new Error('PSBT unsigned transaction must not include witness data');
  if (unsigned.inputs.some((inp) => inp.scriptSigBytes !== 0)) {
    throw new Error('PSBT unsigned transaction must have empty scriptSigs');
  }
  const inputMaps = [];
  for (let i = 0; i < unsigned.inputs.length; i++) {
    const m = readPsbtMap(buf, off); off = m.next;
    inputMaps.push(m.map);
  }
  for (let i = 0; i < unsigned.outputs.length; i++) {
    const m = readPsbtMap(buf, off); off = m.next;
  }
  if (off !== buf.length) throw new Error('PSBT has trailing bytes after the output maps');
  const missing = [];
  const finals = [];
  for (let i = 0; i < unsigned.inputs.length; i++) {
    let spk = null;
    try { spk = inputScriptPubKey(inputMaps[i], unsigned.inputs[i].prevVout, unsigned.inputs[i].prevTxid); }
    catch (e) { missing.push('input ' + i + ' has an unreadable spent output (' + e.message + ')'); finals.push(null); continue; }
    try { finals.push(finalizePsbtInput(inputMaps[i], spk, i)); }
    catch (e) { missing.push(e.message); finals.push(null); }
  }
  if (missing.length) {
    throw new Error('PSBT is not fully signed: ' + missing.join('; '));
  }
  // Serialize the final transaction (segwit when any input carries a
  // witness) and validate it exactly like a pasted hex.
  const segwit = finals.some((f) => f.witness.length > 0);
  const parts = [u32le(unsigned.version)];
  if (segwit) parts.push(Buffer.from([0x00, 0x01]));
  parts.push(serVarint(unsigned.inputs.length));
  for (let i = 0; i < unsigned.inputs.length; i++) {
    const inp = unsigned.inputs[i];
    parts.push(Buffer.from(inp.prevTxid, 'hex').reverse());
    parts.push(u32le(inp.prevVout));
    const sig = finals[i].scriptSig;
    parts.push(serVarint(sig.length), sig);
    parts.push(u32le(inp.sequence));
  }
  parts.push(serVarint(unsigned.outputs.length));
  for (const out of unsigned.outputs) {
    parts.push(u64le(out.value));
    const script = Buffer.from(out.script, 'hex');
    parts.push(serVarint(script.length), script);
  }
  if (segwit) {
    for (let i = 0; i < unsigned.inputs.length; i++) {
      const wit = finals[i].witness;
      parts.push(serVarint(wit.length));
      for (const item of wit) parts.push(serVarint(item.length), item);
    }
  }
  parts.push(u32le(unsigned.locktime));
  const hex = Buffer.concat(parts).toString('hex');
  const parsed = parseTx(hex);
  return { hex, txid: parsed.txid };
}

// Inputs and outputs for the card's details, derived from the stored hex
// at read time (never stored, no network). Input values are null: they
// would need a parent lookup.

// Base58 (Bitcoin alphabet) and Base58Check: the legacy address
// encoding. A leading zero byte in the payload is a leading '1'.
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Encode(buf) {
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  let s = '';
  while (n > 0n) {
    const r = n % 58n;
    n = n / 58n;
    s = BASE58_ALPHABET[Number(r)] + s;
  }
  return '1'.repeat(zeros) + s;
}
function base58checkEncode(version, payload) {
  const body = Buffer.concat([Buffer.from([version]), payload]);
  const chk = crypto.createHash('sha256').update(crypto.createHash('sha256').update(body).digest()).digest().subarray(0, 4);
  return base58Encode(Buffer.concat([body, chk]));
}

// Bech32 (version 0) and bech32m (version 1, taproot) segwit addresses,
// mainnet only.
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values) {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) chk ^= GEN[i];
    }
  }
  return chk;
}
function bech32HrpExpand(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}
function bech32ConvertBits(data, from, to, pad) {
  let acc = 0, bits = 0;
  const out = [];
  const maxv = (1 << to) - 1;
  for (const b of data) {
    acc = (acc << from) | b;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv) !== 0) {
    return null;
  }
  return out;
}
function bech32Encode(hrp, witver, program) {
  const spec = witver === 0 ? 1 : 0x2bc830a3;
  const data = bech32ConvertBits(program, 8, 5, true);
  if (data === null) return null;
  const values = bech32HrpExpand(hrp).concat([witver]).concat(data);
  const polymod = bech32Polymod(values.concat([0, 0, 0, 0, 0, 0])) ^ spec;
  const checksum = [];
  for (let i = 0; i < 6; i++) checksum.push((polymod >> (5 * (5 - i))) & 31);
  return hrp + '1' + [witver].concat(data).concat(checksum).map((v) => BECH32_CHARSET[v]).join('');
}

// An output's destination: { type, address }, address null for OP_RETURN
// and unknown scripts. No hashing needed.
function scriptPubKeyInfo(scriptHex) {
  const script = Buffer.from(scriptHex || '', 'hex');
  // P2PKH: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG
  if (script.length === 25 && script[0] === 0x76 && script[1] === 0xa9 && script[2] === 0x14 && script[23] === 0x88 && script[24] === 0xac) {
    return { type: 'P2PKH', address: base58checkEncode(0x00, script.subarray(3, 23)) };
  }
  // P2SH: OP_HASH160 <20> OP_EQUAL
  if (script.length === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87) {
    return { type: 'P2SH', address: base58checkEncode(0x05, script.subarray(2, 22)) };
  }
  // P2WPKH: OP_0 <20>
  if (script.length === 22 && script[0] === 0x00 && script[1] === 0x14) {
    return { type: 'P2WPKH', address: bech32Encode('bc', 0, script.subarray(2, 22)) };
  }
  // P2WSH: OP_0 <32>
  if (script.length === 34 && script[0] === 0x00 && script[1] === 0x20) {
    return { type: 'P2WSH', address: bech32Encode('bc', 0, script.subarray(2, 34)) };
  }
  // P2TR: OP_1 <32>
  if (script.length === 34 && script[0] === 0x51 && script[1] === 0x20) {
    return { type: 'P2TR', address: bech32Encode('bc', 1, script.subarray(2, 34)) };
  }
  // OP_RETURN: a data carrier, no destination.
  if (script.length >= 1 && script[0] === 0x6a) {
    return { type: 'OP_RETURN', address: null };
  }
  return { type: 'nonstandard', address: null };
}

const ioDetailCache = new WeakMap();

// Inputs and outputs of a parsed tx: outputs with value (satoshis as a
// string), address and type; inputs with their outpoint and valueSats
// null. Null if unusable. Cached per parsed object (auto-evicted with
// parseCache entries).
function txIoDetail(parsed) {
  if (!parsed || !Array.isArray(parsed.inputs) || !Array.isArray(parsed.outputs)) return null;
  const cached = ioDetailCache.get(parsed);
  if (cached) return cached;
  const detail = Object.freeze({
    inputs: Object.freeze(parsed.inputs.map((inp) => Object.freeze({ prevTxid: inp.prevTxid, prevVout: inp.prevVout, valueSats: null }))),
    outputs: Object.freeze(parsed.outputs.map((out) => {
      const info = scriptPubKeyInfo(out.script);
      return Object.freeze({ valueSats: out.value, address: info.address, type: info.type });
    })),
  });
  ioDetailCache.set(parsed, detail);
  return detail;
}

// Decided, so left out of the shared-input warning: out (broadcast) or
// never sendable (stale). Failed, conflict and Slipstream-pending
// transactions can still go out, so they still count.
const ARCHIVED_RELEASE_STATUSES = new Set(['stale', 'broadcast']);
function isArchivedTx(tx) {
  return !!(tx && (tx.broadcasted || (tx.release && ARCHIVED_RELEASE_STATUSES.has(tx.release.status))));
}

// Inputs spent by two or more stored transactions: only one can ever
// confirm. No network; archived transactions are left out (their fate is
// decided).
function findSharedInputs(txs) {
  const byInput = new Map();
  for (const tx of txs || []) {
    if (isArchivedTx(tx)) continue;
    let parsed;
    try { parsed = parseTx(tx.hex); } catch { continue; }
    for (const inp of parsed.inputs) {
      const key = inp.prevTxid + ':' + inp.prevVout;
      if (!byInput.has(key)) byInput.set(key, []);
      if (!byInput.get(key).includes(tx.id)) byInput.get(key).push(tx.id);
    }
  }
  const out = [];
  for (const [input, txIds] of byInput) {
    if (txIds.length > 1) out.push({ input, txIds });
  }
  return out;
}

// Why a parsed transaction cannot be a signed one, or null: an input with
// neither a scriptSig nor witness data carries no signature (an unsigned
// export, not the finished transaction), and no node would accept it.
function unsignedError(parsed) {
  const idx = parsed.inputs.findIndex((i) => !i.scriptSigBytes && !i.witnessBytes);
  if (idx === -1) return null;
  return 'this transaction is not signed (input ' + (idx + 1) + ' of ' + parsed.inputs.length
    + ' has no signature) — sign it in your wallet and paste the signed transaction';
}

// Parse a push-only scriptSig into its pushed byte buffers, or null if
// malformed or containing non-push opcodes.
function parseScriptPushes(buf) {
  if (!Buffer.isBuffer(buf)) return null;
  const pushes = [];
  let off = 0;
  while (off < buf.length) {
    const op = buf[off++];
    if (op === 0x00) {
      pushes.push(Buffer.alloc(0));
    } else if (op >= 0x01 && op <= 0x4b) {
      if (off + op > buf.length) return null;
      pushes.push(Buffer.from(buf.subarray(off, off + op)));
      off += op;
    } else if (op === 0x4c) {
      if (off + 1 > buf.length) return null;
      const len = buf[off++];
      if (off + len > buf.length) return null;
      pushes.push(Buffer.from(buf.subarray(off, off + len)));
      off += len;
    } else if (op === 0x4d) {
      if (off + 2 > buf.length) return null;
      const len = buf.readUInt16LE(off); off += 2;
      if (off + len > buf.length) return null;
      pushes.push(Buffer.from(buf.subarray(off, off + len)));
      off += len;
    } else if (op === 0x4e) {
      if (off + 4 > buf.length) return null;
      const len = buf.readUInt32LE(off); off += 4;
      if (off + len > buf.length) return null;
      pushes.push(Buffer.from(buf.subarray(off, off + len)));
      off += len;
    } else if (op === 0x4f) {
      pushes.push(Buffer.from([0x81]));
    } else if (op >= 0x51 && op <= 0x60) {
      pushes.push(Buffer.from([op - 0x50]));
    } else {
      return null;
    }
  }
  return pushes;
}

// Cross-check one input's scriptSig and witness against its parent output's
// scriptPubKey. Pure function; returns an array of human-readable problem
// strings (empty when matching or when parentScriptPubKeyHex is absent).
function checkInputAgainstPrevout(inputScripts, parentScriptPubKeyHex, inputIndex) {
  if (!inputScripts || typeof parentScriptPubKeyHex !== 'string' || !parentScriptPubKeyHex) return [];
  if (!/^[0-9a-fA-F]+$/.test(parentScriptPubKeyHex) || parentScriptPubKeyHex.length % 2 !== 0) return [];
  const spk = Buffer.from(parentScriptPubKeyHex, 'hex');
  const sigBuf = Buffer.isBuffer(inputScripts.scriptSig)
    ? inputScripts.scriptSig
    : Buffer.from(inputScripts.scriptSigHex || '', 'hex');
  const wit = (inputScripts.witness || []).map((w) => (Buffer.isBuffer(w) ? w : Buffer.from(w || '', 'hex')));
  const problems = [];
  const label = 'input ' + ((typeof inputIndex === 'number' ? inputIndex : 0) + 1);

  // P2PKH: 76 a9 14 <20> 88 ac
  if (spk.length === 25 && spk[0] === 0x76 && spk[1] === 0xa9 && spk[2] === 0x14 && spk[23] === 0x88 && spk[24] === 0xac) {
    if (sigBuf.length === 0) problems.push(label + ' spends a P2PKH output but has an empty scriptSig');
    if (wit.length > 0) problems.push(label + ' spends a P2PKH output but includes witness data');
    if (sigBuf.length > 0) {
      const pushes = parseScriptPushes(sigBuf);
      if (!pushes) {
        problems.push(label + ' spends a P2PKH output with a non-push or malformed scriptSig');
      } else if (pushes.length === 2) {
        if (!hash160(pushes[1]).equals(spk.subarray(3, 23))) {
          problems.push(label + ' spends a P2PKH output but the scriptSig pubkey hash does not match the parent scriptPubKey');
        }
      } else {
        problems.push(label + ' spends a P2PKH output but scriptSig has ' + pushes.length + ' push(es) instead of 2 (signature + pubkey)');
      }
    }
    return problems;
  }

  // P2WPKH: 00 14 <20>
  if (spk.length === 22 && spk[0] === 0x00 && spk[1] === 0x14) {
    if (sigBuf.length > 0) problems.push(label + ' spends a P2WPKH output but has a non-empty scriptSig');
    if (wit.length !== 2) {
      problems.push(label + ' spends a P2WPKH output but witness has ' + wit.length + ' item(s) instead of 2 (signature + pubkey)');
    } else {
      const pk = wit[1];
      if (pk.length !== 33 || (pk[0] !== 0x02 && pk[0] !== 0x03)) {
        problems.push(label + ' spends a P2WPKH output but the witness pubkey is not a 33-byte compressed key');
      } else if (!hash160(pk).equals(spk.subarray(2, 22))) {
        problems.push(label + ' spends a P2WPKH output but the witness pubkey hash does not match the parent scriptPubKey');
      }
    }
    return problems;
  }

  // P2SH: a9 14 <20> 87
  if (spk.length === 23 && spk[0] === 0xa9 && spk[1] === 0x14 && spk[22] === 0x87) {
    if (sigBuf.length === 0) {
      problems.push(label + ' spends a P2SH output but has an empty scriptSig');
      return problems;
    }
    const pushes = parseScriptPushes(sigBuf);
    if (!pushes || pushes.length === 0) {
      problems.push(label + ' spends a P2SH output with a non-push or malformed scriptSig');
      return problems;
    }
    const redeem = pushes[pushes.length - 1];
    if (!hash160(redeem).equals(spk.subarray(2, 22))) {
      problems.push(label + ' spends a P2SH output but the redeemScript hash does not match the parent scriptPubKey');
      return problems;
    }
    // P2SH-P2WPKH
    if (redeem.length === 22 && redeem[0] === 0x00 && redeem[1] === 0x14) {
      if (pushes.length !== 1) problems.push(label + ' spends a P2SH-P2WPKH output but scriptSig has extra pushes beyond the redeemScript');
      if (wit.length !== 2) {
        problems.push(label + ' spends a P2SH-P2WPKH output but witness has ' + wit.length + ' item(s) instead of 2');
      } else {
        const pk = wit[1];
        if (pk.length !== 33 || (pk[0] !== 0x02 && pk[0] !== 0x03)) {
          problems.push(label + ' spends a P2SH-P2WPKH output but the witness pubkey is not a 33-byte compressed key');
        } else if (!hash160(pk).equals(redeem.subarray(2, 22))) {
          problems.push(label + ' spends a P2SH-P2WPKH output but the witness pubkey hash does not match the redeemScript');
        }
      }
      return problems;
    }
    // P2SH-P2WSH
    if (redeem.length === 34 && redeem[0] === 0x00 && redeem[1] === 0x20) {
      if (pushes.length !== 1) problems.push(label + ' spends a P2SH-P2WSH output but scriptSig has extra pushes beyond the redeemScript');
      if (wit.length < 2) {
        problems.push(label + ' spends a P2SH-P2WSH output but witness has fewer than 2 items');
      } else {
        const wscript = wit[wit.length - 1];
        const whash = crypto.createHash('sha256').update(wscript).digest();
        if (!whash.equals(redeem.subarray(2, 34))) {
          problems.push(label + ' spends a P2SH-P2WSH output but the witnessScript hash does not match the redeemScript');
        } else {
          const wms = parseMultisigScript(wscript);
          if (wms && wit.length < wms.m + 2) {
            problems.push(label + ' spends a P2SH-P2WSH ' + wms.m + '-of-' + wms.pubkeys.length + ' multisig output but witness has ' + wit.length + ' item(s) (expected at least ' + (wms.m + 2) + ')');
          }
        }
      }
      return problems;
    }
    // P2SH multisig
    const ms = parseMultisigScript(redeem);
    if (ms) {
      if (wit.length > 0) problems.push(label + ' spends a P2SH multisig output but includes witness data');
      if (pushes.length < ms.m + 2) {
        problems.push(label + ' spends a P2SH ' + ms.m + '-of-' + ms.pubkeys.length + ' multisig output but scriptSig has fewer than ' + ms.m + ' signature(s)');
      }
    }
    return problems;
  }

  // P2WSH: 00 20 <32>
  if (spk.length === 34 && spk[0] === 0x00 && spk[1] === 0x20) {
    if (sigBuf.length > 0) problems.push(label + ' spends a P2WSH output but has a non-empty scriptSig');
    if (wit.length === 0) {
      problems.push(label + ' spends a P2WSH output but has an empty witness');
    } else {
      const wscript = wit[wit.length - 1];
      const whash = crypto.createHash('sha256').update(wscript).digest();
      if (!whash.equals(spk.subarray(2, 34))) {
        problems.push(label + ' spends a P2WSH output but the witnessScript hash does not match the parent scriptPubKey');
      } else {
        const ms = parseMultisigScript(wscript);
        if (ms && wit.length < ms.m + 2) {
          problems.push(label + ' spends a P2WSH ' + ms.m + '-of-' + ms.pubkeys.length + ' multisig output but witness has ' + wit.length + ' item(s) (expected at least ' + (ms.m + 2) + ')');
        }
      }
    }
    return problems;
  }

  // P2TR: 51 20 <32>
  if (spk.length === 34 && spk[0] === 0x51 && spk[1] === 0x20) {
    if (sigBuf.length > 0) problems.push(label + ' spends a P2TR output but has a non-empty scriptSig');
    if (wit.length === 0) {
      problems.push(label + ' spends a P2TR output but has an empty witness');
    } else if (wit.length === 1 && !isValidTaprootSig(wit[0])) {
      if (wit[0].length === 65) {
        problems.push(label + ' spends a P2TR output (key-path) but the 65-byte witness signature has an invalid sighash byte (0x' + wit[0][64].toString(16).padStart(2, '0') + ')');
      } else {
        problems.push(label + ' spends a P2TR output (key-path) but the witness signature is ' + wit[0].length + ' bytes instead of 64 or 65');
      }
    }
    return problems;
  }

  return problems;
}

const DUST_THRESHOLDS = {
  P2PKH: 546n,
  P2SH: 540n,
  P2WPKH: 294n,
  P2WSH: 330n,
  P2TR: 330n,
};
const CORE_MAX_TX_FEE_SATS = 10000000; // 0.1 BTC default maxtxfee

// Offline signature-shape, standardness and fee-cap warnings. Never throws
// or hard-rejects; returns an array of human-readable warning strings.
function txValidationWarnings(parsed, inputScripts, feeInfo) {
  if (!parsed) return [];
  const warnings = [];
  const scripts = Array.isArray(inputScripts)
    ? inputScripts
    : (parsed.inputs || []).map((inp) => ({
      scriptSig: Buffer.from(inp.scriptSigHex || '', 'hex'),
      witness: (inp.witness || []).map((w) => Buffer.from(w, 'hex')),
    }));

  // Per-input signature shape & unusual sighash checks.
  for (let i = 0; i < scripts.length; i++) {
    const label = 'input ' + (i + 1);
    const s = scripts[i] || {};
    const sigBuf = Buffer.isBuffer(s.scriptSig) ? s.scriptSig : Buffer.from(s.scriptSigHex || '', 'hex');
    const wit = (s.witness || []).map((w) => (Buffer.isBuffer(w) ? w : Buffer.from(w || '', 'hex')));

    if (wit.length > 0 && wit.every((b) => b.length === 0)) {
      warnings.push(label + ' has a witness stack with only empty items — it may not carry a valid signature');
      continue;
    }

    let hasPlausibleSig = false;
    let sawNone = false;
    let sawSingle = false;
    const recordSighash = (sh) => {
      if (sh === 0x02 || sh === 0x82) sawNone = true;
      else if (sh === 0x03 || sh === 0x83) sawSingle = true;
    };

    // Legacy scriptSig can carry DER ECDSA signatures only (never Schnorr,
    // so a 65-byte uncompressed pubkey in scriptSig never fools the check).
    if (sigBuf.length > 0) {
      const pushes = parseScriptPushes(sigBuf);
      if (pushes) {
        for (const item of pushes) {
          const der = parseDerEcdsaSig(item);
          if (der) {
            hasPlausibleSig = true;
            recordSighash(der.sighash);
          }
        }
      }
    }
    // Witness items can carry DER ECDSA signatures or BIP 341 Schnorr signatures.
    for (const item of wit) {
      const der = parseDerEcdsaSig(item);
      if (der) {
        hasPlausibleSig = true;
        recordSighash(der.sighash);
      } else if (isValidTaprootSig(item)) {
        hasPlausibleSig = true;
        if (item.length === 65) recordSighash(item[64]);
      }
    }
    if (!hasPlausibleSig) {
      warnings.push(label + ' does not appear to carry a valid ECDSA or Schnorr signature');
    }
    if (sawNone) {
      warnings.push(label + ' uses SIGHASH_NONE — outputs are not committed by the signature');
    }
    if (sawSingle) {
      warnings.push(label + ' uses SIGHASH_SINGLE — only the matching output is committed by the signature');
    }
  }

  // Output dust and nonstandard script checks.
  for (let i = 0; i < (parsed.outputs || []).length; i++) {
    const out = parsed.outputs[i];
    const info = scriptPubKeyInfo(out.script);
    if (info.type === 'OP_RETURN') continue;
    if (info.type === 'nonstandard') {
      warnings.push('output ' + (i + 1) + ' uses a nonstandard script — most nodes will not relay it');
      continue;
    }
    const threshold = DUST_THRESHOLDS[info.type];
    if (threshold !== undefined && BigInt(out.value) < threshold) {
      warnings.push('output ' + (i + 1) + ' (' + info.type + ') is ' + out.value + ' sats, below the standard dust limit of ' + threshold.toString() + ' sats — nodes may reject it as dust');
    }
  }

  // Standard weight and version checks.
  if (parsed.vsize > 100000) {
    warnings.push('transaction virtual size (' + parsed.vsize + ' vB) exceeds the 100,000 vB (400,000 WU) standardness limit');
  }
  if (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3) {
    warnings.push('transaction version ' + parsed.version + ' is nonstandard (standard versions are 1, 2, or 3)');
  }
  if (parsed.version === 3 && parsed.vsize > 10000) {
    warnings.push('version 3 (TRUC) transaction virtual size (' + parsed.vsize + ' vB) exceeds the 10,000 vB TRUC limit');
  }

  // Bitcoin Core default maxtxfee (0.1 BTC).
  if (feeInfo && typeof feeInfo.feeSats === 'number' && feeInfo.feeSats > CORE_MAX_TX_FEE_SATS) {
    warnings.push('transaction fee (' + (feeInfo.feeSats / 1e8).toFixed(8) + ' BTC) exceeds Bitcoin Core\'s default maxtxfee (0.1 BTC) and is unusually high');
  }

  return warnings;
}

module.exports = {
  unsignedError,
  timelockedUntil,
  relativeTimelockedUntil,
  parseTx,
  inspectInputScripts,
  extractTxFromPsbt,
  scriptPubKeyInfo,
  txIoDetail,
  isArchivedTx,
  findSharedInputs,
  checkInputAgainstPrevout,
  txValidationWarnings,
};
