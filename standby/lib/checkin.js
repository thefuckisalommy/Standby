'use strict';
// Standby — check-in keys, grace, vacation, check-in clock.
const store = require('./store');
const rpc = require('./rpc');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { CHECKIN_DIR, DATA_DIR } = require('./config');
const { GRACE_DURATION_DAYS, GRACE_OFFLINE_DAYS, days } = require('./util');

// State as served: a deep copy without the check-in key hashes or RPC
// passwords (the UI never needs them). Only the backup carries them, so a
// restore keeps working.
function sanitizeState(state) {
  const copy = JSON.parse(JSON.stringify(state));
  if (Array.isArray(copy.checkinKeys)) copy.checkinKeys = copy.checkinKeys.map(publicCheckinKey);
  if (copy.settings) {
    for (const key of ['primaryRpc', 'secondaryRpc']) copy.settings[key] = rpc.publicSetting(copy.settings[key]);
  }
  return copy;
}

// Check-in API keys. A key authorizes exactly one thing: recording a
// check-in through the receiver, which has no route to the transactions.
// - The plaintext key is returned once and never stored; only its SHA-256
//   hash is kept.
// - Hashes are published to the receiver in CHECKIN_DIR/keys.json, read
//   fresh per request, so a revocation is immediate.
// - The receiver writes CHECKIN_DIR/last.json; mergeExternalCheckin folds
//   a newer timestamp into the clock like POST /api/checkin (clearing
//   cycle records, never a stale one). Idempotent.
function hashCheckinKey(plain) {
  return crypto.createHash('sha256').update(plain, 'utf8').digest('hex');
}

function newCheckinKeyId() {
  return 'key_' + crypto.randomBytes(4).toString('hex');
}

// The key as listed to the UI: everything except the hash.
function publicCheckinKey(k) {
  return { id: k.id, label: k.label, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt || null };
}

function writeReceiverKeys(state) {
  try {
    fs.mkdirSync(CHECKIN_DIR, { recursive: true });
    const doc = {
      revision: crypto.randomBytes(16).toString('hex'),
      keys: (state.checkinKeys || []).map((k) => ({ id: k.id, label: k.label, hash: k.hash })),
    };
    const file = path.join(CHECKIN_DIR, 'keys.json');
    try {
      const current = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (current.revision && JSON.stringify(current.keys) === JSON.stringify(doc.keys)) return true;
    } catch { /* Publish a complete replacement below. */ }
    // Durable write: a lost keys.json write could revive a revoked key or
    // lose a new one.
    store.writeFileDurable(file, JSON.stringify(doc, null, 2) + '\n');
    return true;
  } catch (e) {
    // No shared directory (bare run, no receiver): the keys are inert. If
    // it exists, a failed write would leave a revoked key valid, so say so
    // loudly.
    if (fs.existsSync(CHECKIN_DIR)) {
      console.error('Standby: ERROR: could not update the receiver key list (' + path.join(CHECKIN_DIR, 'keys.json') + '): ' + e.message
        + ' — a key created or revoked just now is NOT in effect at the receiver until this is fixed.');
    }
  }
  return false;
}

// Read the receiver's keys.json: 'missing', 'ok' or 'error' (like
// readExternalCheckin). Only entries with a string id and hash count.
function readReceiverKeys() {
  const file = path.join(CHECKIN_DIR, 'keys.json');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { status: 'missing', keys: [] };
    return { status: 'error', error: e.message, keys: [] };
  }
  try {
    const doc = JSON.parse(raw);
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.keys)) {
      return { status: 'error', error: 'keys.json is not a key list', keys: [] };
    }
    return {
      status: 'ok',
      revision: typeof doc.revision === 'string' ? doc.revision : null,
      keys: doc.keys.filter((k) => k && typeof k.id === 'string' && typeof k.hash === 'string'),
    };
  } catch (e) {
    return { status: 'error', error: e.message, keys: [] };
  }
}

// Confirm the published revision; local revocation takes effect immediately.
function receiverKeysConfirmed(state) {
  const current = readReceiverKeys();
  const desired = (state.checkinKeys || []).map((k) => ({ id: k.id, label: k.label, hash: k.hash }));
  if (current.status !== 'ok' || !current.revision || JSON.stringify(current.keys) !== JSON.stringify(desired)) return false;
  try {
    const ack = JSON.parse(fs.readFileSync(path.join(CHECKIN_DIR, 'keys-ack.json'), 'utf8'));
    return ack.revision === current.revision;
  } catch { return false; }
}

async function waitForReceiverKeys(state) {
  for (let i = 0; i < 15; i++) {
    if (receiverKeysConfirmed(state)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return receiverKeysConfirmed(state);
}

// Startup warnings from the key-store check, kept for this process, served
// on GET /api/state, deduped by code.
const startupWarnings = [];
function addStartupWarning(code, message) {
  if (startupWarnings.some((w) => w.code === code)) return;
  startupWarnings.push({ code, message, at: new Date().toISOString() });
}

// Startup key-store check (keys live in state and in the receiver's
// keys.json):
// - state has keys, receiver missing or different: rewrite the receiver
//   file from state and log it
// - state empty, receiver has keys: publish the empty list and warn;
//   restoring lost keys is the owner's call
// - state empty, a backup has keys: warn, naming the backup
// If both sides lost the keys, the daily backups are the recovery.
function verifyCheckinKeyStore() {
  try {
    const state = store.loadState(DATA_DIR);
    const stateKeys = Array.isArray(state.checkinKeys) ? state.checkinKeys : [];
    const recv = readReceiverKeys();
    const sameKeys = (a, b) => {
      if (a.length !== b.length) return false;
      const byId = new Map(a.map((k) => [k.id, k.hash]));
      return b.every((k) => byId.get(k.id) === k.hash);
    };
    if (stateKeys.length > 0) {
      if (recv.status !== 'ok' || !sameKeys(stateKeys, recv.keys)) {
        if (!writeReceiverKeys(state)) {
          addStartupWarning('receiver-keys-write-failed', 'Receiver key synchronization failed. Revoked keys cannot reset Standby’s clock; receiver confirmation is pending.');
          return;
        }
        const why = recv.status === 'missing' ? 'missing'
          : recv.status === 'error' ? 'unreadable (' + recv.error + ')' : 'out of sync with state';
        const msg = 'Standby: receiver keys.json was ' + why + '; rewrote it from state (' + stateKeys.length + ' key(s))';
        console.warn(msg);
        addStartupWarning('receiver-keys-rewritten', msg);
      }
      return;
    }
    // State has no keys.
    if (recv.status === 'ok' && recv.keys.length > 0) {
      const msg = 'Standby: state has no check-in keys but the receiver still lists ' + recv.keys.length
        + ' key(s); publishing the empty active key list. Restore a backup manually if the keys were lost';
      writeReceiverKeys(state);
      console.warn(msg);
      addStartupWarning('receiver-keys-orphaned', msg);
    }
    const backup = store.findBackupWithKeys(DATA_DIR);
    if (backup) {
      const msg = 'Standby: state has no check-in keys, but backup ' + backup.file + ' holds ' + backup.count
        + ' key(s); recovery is a manual decision — restore that backup if the keys were lost';
      console.warn(msg);
      addStartupWarning('keys-in-backup', msg);
    }
  } catch (e) {
    console.error('Standby: startup check-in key verification failed:', e.message);
  }
}

// Read the receiver's last check-in: 'missing' (no file: not an error),
// 'ok', or 'error' (exists but unreadable: a check-in may be hidden there,
// so no release while it stands). Missing is decided by ENOENT, not
// existsSync, which is also false on EACCES.
function readExternalCheckin() {
  const file = path.join(CHECKIN_DIR, 'last.json');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { status: 'missing' };
    return { status: 'error', error: e.message };
  }
  try {
    const doc = JSON.parse(raw);
    if (!doc || typeof doc !== 'object' || typeof doc.lastCheckinAt !== 'string') {
      return { status: 'error', error: 'last.json is not a check-in record' };
    }
    const at = new Date(doc.lastCheckinAt);
    if (Number.isNaN(at.getTime())) return { status: 'error', error: 'last.json check-in time is not a valid date' };
    const entry = (keyId, e) => ({
      at: new Date(e.lastCheckinAt), raw: e.lastCheckinAt, keyId,
      keyLabel: typeof e.label === 'string' ? e.label : null,
      sourceIp: typeof e.sourceIp === 'string' ? e.sourceIp : null,
    });
    // Every key's latest check-in (byKey), else the single newest one.
    const entries = (doc.byKey && typeof doc.byKey === 'object' && !Array.isArray(doc.byKey))
      ? Object.entries(doc.byKey).filter(([, e]) => e && typeof e.lastCheckinAt === 'string' && !Number.isNaN(new Date(e.lastCheckinAt).getTime()))
        .map(([id, e]) => entry(id, e))
      : [entry(typeof doc.keyId === 'string' ? doc.keyId : null, doc)];
    return { status: 'ok', entries };
  } catch (e) {
    return { status: 'error', error: e.message };
  }
}

// Fold a newer receiver check-in into the clock. true when applied (saved
// and logged); false for nothing to apply (missing, more than 5 minutes in
// the future, or not newer); 'error' when unreadable. Release callers must
// treat 'error' as do not proceed.
function mergeExternalCheckin(state, now) {
  const read = readExternalCheckin();
  if (read.status === 'error') return 'error';
  if (read.status === 'missing') return false;
  // State is authoritative even if publication to the receiver failed:
  // the newest check-in by a key the app still holds counts.
  const active = new Set((state.checkinKeys || []).map((k) => k.id));
  const ext = read.entries
    .filter((e) => e.keyId && active.has(e.keyId) && e.at.getTime() <= now.getTime() + 5 * 60 * 1000)
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (!ext) return false;
  const last = state.checkin.lastCheckinAt ? new Date(state.checkin.lastCheckinAt) : null;
  if (last && ext.at.getTime() <= last.getTime()) return false;
  state.checkin.lastCheckinAt = ext.raw;
  state.checkin.totalCheckins += 1;
  startCheckinCycle(state, now, true);
  if (ext.keyId) {
    const k = (state.checkinKeys || []).find((x) => x.id === ext.keyId);
    if (k) k.lastUsedAt = ext.raw;
  }
  store.saveState(DATA_DIR, state);
  store.appendCheckin(DATA_DIR, { ts: ext.raw, method: 'api-key', keyId: ext.keyId, keyLabel: ext.keyLabel, sourceIp: ext.sourceIp || null });
  return true;
}

// Grace period: state.grace = { graceUntil (null = until resumed),
// triggeredAt, offlineGapDays }. Set on an offline gap past
// graceOfflineDays, or by the check-in outage leg in applyGrace; never
// while one is active; cleared only by expiry or POST /api/grace/resume,
// not by a check-in. It holds every trigger type and does not push check-
// in due dates out. graceEnabled false (or a stored duration of 0) means
// no grace at all.
function graceIsEnabled(settings) {
  const s = settings || {};
  if (s.graceEnabled === false) return false;
  if (s.graceEnabled === undefined && s.graceDurationDays === 0) return false;
  return true;
}
function graceStatus(state, now) {
  const g = (state && state.grace && typeof state.grace === 'object') ? state.grace : null;
  if (!g || !g.triggeredAt) return null;
  // Disabling offline grace does not cancel a recovery hold.
  if (g.reason !== 'recovery' && !graceIsEnabled(state.settings)) return null;
  if (g.graceUntil && now.getTime() > new Date(g.graceUntil).getTime()) return null;
  return {
    active: true,
    reason: g.reason || 'offline',
    recoveredFrom: g.reason === 'recovery' ? g.recoveredFrom || null : null,
    indefinite: !g.graceUntil,
    graceUntil: g.graceUntil || null,
    triggeredAt: g.triggeredAt,
    offlineGapDays: (typeof g.offlineGapDays === 'number') ? g.offlineGapDays : null,
  };
}
function isGraceActive(state, now) {
  return graceStatus(state, now) !== null;
}
// Start a grace when the app was offline longer than graceOfflineDays: one
// rule for every trigger type, check-in included. The grant is
// graceDurationDays. Runs on evaluation, on state and status reads and on
// the full tick, so a returning app notices the gap before anything fires.
// Returns true when it set one.
function applyGrace(state, now) {
  if (isGraceActive(state, now)) return false;
  const online = state.checkin && state.checkin.lastOnlineAt ? new Date(state.checkin.lastOnlineAt) : null;
  if (!online || Number.isNaN(online.getTime())) return false;
  const s = state.settings || {};
  if (!graceIsEnabled(s)) return false; // grace disabled: never set one
  const offlineDays = (typeof s.graceOfflineDays === 'number' && GRACE_OFFLINE_DAYS.includes(s.graceOfflineDays)) ? s.graceOfflineDays : 7;
  const gapMs = now.getTime() - online.getTime();
  const activates = gapMs > offlineDays * 86400000;
  if (!activates) return false;
  const durationDays = (s.graceDurationDays === null) ? null
    : ((typeof s.graceDurationDays === 'number' && GRACE_DURATION_DAYS.includes(s.graceDurationDays)) ? s.graceDurationDays : 7);
  if (durationDays === 0) return false; // grace disabled: never set one
  state.grace = {
    graceUntil: durationDays === null ? null : new Date(now.getTime() + durationDays * 86400000).toISOString(),
    triggeredAt: now.toISOString(),
    offlineGapDays: Math.floor(gapMs / 86400000),
  };
  return true;
}

// The danger zone: the last 25% of a check-in window (past due included),
// measured from the effective last check-in (liveOffsetMs is the tx's
// frozen time). Arming, adding or shortening inside it resets the check-in
// instead of letting a due release fire.
function inDangerZone(state, now, thresholdDays, liveOffsetMs) {
  if (!state.checkin.lastCheckinAt || !thresholdDays || thresholdDays <= 0) return false;
  const thresholdMs = thresholdDays * 86400000;
  const off = (typeof liveOffsetMs === 'number' && Number.isFinite(liveOffsetMs) && liveOffsetMs >= 0) ? liveOffsetMs : 0;
  const dueMs = new Date(state.checkin.lastCheckinAt).getTime() + off + thresholdMs;
  return (dueMs - now.getTime()) <= 0.25 * thresholdMs;
}

// Reset the check-in clock when the owner is present and about to let a
// due release fire (arming, adding or shortening into the danger zone).
// Restarts at now and records it in the check-in history; never touches a
// release record.
function resetCheckin(state, now, method) {
  state.checkin.lastCheckinAt = now.toISOString();
  state.checkin.totalCheckins += 1;
  state.checkin.lastOnlineAt = now.toISOString();
  // The clock restarts now (records are kept: this is not a check-in by
  // the owner).
  startCheckinCycle(state, now, false);
  store.appendCheckin(DATA_DIR, { ts: now.toISOString(), method });
}

// A new check-in cycle for every set with a check-in rule: frozen time is
// wiped (it would push the effective check-in into the future) and a
// still-inactive set is re-marked from now. With clearRecords (a real
// check-in), its transactions' check-in records are cleared too. Kept:
// stale (spent inputs are a fact), with MARA (a check-in cannot recall
// it), and records of other rules (a failed price release keeps its
// retry wait).
function checkinClears(release) {
  if (!release) return false;
  if (release.status === 'stale' || release.status === 'submitted-slipstream') return false;
  return typeof release.trigger !== 'string' || release.trigger.split('+').includes('checkin');
}
function startCheckinCycle(state, now, clearRecords) {
  for (const s of (state.bitcoin.sets || [])) {
    if (!store.hasTriggerType(s, 'checkin')) continue;
    // A set that has fired keeps its records (and their retry wait): a
    // check-in does not stop it.
    if (clearRecords && !s.firedAt) {
      for (const t of (state.bitcoin.txs || [])) {
        if ((s.txIds || []).includes(t.id) && checkinClears(t.release)) t.release = null;
      }
    }
    s.checkinOffsetMs = 0;
    s.checkinInactiveSince = null;
  }
  for (const s of (state.bitcoin.sets || [])) syncCheckinFreeze(s, state, now);
}

// The check-in freeze: inactive time (disarmed, including Global Disarm,
// or on vacation) does not count. One per-tx offset covers every cause, so
// overlapping causes count once:
// - checkinOffsetMs: banked inactive time
// - checkinInactiveSince: start of the open inactive period, or null
// checkinLiveOffsetMs is the total right now; syncCheckinFreeze runs on
// every active/inactive transition, and does not restart an already-open
// period.
function checkinLiveOffsetMs(tx, now) {
  const base = (typeof tx.checkinOffsetMs === 'number' && Number.isFinite(tx.checkinOffsetMs) && tx.checkinOffsetMs >= 0) ? tx.checkinOffsetMs : 0;
  if (typeof tx.checkinInactiveSince === 'string' && tx.checkinInactiveSince) {
    const since = new Date(tx.checkinInactiveSince).getTime();
    if (Number.isFinite(since)) return base + Math.max(0, now.getTime() - since);
  }
  return base;
}
function syncCheckinFreeze(tx, state, now) {
  if (!store.hasTriggerType(tx, 'checkin')) return;
  const inactive = !tx.enabled || !!state.settings.vacationMode;
  if (inactive) {
    if (!tx.checkinInactiveSince) tx.checkinInactiveSince = now.toISOString();
  } else if (tx.checkinInactiveSince) {
    const since = new Date(tx.checkinInactiveSince).getTime();
    if (Number.isFinite(since)) {
      tx.checkinOffsetMs = checkinLiveOffsetMs(tx, now);
    }
    tx.checkinInactiveSince = null;
  }
}

// A dated vacation ends after vacationUntil (local time); an indefinite
// one never expires on its own. On expiry the freeze is banked so the days
// away never count. Returns true when it ended one.
function vacationEndMs(vacationUntil) {
  if (typeof vacationUntil !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(vacationUntil)) return null;
  const y = Number(vacationUntil.slice(0, 4));
  const m = Number(vacationUntil.slice(5, 7));
  const d = Number(vacationUntil.slice(8, 10));
  const end = new Date(y, m - 1, d + 1); // local midnight starting the day after the last away day
  return Number.isNaN(end.getTime()) ? null : end.getTime();
}
function expireVacation(state, now) {
  const s = state.settings;
  if (!s.vacationMode) return false;
  const endMs = vacationEndMs(s.vacationUntil);
  if (endMs === null) return false; // indefinite — holds until the owner says they're back
  if (now.getTime() < endMs) return false;
  s.vacationMode = false;
  s.vacationUntil = null;
  for (const s of (state.bitcoin.sets || [])) syncCheckinFreeze(s, state, now);
  return true;
}

// The pure check-in clock at a threshold: state 'not-started', 'on-track'
// or 'release-due', windowDays and daysSince (display). The decision
// compares real timestamps, not floored days. The grace never pushes the
// due out (a held past-due rule reads 'grace' elsewhere); heldMs and
// heldActive stay in the shape for older readers.
function checkinClock(state, now, thresholdDays, liveOffsetMs) {
  const last = state.checkin.lastCheckinAt ? new Date(state.checkin.lastCheckinAt) : null;
  if (!last || !thresholdDays || thresholdDays <= 0) {
    return { dueMs: null, heldMs: null, heldActive: false, effectiveDueMs: null, nextDue: null, windowDays: null, daysSince: null, state: 'not-started' };
  }
  // Measured from the effective last check-in (real plus frozen time); due
  // and window shift together, so the window stays the threshold.
  const off = (typeof liveOffsetMs === 'number' && Number.isFinite(liveOffsetMs) && liveOffsetMs >= 0) ? liveOffsetMs : 0;
  const effLast = new Date(last.getTime() + off);
  const d = Math.max(0, days(effLast, now));
  const dueMs = effLast.getTime() + thresholdDays * 86400000;
  const nextDue = new Date(dueMs).toISOString();
  // The bar's window in whole days, from the effective last check-in to
  // the due.
  const windowDays = Math.max(1, Math.round((dueMs - effLast.getTime()) / 86400000));
  const st = now.getTime() < dueMs ? 'on-track' : 'release-due';
  return { dueMs, heldMs: null, heldActive: false, effectiveDueMs: dueMs, nextDue, windowDays, daysSince: d, state: st };
}

// A tx whose fate is decided gets no check-in bar: broadcast, or recorded
// stale, Slipstream-pending or broadcast. Failed and conflict txs are
// still owed a broadcast and keep theirs.
function txSettledOrPending(t) {
  if (t.broadcasted) return true;
  const rs = t.release && t.release.status;
  return rs === 'stale' || rs === 'submitted-slipstream' || rs === 'broadcast';
}
// The check-in status served to the UI. Each armed check-in rule has its
// own countdown (checkinTxs: one entry per active check-in rule, with its
// threshold, days, due and state); a disarmed one keeps a frozen bar. The
// top-level state, due and window come from armed entries only:
// 'not-started', 'on-track', 'release-due', 'grace' (past due but held:
// nothing can fire, and the due is not pushed out) or 'broadcasted' once a
// release has finished and no armed check-in set is still counting down
// (a failed one keeps it due).
// A check-in clears the cycle records, so it returns to on-track.
function checkinStatus(state, now) {
  const s = state.settings;
  const last = state.checkin.lastCheckinAt ? new Date(state.checkin.lastCheckinAt) : null;
  const txs = state.bitcoin.txs || [];
  const sets = state.bitcoin.sets || [];
  const membersOf = (set) => txs.filter((t) => (set.txIds || []).includes(t.id));
  const checkinSets = sets.filter((set) => store.hasTriggerType(set, 'checkin'));
  // One entry per check-in rule of each set still live (each with its
  // transactions, ruleIndex, label, arm state and offset).
  const checkinTxs = [];
  for (const set of checkinSets) {
    const members = membersOf(set);
    if (!members.length || members.every(txSettledOrPending)) continue;
    store.triggerOf(set).rules.forEach((rule, ruleIndex) => {
      if (rule.type !== 'checkin') return;
      const th = rule.params.thresholdDays;
      const off = checkinLiveOffsetMs(set, now);
      if (!last) {
        checkinTxs.push({ id: set.id, txIds: [...set.txIds], label: set.label || '', ruleIndex, thresholdDays: th, daysSince: 0, windowDays: th, nextDue: null, state: 'not-started', enabled: !!set.enabled });
        return;
      }
      const clock = checkinClock(state, now, th, off);
      // Past due while a grace is active reads 'grace', not 'release-due'
      // — the rule is held, it cannot fire. An armed set that has fired is
      // still sending (see the release loop): due, whatever the clock,
      // check-in, grace or vacation say.
      const fired = !!(set.enabled && typeof set.firedAt === 'string' && set.firedAt);
      const st = fired ? 'release-due' : (isGraceActive(state, now) && clock.state === 'release-due') ? 'grace' : clock.state;
      checkinTxs.push({ id: set.id, txIds: [...set.txIds], label: set.label || '', ruleIndex, thresholdDays: th, daysSince: clock.daysSince, windowDays: clock.windowDays, nextDue: clock.nextDue, state: st, enabled: !!set.enabled, fired });
    });
  }
  // The top level comes from armed entries only; with none armed, due is
  // null and daysSince is the first disarmed entry's frozen count.
  const armedEntries = checkinTxs.filter((c) => c.enabled);
  const nextDue = armedEntries.reduce((acc, c) => (!c.nextDue ? acc : (!acc || c.nextDue < acc ? c.nextDue : acc)), null);
  const soonest = armedEntries.find((c) => c.nextDue === nextDue);
  const base = {
    daysSince: soonest ? soonest.daysSince : (checkinTxs.length ? checkinTxs[0].daysSince : (last ? days(last, now) : null)),
    nextDue,
    windowDays: soonest ? soonest.windowDays : null,
    checkinTxs,
  };
  if (armedEntries.some((c) => c.fired)) return { ...base, state: 'release-due', label: 'Release due' };
  if (s.vacationMode) {
    return { ...base, state: 'vacation', label: 'Vacation mode', vacationUntil: s.vacationUntil || null };
  }
  if (!last) {
    return { ...base, state: 'not-started', label: 'Not started' };
  }
  // A 'failed' record in an armed check-in set keeps the status release-
  // due (it is retried); disarmed, stale and never-attempted ones do not.
  const armedCheckinTxs = checkinSets.filter((set) => set.enabled).flatMap(membersOf);
  const anyFailed = armedCheckinTxs.some((t) => t.release && t.release.status === 'failed');
  // One waiting on MARA means the release is not done, so the status is
  // not 'broadcasted'.
  const anyWaitingMara = armedCheckinTxs.some((t) => t.release && t.release.status === 'submitted-slipstream');
  if (!anyFailed && !anyWaitingMara && !armedEntries.length && checkinSets.flatMap(membersOf).some((t) => t.release && t.release.status === 'broadcast' && t.release.kind === 'release')) {
    return { ...base, state: 'broadcasted', label: 'Broadcasted' };
  }
  // Only armed check-in txs can make the card release-due; during a grace
  // a past-due armed entry makes it 'grace'.
  if (armedEntries.some((c) => c.state === 'grace')) return { ...base, state: 'grace', label: 'Grace period' };
  if (armedEntries.some((c) => c.state === 'release-due')) return { ...base, state: 'release-due', label: 'Release due' };
  return { ...base, state: 'on-track', label: 'On track' };
}

module.exports = { sanitizeState, hashCheckinKey, newCheckinKeyId, publicCheckinKey, writeReceiverKeys, receiverKeysConfirmed, waitForReceiverKeys, startupWarnings, verifyCheckinKeyStore, mergeExternalCheckin, graceStatus, isGraceActive, applyGrace, inDangerZone, resetCheckin, startCheckinCycle, checkinLiveOffsetMs, syncCheckinFreeze, expireVacation, checkinClock, checkinStatus };
