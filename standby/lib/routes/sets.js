'use strict';
const store = require('../store');
const bitcoin = require('../bitcoin');
const { checkinLiveOffsetMs, inDangerZone, resetCheckin, syncCheckinFreeze } = require('../checkin');
const { pushHistory } = require('../history');
const { saveMutation } = require('../http');
const { broadcastOne, summaryAction } = require('../rules');
const { serveSet, setMembers, triggerConditionText } = require('../triggers');
const { asStr, readBody, sendError, sendJson, validBroadcastVia, validPublicFallbackDays } = require('../util');
const { NEXT, setGateCheck, setOutTheDoor } = require('./shared');

module.exports = async function setsRoutes(ctx) {
  const { req, res, pathname, now } = ctx;
  let state = ctx.state;

  // Trigger sets: one label, one arm, one rule set for one or more
  // transactions. A set is created by adding its first transaction (POST
  // /api/bitcoin/txs); more join with setId.
  // PUT /api/bitcoin/sets/:id { label?, trigger?, enabled?, broadcastVia?,
  // publicFallbackDays?, txIds?, triggerConfirmed? }: broadcastVia and
  // publicFallbackDays apply to every member; a transaction left out of
  // txIds is deleted (txIds can only remove)
  // DELETE /api/bitcoin/sets/:id (its transactions are deleted too)
  // POST /api/bitcoin/sets/:id/broadcast (manual, now)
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
    // A list naming a transaction twice is refused: it would pass a length
    // check while dropping another member.
    if (Array.isArray(body.txIds) && new Set(body.txIds).size !== body.txIds.length) {
      return sendError(res, 400, 'txIds names a transaction more than once');
    }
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
    // Members: one left out of txIds is deleted. New ones join with POST
    // /api/bitcoin/txs and setId.
    let removedIds = [];
    if (body.txIds !== undefined) {
      if (!Array.isArray(body.txIds)) return sendError(res, 400, 'txIds must be a list of transaction ids');
      if (!body.txIds.length) return sendError(res, 400, 'a set needs at least one transaction — delete the set instead');
      if (body.txIds.some((id) => !orig.txIds.includes(id))) return sendError(res, 400, 'txIds can only remove transactions — add one with POST /api/bitcoin/txs and setId');
      removedIds = orig.txIds.filter((id) => !body.txIds.includes(id));
      set.txIds = orig.txIds.filter((id) => body.txIds.includes(id));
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
      setChanges.push('Members changed (-' + removedIds.length + ')');
    }
    if (setChanges.length) pushHistory(set, 'edited', setChanges.join('; '));
    let checkinReset = false;
    let wentOut = false;
    const triggerEdited = JSON.stringify(orig.trigger) !== JSON.stringify(set.trigger);
    const fresh = saveMutation((f) => {
      const fset = (f.bitcoin.sets || []).find((s) => s.id === set.id);
      if (!fset) return false;
      // The lock again, on fresh state: a member may have gone out while
      // this edit waited on the network.
      if (setOutTheDoor(f, fset) && (triggerEdited || JSON.stringify(orig.txIds) !== JSON.stringify(set.txIds)
          || orig.enabled !== set.enabled || viaChanged || fbChanged)) {
        wentOut = true;
        return false;
      }
      const freshWasEnabled = fset.enabled;
      for (const k of ['label', 'txIds', 'trigger', 'triggerState', 'enabled', 'history']) {
        if (JSON.stringify(set[k]) !== JSON.stringify(orig[k])) fset[k] = set[k];
      }
      // Disarming or editing the trigger or members clears the fired mark
      // (see the release loop): these are the owner's explicit stops.
      if (fset.firedAt && (!fset.enabled || triggerEdited || JSON.stringify(orig.txIds) !== JSON.stringify(set.txIds))) {
        delete fset.firedAt;
        delete fset.firedRuleTypes;
      }
      // A removed member is deleted.
      if (removedIds.length) f.bitcoin.txs = (f.bitcoin.txs || []).filter((t) => !removedIds.includes(t.id));
      if (viaChanged || fbChanged) {
        for (const t of (f.bitcoin.txs || []).filter((x) => (fset.txIds || []).includes(x.id) && !isStale(x))) {
          if (viaChanged) t.broadcastVia = wantVia;
          if (fbChanged) t.publicFallbackDays = wantFb;
        }
      }
      syncCheckinFreeze(fset, f, now);
      const fsetCheckinThresholds = store.triggerOf(fset).rules.filter((r) => r.type === 'checkin').map((r) => r.params.thresholdDays);
      // Arming, or changing the trigger of an armed set, inside the
      // check-in danger zone resets the check-in, as adding does: else a
      // shortened or new check-in rule could fire on the next tick.
      const arming = body.enabled === true && freshWasEnabled === false;
      if ((arming || (triggerEdited && fset.enabled))
          && fsetCheckinThresholds.length > 0
          && inDangerZone(f, now, Math.min(...fsetCheckinThresholds), checkinLiveOffsetMs(fset, now))) {
        resetCheckin(f, now, arming ? 'arm-reset' : 'edit-reset');
        checkinReset = true;
      }
    });
    if (wentOut) return sendError(res, 400, 'a transaction in the set went out while saving — only its label can change now');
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
    const action = summaryAction(results);
    return sendJson(res, 200, { ok: true, action, results });
  }
  return NEXT;
};
