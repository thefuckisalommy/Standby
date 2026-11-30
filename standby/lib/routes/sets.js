'use strict';
const store = require('../store');
const bitcoin = require('../bitcoin');
const { checkinLiveOffsetMs, inDangerZone, resetCheckin, syncCheckinFreeze } = require('../checkin');
const { pushHistory } = require('../history');
const { saveMutation } = require('../http');
const { broadcastOne } = require('../rules');
const { serveSet, setMembers, triggerConditionText } = require('../triggers');
const { asStr, readBody, sendError, sendJson, validBroadcastVia, validPublicFallbackDays } = require('../util');
const { NEXT, setGateCheck, setOutTheDoor } = require('./shared');

module.exports = async function setsRoutes(ctx) {
  const { req, res, pathname, now } = ctx;
  let state = ctx.state;

  // Trigger sets: one label, one arm, one rule set for several
  // transactions.
  // POST /api/bitcoin/sets { label, txIds, trigger, enabled?,
  // triggerConfirmed? }
  // PUT /api/bitcoin/sets/:id (same fields, optional; broadcastVia and
  // publicFallbackDays apply to every member; a transaction left out of
  // txIds is deleted)
  // DELETE /api/bitcoin/sets/:id (its transactions are deleted too)
  // POST /api/bitcoin/sets/:id/broadcast (manual, now)
  // Every transaction is in exactly one set. One may join another set only
  // from a set of its own, which it then replaces (its trail comes along).
  // The gate, danger-zone reset and freeze are the same as adding one.
  function setAttachErrors(freshState, txIds, exceptSetId) {
    const errs = [];
    const seen = new Set();
    for (const id of txIds) {
      if (typeof id !== 'string' || !id) { errs.push('set members must be transaction ids'); continue; }
      if (seen.has(id)) { errs.push('transaction attached twice: ' + id); continue; }
      seen.add(id);
      const t = (freshState.bitcoin.txs || []).find((x) => x.id === id);
      if (!t) { errs.push('unknown transaction id: ' + id); continue; }
      const other = (freshState.bitcoin.sets || []).find((s) => s.id !== exceptSetId && (s.txIds || []).includes(id));
      if (other && other.txIds.length > 1) { errs.push("'" + (t.label || t.id) + "' is already in '" + (other.label || other.id) + "'"); continue; }
      if (t.broadcasted || (t.release && (t.release.status === 'broadcast' || t.release.status === 'stale' || t.release.status === 'submitted-slipstream'))) {
        errs.push("'" + (t.label || t.id) + "' is already broadcast, stale, or waiting on MARA and cannot join a set");
      }
    }
    return errs;
  }
  // Fold the sets of one that these transactions come from into setId:
  // the old sets go, and each transaction's trail (its set's, which holds
  // its history) is returned for the backfill.
  function absorbSingletons(f, setId, txIds) {
    const trails = [];
    for (const id of txIds) {
      const t = (f.bitcoin.txs || []).find((x) => x.id === id);
      if (!t) continue;
      const own = (f.bitcoin.sets || []).find((x) => x.id !== setId && (x.txIds || []).length === 1 && x.txIds[0] === id);
      trails.push({ ...t, history: own ? (own.history || []) : (t.history || []) });
      if (own) f.bitcoin.sets = f.bitcoin.sets.filter((x) => x !== own);
    }
    return trails;
  }
  function newSetRecord(label, txIds, trigger) {
    return {
      id: store.newSetId(),
      label: typeof label === 'string' ? asStr(label, 80) : '',
      enabled: true,
      txIds: [...new Set(txIds)],
      trigger,
      triggerState: null,
      history: [{ ts: now.toISOString(), type: 'added', detail: 'Set created with ' + txIds.length + (txIds.length === 1 ? ' transaction' : ' transactions') }],
      createdAt: now.toISOString(),
      checkinOffsetMs: 0,
      checkinInactiveSince: null,
    };
  }
  if (req.method === 'POST' && pathname === '/api/bitcoin/sets') {
    const body = await readBody(req);
    if (!Array.isArray(body.txIds) || !body.txIds.length) return sendError(res, 400, 'a set needs at least one transaction');
    const errs = setAttachErrors(state, body.txIds, null);
    if (errs.length) return sendError(res, 400, errs[0]);
    const trig = (body.trigger === undefined)
      ? { trigger: store.defaultTriggerSet() }
      : store.normalizeTrigger(body.trigger);
    if (!trig.trigger) return sendError(res, 400, 'invalid trigger: ' + trig.error);
    const set = newSetRecord(body.label, body.txIds, trig.trigger);
    if (body.enabled === false) set.enabled = false;
    let triggerWarning = null;
    try {
      const gate = await setGateCheck(trig.trigger, state, now, 'add');
      if (gate.chk && gate.chk.warning) triggerWarning = gate.chk.warning;
      if (gate.blocked && body.triggerConfirmed !== true) {
        return sendError(res, 400, gate.message);
      }
    } catch (e) { /* best-effort: the create proceeds without the warning */ }
    let checkinReset = false;
    let saveErrs = null;
    const fresh = saveMutation((f) => {
      saveErrs = setAttachErrors(f, body.txIds, null);
      if (saveErrs.length) return false;
      if ((f.bitcoin.sets || []).some((s) => s.id === set.id)) return false;
      // The set's trail opens with each member's existing history
      // (tagged), then the creation event.
      const memberTxs = absorbSingletons(f, set.id, body.txIds);
      set.history = [];
      store.backfillSetHistory(set, memberTxs);
      pushHistory(set, 'added', 'Set created with ' + body.txIds.length + (body.txIds.length === 1 ? ' transaction' : ' transactions'), now.toISOString());
      (f.bitcoin.sets = f.bitcoin.sets || []).push(set);
      // The danger zone uses the smallest check-in threshold in the set.
      const checkinThresholds = trig.trigger.rules.filter((r) => r.type === 'checkin').map((r) => r.params.thresholdDays);
      if (checkinThresholds.length > 0 && inDangerZone(f, now, Math.min(...checkinThresholds))) {
        resetCheckin(f, now, 'add-reset');
        checkinReset = true;
      }
    });
    if (!fresh) return sendError(res, 400, (saveErrs && saveErrs[0]) || 'could not save the set — try again');
    const out = { set: serveSet((fresh.bitcoin.sets || []).find((s) => s.id === set.id) || set) };
    if (checkinReset) out.checkinReset = true;
    if (triggerWarning) out.triggerWarning = triggerWarning;
    return sendJson(res, 201, out);
  }
  const setMatch = pathname.match(/^\/api\/bitcoin\/sets\/([^/]+)$/);
  if (setMatch && (req.method === 'PUT' || req.method === 'DELETE')) {
    const set = (state.bitcoin.sets || []).find((s) => s.id === setMatch[1]);
    if (!set) return sendError(res, 404, 'no such trigger set');
    if (req.method === 'DELETE') {
      // Deleting a set deletes its transactions (a transaction lives only
      // in its set). One already broadcast cannot be recalled: only
      // Standby's record goes.
      const fresh = saveMutation((f) => {
        const fset = (f.bitcoin.sets || []).find((s) => s.id === set.id);
        if (!fset) return false;
        const gone = new Set(fset.txIds || []);
        f.bitcoin.sets = (f.bitcoin.sets || []).filter((s) => s.id !== set.id);
        f.bitcoin.txs = (f.bitcoin.txs || []).filter((t) => !gone.has(t.id));
      });
      if (!fresh) return sendError(res, 404, 'no such trigger set');
      return sendJson(res, 200, { ok: true, removed: set.id });
    }
    const body = await readBody(req);
    const orig = { ...set, txIds: [...(set.txIds || [])], trigger: set.trigger, history: set.history };
    // Once a member is out the door (broadcast, or waiting on MARA), the
    // set is label-only: its trigger, arm, members and route cannot
    // change. A stale member does not lock it (it will never go out). The
    // UI hides those controls; this is the server backstop.
    const outTheDoor = setOutTheDoor(state, set);
    // Route and fallback: one choice for every member that can still be
    // sent, like the Add form; a stale member keeps its own.
    const wantVia = typeof body.broadcastVia === 'string' ? validBroadcastVia(body.broadcastVia) : null;
    const wantFb = body.publicFallbackDays !== undefined ? validPublicFallbackDays(body.publicFallbackDays) : undefined;
    const isStale = (t) => !t.broadcasted && t.release && t.release.status === 'stale';
    const membersNow = () => (state.bitcoin.txs || []).filter((t) => (set.txIds || []).includes(t.id) && !isStale(t));
    const viaDiffers = () => wantVia !== null && membersNow().some((t) => validBroadcastVia(t.broadcastVia) !== wantVia);
    const fbDiffers = () => wantFb !== undefined && membersNow().some((t) => validPublicFallbackDays(t.publicFallbackDays) !== wantFb);
    if (outTheDoor && (viaDiffers() || fbDiffers())) {
      return sendError(res, 400, 'the broadcast route cannot be changed once a transaction in the set has been broadcast');
    }
    if (outTheDoor) {
      if (body.trigger !== undefined) {
        const v = store.normalizeTrigger(body.trigger);
        if (!v.trigger) return sendError(res, 400, 'invalid trigger: ' + v.error);
        if (JSON.stringify(v.trigger) !== JSON.stringify(set.trigger)) {
          return sendError(res, 400, 'the trigger cannot be changed once a transaction in the set has been broadcast');
        }
      }
      if (typeof body.enabled === 'boolean' && body.enabled !== set.enabled) {
        return sendError(res, 400, 'the arm cannot be changed once a transaction in the set has been broadcast');
      }
      if (body.txIds !== undefined) {
        const sameIds = Array.isArray(body.txIds) && body.txIds.length === (set.txIds || []).length
          && body.txIds.every((id) => (set.txIds || []).includes(id));
        if (!sameIds) return sendError(res, 400, 'transactions cannot be added to or removed from a set once one of its transactions has been broadcast');
      }
    }
    if (typeof body.label === 'string') set.label = asStr(body.label, 80);
    // Members: one left out of txIds is deleted; a new one must come from a
    // set of its own (see setAttachErrors), which it replaces.
    let freshIds = [];
    let removedIds = [];
    if (body.txIds !== undefined) {
      if (!Array.isArray(body.txIds)) return sendError(res, 400, 'txIds must be a list of transaction ids');
      if (!body.txIds.length) return sendError(res, 400, 'a set needs at least one transaction — delete the set instead');
      freshIds = body.txIds.filter((id) => !orig.txIds.includes(id));
      removedIds = orig.txIds.filter((id) => !body.txIds.includes(id));
      const errs = setAttachErrors(state, freshIds, set.id);
      if (errs.length) return sendError(res, 400, errs[0]);
      set.txIds = [...new Set(body.txIds)];
    }
    let triggerWarning = null;
    if (body.trigger !== undefined) {
      const v = store.normalizeTrigger(body.trigger);
      if (!v.trigger) return sendError(res, 400, 'invalid trigger: ' + v.error);
      try {
        const gate = await setGateCheck(v.trigger, state, now, 'save');
        if (gate.chk && gate.chk.warning) triggerWarning = gate.chk.warning;
        if (gate.blocked && body.triggerConfirmed !== true) {
          return sendError(res, 400, gate.message);
        }
      } catch (e) { /* best-effort: the save proceeds without the warning */ }
      if (JSON.stringify(v.trigger) !== JSON.stringify(set.trigger)) {
        set.trigger = v.trigger;
        set.triggerState = null;
      }
    }
    if (typeof body.enabled === 'boolean') set.enabled = body.enabled;
    if (typeof body.enabled === 'boolean' && orig.enabled !== set.enabled) {
      pushHistory(set, set.enabled ? 'armed' : 'disarmed', '');
    }
    const setChanges = [];
    const viaChanged = viaDiffers();
    const fbChanged = fbDiffers();
    if (orig.label !== set.label) setChanges.push('Label changed');
    if (viaChanged) setChanges.push('Route changed to ' + (wantVia === 'slipstream' ? 'Slipstream' : 'Public'));
    if (fbChanged) setChanges.push('Public fallback changed to ' + (wantFb === null ? 'Never' : wantFb + (wantFb === 1 ? ' day' : ' days')));
    if (JSON.stringify(orig.trigger) !== JSON.stringify(set.trigger)) setChanges.push('Trigger changed to ' + triggerConditionText(set.trigger));
    if (JSON.stringify(orig.txIds) !== JSON.stringify(set.txIds)) {
      const added = (set.txIds || []).filter((id) => !orig.txIds.includes(id)).length;
      const removed = orig.txIds.filter((id) => !(set.txIds || []).includes(id)).length;
      setChanges.push('Members changed' + (added ? ' (+' + added + ')' : '') + (removed ? ' (-' + removed + ')' : ''));
    }
    if (setChanges.length) pushHistory(set, 'edited', setChanges.join('; '));
    let checkinReset = false;
    const fresh = saveMutation((f) => {
      const fset = (f.bitcoin.sets || []).find((s) => s.id === set.id);
      if (!fset) return false;
      const freshWasEnabled = fset.enabled;
      for (const k of ['label', 'txIds', 'trigger', 'triggerState', 'enabled', 'history']) {
        if (JSON.stringify(set[k]) !== JSON.stringify(orig[k])) fset[k] = set[k];
      }
      // A newly attached member brings its trail into the set's; a removed
      // one is deleted.
      if (freshIds.length) store.backfillSetHistory(fset, absorbSingletons(f, fset.id, freshIds));
      if (removedIds.length) f.bitcoin.txs = (f.bitcoin.txs || []).filter((t) => !removedIds.includes(t.id));
      if (viaChanged || fbChanged) {
        for (const t of (f.bitcoin.txs || []).filter((x) => (fset.txIds || []).includes(x.id) && !isStale(x))) {
          if (viaChanged) t.broadcastVia = wantVia;
          if (fbChanged) t.publicFallbackDays = wantFb;
        }
      }
      syncCheckinFreeze(fset, f, now);
      const fsetCheckinThresholds = store.triggerOf(fset).rules.filter((r) => r.type === 'checkin').map((r) => r.params.thresholdDays);
      if (body.enabled === true && freshWasEnabled === false
          && fsetCheckinThresholds.length > 0
          && inDangerZone(f, now, Math.min(...fsetCheckinThresholds), checkinLiveOffsetMs(fset, now))) {
        resetCheckin(f, now, 'arm-reset');
        checkinReset = true;
      }
    });
    if (!fresh) return sendError(res, 400, 'could not save the set — try again');
    const outSet = (fresh.bitcoin.sets || []).find((s) => s.id === set.id);
    const out = { set: serveSet(outSet) };
    if (checkinReset) out.checkinReset = true;
    if (triggerWarning) out.triggerWarning = triggerWarning;
    return sendJson(res, 200, out);
  }

  // POST /api/bitcoin/sets/:id/broadcast: manual broadcast of every member
  // through the normal path, ignoring the set's arm. A stale member is
  // reported and the rest carry on.
  const setBroadcastMatch = pathname.match(/^\/api\/bitcoin\/sets\/([^/]+)\/broadcast$/);
  if (req.method === 'POST' && setBroadcastMatch) {
    const set = (state.bitcoin.sets || []).find((s) => s.id === setBroadcastMatch[1]);
    if (!set) return sendError(res, 404, 'no such trigger set');
    const members = setMembers(state, set);
    if (!members.length) return sendError(res, 400, 'the set has no transactions to broadcast');
    const endpoints = bitcoin.endpointsFor(state.settings);
    const results = [];
    for (const tx of members) {
      if (tx.broadcasted) {
        results.push({ id: tx.id, txid: tx.txid, label: tx.label || '', action: 'skipped', reason: 'already broadcast' });
        continue;
      }
      results.push(await broadcastOne(state, tx, endpoints, now, 'broadcast', { setId: set.id }));
    }
    const action = results.some((r) => r.action === 'broadcast') ? 'broadcast'
      : results.some((r) => r.action === 'failed') ? 'failed'
      : results.some((r) => r.action === 'stale') ? 'stale' : 'skipped';
    return sendJson(res, 200, { ok: true, action, results });
  }
  return NEXT;
};
