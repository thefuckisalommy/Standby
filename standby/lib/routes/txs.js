'use strict';
const store = require('../store');
const bitcoin = require('../bitcoin');
const { checkinLiveOffsetMs, inDangerZone, resetCheckin, syncCheckinFreeze } = require('../checkin');
const { forwardMemberHistory, pushHistory } = require('../history');
const { saveMutation } = require('../http');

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
  // is validated before storing; the server never sees keys. Replacing
  // the hex clears the release record and broadcasted fact (they belong to
  // the old tx); the broadcast log keeps the history.
  // POST /api/bitcoin/txs { txHex, label, setLabel?, notes, trigger?, enabled?,
  // broadcastVia?, publicFallbackDays?, setId? }
  // PUT /api/bitcoin/txs/:id { txHex?, label?, notes?, broadcastVia?,
  // publicFallbackDays?, trigger?, enabled? } (trigger and enabled only
  // for the one transaction of its set: they are the set's)
  // DELETE /api/bitcoin/txs/:id (its set goes with its last one)
  const txsMatch = pathname.match(/^\/api\/bitcoin\/txs\/([^/]+)$/);
  // One new tx record, shared by the paste and file-import paths.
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
  // exceptId is the tx being edited.
  function duplicateTx(txid, exceptId) {
    const dup = (state.bitcoin.txs || []).find((t) => t.txid === txid && t.id !== exceptId);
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
  async function addTx(body, hex, parsed, gateKind) {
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
    const fee = await feeFor(parsed);
    if (fee) { tx.feeSats = fee.feeSats; tx.feeRateSatVb = fee.feeRateSatVb; }
    const armed = target ? !!target.enabled : body.enabled !== false;
    let triggerWarning = null;
    if (armed) {
      try {
        const gate = await setGateCheck(trigger, state, now, gateKind);
        if (gate.chk && gate.chk.warning) triggerWarning = gate.chk.warning;
        if (gate.blocked && body.triggerConfirmed !== true) return sendError(res, 400, gate.message);
      } catch (e) { /* best-effort: the add proceeds without the warning */ }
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
    const dupErr = duplicateTx(parsed.txid);
    if (dupErr) return sendError(res, 400, dupErr);
    return addTx(body, hex, parsed, 'add');
  }

  // POST /api/bitcoin/txs/preview { format: 'hex'|'psbt', data }: validate
  // or finalize a file and return the raw hex without storing anything
  // (the UI then adds it via the paste path).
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
    return sendJson(res, 200, { hex, txid: parsed.txid });
  }

  // POST /api/bitcoin/txs/import { format: 'hex'|'psbt', data, label?,
  // notes? }: add from a file. Hex is validated like a paste; a PSBT must
  // be fully signed (missing signatures are named) and the extracted hex
  // is validated too. Body and PSBT are capped at 1 MB.
  if (req.method === 'POST' && pathname === '/api/bitcoin/txs/import') {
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
    const dupErr = duplicateTx(parsed.txid);
    if (dupErr) return sendError(res, 400, dupErr);
    return addTx(body, hex, parsed, 'import');
  }
  if (txsMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
    const tx = (state.bitcoin.txs || []).find((t) => t.id === txsMatch[1]);
    if (!tx) return sendError(res, 404, 'no such transaction');
    // Snapshot for the fresh-state merge (shallow: trigger, release and
    // broadcasted are replaced, never mutated).
    const orig = { ...tx };
    const set = store.setOfTxId(state, tx.id);
    if (req.method === 'DELETE') {
      // A transaction leaves the app with its set: deleting it removes it
      // from its set, and a set left empty goes with it. Once its set has
      // gone out, only the whole set can be deleted.
      if (set && set.txIds.length > 1 && setOutTheDoor(state, set)) {
        return sendError(res, 400, 'one transaction cannot be deleted from a set that has gone out — delete the whole set');
      }
      const fresh = saveMutation((f) => {
        if (!(f.bitcoin.txs || []).some((t) => t.id === tx.id)) return false;
        f.bitcoin.txs = (f.bitcoin.txs || []).filter((t) => t.id !== tx.id);
        for (const s of (f.bitcoin.sets || [])) {
          if (!(s.txIds || []).includes(tx.id)) continue;
          s.txIds = s.txIds.filter((id) => id !== tx.id);
          if (s.txIds.length) pushHistory(s, 'edited', 'Members changed (-1)');
        }
        f.bitcoin.sets = (f.bitcoin.sets || []).filter((s) => (s.txIds || []).length > 0);
      });
      if (!fresh) return sendError(res, 404, 'no such transaction');
      return sendJson(res, 200, { ok: true, removed: tx.id });
    }
    const body = await readBody(req);
    // Trigger and arm are the set's: they change here only for the one
    // transaction of its set (otherwise edit the set). Locked, like the
    // hex, once the transaction is out the door (the UI hides them; this is
    // the server backstop). Checked before any field is applied, so a
    // rejected edit changes nothing.
    const outTheDoor = !!(tx.broadcasted || (tx.release
      && (tx.release.status === 'submitted-slipstream' || tx.release.status === 'stale' || tx.release.status === 'broadcast')));
    const wantsArm = typeof body.enabled === 'boolean' && set && body.enabled !== set.enabled;
    let newTrigger = null;
    if (body.trigger !== undefined) {
      const v = store.normalizeTrigger(body.trigger);
      if (!v.trigger) return sendError(res, 400, 'invalid trigger: ' + v.error);
      if (set && JSON.stringify(v.trigger) !== JSON.stringify(store.triggerOf(set))) newTrigger = v.trigger;
    }
    if (wantsArm && outTheDoor) return sendError(res, 400, 'the arm cannot be changed once the transaction has been broadcast');
    if (newTrigger && outTheDoor) return sendError(res, 400, 'the trigger cannot be changed once the transaction has been broadcast');
    if ((wantsArm || newTrigger) && set && set.txIds.length > 1) {
      return sendError(res, 400, 'this transaction shares its trigger set\'s trigger and arm — change them on the set');
    }
    if (typeof body.txHex === 'string') {
      const hex = body.txHex.trim();
      if (!hex) return sendError(res, 400, 'empty transaction hex');
      let parsed;
      try { parsed = bitcoin.parseTx(hex); }
      catch (e) { return sendError(res, 400, 'invalid transaction: ' + e.message); }
      // Once a tx is out the door (broadcast, waiting on MARA, stale, or a
      // broadcast record), its hex cannot become a different transaction;
      // the same hex back is a no-op. Failed and conflict txs are still
      // active, so their hex can change.
      if (outTheDoor && parsed.txid !== tx.txid) {
        return sendError(res, 400, 'the transaction hex cannot be changed once it has been broadcast');
      }
      if (parsed.txid !== tx.txid) {
        // A replacement hex that is another stored transaction's txid
        // is a duplicate; the tx's own hex (unchanged) is fine.
        const dupErr = duplicateTx(parsed.txid, tx.id);
        if (dupErr) return sendError(res, 400, dupErr);
        tx.hex = hex;
        tx.txid = parsed.txid;
        tx.inputs = parsed.inputs.length;
        tx.outputs = parsed.outputs.length;
        tx.totalOutSats = parsed.totalOutSats;
        // A replaced hex is a different transaction: recompute its fee
        // (best-effort).
        const fee = await feeFor(parsed);
        tx.feeSats = fee ? fee.feeSats : null;
        tx.feeRateSatVb = fee ? fee.feeRateSatVb : null;
        tx.locktime = parsed.locktime;
        tx.segwit = parsed.segwit;
        // A replaced hex clears the old broadcasted fact and release
        // record; the log keeps the history. Only reachable for an
        // unlocked tx.
        tx.release = null;
        tx.broadcasted = null;
      }
    }
    if (typeof body.label === 'string') tx.label = asStr(body.label, 80);
    if (typeof body.notes === 'string') tx.notes = asStr(body.notes, 500);
    // A changed trigger goes through the already-satisfied gate. Nothing is
    // saved until the end, so a 400 discards the whole edit.
    let triggerWarning = null;
    if (newTrigger) {
      try {
        const gate = await setGateCheck(newTrigger, state, now, 'save');
        if (gate.chk && gate.chk.warning) triggerWarning = gate.chk.warning;
        if (gate.blocked && body.triggerConfirmed !== true) return sendError(res, 400, gate.message);
      } catch (e) { /* best-effort: the save proceeds without the warning */ }
    }
    // A route change applies to the next attempt; a tx already with MARA
    // is not re-submitted.
    if (typeof body.broadcastVia === 'string') tx.broadcastVia = validBroadcastVia(body.broadcastVia);
    // Public-fallback duration: editable for active and pending txs,
    // invalid means Never (no 400). Changing it while waiting on MARA re-
    // times the deadline from the original submission.
    if (body.publicFallbackDays !== undefined) tx.publicFallbackDays = validPublicFallbackDays(body.publicFallbackDays);
    // History: the transaction's own changes as one 'edited' event,
    // forwarded to its set's trail; a trigger change and an arm flip are the
    // set's own events. A rejected edit logs nothing.
    const editChanges = [];
    if (orig.label !== tx.label) editChanges.push('Label changed');
    if (orig.hex !== tx.hex) editChanges.push('Transaction replaced');
    if (orig.broadcastVia !== tx.broadcastVia) editChanges.push('Route changed to ' + (tx.broadcastVia === 'slipstream' ? 'Slipstream' : 'Public'));
    if (orig.publicFallbackDays !== tx.publicFallbackDays) editChanges.push('Public fallback changed to ' + (tx.publicFallbackDays === null ? 'Never' : tx.publicFallbackDays + (tx.publicFallbackDays === 1 ? ' day' : ' days')));
    if (orig.notes !== tx.notes) editChanges.push('Notes changed');
    if (editChanges.length) pushHistory(tx, 'edited', editChanges.join('; '));
    let checkinReset = false;
    // Only the fields this edit changed are saved into fresh state (the
    // request waited on the network). Locks, the freeze and the danger-
    // zone reset are re-checked there.
    let editError = null;
    let dupTx = null;
    const fresh = saveMutation((f) => {
      const ftx = (f.bitcoin.txs || []).find((t) => t.id === tx.id);
      if (!ftx) { editError = 'gone'; return false; }
      const fset = store.setOfTxId(f, tx.id);
      const freshLocked = !!(ftx.broadcasted || (ftx.release
        && (ftx.release.status === 'submitted-slipstream' || ftx.release.status === 'stale' || ftx.release.status === 'broadcast')));
      if (orig.hex !== tx.hex && freshLocked && tx.txid !== ftx.txid) { editError = 'locked-hex'; return false; }
      if ((newTrigger || wantsArm) && (freshLocked || !fset || fset.txIds.length > 1)) { editError = newTrigger ? 'locked-trigger' : 'locked-arm'; return false; }
      if (orig.txid !== tx.txid) {
        const dup = (f.bitcoin.txs || []).find((t) => t.id !== tx.id && t.txid === tx.txid);
        if (dup) { dupTx = dup; editError = 'duplicate'; return false; }
      }
      for (const k of ['hex', 'txid', 'inputs', 'outputs', 'totalOutSats', 'locktime', 'segwit', 'feeSats', 'feeRateSatVb', 'release', 'broadcasted', 'label', 'notes', 'broadcastVia', 'publicFallbackDays', 'history']) {
        if (JSON.stringify(tx[k]) !== JSON.stringify(orig[k])) ftx[k] = tx[k];
      }
      if (editChanges.length) forwardMemberHistory(f, ftx, 'edited', editChanges.join('; '));
      if (!fset) return;
      // The one transaction of its set names it.
      if (fset.txIds.length === 1 && orig.label !== tx.label) fset.label = tx.label;
      if (newTrigger) {
        fset.trigger = newTrigger;
        fset.triggerState = null;
        pushHistory(fset, 'edited', 'Trigger changed to ' + triggerConditionText(newTrigger));
      }
      const freshWasEnabled = fset.enabled;
      if (wantsArm) {
        fset.enabled = body.enabled;
        if (freshWasEnabled !== fset.enabled) pushHistory(fset, fset.enabled ? 'armed' : 'disarmed', '');
      }
      // The freeze is re-synced after the toggle (disarming opens an
      // inactive period, re-arming banks it); arming inside the danger zone
      // resets the check-in, measured against the smallest check-in
      // threshold.
      syncCheckinFreeze(fset, f, now);
      const thresholds = store.triggerOf(fset).rules.filter((r) => r.type === 'checkin').map((r) => r.params.thresholdDays);
      if (wantsArm && body.enabled === true && freshWasEnabled === false && thresholds.length > 0
          && inDangerZone(f, now, Math.min(...thresholds), checkinLiveOffsetMs(fset, now))) {
        resetCheckin(f, now, 'arm-reset');
        checkinReset = true;
      }
    });
    if (!fresh) {
      if (editError === 'gone') return sendError(res, 404, 'no such transaction');
      if (editError === 'locked-hex') return sendError(res, 400, 'the transaction hex cannot be changed once it has been broadcast');
      if (editError === 'locked-trigger') return sendError(res, 400, 'the trigger cannot be changed once the transaction has been broadcast');
      if (editError === 'locked-arm') return sendError(res, 400, 'the arm cannot be changed once the transaction has been broadcast');
      if (editError === 'duplicate') return sendError(res, 400, "This transaction is already stored as '" + (dupTx.label || dupTx.id) + "'");
      return sendError(res, 400, 'could not save the edit — try again');
    }
    const outTx = (fresh.bitcoin.txs || []).find((t) => t.id === tx.id);
    const out = { tx: serveTx(outTx, fresh) };
    if (checkinReset) out.checkinReset = true;
    if (triggerWarning) out.triggerWarning = triggerWarning;
    return sendJson(res, 200, out);
  }
  return NEXT;
};
