'use strict';
const store = require('../store');
const bitcoin = require('../bitcoin');
const { checkinLiveOffsetMs, inDangerZone, resetCheckin, syncCheckinFreeze } = require('../checkin');
const { forwardMemberHistory, pushHistory } = require('../history');
const { saveMutation } = require('../http');
const { checkCadenceSecondsOf } = require('../prices');

const { serveSet, serveTx, triggerConditionText } = require('../triggers');
const { asStr, readBody, sendError, sendJson, validBroadcastVia, validPublicFallbackDays } = require('../util');
const { NEXT, setGateCheck, setOutTheDoor } = require('./shared');

module.exports = async function txsRoutes(ctx) {
  const { req, res, pathname, now } = ctx;
  let state = ctx.state;

  // There is no POST /api/pause or /api/resume: Global Arm/Disarm
  // (POST /api/bitcoin/txs/arm-all) is the control. Those paths 404.

  // Transactions. Every transaction is in exactly one set: adding one
  // creates its set (armed unless enabled: false), or joins setId. The hex
  // is validated before storing; the server never sees keys. Everything
  // else (trigger, arm, route, label, deleting) is the set's.
  // POST /api/bitcoin/txs { txHex, label, setLabel?, notes, trigger?, enabled?,
  // broadcastVia?, publicFallbackDays?, setId? }
  // PUT /api/bitcoin/txs/:id { notes }
  const txsMatch = pathname.match(/^\/api\/bitcoin\/txs\/([^/]+)$/);
  // One new tx record.
  // broadcastVia defaults to 'public'; publicFallbackDays null means
  // Never; slipstreamFirstAttemptAt is set once by the broadcast path (the
  // fallback anchor). The fee is computed from the parents at add time
  // (also on dry run and startup); null when unknown, and never a gate.
  function newTxRecord(parsed, hex, label, notes, broadcastVia, publicFallbackDays, historyDetail) {
    return {
      id: store.newTxId(),
      txid: parsed.txid,
      hex,
      label: typeof label === 'string' ? asStr(label, 80) : '',
      notes: typeof notes === 'string' ? asStr(notes, 500) : '',
      createdAt: now.toISOString(),
      inputs: parsed.inputs.length,
      outputs: parsed.outputs.length,
      totalOutSats: parsed.totalOutSats,
      feeSats: null,
      feeRateSatVb: null,
      locktime: parsed.locktime,
      segwit: parsed.segwit,
      broadcastVia: validBroadcastVia(broadcastVia),
      publicFallbackDays: validPublicFallbackDays(publicFallbackDays),
      slipstreamFirstAttemptAt: null,
      // Its own event trail (forwarded to its set's), starting with the add.
      history: [{ ts: now.toISOString(), type: 'added', detail: historyDetail }],
      release: null,
      // broadcasted: set by broadcastOne and kept across check-ins.
      broadcasted: null,
    };
  }
  // The fee, best-effort: null when the node cannot answer. Never throws.
  async function feeFor(parsed) {
    try { return await bitcoin.computeFee(parsed, bitcoin.endpointsFor(state.settings)); }
    catch { return null; }
  }
  // A txid may be stored only once (two cards for one transaction).
  function duplicateTx(txid) {
    const dup = (state.bitcoin.txs || []).find((t) => t.txid === txid);
    return dup ? "This transaction is already stored as '" + (dup.label || dup.id) + "'" : null;
  }
  // Store a validated transaction in a new set of one (label, trigger,
  // arm from the body; a missing trigger is a 35-day check-in rule) or in
  // body.setId (which must still be Active). Already-satisfied gate for
  // price, UTXO, block-height, set-date and fee-market rules: a met
  // condition would fire on the next evaluation, so the add needs
  // triggerConfirmed (unknown readings never block; the warning rides on
  // the response). Adding to an armed check-in set inside its danger zone
  // resets the check-in (server-side, so the API cannot bypass it). Saved
  // into fresh state, re-checking for a duplicate txid there.
  async function addTx(body, hex, parsed) {
    let target = null;
    let trigger;
    if (body.setId !== undefined) {
      target = (state.bitcoin.sets || []).find((x) => x.id === body.setId);
      if (!target) return sendError(res, 404, 'no such trigger set');
      if (setOutTheDoor(state, target)) return sendError(res, 400, 'transactions cannot be added to a set once one of its transactions has been broadcast');
      trigger = store.triggerOf(target);
    } else {
      const trig = (body.trigger === undefined) ? { trigger: store.defaultTriggerSet() } : store.normalizeTrigger(body.trigger);
      if (!trig.trigger) return sendError(res, 400, 'invalid trigger: ' + trig.error);
      trigger = trig.trigger;
    }
    const tx = newTxRecord(parsed, hex, body.label, body.notes, body.broadcastVia, body.publicFallbackDays,
      target ? 'Added to "' + (target.label || 'Untitled set') + '"' : triggerConditionText(trigger));
    const armed = target ? !!target.enabled : body.enabled !== false;
    // Fee lookup and the trigger gate are independent read-only checks: run
    // them together.
    const [fee, gate] = await Promise.all([
      feeFor(parsed),
      armed ? setGateCheck(trigger, state, now, 'add').catch(() => null) : Promise.resolve(null),
    ]);
    if (fee) { tx.feeSats = fee.feeSats; tx.feeRateSatVb = fee.feeRateSatVb; }
    let triggerWarning = null;
    if (gate) {
      if (gate.chk && gate.chk.warning) triggerWarning = gate.chk.warning;
      if (gate.blocked && body.triggerConfirmed !== true) return sendError(res, 400, gate.message);
    }
    let checkinReset = false;
    let dupTx = null;
    let saveError = null;
    let outSet = null;
    const fresh = saveMutation((f) => {
      const txs = f.bitcoin.txs || [];
      const dup = txs.find((t) => t.txid === tx.txid);
      if (dup) { dupTx = dup; return false; }
      if (txs.some((t) => t.id === tx.id)) return false;
      let set;
      if (target) {
        set = (f.bitcoin.sets || []).find((x) => x.id === target.id);
        if (!set) { saveError = 'gone'; return false; }
        if (setOutTheDoor(f, set)) { saveError = 'locked'; return false; }
        set.txIds = (set.txIds || []).concat([tx.id]);
        pushHistory(set, 'edited', 'Members changed (+1)');
        // A member change clears the fired mark, as on a set's own edit: a
        // new member waits for the rule, it does not ride an old firing.
        delete set.firedAt;
        delete set.firedRuleTypes;
      } else {
        set = {
          id: store.newSetId(),
          // setLabel names a set that will hold more than this one tx.
          label: typeof body.setLabel === 'string' ? asStr(body.setLabel, 80) : tx.label,
          enabled: armed,
          txIds: [tx.id],
          trigger,
          triggerState: null,
          history: [{ ts: now.toISOString(), type: 'added', detail: triggerConditionText(trigger) }],
          createdAt: now.toISOString(),
          checkinOffsetMs: 0,
          checkinInactiveSince: null,
        };
        f.bitcoin.sets = (f.bitcoin.sets || []).concat([set]);
        syncCheckinFreeze(set, f, now);
      }
      txs.push(tx);
      outSet = set;
      // The danger zone uses the smallest check-in threshold (the one that
      // would fire soonest).
      const checkinThresholds = store.triggerOf(set).rules.filter((r) => r.type === 'checkin').map((r) => r.params.thresholdDays);
      if (set.enabled && checkinThresholds.length > 0 && inDangerZone(f, now, Math.min(...checkinThresholds), checkinLiveOffsetMs(set, now))) {
        resetCheckin(f, now, 'add-reset');
        checkinReset = true;
      }
    });
    if (!fresh) {
      if (dupTx) return sendError(res, 400, "This transaction is already stored as '" + (dupTx.label || dupTx.id) + "'");
      if (saveError === 'gone') return sendError(res, 404, 'no such trigger set');
      if (saveError === 'locked') return sendError(res, 400, 'transactions cannot be added to a set once one of its transactions has been broadcast');
      return sendError(res, 400, 'could not save the transaction — try again');
    }
    const out = { tx: serveTx(tx, fresh), set: serveSet(outSet) };
    if (checkinReset) out.checkinReset = true;
    if (triggerWarning) out.triggerWarning = triggerWarning;
    return sendJson(res, 201, out);
  }
  if (req.method === 'POST' && pathname === '/api/bitcoin/txs') {
    const body = await readBody(req);
    if (typeof body.txHex !== 'string' || !body.txHex.trim()) return sendError(res, 400, 'empty transaction hex');
    const input = body.txHex.trim();
    let hex;
    if (/^[0-9a-fA-F]+$/.test(input) && input.length % 2 === 0) {
      // Clean hex — the original paste path.
      hex = input;
    } else {
      // Maybe a base64 PSBT: a not-fully-signed one reports its own error;
      // anything else is an invalid paste.
      try { hex = bitcoin.extractTxFromPsbt(input).hex; }
      catch (e) {
        if (e.message.indexOf('not fully signed') !== -1) return sendError(res, 400, e.message);
        return sendError(res, 400, 'invalid transaction: ' + e.message);
      }
    }
    let parsed;
    try { parsed = bitcoin.parseTx(hex); }
    catch (e) { return sendError(res, 400, 'invalid transaction: ' + e.message); }
    const unsigned = bitcoin.unsignedError(parsed);
    if (unsigned) return sendError(res, 400, unsigned);
    const dupErr = duplicateTx(parsed.txid);
    if (dupErr) return sendError(res, 400, dupErr);
    return addTx(body, hex, parsed);
  }

  // POST /api/bitcoin/txs/preview { format: 'hex'|'psbt', data }: validate
  // or finalize a transaction and return its raw hex without storing
  // anything (the UI then adds it via the paste path). Also, for the check
  // before saving: its inputs, the stored transaction it duplicates
  // (null if none), the active stored ones spending any of the same
  // inputs, and best-effort online/offline validity warnings.
  if (req.method === 'POST' && pathname === '/api/bitcoin/txs/preview') {
    const body = await readBody(req);
    if (body.format !== 'hex' && body.format !== 'psbt') return sendError(res, 400, 'import format must be hex or psbt');
    if (typeof body.data !== 'string' || !body.data.trim()) return sendError(res, 400, 'empty import data');
    let hex;
    if (body.format === 'hex') {
      try { bitcoin.parseTx(body.data.trim()); }
      catch (e) { return sendError(res, 400, 'invalid transaction: ' + e.message); }
      hex = body.data.trim();
    } else {
      try { hex = bitcoin.extractTxFromPsbt(body.data).hex; }
      catch (e) { return sendError(res, 400, e.message); }
    }
    let parsed;
    try { parsed = bitcoin.parseTx(hex); }
    catch (e) { return sendError(res, 400, 'invalid transaction: ' + e.message); }
    const unsigned = bitcoin.unsignedError(parsed);
    if (unsigned) return sendError(res, 400, unsigned);
    const inputs = parsed.inputs.map((i) => i.prevTxid + ':' + i.prevVout);
    const nameOf = (t) => store.memberTag(store.setOfTxId(state, t.id), t);
    const dup = (state.bitcoin.txs || []).find((t) => t.txid === parsed.txid);
    const sharesInputWith = [];
    for (const t of state.bitcoin.txs || []) {
      if (t.txid === parsed.txid || bitcoin.isArchivedTx(t)) continue;
      let p;
      try { p = bitcoin.parseTx(t.hex); } catch { continue; }
      if (p.inputs.some((i) => inputs.includes(i.prevTxid + ':' + i.prevVout))) sharesInputWith.push(nameOf(t));
    }
    // Best-effort online checks (short timeout, completely fail-open if nodes
    // are unreachable or unconfigured). Skipped when offline: true (e.g.
    // file-chooser PSBT extraction, which only fills the textarea before the
    // pre-save preview runs).
    let check = null;
    let feeInspect = null;
    let ma = null;
    let tipHeight = null;
    const needsAbsTip = !!(parsed.locktime && parsed.locktime < 500000000
      && (parsed.inputs || []).some((i) => (i.sequence >>> 0) !== 0xffffffff));
    const needsRelTip = (parsed.version | 0) >= 2 && (parsed.inputs || []).some((i) => {
      const seq = i.sequence >>> 0;
      return (seq & 0x80000000) === 0 && (seq & 0x00400000) === 0 && (seq & 0x0000ffff) > 0;
    });
    if (body.offline !== true) {
      const PREVIEW_TIMEOUT_MS = 4000;
      const withTimeout = (p) => {
        let timer;
        const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), PREVIEW_TIMEOUT_MS); });
        p.catch(() => {});
        return Promise.race([p, late]).finally(() => clearTimeout(timer));
      };
      const endpoints = bitcoin.endpointsFor(state.settings);
      const ttlMs = checkCadenceSecondsOf(state.settings) * 1000;
      [check, feeInspect, ma, tipHeight] = await Promise.all([
        withTimeout(bitcoin.checkInputsUnspent(parsed, endpoints, ttlMs).catch(() => null)),
        withTimeout(bitcoin.inspectTxFee(parsed, endpoints, PREVIEW_TIMEOUT_MS).catch(() => null)),
        bitcoin.testMempoolAccept(hex, endpoints, { timeoutMs: PREVIEW_TIMEOUT_MS }).catch(() => null),
        (needsAbsTip || needsRelTip) ? withTimeout(bitcoin.getTipHeight(endpoints).catch(() => null)) : Promise.resolve(null),
      ]);
    }
    const warnings = [];
    if (check) {
      if (check.spent && check.spent.length) {
        warnings.push(check.spent.length + ' input(s) are already confirmed spent — this transaction is stale and will never confirm');
      }
      if (check.conflict && check.conflict.length) {
        warnings.push(check.conflict.length + ' input(s) have an unconfirmed conflicting spend in the mempool');
      }
      if (check.own && check.own.length) {
        warnings.push('This transaction is already known to the node (in the mempool or confirmed)');
      }
    }
    const absLock = bitcoin.timelockedUntil(parsed, tipHeight, now);
    if (absLock.timelocked) {
      warnings.push('This transaction is timelocked until ' + (typeof absLock.until === 'number' ? 'block ' + absLock.until : absLock.until.toISOString()));
    } else if (feeInspect && Array.isArray(feeInspect.inputs)) {
      const parentStatuses = feeInspect.inputs.map((inp) => (inp && inp.parentStatus) || null);
      const relLock = bitcoin.relativeTimelockedUntil(parsed, parentStatuses, tipHeight, now);
      if (relLock.timelocked) {
        const desc = typeof relLock.until === 'number'
          ? 'until block ' + relLock.until
          : (relLock.until instanceof Date ? 'until ' + relLock.until.toISOString() : '(' + relLock.reason + ')');
        warnings.push('This transaction has a BIP 68 relative timelock ' + desc);
      }
    }
    const fee = feeInspect ? feeInspect.fee : null;
    if (feeInspect) {
      for (const mv of feeInspect.missingVouts || []) {
        warnings.push('input ' + (mv.inputIndex + 1) + ' references output ' + mv.prevVout + ', but parent transaction only has ' + mv.voutCount + ' output(s)');
      }
      if (feeInspect.feeError) warnings.push(feeInspect.feeError);
      if (feeInspect.notFoundParents && feeInspect.notFoundParents.length) {
        warnings.push(feeInspect.notFoundParents.length + ' parent transaction(s) were not found on any configured node — verify the network (mainnet vs. testnet/signet) and that the parent is broadcast');
      }
      for (const sp of feeInspect.scriptProblems || []) warnings.push(sp);
    }
    if (ma && !ma.allowed) {
      warnings.push('Bitcoin Core testmempoolaccept rejected this transaction: ' + ma.rejectReason);
    }
    for (const w of bitcoin.txValidationWarnings(parsed, null, fee)) warnings.push(w);
    return sendJson(res, 200, {
      hex,
      txid: parsed.txid,
      inputs,
      duplicateOf: dup ? nameOf(dup) : null,
      sharesInputWith,
      fee,
      mempoolAccept: ma ? { allowed: ma.allowed, rejectReason: ma.rejectReason } : null,
      warnings,
    });
  }

  // PUT /api/bitcoin/txs/:id { notes }: a transaction's own notes.
  if (txsMatch && req.method === 'PUT') {
    if (!(state.bitcoin.txs || []).some((t) => t.id === txsMatch[1])) return sendError(res, 404, 'no such transaction');
    const body = await readBody(req);
    if (typeof body.notes !== 'string' || Object.keys(body).some((k) => k !== 'notes')) return sendError(res, 400, 'only notes are changed here — the rest is the set\'s (PUT /api/bitcoin/sets/:id)');
    const notes = asStr(body.notes, 500);
    const fresh = saveMutation((f) => {
      const ftx = (f.bitcoin.txs || []).find((t) => t.id === txsMatch[1]);
      if (!ftx) return false;
      if (ftx.notes === notes) return;
      ftx.notes = notes;
      pushHistory(ftx, 'edited', 'Notes changed');
      forwardMemberHistory(f, ftx, 'edited', 'Notes changed');
    });
    if (!fresh) return sendError(res, 404, 'no such transaction');
    return sendJson(res, 200, { tx: serveTx((fresh.bitcoin.txs || []).find((t) => t.id === txsMatch[1]), fresh) });
  }
  return NEXT;
};
