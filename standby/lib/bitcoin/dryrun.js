'use strict';

// Dry runs: answers "would a broadcast be attempted?" and records the
// answer. NEVER broadcasts. The full hex never reaches the log. Also the
// transaction's fee, from its inputs' parent outputs.

const rpc = require('../rpc');
const { appendBroadcastLog } = require('../store');
const { timelockedUntil, relativeTimelockedUntil, parseTx, checkInputAgainstPrevout, txValidationWarnings } = require('./tx');
const { mempoolHostLabel, mempoolReq, mempoolTxStatus, getTipHeight, testMempoolAccept } = require('./nodes');
const { checkInputsUnspent } = require('./outspends');

// Classify a Bitcoin Core testmempoolaccept reject-reason as a temporary/policy
// rejection vs. a hard consensus/script failure.
const POLICY_REJECT_RE = /^(non-final|non-BIP68-final|min relay fee not met|mempool min fee not met|dust|max-fee-exceeded|txn-mempool-conflict|missing-inputs|bad-txns-inputs-missingorspent|txn-already-in-mempool|txn-already-known|too-long-mempool-chain)/i;
const CONSENSUS_REJECT_RE = /^(mandatory-script-verify-flag-failed|non-mandatory-script-verify-flag|bad-txns-|bad-txns|scriptsig-size|witness-|script-verify|tx-size|oversize)/i;

function classifyMempoolRejection(reason) {
  const r = String(reason || '').trim();
  if (POLICY_REJECT_RE.test(r)) return 'policy';
  if (CONSENSUS_REJECT_RE.test(r)) return 'consensus';
  return 'policy';
}

function hasRelativeHeightLock(parsed) {
  return (parsed.version | 0) >= 2 && (parsed.inputs || []).some((i) => {
    const seq = i.sequence >>> 0;
    return (seq & 0x80000000) === 0 && (seq & 0x00400000) === 0 && (seq & 0x0000ffff) > 0;
  });
}

async function dryRun(dataDir, { tx, endpoints, ttlMs }) {
  const parsed = parseTx(tx.hex);
  const now = new Date();
  // Input check, parent fee/script lookup, and RPC testmempoolaccept are
  // independent: start all three together (attach catches so a failed input
  // check never leaves unhandled rejections).
  const feePromise = inspectTxFee(parsed, endpoints).catch(() => null);
  const mempoolPromise = testMempoolAccept(tx.hex, endpoints, {
    preferredBase: endpoints && endpoints[0] ? endpoints[0].base : null,
  }).catch(() => null);
  const check = await checkInputsUnspent(parsed, endpoints, ttlMs);
  const fellBack = check.checkedVia !== 'primary';
  const viaNote = 'Checked via the ' + check.checkedVia + ' node (' + mempoolHostLabel(check.checkedBase) + ')'
    + (fellBack ? ' — the primary node could not be reached.' : '.');
  // Verdicts, fail-open:
  // - ready: every input proven unspent
  // - unknown: nothing proven spent, some inputs unverifiable; the
  //   broadcast is still attempted
  // - conflict: an input spent by an unconfirmed transaction; a warning,
  //   still attempted
  // - timelocked: absolute nLockTime or BIP 68 relative nSequence lock not
  //   yet passed; attempted, rejected and retried until it passes
  // - broadcast: the node already has our txid; nothing to send
  // - blocked: an input spent by a confirmed transaction; stale
  // - rejected / policy-rejected: inputs unspent, but Bitcoin Core's
  //   testmempoolaccept rejected the transaction (consensus/script vs policy);
  //   never recorded as stale
  // Precedence: blocked, broadcast, timelocked, conflict, unknown. The tip
  // is fetched only when an absolute height locktime or BIP 68 height-based
  // relative lock is present; if that fetch fails across all endpoints the
  // height-lock check is skipped and the broadcast decides.
  const needsAbsHeightTip = !!(parsed.locktime && parsed.locktime < 500000000
    && (parsed.inputs || []).some((i) => (i.sequence >>> 0) !== 0xffffffff));
  const needsRelHeightTip = hasRelativeHeightLock(parsed);
  let tipHeight = null;
  if (needsAbsHeightTip || needsRelHeightTip) {
    const eps = Array.isArray(endpoints) ? endpoints : [];
    const checkedEp = eps.find((e) => e && e.base === check.checkedBase)
      || (check.checkedBase ? { label: check.checkedVia || 'primary', base: check.checkedBase } : null);
    const tipEndpoints = checkedEp
      ? [checkedEp, ...eps.filter((e) => e && e.base !== checkedEp.base)]
      : eps;
    try { tipHeight = await getTipHeight(tipEndpoints); } catch { tipHeight = null; }
  }
  // The fee, parent statuses/script checks, and RPC testmempoolaccept settle
  // here (mempoolPromise already tries every configured RPC endpoint).
  const [feeInspect, ma] = await Promise.all([feePromise, mempoolPromise]);
  let timelock = timelockedUntil(parsed, tipHeight, now);
  if (!timelock.timelocked && feeInspect && Array.isArray(feeInspect.inputs)) {
    const parentStatuses = feeInspect.inputs.map((inp) => (inp && inp.parentStatus) || null);
    const relLock = relativeTimelockedUntil(parsed, parentStatuses, tipHeight, now);
    if (relLock.timelocked) timelock = relLock;
  }
  const baseVerdict = check.spent.length ? 'blocked'
    : check.own.length ? 'broadcast'
    : timelock.timelocked ? 'timelocked'
    : check.conflict.length ? 'conflict'
    : check.unknown.length ? 'unknown' : 'ready';
  const mempoolAccept = ma
    ? { allowed: ma.allowed, rejectReason: ma.rejectReason, ...(ma.allowed ? {} : { kind: classifyMempoolRejection(ma.rejectReason) }) }
    : null;
  let verdict = baseVerdict;
  if (baseVerdict === 'ready' && mempoolAccept && !mempoolAccept.allowed) {
    verdict = mempoolAccept.kind === 'consensus' ? 'rejected' : 'policy-rejected';
  }
  const wouldBroadcast = check.spent.length === 0 && check.own.length === 0 && verdict !== 'rejected';
  // The route only changes the note's wording ("would submit to
  // Slipstream"); the freshness gate is the same.
  const viaSlipstream = tx.broadcastVia === 'slipstream';
  const attempt = viaSlipstream ? 'a submission to Slipstream (MARA)' : 'a broadcast';
  const rejecter = viaSlipstream ? 'Slipstream' : 'the node';
  const timelockNote = () => {
    if (timelock.relative) {
      const desc = typeof timelock.until === 'number'
        ? 'until block ' + timelock.until
        : (timelock.until instanceof Date ? 'until ' + timelock.until.toISOString() : '(' + timelock.reason + ')');
      return 'This transaction has a BIP 68 relative timelock ' + desc + ' — ' + rejecter + ' would reject it as non-BIP68-final until then, so ' + attempt + ' would be attempted and rejected; it will be retried on the next hourly check. ' + viaNote;
    }
    return 'This transaction is timelocked until ' + (typeof timelock.until === 'number' ? 'block ' + timelock.until : timelock.until.toISOString()) + ' — ' + rejecter + ' would reject it as non-final until then, so ' + attempt + ' would be attempted and rejected; it will be retried on the next hourly check. ' + viaNote;
  };
  let note = verdict === 'ready'
    ? 'All ' + check.checked + ' input(s) unspent — ' + attempt + ' would be attempted. ' + viaNote
    : verdict === 'rejected'
      ? 'All ' + check.checked + ' input(s) unspent, but Bitcoin Core rejected this transaction (' + mempoolAccept.rejectReason + ') — consensus/script check failed, so ' + attempt + ' would fail. ' + viaNote
      : verdict === 'policy-rejected'
        ? 'All ' + check.checked + ' input(s) unspent, but Bitcoin Core currently rejects this transaction under mempool policy (' + mempoolAccept.rejectReason + ') — this may be temporary, and ' + attempt + ' would still be attempted when triggered. ' + viaNote
        : verdict === 'blocked'
          ? check.spent.length + ' input(s) spent by another transaction that is confirmed — this transaction is stale and will not be ' + (viaSlipstream ? 'submitted to Slipstream' : 'broadcast') + '. ' + viaNote
          : verdict === 'broadcast'
            ? 'This transaction is already out there — the node knows its txid, in the mempool or a block — so it is recorded as broadcast. Nothing was sent. ' + viaNote
            : verdict === 'timelocked'
              ? timelockNote()
              : verdict === 'conflict'
              ? check.conflict.some((c) => c.unverified)
                ? check.conflict.length + ' input(s) are spent by another transaction, and this node cannot say whether that spend is confirmed, so it is treated as unconfirmed — this transaction stays active with a warning and ' + attempt + ' will still be attempted. ' + viaNote
                : check.conflict.length + ' input(s) are spent by another transaction that is not confirmed yet — the spend may still be evicted, so this transaction stays active with a warning and ' + attempt + ' will still be attempted. ' + viaNote
              : check.unknown.length + ' input(s) could not be verified — ' + attempt + ' would be attempted, but the network is the arbiter. ' + viaNote;

  const fee = feeInspect ? feeInspect.fee : null;
  const feeError = feeInspect ? feeInspect.feeError : null;
  const missingVouts = feeInspect ? feeInspect.missingVouts : [];
  const scriptProblems = feeInspect ? feeInspect.scriptProblems : [];

  if (mempoolAccept && !mempoolAccept.allowed && baseVerdict !== 'ready' && verdict !== 'blocked' && verdict !== 'broadcast') {
    note += ' Bitcoin Core testmempoolaccept rejected: ' + mempoolAccept.rejectReason + '.';
  }
  if (missingVouts.length) {
    note += ' Invalid input: ' + missingVouts.map((m) => 'input ' + (m.inputIndex + 1) + ' references output ' + m.prevVout + ', but parent has only ' + m.voutCount + ' output(s)').join('; ') + '.';
  }
  if (feeError) {
    note += ' Invalid fee: ' + feeError + '.';
  }
  if (scriptProblems.length) {
    note += ' Script mismatch: ' + scriptProblems.join('; ') + '.';
  }

  const warnings = [];
  if (mempoolAccept && !mempoolAccept.allowed) {
    warnings.push('Bitcoin Core testmempoolaccept rejected this transaction: ' + mempoolAccept.rejectReason);
  }
  for (const mv of missingVouts) {
    warnings.push('input ' + (mv.inputIndex + 1) + ' references output ' + mv.prevVout + ', but parent transaction only has ' + mv.voutCount + ' output(s)');
  }
  if (feeError) warnings.push(feeError);
  for (const sp of scriptProblems) warnings.push(sp);
  for (const w of txValidationWarnings(parsed, null, fee)) warnings.push(w);

  appendBroadcastLog(dataDir, {
    ts: new Date().toISOString(),
    kind: 'dry-run',
    status: verdict === 'ready' ? 'would-broadcast' : verdict,
    method: check.checkedVia,
    txid: tx.txid,
    hexPreview: tx.hex.slice(0, 64),
    inputsChecked: check.checked,
    unspent: check.unspent.length,
    spent: check.spent.length,
    conflict: check.conflict.length,
    own: check.own.length,
    unknown: check.unknown.length,
    note,
  });
  return {
    ok: true,
    wouldBroadcast,
    verdict,
    broadcastVia: tx.broadcastVia === 'slipstream' ? 'slipstream' : 'public',
    timelockedUntil: (timelock.timelocked && timelock.until != null) ? (timelock.until instanceof Date ? timelock.until.toISOString() : timelock.until) : null,
    txid: tx.txid,
    fee,
    feeError,
    missingVouts,
    mempoolAccept,
    scriptProblems,
    warnings,
    checked: check.checked,
    checkedVia: check.checkedVia,
    checkedBase: check.checkedBase,
    unspent: check.unspent,
    spent: check.spent,
    conflict: check.conflict,
    own: check.own,
    unknown: check.unknown,
    note,
  };
}

// Transaction fee & parent script inspection: input values and parent
// scriptPubKeys live in the parent transactions (GET /api/tx/:txid, with
// RPC /api/prevouts fallback when txindex is off). Each unique prevTxid is
// fetched once with bounded concurrency.

// A vout value in satoshis as a BigInt, or null. The API returns satoshis,
// not BTC.
function satsValue(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) return null;
  return BigInt(value);
}

async function rpcPrevoutsBatch(txid, vouts, base, timeoutMs) {
  const out = new Map();
  try {
    const body = JSON.stringify(vouts.map((vout) => ({ txid, vout })));
    const res = await mempoolReq('/api/prevouts', 'POST', body, base, timeoutMs, 'application/json');
    if (res.status !== 200) return out;
    const arr = JSON.parse(res.body);
    if (!Array.isArray(arr) || arr.length !== vouts.length) return out;
    for (let i = 0; i < vouts.length; i++) {
      const entry = arr[i];
      if (!entry || !entry.prevout) continue;
      const val = satsValue(entry.prevout.value);
      if (val === null) continue;
      const spk = (typeof entry.prevout.scriptpubkey === 'string' && entry.prevout.scriptpubkey) ? entry.prevout.scriptpubkey : null;
      out.set(vouts[i], { value: val, scriptpubkey: spk });
    }
  } catch { /* fall through */ }
  return out;
}

// Fetch one unique parent tx (or its RPC prevouts when txindex is off) across
// configured endpoints. Distinguishes found tx, RPC prevouts, 404 on every
// endpoint ('not-found'), and unreachable endpoints ('unreachable').
async function fetchParent(prevTxid, voutsNeeded, endpoints, timeoutMs) {
  const eps = Array.isArray(endpoints) ? endpoints : [];
  let anyNotFound = false;
  let anyUnreachable = false;
  const rpcPrevouts = new Map();
  for (const ep of eps) {
    let st;
    try {
      st = await mempoolTxStatus(prevTxid, ep.base, timeoutMs);
    } catch {
      anyUnreachable = true;
      continue;
    }
    if (st === null) {
      anyNotFound = true;
      if (rpc.isRpcBase(ep.base)) {
        const missing = voutsNeeded.filter((v) => !rpcPrevouts.has(v));
        if (missing.length) {
          const found = await rpcPrevoutsBatch(prevTxid, missing, ep.base, timeoutMs);
          for (const [v, info] of found) rpcPrevouts.set(v, info);
          if (voutsNeeded.every((v) => rpcPrevouts.has(v))) {
            return { kind: 'prevouts', prevouts: rpcPrevouts };
          }
        }
      }
      continue;
    }
    return { kind: 'tx', tx: st };
  }
  if (rpcPrevouts.size > 0) {
    return { kind: 'prevouts', prevouts: rpcPrevouts, anyNotFound, anyUnreachable };
  }
  if (anyNotFound && !anyUnreachable) return { kind: 'not-found' };
  return { kind: 'unreachable' };
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, worker));
  return results;
}

// Inspect parent outputs, fee, missing vouts, unknown parents, and input
// scriptPubKey mismatches. Each unique prevTxid is fetched at most once
// with bounded concurrency (5). Never throws.
const FEE_LOOKUP_TIMEOUT_MS = 5000;
const PARENT_FETCH_CONCURRENCY = 5;

async function inspectTxFee(parsed, endpoints, timeoutMs = FEE_LOOKUP_TIMEOUT_MS) {
  const empty = { fee: null, feeError: null, missingVouts: [], notFoundParents: [], scriptProblems: [], inputs: [] };
  try {
    if (!parsed || !Array.isArray(parsed.inputs) || !parsed.inputs.length) return empty;
    // Group needed vouts by unique prevTxid.
    const voutsByTxid = new Map();
    for (const inp of parsed.inputs) {
      let set = voutsByTxid.get(inp.prevTxid);
      if (!set) { set = new Set(); voutsByTxid.set(inp.prevTxid, set); }
      set.add(inp.prevVout);
    }
    const entries = [...voutsByTxid.entries()];
    const fetched = await mapLimit(entries, PARENT_FETCH_CONCURRENCY, ([txid, vset]) =>
      fetchParent(txid, [...vset], endpoints, timeoutMs)
    );
    const parentByTxid = new Map();
    entries.forEach(([txid], idx) => parentByTxid.set(txid, fetched[idx]));

    const inputs = [];
    const missingVouts = [];
    const notFoundSet = new Set();
    const scriptProblems = [];

    for (let i = 0; i < parsed.inputs.length; i++) {
      const inp = parsed.inputs[i];
      const p = parentByTxid.get(inp.prevTxid);
      if (p && p.kind === 'tx') {
        const parentStatus = p.tx.status
          ? {
            confirmed: !!p.tx.status.confirmed,
            blockHeight: Number.isFinite(p.tx.status.block_height) ? p.tx.status.block_height : null,
            blockTime: Number.isFinite(p.tx.status.block_time) ? p.tx.status.block_time : null,
          }
          : null;
        const vouts = Array.isArray(p.tx.vout) ? p.tx.vout : null;
        if (!vouts) {
          inputs.push({ ok: false, reason: 'unreachable', prevTxid: inp.prevTxid, prevVout: inp.prevVout, inputIndex: i, parentStatus });
          continue;
        }
        if (inp.prevVout >= vouts.length) {
          const mv = { ok: false, reason: 'missing-vout', prevTxid: inp.prevTxid, prevVout: inp.prevVout, voutCount: vouts.length, inputIndex: i, parentStatus };
          inputs.push(mv);
          missingVouts.push(mv);
          continue;
        }
        const out = vouts[inp.prevVout];
        const value = out ? satsValue(out.value) : null;
        const scriptpubkey = (out && typeof out.scriptpubkey === 'string' && out.scriptpubkey) ? out.scriptpubkey : null;
        if (scriptpubkey) {
          scriptProblems.push(...checkInputAgainstPrevout(inp, scriptpubkey, i));
        }
        if (value !== null) {
          inputs.push({ ok: true, value, scriptpubkey, inputIndex: i, parentStatus });
        } else {
          inputs.push({ ok: false, reason: 'unreachable', prevTxid: inp.prevTxid, prevVout: inp.prevVout, inputIndex: i, parentStatus });
        }
      } else if (p && p.kind === 'prevouts') {
        const pv = p.prevouts.get(inp.prevVout);
        if (pv) {
          if (pv.scriptpubkey) {
            scriptProblems.push(...checkInputAgainstPrevout(inp, pv.scriptpubkey, i));
          }
          inputs.push({ ok: true, value: pv.value, scriptpubkey: pv.scriptpubkey, inputIndex: i });
        } else {
          const reason = (p.anyNotFound && !p.anyUnreachable) ? 'not-found' : 'unreachable';
          if (reason === 'not-found') notFoundSet.add(inp.prevTxid);
          inputs.push({ ok: false, reason, prevTxid: inp.prevTxid, prevVout: inp.prevVout, inputIndex: i });
        }
      } else if (p && p.kind === 'not-found') {
        notFoundSet.add(inp.prevTxid);
        inputs.push({ ok: false, reason: 'not-found', prevTxid: inp.prevTxid, prevVout: inp.prevVout, inputIndex: i });
      } else {
        inputs.push({ ok: false, reason: 'unreachable', prevTxid: inp.prevTxid, prevVout: inp.prevVout, inputIndex: i });
      }
    }

    let fee = null;
    let feeError = null;
    if (inputs.every((r) => r.ok)) {
      let inSats = 0n;
      for (const r of inputs) inSats += r.value;
      const diff = inSats - BigInt(parsed.totalOutSats);
      if (diff < 0n) {
        feeError = 'outputs exceed inputs (negative fee)';
      } else if (parsed.vsize && parsed.vsize > 0) {
        fee = { feeSats: Number(diff), feeRateSatVb: Number(diff) / parsed.vsize };
      }
    }

    return {
      fee,
      feeError,
      missingVouts,
      notFoundParents: [...notFoundSet],
      scriptProblems,
      inputs,
    };
  } catch {
    return empty;
  }
}

// { feeSats, feeRateSatVb } or null. Never throws.
async function computeFee(parsed, endpoints) {
  const res = await inspectTxFee(parsed, endpoints);
  return res ? res.fee : null;
}

module.exports = { dryRun, computeFee, inspectTxFee, classifyMempoolRejection };
