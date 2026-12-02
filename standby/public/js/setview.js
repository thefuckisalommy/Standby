'use strict';
// Settings in groups: a list on the left (search, each section with its
// current state, by group), the chosen section alone on the right; on a
// phone, the list first, then that section's own screen with a link back. Sections that save
// share one Save bar: it appears once something changed and saves every
// changed section with that section's own Save (the buttons are hidden).

var SETV_GROUPS = [
  { id: 'safety', title: 'Safety', cards: ['vacation', 'grace', 'arm', 'amounts'] },
  { id: 'connections', title: 'Connections', cards: ['nodes', 'price-sources', 'agreement'] },
  { id: 'checks', title: 'Checks and fees', cards: ['cadence', 'fee'] },
  { id: 'checkin', title: 'Check-in', cards: ['keys'] },
  { id: 'security', title: 'Security and data', cards: ['session', 'backup', 'fresh'] },
  { id: 'app', title: 'App', cards: ['appearance', 'desktop', 'version'] },
];
// Each section's name in the list and, where it saves, its Save button,
// the function that sends it (named; it throws on a refusal), its message
// line and what that says once saved.
var SETV_CARDS = {
  vacation: { name: 'Vacation mode', save: 'btn-save-vacation', send: 'sendVacation', msg: 'vacation-msg', ok: 'Vacation settings saved.' },
  grace: { name: 'Grace period', save: 'btn-save-grace', send: 'sendGrace', msg: 'grace-settings-msg', ok: 'Grace period saved.' },
  arm: { name: 'All transactions' },
  amounts: { name: 'Hide BTC amounts', save: 'btn-save-amounts', send: 'sendAmounts', msg: 'amounts-msg', ok: 'Saved.' },
  nodes: { name: 'Bitcoin nodes', save: 'btn-btc-save-nodes', send: 'saveBitcoinSettings', msg: 'btc-nodes-msg', ok: 'Nodes saved.' },
  'price-sources': { name: 'Price sources', save: 'btn-save-price-sources', send: 'sendPriceSources', msg: 'price-sources-msg', ok: 'Price sources saved.' },
  agreement: { name: 'Price agreement', save: 'btn-save-price-agreement', send: 'sendPriceAgreement', msg: 'price-agreement-msg', ok: 'Price agreement saved.' },
  cadence: { name: 'Check cadence', save: 'btn-save-check-cadence', send: 'sendCheckCadence', msg: 'check-cadence-msg', ok: 'Check cadence saved.' },
  fee: { name: 'Broadcast fee risk', save: 'btn-save-fee-verdict', send: 'sendFeeVerdict', msg: 'fee-verdict-msg', ok: 'Broadcast fee risk saved.' },
  keys: { name: 'Check-ins from other devices' },
  session: { name: 'App login' },
  backup: { name: 'Backup and restore' },
  fresh: { name: 'Start fresh' },
  appearance: { name: 'Appearance' },
  desktop: { name: 'This computer' },
  version: { name: 'Version' },
};
var setvGroup = 'safety';
var setvCard = 'vacation'; // the section shown
var setvOpen = false; // phone: a group's screen is showing
var setvDirty = {}; // card key -> true while it has unsaved changes
var setvQuery = '';

// The state shown beside each section: { text, dot: 'ok' | 'bad' | ''}.
function setvState(key) {
  var st = S && S.settings ? S.settings : {};
  var sets = (S && S.bitcoin && S.bitcoin.sets) || [];
  if (key === 'vacation') return { text: st.vacationMode ? 'On' : 'Off' };
  if (key === 'grace') return { text: st.graceEnabled === false ? 'Off' : 'After ' + (st.graceOfflineDays || 7) + (st.graceOfflineDays === 1 ? ' day' : ' days') };
  if (key === 'arm') {
    var holders = sets.filter(function (s) { return !setStatus(s).settled && !setStatus(s).pending; });
    var on = holders.filter(function (h) { return h.enabled !== false; }).length;
    return { text: on + ' of ' + holders.length + ' armed' };
  }
  if (key === 'nodes') {
    var cls = function (id) { var p = $(id); return p ? String(p.className || '') : ''; };
    var p1 = cls('btc-primary-status');
    var p2 = cls('btc-secondary-status');
    var two = st.secondaryEnabled !== false;
    var ok = (/\bok\b/.test(p1) ? 1 : 0) + (two && /\bok\b/.test(p2) ? 1 : 0);
    var bad = /\bbad\b/.test(p1) || (two && /\bbad\b/.test(p2));
    if (!/\b(ok|bad)\b/.test(p1 + ' ' + p2)) return { text: 'Not tested' };
    return { text: ok + ' of ' + (two ? 2 : 1) + ' OK', dot: bad ? 'bad' : 'ok' };
  }
  if (key === 'price-sources') {
    var s1 = $('price-source1-status');
    var s2 = $('price-source2-status');
    var c = String((s1 && s1.className) || '') + ' ' + String((s2 && s2.className) || '');
    if (!/\b(ok|bad)\b/.test(c)) return { text: 'Not tested' };
    var n = (c.match(/\bok\b/g) || []).length;
    return { text: n + ' of 2 OK', dot: /\bbad\b/.test(c) ? 'bad' : 'ok' };
  }
  if (key === 'amounts') return { text: st.hideAmounts ? 'Hidden' : 'Shown' };
  if (key === 'agreement') return { text: (typeof st.priceAgreementPct === 'number' ? st.priceAgreementPct : 5) + '%' };
  if (key === 'cadence') return { text: (st.checkCadenceSeconds || 60) + ' s' };
  if (key === 'fee') return { text: (st.feeLowMultiplier || 2) + '× · ' + (st.feeMediumMultiplier || 1) + '×' };
  if (key === 'keys') return { text: (typeof apiKeys !== 'undefined' && apiKeys ? apiKeys.length : 0) + ((apiKeys && apiKeys.length === 1) ? ' key' : ' keys') };
  if (key === 'session') return { text: authInfo && authInfo.required ? 'Password set' : 'No password' };
  if (key === 'appearance') {
    var tp = getThemePref();
    return { text: tp === 'light' ? 'Light' : tp === 'system' ? 'System' : 'Dark' };
  }
  if (key === 'version') {
    if (typeof updateInfo !== 'undefined' && updateInfo && updateInfo.enabled && updateInfo.newer) return { text: 'Update', dot: 'accent' };
    var av = $('app-version');
    return { text: av && av.textContent !== '—' ? av.textContent : '' };
  }
  return { text: '' };
}

function setvCardShown(key) {
  var c = $('card-' + key);
  return !!c && c.style.display !== 'none';
}

function setvMatches(key, q) {
  if (!q) return true;
  var c = $('card-' + key);
  var text = (SETV_CARDS[key].name + ' ' + ((c && c.textContent) || '')).toLowerCase();
  return text.indexOf(q) !== -1;
}

function renderSetNav() {
  var box = $('setnav-groups');
  if (!box) return;
  box.innerHTML = '';
  var q = setvQuery.trim().toLowerCase();
  var any = false;
  SETV_GROUPS.forEach(function (g) {
    var keys = g.cards.filter(function (k) { return setvCardShown(k) && setvMatches(k, q); });
    if (!keys.length) return;
    any = true;
    var grp = mkEl('div', 'setnav-group');
    grp.appendChild(mkEl('div', 'setnav-k', g.title));
    var list = mkEl('div', 'setnav-list');
    keys.forEach(function (k) {
      var item = mkEl('button', 'setnav-item' + (k === setvCard ? ' on' : ''));
      item.type = 'button';
      var st = setvState(k);
      if (st.dot) item.appendChild(mkEl('span', 'dot ' + st.dot));
      item.appendChild(mkEl('span', 'setnav-name', SETV_CARDS[k].name));
      if (setvDirty[k]) item.appendChild(mkEl('span', 'setnav-dirty', '●'));
      item.appendChild(mkEl('span', 'setnav-v', st.text));
      item.appendChild(mkEl('span', 'setnav-chev', '›'));
      item.addEventListener('click', function () { setvShow(g.id, k); });
      list.appendChild(item);
    });
    grp.appendChild(list);
    box.appendChild(grp);
  });
  if (!any) box.appendChild(mkEl('p', 'muted setnav-none', 'No setting matches “' + setvQuery.trim() + '”.'));
}

function setvApply() {
  // A section that is not offered here (This computer outside the
  // downloads) gives way to the first one of its group that is.
  if (!setvCardShown(setvCard)) {
    var g0 = SETV_GROUPS.filter(function (g) { return g.id === setvGroup; })[0];
    var alt = g0 ? g0.cards.filter(setvCardShown)[0] : null;
    if (alt) setvCard = alt;
  }
  SETV_GROUPS.forEach(function (g) {
    var el = $('sg-' + g.id);
    if (el) el.classList.toggle('on', g.id === setvGroup);
  });
  Object.keys(SETV_CARDS).forEach(function (k) {
    var c = $('card-' + k);
    if (c) c.classList.toggle('setv-on', k === setvCard);
  });
  var v = $('setv');
  if (v) v.classList.toggle('open', setvOpen);
  renderSetNav();
  renderSaveBar();
}

// Show one section (on a phone, its own screen).
function setvShow(groupId, cardKey) {
  setvGroup = groupId;
  setvCard = cardKey;
  setvOpen = true;
  setvApply();
  if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
}

function renderSaveBar() {
  var bar = $('savebar');
  if (!bar) return;
  var keys = Object.keys(setvDirty).filter(function (k) { return setvDirty[k]; });
  bar.style.display = keys.length ? '' : 'none';
  $('savebar-what').textContent = keys.map(function (k) { return SETV_CARDS[k].name; }).join(', ');
}

// After settings are drawn from saved state, nothing is unsaved.
function setvRefresh() {
  setvDirty = {};
  setvApply();
}

// Typing or changing anything in a section that saves marks it unsaved.
Object.keys(SETV_CARDS).forEach(function (key) {
  if (!SETV_CARDS[key].save) return;
  var card = $('card-' + key);
  if (!card) return;
  function mark(e) {
    var t = e && e.target;
    if (t && t.tagName === 'BUTTON') return;
    setvDirty[key] = true;
    renderSaveBar();
    renderSetNav();
  }
  card.addEventListener('input', mark);
  card.addEventListener('change', mark);
});

// Save every changed section, one after another. A section saved stops
// being unsaved; if any is refused, nothing is redrawn: the refused
// section opens with its message, its values stay as typed, and the bar
// stays to try again. When all saved, the page reloads from saved state.
$('savebar-save').addEventListener('click', async function () {
  var btn = this;
  if (btn.disabled) return;
  btn.disabled = true;
  var keys = Object.keys(setvDirty).filter(function (k) { return setvDirty[k] && SETV_CARDS[k].send; });
  var failed = [];
  for (var i = 0; i < keys.length; i++) {
    var c = SETV_CARDS[keys[i]];
    try {
      await window[c.send]();
      setvDirty[keys[i]] = false;
      setMsg($(c.msg), c.ok, true);
    } catch (e) {
      failed.push(keys[i]);
      setMsg($(c.msg), e.message, false);
    }
  }
  btn.disabled = false;
  if (!failed.length) { await load(); return; }
  var group = SETV_GROUPS.find(function (g) { return g.cards.indexOf(failed[0]) !== -1; });
  setvShow(group.id, failed[0]);
});
$('savebar-discard').addEventListener('click', function () {
  renderBitcoin();
  renderSettings();
});
$('set-back').addEventListener('click', function () {
  setvOpen = false;
  setvApply();
  if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
});
$('set-search').addEventListener('input', function () {
  setvQuery = $('set-search').value || '';
  renderSetNav();
});
// The Settings tab button opens the list (on a phone, from a group's
// screen too).
document.querySelectorAll('#tabs button').forEach(function (b) {
  if (b.dataset.tab !== 'settings') return;
  b.addEventListener('click', function () {
    if (!setvOpen) return;
    setvOpen = false;
    setvApply();
  });
});
setvApply();
