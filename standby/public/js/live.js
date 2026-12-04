'use strict';
// The confirm and details pop-up, check-ins from other devices,
// broadcasting, and the live view (refreshing the page in place).

// One modal, two uses: a confirm (Proceed and Cancel) or a details pop-
// out (Close only).
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
var confirmPending = null;
var confirmCancel = null;
function showConfirm(title, body, onProceed, proceedLabel, onCancel, detailsHtml) {
  $('confirm-title').textContent = title;
  $('confirm-body').textContent = body;
  $('modal-details').innerHTML = detailsHtml || '';
  $('confirm-proceed').style.display = '';
  $('confirm-proceed').textContent = proceedLabel || 'Proceed';
  $('confirm-cancel').textContent = 'Cancel';
  confirmPending = onProceed;
  // Dismissing a confirm must not leave a flipped control on screen:
  // onCancel (usually a re-render) runs on any dismissal.
  confirmCancel = typeof onCancel === 'function' ? onCancel : null;
  $('confirm-modal').classList.add('open');
}
function showDetails(title, body, detailsHtml) {
  $('confirm-title').textContent = title;
  $('confirm-body').textContent = body;
  $('modal-details').innerHTML = detailsHtml;
  $('confirm-proceed').style.display = 'none';
  $('confirm-cancel').textContent = 'Close';
  confirmPending = null;
  confirmCancel = null;
  $('confirm-modal').classList.add('open');
}
function hideConfirm() {
  $('confirm-modal').classList.remove('open');
  confirmPending = null;
  var cb = confirmCancel;
  confirmCancel = null;
  // Closing the pop-out any way drops a new key's plaintext, so it is
  // never shown again.
  newKeyPlain = null;
  $('modal-details').innerHTML = '';
  // The dismiss hook runs after the modal is closed and the action
  // cleared, so it cannot reopen or re-fire.
  if (cb) cb();
}
$('confirm-proceed').addEventListener('click', function () {
  var fn = confirmPending;
  confirmCancel = null; // Proceed is not a cancel — the hook must not fire.
  hideConfirm();
  if (fn) fn();
});
$('confirm-cancel').addEventListener('click', hideConfirm);
$('confirm-modal').addEventListener('click', function (e) {
  if (e.target === $('confirm-modal')) hideConfirm();
});
// The X closes like Cancel (guarded: an old page still closes via Cancel
// or the backdrop).
var modalX = $('modal-x');
if (modalX) modalX.addEventListener('click', hideConfirm);
// Escape closes the topmost open dialog (#confirm-modal stacks over #set-modal).
document.addEventListener('keydown', function (e) {
  if (!e || e.key !== 'Escape') return;
  var cm = $('confirm-modal');
  if (cm && cm.classList.contains('open')) {
    if (e.preventDefault) e.preventDefault();
    hideConfirm();
    return;
  }
  var sm = $('set-modal');
  if (sm && sm.classList.contains('open')) {
    if (e.preventDefault) e.preventDefault();
    cancelSet();
  }
});

// The receiver address comes from the host this page was opened on (that
// host is this device); the server cannot know its LAN address from
// inside the container.
function fillConnectLine() {
  var host = window.location.hostname || 'localhost';
  var el = $('api-keys-receiver-url');
  if (el) el.textContent = 'http://' + host + ':3101';
}
fillConnectLine();

// "Accept check-ins from other devices" (desktop and plain runs): the
// switch, this computer's addresses for the port, and whether it opened.
var remoteCheckin = null;
function renderRemoteCheckin() {
  var r = remoteCheckin;
  var box = $('remote-checkin');
  if (!r || !r.available) { box.style.display = 'none'; return; }
  box.style.display = '';
  var on = !!(S && S.settings && S.settings.acceptRemoteCheckins);
  $('remote-checkin-on').checked = on;
  $('remote-checkin-off-note').style.display = on ? 'none' : '';
  $('remote-checkin-on-note').style.display = on ? '' : 'none';
  // The old one-line address is the separate receiver's; here the switch
  // and the addresses below replace it.
  $('api-keys-receiver-line').style.display = 'none';
  $('api-keys-routes').style.display = on ? '' : 'none';
  document.querySelectorAll('.remote-checkin-port').forEach(function (el) { el.textContent = String(r.port); });
  var urls = $('remote-checkin-urls');
  urls.innerHTML = '';
  var hosts = (r.addresses && r.addresses.length) ? r.addresses : ['<this computer\'s address>'];
  hosts.forEach(function (h, i) {
    if (i) urls.appendChild(document.createElement('br'));
    var c = document.createElement('code');
    c.textContent = 'http://' + h + ':' + r.port + '/checkin';
    urls.appendChild(c);
  });
  if (on && r.error) setMsg($('remote-checkin-msg'), 'Could not open the check-in port: ' + r.error, false);
  else if (on && !r.listening) setMsg($('remote-checkin-msg'), 'Opening the check-in port…', true);
  else setMsg($('remote-checkin-msg'), '', true);
}
function loadRemoteCheckin() {
  return api('GET', '/api/remote-checkin').then(function (r) { remoteCheckin = r; renderRemoteCheckin(); })
    .catch(function () { /* older server: nothing to show */ });
}
$('remote-checkin-on').addEventListener('change', async function () {
  var want = $('remote-checkin-on').checked;
  try {
    S.settings = await api('PUT', '/api/settings', { acceptRemoteCheckins: want });
    // The port opens asynchronously; ask again once it has had a moment.
    await new Promise(function (r) { setTimeout(r, 300); });
    await loadRemoteCheckin();
  } catch (e) {
    $('remote-checkin-on').checked = !want;
    setMsg($('remote-checkin-msg'), e.message, false);
  }
});

// A clicked log entry: full TXID, what happened, and the full hex if the
// tx is still stored (the log keeps only a preview).
function showBroadcastDetails(e) {
  var tx = (S.bitcoin.txs || []).find(function (t) { return t.txid === e.txid; });
  var hex = tx ? tx.hex : null;
  var body = (e.kind || '') + ' — ' + (e.status || '') + (e.method ? ' (' + methodLabel(e.method) + ')' : '');
  var html = '<dl class="kv">'
    + '<dt>TXID</dt><dd>' + escapeHtml(e.txid || '') + '</dd>'
    + '<dt>Kind</dt><dd>' + escapeHtml(e.kind || '') + '</dd>'
    + '<dt>Status</dt><dd>' + escapeHtml(e.status || '') + '</dd>'
    + '<dt>Method</dt><dd>' + escapeHtml(e.method ? methodLabel(e.method) : '—') + '</dd>'
    + '<dt>When</dt><dd>' + escapeHtml(fmtDate(e.ts)) + '</dd>'
    + '</dl>'
    + (e.note ? '<p class="muted">' + escapeHtml(e.note) + '</p>' : '')
    + '<h3>Signed transaction (hex)</h3>'
    + '<pre>' + escapeHtml(hex || ((e.hexPreview || '') + ' — this transaction is no longer stored, so only the logged preview is available.')) + '</pre>';
  showDetails('Broadcast log entry', body, html);
}

function broadcastResultText(r) {
  if (!r) return '';
  if (r.action === 'broadcast') return 'Broadcast via the ' + methodLabel(r.method) + ' node.';
  if (r.action === 'submitted-slipstream') return 'Submitted to MARA via Slipstream — kept private until MARA mines it.';
  if (r.action === 'stale') return 'Not broadcast — stale: ' + (r.error || 'inputs spent') + '.';
  if (r.action === 'skipped') return 'Skipped — ' + (r.reason || 'already broadcast') + '.';
  return 'Broadcast failed: ' + (r.error || 'unknown error') + '.';
}

// Broadcast Now: one transaction, immediately, on the owner's word.
// The dialog says plainly that the funds move for real.
// How the transactions about to be sent go out, by each one's own route
// (and its public fallback, when they share one).
function broadcastRouteText(txs) {
  var one = txs.length === 1;
  var mara = txs.filter(function (t) { return t.broadcastVia === 'slipstream'; });
  var pub = txs.length - mara.length;
  if (!mara.length) return (one ? 'It goes out' : 'Each one goes out') + ' via the primary node, falling back to the secondary if the primary does not answer.';
  if (!pub) {
    var fb = mara[0].publicFallbackDays;
    var same = mara.every(function (t) { return t.publicFallbackDays === fb; });
    return (one ? 'It goes' : 'They go') + ' to MARA via Slipstream, kept private until MARA mines ' + (one ? 'it' : 'them') + '.'
      + (same && typeof fb === 'number' ? ' If MARA has not mined ' + (one ? 'it' : 'them') + ' within ' + fb + (fb === 1 ? ' day' : ' days') + ', ' + (one ? 'it is' : 'they are') + ' broadcast publicly.' : '');
  }
  return mara.length + ' go' + (mara.length === 1 ? 'es' : '') + ' to MARA via Slipstream, kept private until MARA mines ' + (mara.length === 1 ? 'it' : 'them')
    + '; ' + pub + ' go' + (pub === 1 ? 'es' : '') + ' out via the primary node, falling back to the secondary.';
}
// A set's members that can still go out, and its stale ones.
function setSendable(set) {
  var members = setMembersOf(set);
  var stale = members.filter(function (t) { return txStatus(t).label === 'Stale'; });
  var toSend = members.filter(function (t) {
    return stale.indexOf(t) === -1 && !t.broadcasted && !(t.release && (t.release.status === 'broadcast' || t.release.status === 'submitted-slipstream'));
  });
  return { members: members, toSend: toSend, stale: stale };
}
// "Label: 1 broadcast, 1 submitted to MARA via Slipstream, 1 stale."
function broadcastSummary(label, results) {
  var count = function (a) { return results.filter(function (x) { return x.action === a; }).length; };
  var sent = count('broadcast');
  var toMara = count('submitted-slipstream');
  var parts = [];
  if (sent || !toMara) parts.push(sent + ' broadcast');
  if (toMara) parts.push(toMara + ' submitted to MARA via Slipstream');
  if (count('stale')) parts.push(count('stale') + ' stale');
  if (count('failed')) parts.push(count('failed') + ' failed');
  return label + ': ' + parts.join(', ') + '.';
}
// Broadcast a set now, its transactions in order; a stale one is skipped,
// the rest go. A set of one reads as its transaction.
async function broadcastSetNow(id) {
  var set = (S.bitcoin.sets || []).find(function (s) { return s.id === id; });
  if (!set) return;
  // Only the members that can still go out are counted; stale ones are
  // named as skipped.
  var sd = setSendable(set);
  var members = sd.members;
  var stale = sd.stale;
  var toSend = sd.toSend;
  if (!toSend.length) return;
  var one = members.length === 1;
  var label = one ? txDisplayName(members[0]) : (set.label || 'Untitled set');
  showConfirm(one ? 'Broadcast this transaction?' : 'Broadcast this trigger set?',
    'This will broadcast ' + (one ? '"' + label + '"' : (toSend.length === members.length && toSend.length > 1 ? 'all ' : '') + toSend.length + ' transaction' + (toSend.length === 1 ? '' : 's') + ' in "' + label + '"') + ' for real — the funds move and it cannot be undone. '
      + broadcastRouteText(toSend)
      + (stale.length ? ' ' + stale.length + ' stale transaction' + (stale.length === 1 ? ' is' : 's are') + ' skipped.' : '')
      + ' The inputs are re-checked first; any found already spent is skipped, not sent.',
    async function () {
      try {
        var r = await api('POST', '/api/bitcoin/sets/' + encodeURIComponent(id) + '/broadcast', {});
        var failed = (r.results || []).some(function (x) { return x.action === 'failed'; });
        setMsg($('btc-all-msg'), one && (r.results || []).length === 1 ? broadcastResultText(r.results[0]) : broadcastSummary('Trigger set', r.results || []), !failed);
        await load();
        await refreshConfirmations();
      } catch (e) { setMsg($('btc-all-msg'), e.message, false); }
    },
    'Broadcast — I understand');
}

// Broadcast Slipstream-pending txs publicly (one id or several, e.g. a
// set's waiting members): manual only, never part of Broadcast Armed or
// the release. One confirm names each and the privacy cost; then each is
// sent in turn. On success one becomes a public pending tx; on failure it
// stays Slipstream-pending.
async function broadcastPublic(ids) {
  ids = Array.isArray(ids) ? ids : [ids];
  var txs = ids.map(function (id) { return (S.bitcoin.txs || []).find(function (t) { return t.id === id; }); })
    .filter(function (tx) { return tx && tx.release && tx.release.status === 'submitted-slipstream'; });
  if (!txs.length) return;
  var one = txs.length === 1;
  var names = txs.map(txRefName).join(', ');
  showConfirm(one ? 'Broadcast this transaction publicly?' : 'Broadcast these ' + txs.length + ' transactions publicly?',
    'This will broadcast ' + names + ' to the PUBLIC mempool for real — the funds move and it cannot be undone. '
      + (one ? 'It is' : 'They are') + ' currently waiting on MARA Slipstream, where ' + (one ? 'it stays' : 'they stay') + ' private until MARA mines '
      + (one ? 'it' : 'them') + '. Broadcasting publicly makes ' + (one ? 'it' : 'them') + ' visible to everyone in the public mempool — it gives up the Slipstream privacy. The inputs are re-checked first (a stale transaction is not sent), then each broadcasts via the primary node, falling back to the secondary if the primary does not answer.',
    async function () {
      var sent = 0;
      var problems = [];
      var lastText = '';
      for (var i = 0; i < txs.length; i++) {
        try {
          var r = await api('POST', '/api/bitcoin/txs/' + encodeURIComponent(txs[i].id) + '/broadcast-public', {});
          lastText = broadcastResultText(r);
          if (r.action === 'broadcast') sent++;
          else problems.push(txDisplayName(txs[i]) + ': ' + lastText);
        } catch (e) { lastText = e.message; problems.push(txDisplayName(txs[i]) + ': ' + e.message); }
      }
      var text = one ? lastText : sent + ' of ' + txs.length + ' broadcast publicly.' + (problems.length ? ' ' + problems.join(' ') : '');
      setMsg($('btc-all-msg'), text, !problems.length);
      await load();
      await refreshConfirmations();
    },
    'Broadcast publicly — I understand');
}

// Broadcast Armed: sends only armed, unbroadcast txs (filtered here and
// on the server via armedOnly), after a confirm naming the count. A pop-
// out lists each result as it lands; closing it early leaves the summary
// line. Slipstream-pending txs are never sent publicly by this.
async function broadcastArmed() {
  var activeSets = (S.bitcoin.sets || []).filter(function (s) { return !setStatus(s).settled && !setStatus(s).pending && setSendable(s).toSend.length; });
  if (!activeSets.length) {
    setMsg($('arm-all-msg'),
      (S.bitcoin.txs || []).length
        ? 'Nothing to broadcast — every transaction is already archived or pending.'
        : 'Nothing to broadcast — no transactions stored.',
      true);
    return;
  }
  var armedSets = activeSets.filter(function (s) { return s.enabled; });
  if (!armedSets.length) {
    setMsg($('arm-all-msg'), 'Nothing to broadcast — no armed transactions to broadcast.', true);
    return;
  }
  // Count what will actually go out: a set's stale members are skipped.
  var toSend = [];
  var staleN = 0;
  armedSets.forEach(function (s) { var sd = setSendable(s); toSend = toSend.concat(sd.toSend); staleN += sd.stale.length; });
  var plural = function (n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); };
  showConfirm('Broadcast armed transactions?',
    'This will broadcast ' + plural(toSend.length, 'armed transaction') + ' for real — the funds move and it cannot be undone. Unarmed ones are left alone. '
      + broadcastRouteText(toSend)
      + (staleN ? ' ' + plural(staleN, 'stale transaction') + ' ' + (staleN === 1 ? 'is' : 'are') + ' skipped.' : '')
      + ' The inputs are re-checked first; any found already spent is skipped, not sent.',
    function () { runBroadcastAll('Broadcast armed', armedSets); },
    'Broadcast — I understand');
}

// The Broadcast Armed run after the confirm: the armed sets one at a time
// (every transaction is in a set); results combined in one pop-out.
async function runBroadcastAll(label, setTargets) {
  if (!setTargets.length) {
    setMsg($('arm-all-msg'), 'Nothing to broadcast — no armed transactions to broadcast.', true);
    return;
  }
  var names = [];
  setTargets.forEach(function (s) {
    var n = setMembersOf(s).length;
    names.push((s.label || 'Untitled set') + ' (set: ' + n + ' transaction' + (n === 1 ? '' : 's') + ')');
  });
  var txCount = setTargets.reduce(function (n, s) { return n + setSendable(s).toSend.length; }, 0);
  showDetails(label + ' — broadcasting',
    'Attempting to broadcast ' + txCount + ' transaction' + (txCount === 1 ? '' : 's')
      + (setTargets.length ? ' in ' + setTargets.length + ' trigger set' + (setTargets.length === 1 ? '' : 's') : '') + '…',
    '<ul class="plain-list">' + names.map(function (n) {
      return '<li>' + escapeHtml(n) + ' — pending…</li>';
    }).join('') + '</ul>');
  try {
    var allResults = [];
    for (var si = 0; si < setTargets.length; si++) {
      var sr = await api('POST', '/api/bitcoin/sets/' + encodeURIComponent(setTargets[si].id) + '/broadcast', {});
      allResults = allResults.concat(sr.results || []);
    }
    var failed = allResults.filter(function (x) { return x.action === 'failed'; }).length;
    var summary = broadcastSummary(label, allResults);
    setMsg($('arm-all-msg'), summary, failed === 0);
    await load();
    await refreshConfirmations();
    if ($('confirm-modal').classList.contains('open')) {
      showDetails(label + ' — ' + (failed ? 'finished with failures' : 'complete'),
        summary,
        '<ul class="plain-list">' + allResults.map(function (x) {
          // Member results carry an empty label: resolve the tx so it
          // reads '"<set label>" - Tx N'.
          var xt = x.id ? (S.bitcoin.txs || []).find(function (t) { return t.id === x.id; }) : null;
          var xname = xt ? txDisplayName(xt) : (x.label || '');
          return '<li>' + escapeHtml(xname) + ' — ' + escapeHtml(broadcastResultText(x)) + '</li>';
        }).join('') + '</ul>');
    }
  } catch (e) {
    setMsg($('arm-all-msg'), e.message, false);
    if ($('confirm-modal').classList.contains('open')) showDetails(label + ' — failed', e.message, '');
  }
}

$('btn-btc-broadcast-armed').addEventListener('click', broadcastArmed);

$('btn-btc-test-all').addEventListener('click', async function () {
  var before = inactiveIds();
  try {
    var r = await api('POST', '/api/broadcast/test', {});
    // Each transaction's own result goes in its own detail; the line
    // below is only the aggregate.
    (r.results || []).forEach(function (one) {
      if (one.id) dryRunResults[one.id] = { text: 'Dry-run: ' + (one.note || one.error || ''), ok: !!one.wouldBroadcast,
        verdict: one.verdict || '',
        hasIssues: !!(one.feeError || (one.scriptProblems && one.scriptProblems.length) || (one.missingVouts && one.missingVouts.length)),
        spent: !!(one.spent && one.spent.length), unknown: !!(one.unknown && one.unknown.length), error: !!one.error };
    });
    // Shared-input warnings reappear from the state on the next load.
    // The summary line is red on an error or hard consensus rejection,
    // amber on a policy rejection or timelock, and green/default otherwise.
    var anyRejected = (r.results || []).some(function (one) { return one.verdict === 'rejected'; });
    var anyPolicy = (r.results || []).some(function (one) { return one.verdict === 'policy-rejected'; });
    var anyTimelocked = (r.results || []).some(function (one) { return one.verdict === 'timelocked'; });
    var anyError = (r.results || []).some(function (one) { return one.error; });
    var msgKind = (anyError || anyRejected) ? false
      : anyPolicy ? 'warn'
      : r.wouldBroadcast ? true
      : anyTimelocked ? 'warn' : true;
    setMsg($('btc-all-msg'), 'Dry-run: ' + (r.note || ''), msgKind);
    await load();
    // The ones this run found spent move to Archived — pop up a
    // notice naming them (only the ones that moved in this run).
    var moved = (r.results || []).filter(function (one) { return one.spent && one.spent.length; })
      .map(function (one) { return { id: one.id, label: one.label || '' }; });
    noticeMovedToArchive(before, moved);
    // Same for the ones this run found already out there (own txid)
    // — a different notice, with the broadcast wording.
    var movedOut = (r.results || []).filter(function (one) { return one.verdict === 'broadcast'; })
      .map(function (one) { return { id: one.id, label: one.label || '' }; });
    noticeMovedToArchive(before, movedOut, 'broadcast');
  } catch (e) { setMsg($('btc-all-msg'), e.message, false); }
});

// Confirmation counts, polled every minute while any tx is broadcast
// (also refreshed hourly server-side). A failure keeps the last value.
async function refreshConfirmations() {
  var txs = (S && S.bitcoin.txs || []).filter(function (t) { return t.broadcasted; });
  if (!txs.length) return;
  try {
    var r = await api('GET', '/api/bitcoin/confirmations');
    var bucketChanged = false;
    var changed = false;
    (r.confirmations || []).forEach(function (c) {
      var tx = (S.bitcoin.txs || []).find(function (t) { return t.id === c.id; });
      if (tx && tx.broadcasted) {
        var before = txStatus(tx);
        tx.broadcasted.confirmations = c.confirmations;
        tx.broadcasted.blockHeight = c.blockHeight;
        tx.broadcasted.found = c.found;
        tx.broadcasted.checkedAt = c.checkedAt;
        // The not-found verdict rides the same refresh:
        // a null clears a verdict the server cleared (or never set).
        if (c.staleInput) tx.broadcasted.staleInput = c.staleInput; else delete tx.broadcasted.staleInput;
        if (c.conflictInput) tx.broadcasted.conflictInput = c.conflictInput; else delete tx.broadcasted.conflictInput;
        var after = txStatus(tx);
        if (before.settled !== after.settled || before.pending !== after.pending) bucketChanged = true;
        changed = true;
      }
    });
    // A tx that changed buckets needs a full re-render to move it;
    // this cannot loop, since buckets only move forward and
    // confirmations are cached for 60 s.
    if (bucketChanged) await load();
    else if (changed) renderTxIndex();
  } catch (e) { /* the last known value stays */ }
}

// Live view: a 1-second timer recomputes the check-in countdown (no
// fetch) and refreshes from the server once per check cadence (clamped
// to 10–3600 s). The refresh patches values in place; a structural
// change (a tx added, removed or moved) waits until no popup is open and
// no field is focused, then reloads. Inputs, selects and popups are
// never written to.
function liveCadenceMs() {
  var c = (S.settings && typeof S.settings.checkCadenceSeconds === 'number') ? S.settings.checkCadenceSeconds : 60;
  if (!isFinite(c)) c = 60;
  c = Math.max(10, Math.min(3600, c));
  return c * 1000;
}
// Structural signature: whatever a value patch cannot change (the tx set
// and buckets, labels, notes, triggers, broadcast state, history length,
// shared inputs, settings, bar keys, source count, key ids). Everything
// else patches in place.
function liveSignature(state, status, keys) {
  var txs = (state.bitcoin && state.bitcoin.txs) || [];
  var sigTxs = txs.map(function (t) {
    var st = txStatus(t);
    return {
      id: t.id, label: t.label || '', notes: t.notes || '', enabled: !!t.enabled,
      txid: t.txid || '', inputs: t.inputs, outputs: t.outputs,
      feeSats: (t.feeSats === null || t.feeSats === undefined) ? null : t.feeSats,
      broadcastVia: t.broadcastVia || '', publicFallbackDays: (t.publicFallbackDays === null || t.publicFallbackDays === undefined) ? null : t.publicFallbackDays,
      locktime: t.locktime || 0,
      trigger: triggerSetOf(t),
      broadcasted: !!t.broadcasted,
      releaseStatus: (t.release && t.release.status) || '',
      historyLen: Array.isArray(t.history) ? t.history.length : 0,
      bucket: st.settled ? 'settled' : (st.pending ? 'pending' : 'active'),
    };
  });
  // Sets are structural too (bucket, label, arm, members, rules, history
  // length).
  var sigSets = ((state.bitcoin && state.bitcoin.sets) || []).map(function (s) {
    var sst = setStatus(s);
    return {
      id: s.id, label: s.label || '', enabled: !!s.enabled,
      txIds: (s.txIds || []).slice(),
      trigger: triggerSetOf(s),
      historyLen: Array.isArray(s.history) ? s.history.length : 0,
      bucket: sst.settled ? 'settled' : (sst.pending ? 'pending' : 'active'),
    };
  });
  var bars = checkinBarsData(status).map(function (b) { return b.id + ':' + (typeof b.ruleIndex === 'number' ? b.ruleIndex : 0); });
  return JSON.stringify({
    txs: sigTxs,
    sets: sigSets,
    overlaps: (state.bitcoin && state.bitcoin.overlaps) || [],
    settings: state.settings || {},
    bars: bars,
    exSources: ((state.bitcoin && state.bitcoin.exchangeStatus && state.bitcoin.exchangeStatus.sources) || []).length,
    keys: (keys || []).map(function (k) { return k.id; }),
  });
}
// A full re-render is safe only with no popup open and no field focused.
// Any pop-up open (every one is a .modal-overlay with .open).
function anyModalOpen() {
  return typeof document !== 'undefined' && !!document.querySelector('.modal-overlay.open');
}
// A full redraw waits while a pop-up is open, Settings has unsaved
// changes, the setup guide is open or a field has focus; values still
// update in place.
function safeToRestructure() {
  if (stateErrorShown) return false;
  if (anyModalOpen()) return false;
  if (typeof setvDirty !== 'undefined' && Object.keys(setvDirty).some(function (k) { return setvDirty[k]; })) return false;
  if (typeof setup !== 'undefined' && setup.open) return false;
  var ae = (typeof document !== 'undefined') ? document.activeElement : null;
  if (ae && ae.tagName && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) return false;
  return true;
}
// Patch the check-in bars in place, matched by tx and rule (only fill,
// colour and caption change).
function patchCheckinBars(status) {
  var barsEl = $('checkin-tx-bars');
  if (!barsEl) return;
  var bars = checkinBarsData(status);
  var byKey = {};
  var barsById = {};
  bars.forEach(function (b) {
    byKey[b.id + ':' + (typeof b.ruleIndex === 'number' ? b.ruleIndex : 0)] = b;
    barsById[b.id] = (barsById[b.id] || 0) + 1;
  });
  Array.prototype.forEach.call(barsEl.children || [], function (block) {
    if (!(block.className || '').split(' ').includes('ck-tx')) return;
    var key = (block.dataset && block.dataset.txId) + ':' + ((block.dataset && block.dataset.ruleIndex !== undefined) ? block.dataset.ruleIndex : 0);
    var b = byKey[key];
    if (!b) return;
    var daysSince = b.daysSince || 0;
    var windowDays = (typeof b.windowDays === 'number' && b.windowDays > 0) ? b.windowDays : (b.thresholdDays || 35);
    var frozen = b.enabled === false;
    block.className = 'ck-tx' + (frozen ? ' frozen' : '');
    block.dataset.windowDays = windowDays;
    var label = block.children[0];
    if (label) label.textContent = barLabel(b) + ((barsById[b.id] || 0) > 1 && typeof b.ruleIndex === 'number' ? ' — Rule ' + (b.ruleIndex + 1) : '');
    var bar = block.children[1];
    var fill = bar && bar.children[0];
    if (fill) {
      fill.style.width = (Math.min(1, Math.max(0, daysSince / windowDays)) * 100) + '%';
      var remaining = (windowDays - daysSince) / windowDays;
      fill.style.background = frozen ? 'var(--muted)' : b.state === 'grace' ? 'var(--warn)' : remaining > 0.75 ? 'var(--ok)' : remaining > 0.25 ? 'var(--warn)' : 'var(--bad)';
    }
    var cap = block.children[2];
    if (cap) cap.textContent = daysSince + ' of ' + windowDays + ' days elapsed' + (frozen ? ' — disarmed, frozen' : b.state === 'grace' ? ' — held by grace' : '');
    block.dataset.nextDue = b.nextDue || '';
    block.dataset.state = b.state || '';
    fillCkLeft(block.children[3], daysSince, windowDays, b.nextDue, frozen, b.state === 'grace');
  });
}
// Patch the readiness rows in place: each set's pill, and its lines'
// labels, fee pills and amounts. Only rows the render created are
// touched, so a tick never adds or revives a row or line; a line leaving
// live is structural.
function patchReadinessRows() {
  readinessEntries().forEach(function (e) {
    var entry = readinessEls['set:' + e.set.id];
    if (!entry) return;
    var sst = setStatus(e.set);
    entry.pill.textContent = setPillText(e.set, sst);
    entry.pill.className = 'pill ' + sst.cls;
    setMembersOf(e.set).forEach(function (m, i) {
      var mst = txStatus(m);
      if (mst.settled || mst.pending) return;
      var ment = readinessEls[m.id];
      if (!ment) return;
      fillMemberLeft(ment.left, m, i + 1);
      ment.amt.textContent = readinessMemberAmt(m);
      syncMemberFeePill(ment, m);
    });
  });
}
// Patch every live value from the fresh state, never rebuilding lists,
// inputs or popups, so it can run while the owner types.
function patchLive(status, checkins, blog) {
  renderStatusHead(status);
  renderGraceCard();
  var anyStaged = (S.bitcoin.txs || []).some(function (t) { return !txStatus(t).settled && !txStatus(t).pending; });
  var gsCard = $('getting-started-card');
  if (gsCard) gsCard.style.display = anyStaged ? 'none' : '';
  var anyCheckinActive = (S.bitcoin.sets || []).some(function (s) { return hasRuleType(s, 'checkin') && !setStatus(s).settled && !setStatus(s).pending; });
  var showCheckin = anyCheckinActive;
  $('checkin-card').style.display = showCheckin ? '' : 'none';
  patchCheckinBars(status);
  patchReadinessRows();
  var conn = (S.bitcoin && S.bitcoin.connection) || {};
  renderNodeStatus('readiness-', 'primary', nodeBase('primary', status.nodeBases), conn);
  renderNodeStatus('readiness-', 'secondary', nodeBase('secondary', status.nodeBases), conn);
  renderExchangeRows(status);
  // The Logs tab has no inputs in it — rebuilding its rows is
  // safe any time, even with a pop-out open over it.
  renderLogs(checkins, blog);
  // Settings live updates touch text only, never input values.
  renderNodeStatus('btc-', 'primary', nodeBase('primary', S.bitcoin.nodeBases), conn);
  renderNodeStatus('btc-', 'secondary', nodeBase('secondary', S.bitcoin.nodeBases), conn);
  refreshPriceSourceRow(1);
  refreshPriceSourceRow(2);
  var agreeSpan = $('price-sources-agreement');
  if (agreeSpan) agreeSpan.textContent = ((S.settings && typeof S.settings.priceAgreementPct === 'number') ? S.settings.priceAgreementPct : 5) + '%';
  updateFeeZoneBar();
  renderTxIndex();
  renderApiKeys(); // a key's "last used" changes without a structural change
  renderSetNav();
  renderAlerts();
}
// Whole days since the effective last check-in (same math as the
// server); null before any check-in.
function checkinDaysSince(tx, nowMs) {
  var last = (S.checkin && S.checkin.lastCheckinAt) ? new Date(S.checkin.lastCheckinAt).getTime() : NaN;
  if (!isFinite(last)) return null;
  var effLast = last + liveOffsetMs(tx);
  return Math.max(0, Math.floor((nowMs - effLast) / 86400000));
}
// Check-in countdown, ticked every second from the clock (no fetch), so
// a day boundary shows within a second. Only the day count moves; pills
// come from the server.
function tickCheckinCountdownLocal() {
  if (!S || !lastStatus) return;
  var nowMs = Date.now();
  var barsEl = $('checkin-tx-bars');
  if (barsEl) {
    Array.prototype.forEach.call(barsEl.children || [], function (block) {
      if (!(block.className || '').split(' ').includes('ck-tx')) return;
      // A bar's id is a tx id or a set id — a set bar
      // ticks the same way, off the set's own offset.
      var tx = (S.bitcoin.txs || []).find(function (t) { return t.id === (block.dataset && block.dataset.txId); })
        || (S.bitcoin.sets || []).find(function (s) { return s.id === (block.dataset && block.dataset.txId); });
      if (!tx) return;
      var windowDays = block.dataset && Number(block.dataset.windowDays);
      if (!windowDays || windowDays <= 0) return;
      var d = checkinDaysSince(tx, nowMs);
      if (d === null) return;
      var frozen = (block.className || '').split(' ').includes('frozen');
      // A bar held by grace stays as rendered: amber, "Held by grace".
      var grace = !!(block.dataset && block.dataset.state === 'grace');
      var fill = block.children[1] && block.children[1].children[0];
      if (fill) {
        fill.style.width = (Math.min(1, Math.max(0, d / windowDays)) * 100) + '%';
        var remaining = (windowDays - d) / windowDays;
        fill.style.background = frozen ? 'var(--muted)' : grace ? 'var(--warn)' : remaining > 0.75 ? 'var(--ok)' : remaining > 0.25 ? 'var(--warn)' : 'var(--bad)';
      }
      var cap = block.children[2];
      if (cap) cap.textContent = d + ' of ' + windowDays + ' days elapsed' + (frozen ? ' — disarmed, frozen' : grace ? ' — held by grace' : '');
      fillCkLeft(block.children[3], d, windowDays, block.dataset && block.dataset.nextDue, frozen, grace);
    });
  }
}
// Hold the scroll position across a structural re-render.
async function loadPreservingScroll() {
  var y = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;
  await load();
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, y);
}
// One refresh: patch values, or reload on a structural change when safe
// (else patch and defer). A failed fetch keeps the last values.
async function liveRefresh() {
  if (liveRefreshInFlight) return;
  liveRefreshInFlight = true;
  try {
    var res = await fetchAllState();
    var ns = res[0];
    var nstatus = res[1];
    var ncheckins = res[2];
    var nblog = res[3];
    var nkeys = res[4] === null ? apiKeys : res[4];
    var sig = liveSignature(ns, nstatus, nkeys);
    if (sig === lastLiveSignature) {
      // Commit the fresh data first — every patch below reads S / lastStatus.
      S = ns;
      lastStatus = nstatus;
      apiKeys = nkeys;
      lastFetchAt = Date.now();
      patchLive(nstatus, ncheckins, nblog);
      pendingStructural = false;
    } else if (safeToRestructure()) {
      // Reuse the data already fetched above rather than fetching all five
      // endpoints a second time, holding scroll across the redraw.
      var y = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;
      applyFullLoad(ns, nstatus, ncheckins, nblog, nkeys);
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, y);
      pendingStructural = false;
    } else {
      // Values keep updating behind a popup or while typing; structure
      // waits for a safe moment.
      S = ns;
      lastStatus = nstatus;
      apiKeys = nkeys;
      lastFetchAt = Date.now();
      patchLive(nstatus, ncheckins, nblog);
      pendingStructural = true;
    }
  } catch (e) {
    /* the last known values stay on screen; the next tick retries */
  } finally {
    liveRefreshInFlight = false;
  }
}
// The 1-second timer: countdown, refresh once per cadence, deferred
// reload when safe. Paused while the tab is hidden.
async function liveSecondTick() {
  if (liveTickRunning) return;
  if (!S || stateErrorShown) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  liveTickRunning = true;
  try {
    tickCheckinCountdownLocal();
    if (pendingStructural && safeToRestructure()) {
      pendingStructural = false;
      try { await loadPreservingScroll(); } catch (e) { /* a failed load leaves the values stale; the next tick retries */ }
      return;
    }
    if (!liveRefreshInFlight && lastFetchAt && (Date.now() - lastFetchAt >= liveCadenceMs())) {
      await liveRefresh();
    }
  } finally {
    liveTickRunning = false;
  }
}
