'use strict';
// Standby — trigger text + serve shaping.
const store = require('./store');
const { validPublicFallbackDays } = require('./util');

// Trigger presentation helpers (shapes in lib/store.js; evaluation in
// lib/rules.js).

// The short label for a trigger type, as shown in the readiness
// pills and the trigger subcard ("TRIGGER · BTC price").
function triggerLabel(trigger) {
  if (!trigger || typeof trigger !== 'object') return 'Check-in';
  switch (trigger.type) {
    case 'checkin': return 'Check-in';
    case 'price': return 'BTC price';
    case 'utxo': return 'UTXO';
    case 'manual': return 'Manual';
    case 'blockheight': return 'Block height';
    case 'setdate': return 'Set date';
    case 'feemarket': return 'Fee market';
    default: return 'Check-in';
  }
}

// The condition in plain words ("Fires when BTC price ≥ $150,000"). A one-
// rule set reads as its rule; a multi-rule set joins them with AND / OR.
function triggerConditionText(trigger) {
  const set = toTriggerSet(trigger);
  if (set.rules.length === 1) return singleTriggerConditionText(set.rules[0]);
  const joiner = set.op === 'AND' ? ' AND ' : ' OR ';
  return 'Fires when ' + set.rules.map(ruleConditionShort).join(joiner);
}

// A rule set from a single rule or a set; anything else falls back to the
// default set.
function toTriggerSet(input) {
  if (input && typeof input === 'object' && !Array.isArray(input) && Array.isArray(input.rules)
      && (input.op === 'AND' || input.op === 'OR')) return input;
  const r = store.normalizeRule(input);
  return r.trigger ? { op: 'OR', rules: [r.trigger] } : store.defaultTriggerSet();
}

// One rule's condition without the "Fires when" lead — the piece a
// multi-rule condition joins with AND / OR.
function ruleConditionShort(rule) {
  const t = (rule && rule.type) ? rule : store.defaultTrigger();
  switch (t.type) {
    case 'checkin':
      return "you don't check in for " + t.params.thresholdDays + (t.params.thresholdDays === 1 ? ' day' : ' days');
    case 'price':
      return 'BTC price ' + (t.params.op === '>=' ? '≥' : '≤') + ' $' + t.params.value.toLocaleString('en-US');
    case 'utxo': {
      const parts = String(t.params.outpoint || '').split(':');
      const confs = (t.params.confirmations === 0) ? 0 : (t.params.confirmations || 1);
      const suffix = confs === 0 ? ' (unconfirmed)' : (confs === 1 ? '' : ' (' + confs + ' confirmations)');
      return 'UTXO ' + (parts[0] || '').slice(0, 4) + '…:' + (parts[1] || '') + ' is spent' + suffix;
    }
    case 'manual':
      return 'never — manual only';
    case 'blockheight':
      return 'the chain reaches block ' + Number(t.params.targetHeight).toLocaleString('en-US');
    case 'setdate': {
      const d = new Date(t.params.fireAt);
      const shown = Number.isFinite(d.getTime()) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : String(t.params.fireAt);
      return 'the date ' + shown + ' is reached';
    }
    case 'feemarket':
      return 'tx fees are ' + (t.params.direction === 'above' ? '>= ' : '<= ') + Number(t.params.maxFeeRate).toLocaleString('en-US') + ' sat/vB';
    default:
      return '';
  }
}

// One rule's condition in full.
function singleTriggerConditionText(trigger) {
  const t = (trigger && trigger.type) ? trigger : store.defaultTrigger();
  switch (t.type) {
    case 'checkin':
      return "Fires when you don't check in for " + t.params.thresholdDays + (t.params.thresholdDays === 1 ? ' day' : ' days');
    case 'price':
      return 'Fires when BTC price ' + (t.params.op === '>=' ? '≥' : '≤') + ' $' + t.params.value.toLocaleString('en-US');
    case 'utxo': {
      const parts = String(t.params.outpoint || '').split(':');
      // The UTXO confirmation mode in words: the default (1) reads "is
      // spent"; 0 and N > 1 say so.
      const confs = (t.params.confirmations === 0) ? 0 : (t.params.confirmations || 1);
      const suffix = confs === 0 ? ' (unconfirmed)' : (confs === 1 ? '' : ' (' + confs + ' confirmations)');
      return 'Fires when UTXO ' + (parts[0] || '').slice(0, 4) + '…:' + (parts[1] || '') + ' is spent' + suffix;
    }
    case 'manual':
      return 'Never fires — manual only';
    case 'blockheight':
      return 'Fires when the chain reaches block ' + Number(t.params.targetHeight).toLocaleString('en-US');
    case 'setdate': {
      const d = new Date(t.params.fireAt);
      const shown = Number.isFinite(d.getTime()) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : String(t.params.fireAt);
      return 'Fires on ' + shown;
    }
    case 'feemarket':
      return 'Fires when tx fees are ' + (t.params.direction === 'above' ? '>= ' : '<= ') + Number(t.params.maxFeeRate).toLocaleString('en-US') + ' sat/vB';
    default:
      return '';
  }
}

// The rule types stamped on a release record: those that fired, or the
// tx's set's current types when nothing fired (manual broadcast, dry run,
// refresh); several join with '+'.
function releaseTriggerFor(state, tx, firedRuleTypes) {
  const types = (Array.isArray(firedRuleTypes) && firedRuleTypes.length)
    ? firedRuleTypes
    : store.triggerTypesOf(store.setOfTxId(state, tx.id) || {});
  return types.join('+');
}

// The tx's rule types, joined — the per-result `trigger` field on a
// release check (one rule reads as its type, as before).
function triggerTypesLabel(tx) {
  return store.triggerTypesOf(tx).join('+');
}

// setOfTx: the one set a tx belongs to; setMembers: a set's txs in its
// order.
function setOfTx(state, txId) {
  return store.setOfTxId(state, txId);
}
function setMembers(state, set) {
  const txs = state.bitcoin.txs || [];
  return (set.txIds || []).map((id) => txs.find((t) => t.id === id)).filter(Boolean);
}

// When a Slipstream tx's public fallback fires, or null:
// (a) accepted by MARA: from release.submittedAt (changing the duration
// re-times from it)
// (b) still release-due because submits keep failing: from
// slipstreamFirstAttemptAt (no attempt yet, no deadline)
// By design, the anchor is not cleared by a later check-in, a grace, a
// trigger edit or a clock problem: once a set has fired and a release has
// begun, the decision to send stands, and Slipstream is only the first
// route tried. Disarming the set before the deadline is the way to stop a
// fallback that was never submitted.
function fallbackDeadline(tx) {
  if (!tx || tx.broadcastVia !== 'slipstream') return null;
  const days = validPublicFallbackDays(tx.publicFallbackDays);
  if (days === null) return null;
  let anchor = null;
  if (tx.release && tx.release.status === 'submitted-slipstream' && tx.release.submittedAt) {
    anchor = tx.release.submittedAt;
  } else if (tx.slipstreamFirstAttemptAt) {
    anchor = tx.slipstreamFirstAttemptAt;
  } else {
    return null;
  }
  const at = new Date(anchor).getTime();
  if (Number.isNaN(at)) return null;
  return new Date(at + days * 86400000);
}

// The tx as served: with its set's id, and its set's arm, trigger and
// slices (read-only here: they belong to the set). A one-rule trigger is
// served as its single rule with a flat slice, a multi-rule one as the set
// with the per-rule array.
function serveTx(tx, state) {
  if (!tx || typeof tx !== 'object') return tx;
  const set = state ? store.setOfTxId(state, tx.id) : null;
  if (!set) return { ...tx, setId: null };
  const trg = store.triggerOf(set);
  return {
    ...tx,
    // A set of one is its transaction: its trail is the set's.
    history: set.txIds.length === 1 ? (set.history || []) : tx.history,
    setId: set.id,
    enabled: set.enabled !== false,
    trigger: store.serveTrigger(trg),
    triggerState: store.serveTriggerState(trg, set.triggerState),
  };
}
function serveTxs(txs, state) {
  return (txs || []).map((t) => serveTx(t, state));
}

// The set as served, the same dual shape as serveTx.
function serveSet(set) {
  if (!set || typeof set !== 'object') return set;
  const trg = store.triggerOf(set);
  return {
    ...set,
    trigger: store.serveTrigger(trg),
    triggerState: store.serveTriggerState(trg, set.triggerState),
  };
}
function serveSets(sets) {
  return (sets || []).map(serveSet);
}

module.exports = { triggerLabel, triggerConditionText, toTriggerSet, singleTriggerConditionText, releaseTriggerFor, triggerTypesLabel, setOfTx, setMembers, fallbackDeadline, serveTx, serveTxs, serveSet, serveSets };
