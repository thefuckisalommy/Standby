'use strict';
// The state load, restore from a backup, trigger descriptions, the
// Dashboard, the log, and the Add transaction popup.

// ---------- load & render ----------
// All five reads are independent; fetching them together turns five serial
// round-trips into one (shared with liveRefresh).
function fetchAllState() {
  return Promise.all([
    api('GET', '/api/state'),
    api('GET', '/api/status'),
    api('GET', '/api/checkins'),
    api('GET', '/api/broadcast/log'),
    api('GET', '/api/checkin-keys').catch(function () { return null; }),
  ]);
}
function applyFullLoad(state, status, checkins, blog, keys) {
  S = state;
  apiKeys = keys;
  lastStatus = status;
  lastFetchAt = Date.now();
  renderDashboard(status);
  renderLogs(checkins, blog);
  renderBitcoin();
  renderSettings();
  refreshConfirmations(); // fire-and-forget: the sent lines show the last known count, then update
  lastLiveSignature = liveSignature(S, status, apiKeys);
  syncSetup();
  renderAlerts();
}
async function load() {
  var res = await fetchAllState();
  applyFullLoad(res[0], res[1], res[2], res[3], res[4] === null ? [] : res[4]);
}

// State could not load and nothing was recovered: offer restore or start
// fresh. Only a state-load error shows this; other load failures keep
// the plain notice.
function showStateError(message) {
  stateErrorShown = true;
  $('tabs').style.display = 'none';
  document.querySelectorAll('main section.tab').forEach(function (s) { s.style.display = 'none'; });
  $('state-error-detail').textContent = message;
  $('state-error-card').style.display = '';
}

// Restore, plain or encrypted (Settings and the state-error card): an
// encrypted backup asks for its password, and the server decrypts it.
// Cancelling rejects with 'cancelled', which callers ignore.
function readFileText(file) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.onerror = function () { reject(new Error('could not read the backup file')); };
    reader.readAsText(file);
  });
}
var restorePwPending = null;
function closeRestorePw(err) {
  $('restore-pw-modal').classList.remove('open');
  clearFields(['restore-password']);
  var p = restorePwPending;
  restorePwPending = null;
  if (p && err) p.reject(err);
  return p;
}
function askBackupPassword() {
  return new Promise(function (resolve, reject) {
    restorePwPending = { resolve: resolve, reject: reject };
    $('restore-pw-modal').classList.add('open');
    $('restore-password').focus();
  });
}
$('restore-pw-form').addEventListener('submit', function (ev) {
  ev.preventDefault();
  var pw = $('restore-password').value;
  var p = closeRestorePw(null);
  if (p) p.resolve(pw);
});
$('restore-pw-x').addEventListener('click', function () { closeRestorePw(new Error('cancelled')); });
$('btn-restore-pw-cancel').addEventListener('click', function () { closeRestorePw(new Error('cancelled')); });
async function restoreBackupFile(file) {
  var backup;
  try { backup = JSON.parse(await readFileText(file)); } catch (e) { throw new Error('this is not a Standby backup file (not JSON)'); }
  if (backup && backup.format === 'standby-backup-encrypted') {
    backup.password = await askBackupPassword();
  }
  showRestoreProgress();
  // Old dry-run lines and cached device/update info belong to the old state.
  dryRunResults = {};
  remoteCheckin = null;
  desktopInfo = null;
  updateInfo = null;
  try { return await api('POST', '/api/restore', backup); }
  catch (e) { showRestoreFailed(e.message); throw e; }
}

// The restore pop-out: the logo animates while the restore and its
// node check run (up to a minute), then the pop-out shows the result.
var restoreDone = null;
function setRestoreView(logoCls, title, body, items, actions) {
  $('restore-progress-logo').setAttribute('class', 'logo-loader' + (logoCls ? ' ' + logoCls : ''));
  $('restore-progress-title').textContent = title;
  $('restore-progress-body').textContent = body;
  var list = $('restore-progress-list');
  list.innerHTML = '';
  (items || []).forEach(function (it) {
    var li = document.createElement('li');
    li.textContent = it.text;
    if (it.warn) li.className = 'warn';
    list.appendChild(li);
  });
  list.style.display = items && items.length ? '' : 'none';
  $('restore-progress-body').style.display = body ? '' : 'none';
  $('restore-progress-actions').style.display = actions ? '' : 'none';
}
function showRestoreProgress() {
  restoreDone = null;
  setRestoreView('', 'Restoring backup\u2026', 'Checking each transaction with your node. This can take up to a minute.', null, false);
  $('restore-progress-modal').classList.add('open');
}
function restoreSummary(r) {
  var n = r.restoredTxs || 0;
  var items = [{ text: n + (n === 1 ? ' transaction restored' : ' transactions restored') }];
  if (r.settingsNotice) {
    items.push({ text: 'Restored: ' + r.settingsNotice.restored + '.' });
    items.push({ text: 'Not imported: ' + r.settingsNotice.kept + ' were kept.', warn: true });
  }
  var c = r.recheck;
  if (!c || !n) return items;
  var found = [];
  if (c.broadcast) found.push(c.broadcast + ' already broadcast');
  if (c.stale) found.push(c.stale + ' stale');
  if (found.length) items.push({ text: found.join(', ') + ' \u2014 moved to Archived' });
  if (c.conflict) items.push({ text: c.conflict + ' in conflict (a warning)' });
  var staged = c.checked - c.unchecked - c.broadcast - c.stale;
  if (staged > 0) items.push({ text: staged + ' staged' });
  if (c.unchecked) items.push({ text: c.unchecked + ' not checked \u2014 run Dry-run all later', warn: true });
  return items;
}
function showRestoreResult(r, onDone) {
  restoreDone = onDone || null;
  var partial = !!(r.recheck && r.recheck.unchecked);
  setRestoreView(partial ? 'done partial' : 'done', 'Backup restored', '', restoreSummary(r), true);
}
function showRestoreFailed(message) {
  restoreDone = null;
  setRestoreView('', 'Restore failed', message, null, true);
  $('restore-progress-logo').setAttribute('class', 'logo-loader failed');
}
$('btn-restore-progress-close').addEventListener('click', function () {
  $('restore-progress-modal').classList.remove('open');
  var then = restoreDone;
  restoreDone = null;
  if (then) then();
});
// The short form for the Backup card's message line.
function restoreMessage(r) {
  return restoreSummary(r).map(function (it) { return it.text; }).join(' \u00b7 ') + '.';
}

$('btn-state-restore').addEventListener('click', function () { $('state-restore-file').click(); });

$('state-restore-file').addEventListener('change', async function () {
  var file = $('state-restore-file').files && $('state-restore-file').files[0];
  if (!file) return;
  try {
    var r = await restoreBackupFile(file);
    $('state-restore-file').value = '';
    // Done reloads into the restored app.
    showRestoreResult(r, function () { location.reload(); });
  } catch (e) {
    if (e.message !== 'cancelled') setMsg($('state-error-msg'), e.message, false);
    $('state-restore-file').value = '';
  }
});

$('btn-state-reset').addEventListener('click', function () { openFreshModal(false); });

var PILL_CLASS = {
  'on-track': 'ok', 'release-due': 'bad', 'broadcasted': 'bad',
  'vacation': 'warn', 'not-started': 'muted', 'grace': 'warn',
};

// A rule set { op, rules }. The server serves triggers normalized, a
// one-rule set as its single rule; the set shape is returned.
function triggerSetOf(tx) {
  var t = tx && tx.trigger;
  if (t && Array.isArray(t.rules)) return t;
  return { op: 'OR', rules: [t || { type: 'checkin', params: { thresholdDays: 35 } }] };
}
// Per-rule slices: a flat slice for one rule, or .rules for a multi-rule
// set (lib/rules.js triggerStatusFor). Missing slices read as {}.
function triggerStatesOf(tx) {
  var set = triggerSetOf(tx);
  var ts = tx && tx.triggerStatus;
  if (Array.isArray(ts)) {
    return set.rules.map(function (r, i) { return (ts[i] && typeof ts[i] === 'object') ? ts[i] : {}; });
  }
  if (ts && typeof ts === 'object') {
    if (Array.isArray(ts.rules)) {
      return set.rules.map(function (r, i) { return (ts.rules[i] && typeof ts.rules[i] === 'object') ? ts.rules[i] : {}; });
    }
    return set.rules.map(function (r, i) { return i === 0 ? ts : {}; });
  }
  return set.rules.map(function () { return {}; });
}
// Whether any rule in the set has this type.
function hasRuleType(tx, type) {
  return triggerSetOf(tx).rules.some(function (r) { return r.type === type; });
}
// The smallest check-in threshold in a rule set (the soonest rule), or
// null without one.
function minSetCheckinThreshold(set) {
  var ths = (set.rules || []).filter(function (r) { return r.type === 'checkin'; }).map(function (r) { return r.params.thresholdDays; });
  return ths.length ? Math.min.apply(null, ths) : null;
}
function minCheckinThreshold(tx) {
  return minSetCheckinThreshold(triggerSetOf(tx));
}
// The set's condition: rule conditions joined with AND / OR, dropping
// the "Fires when" prefix after the first.
function triggerSetCondition(tx) {
  var set = triggerSetOf(tx);
  var parts = set.rules.map(function (r) { return triggerCondition(r); });
  if (parts.length <= 1) return parts[0] || '';
  var joiner = set.op === 'AND' ? ' AND ' : ' OR ';
  return parts.map(function (p, i) {
    return i === 0 ? p : p.replace(/^Fires (when|on) /, '');
  }).join(joiner);
}
// A rule's condition in words. UTXO's default (1 confirmation) reads "is
// spent"; 0 and N > 1 say so.
function triggerCondition(trigger) {
  if (trigger.type === 'checkin') return 'Fires when you don\u2019t check in for ' + trigger.params.thresholdDays + ' days';
  if (trigger.type === 'price') return 'Fires when BTC price ' + (trigger.params.op === '>=' ? '≥' : '≤') + ' $' + Number(trigger.params.value).toLocaleString('en-US');
  if (trigger.type === 'utxo') {
    var ucf = (trigger.params.confirmations === 0) ? 0 : (trigger.params.confirmations || 1);
    var usuffix = ucf === 0 ? ' (unconfirmed)' : (ucf === 1 ? '' : ' (' + ucf + ' confirmations)');
    var uparts = String(trigger.params.outpoint).split(':');
    return 'Fires when UTXO ' + uparts[0].slice(0, 6) + '…:' + (uparts[1] || '') + ' is spent' + usuffix;
  }
  if (trigger.type === 'blockheight') return 'Fires when the chain reaches block ' + Number(trigger.params.targetHeight).toLocaleString('en-US');
  if (trigger.type === 'setdate') {
    var sd = new Date(trigger.params.fireAt);
    var shown = isFinite(sd.getTime()) ? sd.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : String(trigger.params.fireAt);
    return 'Fires on ' + shown;
  }
  if (trigger.type === 'feemarket') return 'Fires when tx fees are ' + (trigger.params.direction === 'above' ? '>= ' : '<= ') + Number(trigger.params.maxFeeRate).toLocaleString('en-US') + ' sat/vB';
  return 'Never fires — manual only';
}
// Row 3 of a trigger subcard: the current state in plain words.
function triggerStateLine(trigger, ts) {
  if (trigger.type === 'price') {
    var lp = (ts && typeof ts.lastPrice === 'number' && Number.isFinite(ts.lastPrice)) ? ts.lastPrice : null;
    return lp !== null ? 'BTC price currently $' + lp.toLocaleString('en-US') : 'BTC price currently unknown';
  }
  if (trigger.type === 'checkin') {
    // On track shows days elapsed of the window; other states already
    // name themselves in the reason.
    if (ts && ts.status === 'on-track' && typeof ts.daysSince === 'number' && typeof ts.windowDays === 'number') {
      return ts.daysSince + ' of ' + ts.windowDays + ' days since last check-in';
    }
    return (ts && ts.reason) ? ts.reason : 'No check-in recorded yet';
  }
  if (trigger.type === 'blockheight') {
    var th = (ts && typeof ts.lastTipHeight === 'number' && Number.isFinite(ts.lastTipHeight)) ? ts.lastTipHeight : null;
    return th !== null ? 'Chain at block ' + th.toLocaleString('en-US') + ' of ' + Number(trigger.params.targetHeight).toLocaleString('en-US') : ((ts && ts.reason) ? ts.reason : 'Tip height unknown');
  }
  if (trigger.type === 'feemarket') {
    var ef = (ts && typeof ts.lastEconomyFee === 'number' && Number.isFinite(ts.lastEconomyFee)) ? ts.lastEconomyFee : null;
    return ef !== null ? 'Economy fee currently ' + ef + ' sat/vB' : ((ts && ts.reason) ? ts.reason : 'Fee unknown');
  }
  // UTXO, set date and manual: the reason already states it.
  return (ts && ts.reason) ? ts.reason : 'Not evaluated yet';
}
// Per-rule state pill: Met (green), Not met (muted), Unknown (amber: it
// blocks an AND set), Held (amber); none for a manual rule. Null for no
// pill.
function ruleStatePill(trigger, ts) {
  if (trigger.type === 'manual') return null;
  var st = ts && ts.status;
  if (st === 'manual') return null;
  if (st === 'due' || st === 'release-due') return { text: 'Met', cls: 'ok' };
  if (st === 'grace' || st === 'vacation' || st === 'held') return { text: 'Held', cls: 'warn' };
  if (st === 'unknown' || st === 'not-evaluated' || !st) return { text: 'Unknown', cls: 'warn' };
  return { text: 'Not met', cls: 'muted' };
}
// The UTXO guard note for a confirmation mode (Add and Edit).
function utxoGuardNote(mode, confs) {
  if (mode === 'unconfirmed') return 'Guard: fires on any spend, even unconfirmed — a mempool spend can still be evicted or replaced, so it may fire on a spend that never confirms.';
  if (confs === 1) return 'Guard: only a confirmed spend fires — an unconfirmed (mempool) spend only watches until it confirms.';
  return 'Guard: fires once the spend has ' + confs + ' confirmations — an unconfirmed (mempool) spend only watches until it confirms.';
}
// An ISO time as a datetime-local value in local time ('' if
// unparseable).
function isoToLocalDatetime(iso) {
  var d = new Date(iso);
  if (!isFinite(d.getTime())) return '';
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

// Grace card, shown whenever a grace is active. Copy (keep exactly):
// "Grace period has been activated because the device was offline for 3
// days." / "2 transactions are held by grace, 1 of them would fire now."
// The bar fills as the grace elapses; an indefinite grace has none. The
// live tick calls this too.
function renderGraceCard() {
  var graceCard = $('grace-card');
  if (!graceCard) return;
  graceCard.style.display = graceActive() ? '' : 'none';
  if (!graceActive()) return;
  var g = S.grace;
  var gapDays = (typeof g.offlineGapDays === 'number') ? g.offlineGapDays : 0;
  var gapText = gapDays === 1 ? '1 day' : gapDays + ' days';
  var held = graceHeldTxCount();
  var fire = graceWouldFireTxCount();
  // Built from spans and <b> elements (not innerHTML) so
  // the dynamic values are text, never markup.
  var ts = function (t) { var s = document.createElement('span'); s.textContent = t; return s; };
  var gt = $('grace-text');
  gt.innerHTML = '';
  if (g.reason === 'recovery') {
    gt.appendChild(ts('Standby recovered its saved data from a backup. Automatic releases are held during this recovery grace period. Review your sets and settings before resuming.'));
  } else {
    gt.appendChild(ts('Grace period has been activated because the device was offline for '));
    var b1 = document.createElement('b'); b1.textContent = gapText; gt.appendChild(b1);
    gt.appendChild(ts('.'));
  }
  var gh = $('grace-held');
  gh.innerHTML = '';
  var b2 = document.createElement('b');
  b2.textContent = held === 1 ? '1 transaction' : held + ' transactions';
  gh.appendChild(b2);
  gh.appendChild(ts(held === 1 ? ' is held by grace, ' : ' are held by grace, '));
  var b3 = document.createElement('b');
  b3.textContent = fire === 1 ? '1 of them' : fire + ' of them';
  gh.appendChild(b3);
  gh.appendChild(ts(' would fire now.'));
  // Finite grace bar: "Day N of M" and days left (whole days, so they
  // sum to the duration); under a day reads so plainly.
  var wrap = $('grace-bar-wrap');
  if (g.indefinite) {
    // No bar for an indefinite grace — just the labels row
    // saying when it ends.
    $('grace-bar').style.display = 'none';
    $('grace-bar-day').textContent = '';
    $('grace-bar-left').textContent = 'until you resume';
  } else {
    wrap.style.display = '';
    $('grace-bar').style.display = '';
    var triggeredMs = g.triggeredAt ? new Date(g.triggeredAt).getTime() : NaN;
    var untilMs = g.graceUntil ? new Date(g.graceUntil).getTime() : NaN;
    var durDays = Math.max(1, Math.round(((isFinite(triggeredMs) && isFinite(untilMs)) ? untilMs - triggeredMs : 7 * 86400000) / 86400000));
    var elapsedDays = isFinite(triggeredMs) ? Math.max(0, Math.floor((Date.now() - triggeredMs) / 86400000)) : 0;
    var leftMs = isFinite(untilMs) ? untilMs - Date.now() : 0;
    var leftDays = durDays - elapsedDays;
    var leftText = leftMs < 86400000 ? 'less than a day left'
      : (leftDays === 1 ? '1 day left' : leftDays + ' days left');
    $('grace-bar-day').textContent = 'Day ' + elapsedDays + ' of ' + durDays;
    $('grace-bar-left').textContent = leftText + ' · until ' + fmtGraceDate(g.graceUntil);
    var fillEl = $('grace-bar-fill');
    fillEl.style.width = (Math.min(1, Math.max(0, elapsedDays / durDays)) * 100) + '%';
    fillEl.style.background = 'var(--warn)';
  }
}

// The check-in card head (pill, explainer, last check-in); the live tick
// calls this too.
function renderStatusHead(status) {
  var pill = $('status-pill');
  pill.textContent = status.label;
  pill.className = 'pill ' + (PILL_CLASS[status.state] || 'muted');
  // Every check-in transaction disarmed: nothing will fire, so the card
  // says Disarmed (grey) whatever the clock reads.
  var ckBars = checkinBarsData(status);
  var allOff = ckBars.length > 0 && ckBars.every(function (b) { return b.enabled === false; });
  if (allOff) { pill.textContent = 'Disarmed'; pill.className = 'pill muted'; }
  var ckCard = $('checkin-card');
  if (ckCard) ckCard.classList.toggle('ck-off', allOff);
  // The explainer line only appears when the state needs it.
  var line = $('status-line');
  line.textContent =
    allOff ? 'Every check-in transaction is disarmed, so none will broadcast. Arm one on the Transactions tab to count down again.'
    : status.checkinReadError ? 'Warning: the check-in receiver state could not be read — releases are held until it can be read again.'
    : status.state === 'not-started' ? 'No check-in recorded yet. Tap “Check in” to start the clock.'
    : status.state === 'vacation' ? 'Vacation mode is on' + (status.vacationUntil ? ' until ' + status.vacationUntil : ' until you say you\u2019re back') + '. The check-in countdown is frozen — the days away never count.'
    : status.state === 'grace' ? 'Grace period is active — the release is held until it ends.'
    : status.state === 'broadcasted' ? 'A broadcast went out. Check in to start a new cycle.'
    : status.state === 'release-due' ? 'Release is due — the stored transaction will be broadcast unless you check in.'
    : '';
  line.style.display = line.textContent ? '' : 'none';
  // Last check-in: the date only (each bar has its own elapsed caption
  // and window).
  var lastEl = $('last-checkin');
  lastEl.textContent = status.lastCheckinAt ? fmtDateShort(status.lastCheckinAt) : '—';
}

// Check-in bars as data, one per active check-in rule: from
// status.checkinTxs, or derived for an older server. Shared by the
// render and the live patch.
// The right-hand side of a check-in bar: time left in bold, the due day
// under it ("32 days left" / "Mon 29 Dec"); disarmed, due or held by a
// grace say so instead. Shared by the render, the refresh and the tick.
function fillCkLeft(el, daysSince, windowDays, nextDue, frozen, grace) {
  if (!el) return;
  var left = Math.max(0, windowDays - daysSince);
  var main = frozen ? 'Disarmed' : grace ? 'Held by grace' : left <= 0 ? 'Due now' : left + (left === 1 ? ' day left' : ' days left');
  var sub = frozen ? 'clock paused' : fmtDueDay(nextDue);
  el.textContent = '';
  var b = document.createElement('b');
  b.textContent = main;
  el.appendChild(b);
  if (sub) {
    var s = document.createElement('span');
    s.textContent = sub;
    el.appendChild(s);
  }
}
// The trigger-type class for a readiness condition line: the one type of
// all its rules, or 'multi' when they differ.
function triggerTypeClass(holder) {
  var types = {};
  triggerSetOf(holder).rules.forEach(function (r) { types[r.type] = true; });
  var keys = Object.keys(types);
  return 't-' + (keys.length === 1 ? keys[0] : 'multi');
}

function checkinBarsData(status) {
  var bars = status.checkinTxs || [];
  return bars;
}

var readinessEls = {}; // entry key -> { item, row, pill, feePill }: the readiness row, so the live tick can patch its pills in place. A set of one keys by its transaction's id; a larger set by 'set:' + its id, with its member lines by their tx ids.
// Exchange Status: one row per configured price source, with its last
// price beside its own OK/Failed pill (no overall pill). Shared with the
// live tick.
function renderExchangeRows(status) {
  var hasPriceTx = (S.bitcoin.sets || []).some(function (s) { return hasRuleType(s, 'price'); });
  var exItem = $('readiness-exchange-item');
  if (exItem) exItem.style.display = hasPriceTx ? '' : 'none';
  if (hasPriceTx) {
    var ex = (S.bitcoin && S.bitcoin.exchangeStatus) || { status: 'not-tested', detail: '', sources: [] };
    (ex.sources || []).forEach(function (src, i) {
      var host = $('readiness-exchange-' + (i + 1));
      var pill = $('readiness-exchange-' + (i + 1) + '-status');
      var priceEl = $('readiness-exchange-' + (i + 1) + '-price');
      if (!host || !pill) return;
      host.textContent = src.label || src.provider || '';
      host.title = host.textContent;
      // Checked line: "checked 11:53 PM - $61,392.8" (one refresh time
      // for both sources), or just the time before any price.
      var checked = (S.bitcoin && S.bitcoin.currentPriceAt) ? 'checked ' + fmtCheckedAt(S.bitcoin.currentPriceAt) : '';
      if (priceEl) priceEl.textContent = (src.price != null && Number.isFinite(Number(src.price))) ? (checked ? checked + ' - ' : '') + '$' + Number(src.price).toLocaleString('en-US') : checked;
      if (src.status === 'ok') { pill.textContent = 'OK'; pill.className = 'pill ok'; }
      else if (src.status === 'error') { pill.textContent = 'Failed'; pill.className = 'pill bad'; }
      else { pill.textContent = 'Not tested'; pill.className = 'pill muted'; }
    });
  }
}

// Member line: "Tx N — <txid prefix>…" left, amount right. N is the
// member's position in the set, so it stays put if a member goes stale.
// No pill on member lines.
// A shortened txid that opens the full one (the same pop-out as a
// card's TXID row).
function txidLink(tx) {
  var a = document.createElement('span');
  a.className = 'txid-link';
  a.textContent = shortTxid16(tx.txid);
  a.title = 'Show full TXID';
  a.txRef = tx;
  a.addEventListener('click', function () { showTxidPopout(a.txRef); });
  return a;
}
// A readiness member line's left side: "Tx N — " and the txid link.
// The tick updates the same two spans in place.
function fillMemberLeft(el, tx, index) {
  var pre = el.children[0];
  var link = el.children[1];
  if (!pre) { pre = document.createElement('span'); el.appendChild(pre); }
  pre.textContent = 'Tx ' + index + (tx.txid ? ' \u2014 ' : '');
  if (!tx.txid) return;
  if (!link) { el.appendChild(txidLink(tx)); return; }
  link.textContent = shortTxid16(tx.txid);
  link.txRef = tx;
}
// A transaction line's fee-risk pill, before its amount; none when the
// verdict is unknown. Added, updated or removed in place.
function syncMemberFeePill(entry, tx) {
  var fv = txFeeVerdict(tx);
  if (!fv) {
    if (entry.feePill && entry.feePill.parentNode) entry.feePill.parentNode.removeChild(entry.feePill);
    entry.feePill = null;
    return;
  }
  if (!entry.feePill) {
    entry.feePill = document.createElement('span');
    entry.item.insertBefore(entry.feePill, entry.amt);
  }
  entry.feePill.className = 'pill fee-pill ' + feeVerdictCls(fv);
  entry.feePill.textContent = feePillText(fv);
}
function readinessMemberAmt(tx) {
  var sats = (tx.totalOutSats === null || tx.totalOutSats === undefined) ? '' : String(tx.totalOutSats);
  return /^\d+$/.test(sats) ? fmtBtc(sats) + ' BTC' : '';
}

// How a tx is named elsewhere: a set member as '"<set label>" - Tx N'
// (same numbering as the readiness lines); a standalone tx by its label,
// else its short txid. Never 'Untitled transaction' in practice.
// txRefName is the quoted form.
function shortTxid16(txid) {
  var s = String(txid || '');
  return s ? s.slice(0, 16) + (s.length > 16 ? '\u2026' : '') : '';
}
// A transaction's name, as served (lib/store.js memberTag); txRefName
// quotes a lone one.
function txDisplayName(tx) {
  return (tx && tx.name) || 'Untitled transaction';
}
function txRefName(tx) {
  var set = tx && setOfTxId(tx.id);
  return set && set.txIds.length > 1 ? txDisplayName(tx) : '"' + txDisplayName(tx) + '"';
}
// A bar is a set's: a set of one is named as its transaction.
function barLabel(b) {
  var set = (S.bitcoin.sets || []).find(function (x) { return x.id === b.id; });
  var members = set ? setMembersOf(set) : [];
  if (members.length === 1) return txDisplayName(members[0]);
  return (set && set.label) || b.label || 'Untitled set';
}

// Readiness entries: one per trigger set, headed by the set's label,
// pill and condition (members have no labels of their own). A set
// appears at its first member's position and only while it has a live
// member.
function readinessEntries() {
  var entries = [];
  var seenSets = {};
  // One row per set, whatever its size, with its transactions under it.
  (S.bitcoin.txs || []).forEach(function (t) {
    var set = setOfTxId(t.id);
    if (!set || seenSets[set.id]) return;
    seenSets[set.id] = true;
    var live = setMembersOf(set).some(function (m) { var ms = txStatus(m); return !ms.settled && !ms.pending; });
    if (live) entries.push({ kind: 'set', set: set });
  });
  return entries;
}

function renderDashboard(status) {
  renderGraceCard();
  // Getting Started shows only while no transaction is staged; archived
  // and pending ones do not count.
  var anyStaged = (S.bitcoin.txs || []).some(function (t) { return !txStatus(t).settled && !txStatus(t).pending; });
  var gsCard = $('getting-started-card');
  if (gsCard) gsCard.style.display = anyStaged ? 'none' : '';
  // The check-in card shows only when an active tx has a check-in rule
  // (armed or disarmed: a disarmed one keeps a frozen bar). A check-in
  // rule never fires before the first check-in, so its clock is started
  // from the card once such a tx exists.
  var anyCheckinActive = (S.bitcoin.sets || []).some(function (s) { return hasRuleType(s, 'checkin') && !setStatus(s).settled && !setStatus(s).pending; });
  var showCheckin = anyCheckinActive;
  $('checkin-card').style.display = showCheckin ? '' : 'none';
  renderStatusHead(status);
  // Per-tx check-in bars, each against its own threshold
  // (status.checkinTxs[].windowDays). Green while over 3/4 of the window
  // remains, amber after, red in the last quarter; overdue is full red.
  // Disarmed bars freeze grey. Past due during a grace reads 'held by
  // grace' in amber, not due.
  var barsEl = $('checkin-tx-bars');
  barsEl.innerHTML = '';
  var bars = checkinBarsData(status);
  // Two check-in rules on one tx: label the bars by rule number.
  var barsById = {};
  bars.forEach(function (b) { barsById[b.id] = (barsById[b.id] || 0) + 1; });
  bars.forEach(function (b) {
    var daysSince = b.daysSince || 0;
    var windowDays = (typeof b.windowDays === 'number' && b.windowDays > 0) ? b.windowDays : (b.thresholdDays || 35);
    var frozen = b.enabled === false;
    var block = document.createElement('div');
    block.className = 'ck-tx' + (frozen ? ' frozen' : '');
    // The live tick finds this bar by tx and rule; its window rides on
    // the element.
    block.dataset.txId = b.id;
    block.dataset.ruleIndex = (typeof b.ruleIndex === 'number') ? b.ruleIndex : 0;
    block.dataset.windowDays = windowDays;
    var label = document.createElement('div');
    label.className = 'ck-tx-label';
    label.textContent = barLabel(b) + ((barsById[b.id] || 0) > 1 && typeof b.ruleIndex === 'number' ? ' \u2014 Rule ' + (b.ruleIndex + 1) : '');
    block.appendChild(label);
    var bar = document.createElement('div');
    bar.className = 'progress';
    var fill = document.createElement('div');
    fill.style.width = (Math.min(1, Math.max(0, daysSince / windowDays)) * 100) + '%';
    var remaining = (windowDays - daysSince) / windowDays;
    fill.style.background = frozen ? 'var(--muted)' : b.state === 'grace' ? 'var(--warn)' : remaining > 0.75 ? 'var(--ok)' : remaining > 0.25 ? 'var(--warn)' : 'var(--bad)';
    bar.appendChild(fill);
    var tick = document.createElement('span');
    tick.className = 'bar-tick';
    tick.style.left = '75%';
    bar.appendChild(tick);
    block.appendChild(bar);
    var cap = document.createElement('p');
    cap.className = 'progress-label';
    cap.textContent = daysSince + ' of ' + windowDays + ' days elapsed' + (frozen ? ' — disarmed, frozen' : b.state === 'grace' ? ' — held by grace' : '');
    block.appendChild(cap);
    block.dataset.nextDue = b.nextDue || '';
    block.dataset.state = b.state || '';
    var leftEl = document.createElement('div');
    leftEl.className = 'ck-tx-left';
    fillCkLeft(leftEl, daysSince, windowDays, b.nextDue, frozen, b.state === 'grace');
    block.appendChild(leftEl);
    barsEl.appendChild(block);
  });
  // Active transactions only (pending and archived never broadcast at
  // release), one row per trigger set: the label with the same pill as
  // its card, plus the fee pill for a standalone tx. A set row has no
  // fee pill; under it, one line per live member with its amount.
  var entries = readinessEntries();
  var txsEl = $('readiness-txs');
  txsEl.innerHTML = '';
  readinessEls = {};
  if (entries.length) {
    entries.forEach(function (e) {
      // One block per set: its name and pill, the condition ("Fires when
      // ..."), then a line per live transaction with its fee risk and
      // amount.
      var set = e.set;
      var members = setMembersOf(set);
      var item = document.createElement('div');
      item.className = 'readiness-tx' + (set.enabled === false ? ' off' : ' armed');
      item.dataset.setId = set.id;
      var row = document.createElement('div');
      row.className = 'readiness-tx-row';
      var label = document.createElement('b');
      label.textContent = set.label || (members.length === 1 ? txDisplayName(members[0]) : 'Untitled set');
      var pill = document.createElement('span');
      var sst = setStatus(set);
      pill.className = 'pill ' + sst.cls;
      pill.textContent = setPillText(set, sst);
      row.appendChild(label);
      row.appendChild(pill);
      item.appendChild(row);
      var stateLine = document.createElement('div');
      stateLine.className = 'readiness-tx-state ' + triggerTypeClass(set);
      stateLine.textContent = triggerSetCondition(set);
      item.appendChild(stateLine);
      members.forEach(function (m, i) {
        var mst = txStatus(m);
        if (mst.settled || mst.pending) return;
        var mrow = document.createElement('div');
        mrow.className = 'readiness-tx-member';
        mrow.dataset.txId = m.id;
        var mleft = document.createElement('span');
        mleft.className = 'readiness-tx-member-label';
        fillMemberLeft(mleft, m, i + 1);
        var mamt = document.createElement('span');
        mamt.className = 'readiness-tx-member-amt';
        mamt.textContent = readinessMemberAmt(m);
        mrow.appendChild(mleft);
        mrow.appendChild(mamt);
        item.appendChild(mrow);
        readinessEls[m.id] = { item: mrow, left: mleft, amt: mamt, feePill: null };
        syncMemberFeePill(readinessEls[m.id], m);
      });
      txsEl.appendChild(item);
      // The live tick patches this row's pill and lines in place.
      readinessEls['set:' + set.id] = { item: item, row: row, pill: pill };
    });
  } else {
    txsEl.textContent = (S.bitcoin.txs || []).length
      ? 'No active transactions — every stored transaction is pending or archived'
      : 'No transactions stored (no broadcast at release)';
  }
  // Node Status: primary and secondary lines from the last connection
  // test; a result for an endpoint that has since changed reads Not
  // tested.
  var conn = S.bitcoin.connection || {};
  renderNodeStatus('readiness-', 'primary', nodeBase('primary', status.nodeBases), conn);
  renderNodeStatus('readiness-', 'secondary', nodeBase('secondary', status.nodeBases), conn);
  renderExchangeRows(status);
}

// A check-in shows no success line (the refreshed bars are the
// confirmation); a failure shows its error.
$('btn-checkin').addEventListener('click', async function () {
  try {
    await api('POST', '/api/checkin', { method: 'app' });
    await load();
    // A check-in also re-tests the nodes in the background (best-effort)
    // and patches the node status lines when it settles, without blocking
    // the button or triggering a second full reload.
    api('POST', '/api/bitcoin/connection/test', {}).then(function (r) {
      if (!r || !S || !S.bitcoin) return;
      var nowIso = new Date().toISOString();
      var prevStamps = (S.bitcoin.connection && S.bitcoin.connection.nodeCheckedAt) || {};
      var stamps = { primary: prevStamps.primary || null, secondary: prevStamps.secondary || null };
      (r.results || []).forEach(function (res) {
        if (res && res.ok && (res.endpoint === 'primary' || res.endpoint === 'secondary')) stamps[res.endpoint] = nowIso;
      });
      var conn = { ok: r.ok, checkedAt: nowIso, detail: r.detail, results: r.results, nodeCheckedAt: stamps };
      S.bitcoin.connection = conn;
      var bases = (lastStatus && lastStatus.nodeBases) || S.bitcoin.nodeBases;
      renderNodeStatus('readiness-', 'primary', nodeBase('primary', bases), conn);
      renderNodeStatus('readiness-', 'secondary', nodeBase('secondary', bases), conn);
      renderNodeStatus('btc-', 'primary', nodeBase('primary', S.bitcoin.nodeBases), conn);
      renderNodeStatus('btc-', 'secondary', nodeBase('secondary', S.bitcoin.nodeBases), conn);
      setvRefresh();
      renderAlerts();
    }).catch(function () { /* node test failed; check-in stands */ });
  } catch (e) { setMsg($('checkin-msg'), e.message, false); }
});

// Resume now ends the grace; the card disappearing on reload is the
// confirmation. A check-in does not clear a grace.
$('btn-resume-grace').addEventListener('click', async function () {
  try {
    await api('POST', '/api/grace/resume', {});
    await load();
  } catch (e) { setMsg($('grace-msg'), e.message, false); }
});

$('btn-getting-started-add').addEventListener('click', function () { openAddModal(); });
$('btn-btc-add-open').addEventListener('click', function () { openAddModal(); });
