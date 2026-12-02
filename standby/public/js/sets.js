'use strict';
// Trigger sets, the trigger panels in the popups, saving, deleting and
// importing transactions.

// ---------- trigger sets ----------
// Every transaction is in exactly one set (a set may hold one); one popup
// adds a set (setAdding) or edits one (editingSetId).
var editingSetId = null;
var setAdding = false;
// The popup's working member list; deletions are applied on save and
// discarded on cancel.
var setEditMembers = [];
// A pending or archived set is label-only while its editor is open.
var setEditLocked = false;
var onAddModalClosed = null; // setup's first-transaction step

// The arm switch; its text follows the switch.
function syncSetEnabledText() {
  var on = $('set-enabled').checked;
  $('set-enabled-text').textContent = on ? 'Armed' : 'Unarmed';
  $('set-enabled-wrap').title = on ? 'Armed — will broadcast at release' : 'Unarmed — will not broadcast at release';
}
function openSetModal(title, saveText) {
  $('set-form-title').textContent = title;
  $('btn-set-save').textContent = saveText;
  $('set-msg').textContent = '';
  $('set-modal').classList.add('open');
}

// Add opens the popup empty: one blank transaction, the default check-in
// rule, the public route, armed.
function openAddModal() {
  resetSetForm();
  setAdding = true;
  var entry = appendSetNewTxEntry();
  openSetModal('Add a transaction', 'Add');
  if (entry.__hexEl.focus) entry.__hexEl.focus();
}

function startEditSet(set) {
  resetSetForm();
  editingSetId = set.id;
  $('set-label').value = set.label || '';
  $('set-enabled').checked = set.enabled !== false;
  syncSetEnabledText();
  // The current members (each can be deleted, on save); new entries can
  // be appended.
  setEditMembers = setMembersOf(set).slice();
  renderSetMembers();
  resetRuleList('set', triggerSetOf(set));
  // One route for the whole set; "Mixed" until one is picked if the
  // members differ. A stale member keeps its own and is not counted.
  var routed = setEditMembers.filter(function (t) { return txStatus(t).label !== 'Stale'; });
  var vias = routed.map(function (t) { return t.broadcastVia === 'slipstream' ? 'slipstream' : 'public'; });
  var m0 = routed[0] || {};
  $('set-route').value = vias.length && vias.some(function (x) { return x !== vias[0]; }) ? 'mixed' : (vias[0] || 'public');
  $('set-fallback').value = (m0.publicFallbackDays === null || m0.publicFallbackDays === undefined) ? '' : String(m0.publicFallbackDays);
  syncSetFallbackRow();
  // A pending or archived set is label-only: once a member is out the
  // door its trigger, arm and members cannot change, so only the label
  // shows.
  var st = setStatus(set);
  setEditLocked = st.settled || st.pending;
  ['set-enabled-wrap', 'set-new-txs-section', 'set-triggers-section', 'set-route-section'].forEach(function (id) {
    $(id).style.display = setEditLocked ? 'none' : '';
  });
  $('set-enabled').disabled = setEditLocked;
  setRuleListLocked('set', setEditLocked);
  $('btn-set-add-tx').disabled = setEditLocked;
  syncSetRemoveButtons();
  openSetModal('Edit trigger set', 'Save changes');
  $('set-label').focus();
}

// New transaction entries (notes, hex, import, remove), numbered after
// the members. Each entry holds its fields by reference; the class names
// are what the page checks find them by.
function appendSetNewTxEntry() {
  var entry = mkEl('div', 'set-new-tx-entry');
  var head = mkEl('div', 'rule-head');
  entry.__titleEl = mkEl('b', null, 'Transaction');
  head.appendChild(entry.__titleEl);
  entry.__removeBtn = mkEl('button', 'rule-remove set-new-tx-remove', '× Remove');
  entry.__removeBtn.type = 'button';
  entry.__removeBtn.addEventListener('click', function () { removeSetNewTxEntry(entry); });
  head.appendChild(entry.__removeBtn);
  entry.appendChild(head);
  entry.appendChild(mkEl('label', null, 'Notes (optional)'));
  entry.__notesEl = mkEl('textarea', 'plain set-new-tx-notes');
  entry.__notesEl.style.minHeight = '56px';
  entry.__notesEl.placeholder = 'What is this one for? e.g. Pays the mortgage from the joint wallet; signed Oct 2026, RBF on.';
  entry.appendChild(entry.__notesEl);
  entry.appendChild(mkEl('label', null, 'Signed transaction (hex or PSBT)'));
  var dz = mkEl('div', 'tx-dropzone');
  entry.__hexEl = mkEl('textarea', 'plain set-new-tx-hex');
  entry.__hexEl.style.minHeight = '120px';
  entry.__hexEl.placeholder = '02000000…';
  entry.__hexEl.spellcheck = false;
  entry.__hexEl.addEventListener('input', syncSetRemoveButtons);
  dz.appendChild(entry.__hexEl);
  var dzFoot = mkEl('div', 'tx-dropzone-foot');
  var imp = mkEl('button', 'set-new-tx-import', 'Import from file…');
  imp.type = 'button';
  imp.addEventListener('click', function () {
    pendingImportTarget = { hex: entry.__hexEl, msg: $('set-msg') };
    $('btc-file').click();
  });
  dzFoot.appendChild(imp);
  dzFoot.appendChild(mkEl('span', 'tx-dropzone-hint', 'or drop a .psbt / .hex file here'));
  dz.appendChild(dzFoot);
  dz.addEventListener('dragover', function (e) {
    e.preventDefault();
    dz.classList.add('dragover');
  });
  dz.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget || !dz.contains(e.relatedTarget)) dz.classList.remove('dragover');
  });
  dz.addEventListener('drop', function (e) {
    e.preventDefault();
    dz.classList.remove('dragover');
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) importTxFile(file, entry.__hexEl, $('set-msg'), null);
  });
  entry.appendChild(dz);
  $('set-new-txs-list').appendChild(entry);
  syncSetNewTxEntries();
  return entry;
}
function setNewTxEntrySets() {
  return Array.prototype.filter.call($('set-new-txs-list').children || [], function (e) { return !!e.__hexEl; })
    .map(function (e) { return { root: e, fields: { notes: e.__notesEl, hex: e.__hexEl }, titleEl: e.__titleEl, removeBtn: e.__removeBtn }; });
}
// Blank entries are ignored; notes without hex blocks the save (n is the
// entry's position, for the message).
function collectNewTxEntries(sets) {
  var snap = sets.map(function (x, i) {
    return { notes: x.fields.notes.value.trim(), hex: x.fields.hex.value.trim(), n: i + 1 };
  });
  return {
    filled: snap.filter(function (e) { return !!e.hex; }),
    noteless: snap.filter(function (e) { return !e.hex && e.notes !== ''; })[0] || null,
  };
}
function syncSetNewTxEntries() {
  var base = setEditMembers.length;
  var entries = setNewTxEntrySets();
  entries.forEach(function (x, i) {
    x.titleEl.textContent = 'Transaction ' + (base + i + 1);
    // Add always keeps one entry.
    x.removeBtn.style.display = setAdding && entries.length <= 1 ? 'none' : '';
  });
  syncSetRemoveButtons();
}
function removeSetNewTxEntry(entry) {
  if (setAdding) {
    if (setNewTxEntrySets().length <= 1) return;
  } else if (entry.__hexEl.value.trim() && setEditMembers.length + collectNewTxEntries(setNewTxEntrySets()).filled.length <= 1) {
    setMsg($('set-msg'), 'This is the last transaction in the set — use Delete to remove the whole set.', false);
    return;
  }
  $('set-new-txs-list').removeChild(entry);
  syncSetNewTxEntries();
}

// Member boxes (number, amount, txid, delete, notes), rendered from
// setEditMembers so deletions renumber at once. Notes typed
// here are kept across a re-render.
var setMemberNotesEls = {}; // tx id -> its notes box
function renderSetMembers() {
  var membersEl = $('set-members-list');
  var typed = {};
  Object.keys(setMemberNotesEls).forEach(function (id) { typed[id] = setMemberNotesEls[id].value; });
  membersEl.innerHTML = '';
  setMemberNotesEls = {};
  setEditMembers.forEach(function (t, i) {
    // One box per transaction: "Tx N · amount" over its short txid, its
    // Delete beside them, its notes below.
    var box = mkEl('div', 'set-member');
    var line = mkEl('div', 'set-member-head');
    var name = mkEl('div', 'set-member-name');
    name.appendChild(mkEl('div', null, 'Tx ' + (i + 1) + ' · ' + fmtBtc(t.totalOutSats) + ' BTC'));
    name.appendChild(mkEl('div', 'set-member-txid', t.txid.slice(0, 16) + '…'));
    line.appendChild(name);
    var rm = mkEl('button', 'rule-remove set-member-remove', '× Delete');
    rm.type = 'button';
    rm.addEventListener('click', function () { removeSetMember(t.id); });
    line.appendChild(rm);
    box.appendChild(line);
    var notes = mkEl('input', 'set-member-notes');
    notes.type = 'text';
    notes.placeholder = 'Notes (optional)';
    notes.value = Object.prototype.hasOwnProperty.call(typed, t.id) ? typed[t.id] : (t.notes || '');
    setMemberNotesEls[t.id] = notes;
    box.appendChild(notes);
    membersEl.appendChild(box);
  });
  syncSetRemoveButtons();
}
function removeSetMember(id) {
  // The last transaction cannot go here — the set would be empty. Deleting
  // the set (with its last transaction) is the Delete button on the set.
  var remaining = setEditMembers.length - 1 + collectNewTxEntries(setNewTxEntrySets()).filled.length;
  if (remaining <= 0) {
    setMsg($('set-msg'), 'This is the last transaction in the set — use Delete on the set to delete it with its transaction.', false);
    return;
  }
  setEditMembers = setEditMembers.filter(function (t) { return t.id !== id; });
  renderSetMembers();
  syncSetNewTxEntries();
}
// Remove buttons follow the click guards (at least one member must
// remain); the handlers re-check.
function syncSetRemoveButtons() {
  var filled = collectNewTxEntries(setNewTxEntrySets()).filled.length;
  Array.prototype.forEach.call($('set-members-list').children || [], function (box) {
    Array.prototype.forEach.call(box.children || [], function (line) {
      Array.prototype.forEach.call(line.children || [], function (c) {
        if ((c.className || '').split(' ').indexOf('set-member-remove') !== -1) {
          c.disabled = setEditLocked || (setEditMembers.length <= 1 && filled === 0);
        }
      });
    });
  });
  var remaining = setEditMembers.length + filled;
  setNewTxEntrySets().forEach(function (x) {
    var isFilled = !!x.fields.hex.value.trim();
    x.removeBtn.disabled = setEditLocked || (!setAdding && isFilled && remaining <= 1);
  });
}

// Back to empty (closed or not).
function resetSetForm() {
  editingSetId = null;
  setAdding = false;
  setEditMembers = [];
  setMemberNotesEls = {};
  setEditLocked = false;
  $('set-label').value = '';
  $('set-enabled').checked = true;
  $('set-enabled').disabled = false;
  syncSetEnabledText();
  ['set-enabled-wrap', 'set-new-txs-section', 'set-triggers-section', 'set-route-section'].forEach(function (id) {
    $(id).style.display = '';
  });
  $('set-route').value = 'public';
  $('set-fallback').value = '';
  syncSetFallbackRow();
  $('btn-set-add-tx').disabled = false;
  $('set-members-list').innerHTML = '';
  $('set-new-txs-list').innerHTML = '';
  resetRuleList('set');
  setRuleListLocked('set', false);
  $('set-msg').textContent = '';
}
function cancelSet() {
  var wasAdding = setAdding;
  resetSetForm();
  $('set-modal').classList.remove('open');
  if (wasAdding && onAddModalClosed) { var cb = onAddModalClosed; onAddModalClosed = null; cb(); }
}

// The popup closes with Cancel, the X or the backdrop.
$('btn-set-cancel').addEventListener('click', function () { cancelSet(); });
$('set-enabled').addEventListener('change', function () { syncSetEnabledText(); });
$('btn-set-add-tx').addEventListener('click', function () {
  var entry = appendSetNewTxEntry();
  if (entry.__hexEl.focus) entry.__hexEl.focus();
});
// The fallback row shows only while the route is Slipstream, with a note
// on what the duration means.
function syncSetFallbackRow() {
  var slip = $('set-route').value === 'slipstream';
  $('set-fallback-row').style.display = slip ? '' : 'none';
  var v = $('set-fallback').value;
  $('set-fallback-note').textContent = slip ? fallbackAddNote(v === '' ? null : parseInt(v, 10)) : '';
}
$('set-route').addEventListener('change', syncSetFallbackRow);
$('set-fallback').addEventListener('change', syncSetFallbackRow);
// The rule list: the popup carries a list of rule panels plus how they
// combine. Panels are built in JS and held by reference, never
// re-queried by id.
var MAX_RULES_PER_TX = 5;
var TRIGGER_TYPE_OPTIONS = [
  { value: 'checkin', label: 'Check-in — fire after days of silence' },
  { value: 'price', label: 'BTC price' },
  { value: 'utxo', label: 'UTXO moved' },
  { value: 'blockheight', label: 'Block height' },
  { value: 'setdate', label: 'Set date' },
  { value: 'feemarket', label: 'Fee market' },
  { value: 'manual', label: 'Manual only — no trigger' },
];
var ruleLists = { set: { op: 'OR', panels: [], nextIdx: 0 } };
function mkOption(value, label, selected) {
  var o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  if (selected) o.selected = true;
  return o;
}
function fieldLabel(forId, text) {
  var l = document.createElement('label');
  l.htmlFor = forId;
  l.textContent = text;
  return l;
}
function inlineUnit(children) {
  var d = mkEl('div', 'inline-unit');
  children.forEach(function (c) { d.appendChild(c); });
  return d;
}
// One rule panel: the trigger picker and every type's param rows (ids
// like set-rule-0-trigger so labels resolve; the code uses the returned
// references).
function buildRulePanel(prefix, idx, rule) {
  var pfx = prefix + '-rule-' + idx;
  var panel = { root: null, titleEl: null, typeSel: null, rows: {}, f: {}, removeBtn: null, prefix: prefix };
  var root = mkEl('div', 'rule');
  root.id = pfx;
  panel.root = root;
  var head = mkEl('div', 'rule-head');
  var title = mkEl('b', null, 'Rule ' + (idx + 1));
  panel.titleEl = title;
  head.appendChild(title);
  var rm = mkEl('button', 'rule-remove', '\u00d7 Remove');
  rm.type = 'button';
  rm.addEventListener('click', function () { removeRulePanel(prefix, panel); });
  panel.removeBtn = rm;
  head.appendChild(rm);
  root.appendChild(head);
  var lab = fieldLabel(pfx + '-trigger', 'Trigger');
  root.appendChild(lab);
  var sel = document.createElement('select');
  sel.id = pfx + '-trigger';
  TRIGGER_TYPE_OPTIONS.forEach(function (o) { sel.appendChild(mkOption(o.value, o.label, o.value === rule.type)); });
  sel.value = rule.type;
  sel.addEventListener('change', function () { syncRulePanel(panel); syncRuleTypeOptions(panel.prefix); });
  panel.typeSel = sel;
  root.appendChild(sel);
  // Check-in row.
  var rCheckin = mkEl('div');
  rCheckin.id = pfx + '-trigger-checkin-row';
  rCheckin.appendChild(fieldLabel(pfx + '-threshold', 'Days of silence'));
  var th = document.createElement('input');
  th.type = 'number'; th.id = pfx + '-threshold'; th.min = '1'; th.max = '3650'; th.value = '35';
  rCheckin.appendChild(inlineUnit([th, mkEl('span', null, 'days')]));
  panel.f.threshold = th;
  panel.rows.checkin = rCheckin;
  root.appendChild(rCheckin);
  // Price row.
  var rPrice = mkEl('div');
  rPrice.id = pfx + '-trigger-price-row';
  rPrice.appendChild(fieldLabel(pfx + '-value', 'BTC price'));
  var opSel = document.createElement('select');
  opSel.id = pfx + '-op'; opSel.style.flex = '0 0 auto';
  opSel.appendChild(mkOption('>=', '\u2265', true));
  opSel.appendChild(mkOption('<=', '\u2264', false));
  opSel.value = '>=';
  var val = document.createElement('input');
  val.type = 'number'; val.id = pfx + '-value'; val.min = '1'; val.step = 'any'; val.placeholder = '150000';
  rPrice.appendChild(inlineUnit([opSel, mkEl('span', null, '$'), val]));
  var priceNote = mkEl('p', 'guard-note', 'Guard: the two price sources must agree within your price-agreement setting \u2014 the primary price source decides.');
  priceNote.id = pfx + '-trigger-price-note';
  rPrice.appendChild(priceNote);
  panel.f.op = opSel; panel.f.value = val; panel.f.priceNote = priceNote;
  panel.rows.price = rPrice;
  root.appendChild(rPrice);
  // UTXO row.
  var rUtxo = mkEl('div');
  rUtxo.id = pfx + '-trigger-utxo-row';
  rUtxo.appendChild(fieldLabel(pfx + '-outpoint', 'UTXO (txid:vout)'));
  var out = document.createElement('input');
  out.type = 'text'; out.id = pfx + '-outpoint'; out.placeholder = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16:0'; out.spellcheck = false;
  rUtxo.appendChild(out);
  rUtxo.appendChild(fieldLabel(pfx + '-utxo-mode', 'Fire on'));
  var mode = document.createElement('select');
  mode.id = pfx + '-utxo-mode';
  mode.appendChild(mkOption('confirmed', 'Confirmed \u2014 N confirmations', true));
  mode.appendChild(mkOption('unconfirmed', 'Unconfirmed (in mempool)', false));
  mode.value = 'confirmed';
  mode.addEventListener('change', function () { syncRuleUtxoNote(panel); });
  rUtxo.appendChild(mode);
  var confsRow = mkEl('div');
  confsRow.id = pfx + '-trigger-utxo-confs-row';
  confsRow.appendChild(fieldLabel(pfx + '-utxo-confs', 'Fire after'));
  var confs = document.createElement('input');
  confs.type = 'number'; confs.id = pfx + '-utxo-confs'; confs.min = '1'; confs.max = '100'; confs.value = '1';
  confs.addEventListener('input', function () { syncRuleUtxoNote(panel); });
  confsRow.appendChild(inlineUnit([confs, mkEl('span', null, 'confirmations')]));
  rUtxo.appendChild(confsRow);
  var utxoNote = mkEl('p', 'guard-note', 'Guard: only a confirmed spend fires \u2014 an unconfirmed (mempool) spend only watches until it confirms.');
  utxoNote.id = pfx + '-trigger-utxo-note';
  rUtxo.appendChild(utxoNote);
  panel.f.outpoint = out; panel.f.utxoMode = mode; panel.f.utxoConfs = confs; panel.f.utxoConfsRow = confsRow; panel.f.utxoNote = utxoNote;
  panel.rows.utxo = rUtxo;
  root.appendChild(rUtxo);
  // Block-height row.
  var rBh = mkEl('div');
  rBh.id = pfx + '-trigger-blockheight-row';
  rBh.appendChild(fieldLabel(pfx + '-blockheight', 'Block height'));
  var bh = document.createElement('input');
  bh.type = 'number'; bh.id = pfx + '-blockheight'; bh.min = '1'; bh.max = '10000000'; bh.placeholder = '1000000';
  rBh.appendChild(inlineUnit([bh, mkEl('span', null, 'block')]));
  rBh.appendChild(mkEl('p', 'guard-note', 'Fires when the chain reaches this height \u2014 a reorg can\u2019t un-fire it.'));
  panel.f.blockheight = bh;
  panel.rows.blockheight = rBh;
  root.appendChild(rBh);
  // Set-date row.
  var rSd = mkEl('div');
  rSd.id = pfx + '-trigger-setdate-row';
  rSd.appendChild(fieldLabel(pfx + '-setdate', 'Date and time'));
  var sd = document.createElement('input');
  sd.type = 'datetime-local'; sd.id = pfx + '-setdate';
  rSd.appendChild(sd);
  rSd.appendChild(mkEl('p', 'guard-note', 'Fires at this date and time, whether or not you check in.'));
  panel.f.setdate = sd;
  panel.rows.setdate = rSd;
  root.appendChild(rSd);
  // Fee-market row.
  var rFm = mkEl('div');
  rFm.id = pfx + '-trigger-feemarket-row';
  rFm.appendChild(fieldLabel(pfx + '-feemarket-dir', 'Direction'));
  var dir = document.createElement('select');
  dir.id = pfx + '-feemarket-dir';
  dir.appendChild(mkOption('below', 'Fee falls to or below', true));
  dir.appendChild(mkOption('above', 'Fee rises to or above', false));
  dir.value = 'below';
  rFm.appendChild(dir);
  rFm.appendChild(fieldLabel(pfx + '-feemarket', 'Economy fee'));
  var fm = document.createElement('input');
  fm.type = 'number'; fm.id = pfx + '-feemarket'; fm.min = '0.1'; fm.step = 'any'; fm.placeholder = '5';
  rFm.appendChild(inlineUnit([fm, mkEl('span', null, 'sat/vB')]));
  rFm.appendChild(mkEl('p', 'guard-note', 'Fires when the fee crosses this rate in the direction you choose.'));
  panel.f.feemarketDir = dir; panel.f.feemarket = fm;
  panel.rows.feemarket = rFm;
  root.appendChild(rFm);
  // Manual row.
  var rManual = mkEl('div');
  rManual.id = pfx + '-trigger-manual-row';
  var mNote = mkEl('p', 'rule-manual-note', 'Never fires \u2014 manual only');
  mNote.id = pfx + '-trigger-manual-note';
  rManual.appendChild(mNote);
  panel.f.manualNote = mNote;
  panel.rows.manual = rManual;
  root.appendChild(rManual);
  fillRulePanel(panel, rule);
  return panel;
}
// Show only the picked type's rows; the UTXO guard note
// follows the confirmation mode.
function syncRulePanel(panel) {
  var v = panel.typeSel.value;
  panel.rows.checkin.style.display = v === 'checkin' ? '' : 'none';
  panel.rows.price.style.display = v === 'price' ? '' : 'none';
  panel.rows.utxo.style.display = v === 'utxo' ? '' : 'none';
  panel.rows.blockheight.style.display = v === 'blockheight' ? '' : 'none';
  panel.rows.setdate.style.display = v === 'setdate' ? '' : 'none';
  panel.rows.feemarket.style.display = v === 'feemarket' ? '' : 'none';
  panel.rows.manual.style.display = v === 'manual' ? '' : 'none';
  if (v === 'utxo') syncRuleUtxoNote(panel);
}
function syncRuleUtxoNote(panel) {
  var mode = panel.f.utxoMode.value;
  panel.f.utxoConfsRow.style.display = mode === 'confirmed' ? '' : 'none';
  var n = parseInt(panel.f.utxoConfs.value, 10);
  if (!isFinite(n) || n < 1) n = 1;
  panel.f.utxoNote.textContent = utxoGuardNote(mode, n);
}
// Fill one panel from a rule (the Add form's default and the
// Edit form's pre-fill share this).
function fillRulePanel(panel, rule) {
  var f = panel.f;
  panel.typeSel.value = rule.type;
  f.threshold.value = rule.type === 'checkin' ? String(rule.params.thresholdDays) : '35';
  f.op.value = rule.type === 'price' ? rule.params.op : '>=';
  f.value.value = rule.type === 'price' ? String(rule.params.value) : '';
  f.outpoint.value = rule.type === 'utxo' ? rule.params.outpoint : '';
  f.blockheight.value = rule.type === 'blockheight' ? String(rule.params.targetHeight) : '';
  f.setdate.value = rule.type === 'setdate' ? isoToLocalDatetime(rule.params.fireAt) : '';
  f.feemarket.value = rule.type === 'feemarket' ? String(rule.params.maxFeeRate) : '';
  f.feemarketDir.value = rule.type === 'feemarket' && rule.params.direction === 'above' ? 'above' : 'below';
  var uconfs = rule.type === 'utxo' ? ((rule.params.confirmations === 0) ? 0 : (rule.params.confirmations || 1)) : 1;
  f.utxoMode.value = (rule.type === 'utxo' && uconfs === 0) ? 'unconfirmed' : 'confirmed';
  f.utxoConfs.value = String(uconfs === 0 ? 1 : uconfs);
  syncRulePanel(panel);
}
function utxoConfsFromPanel(panel) {
  if (panel.f.utxoMode.value === 'unconfirmed') return 0;
  var n = parseInt(panel.f.utxoConfs.value, 10);
  if (!isFinite(n) || n < 1 || n > 100) return null;
  return n;
}
// The rule a panel describes, or null if incomplete (an empty price or
// outpoint is not a rule yet).
function ruleFromPanel(panel) {
  var v = panel.typeSel.value;
  var f = panel.f;
  if (v === 'checkin') {
    var th = parseInt(f.threshold.value, 10);
    if (!isFinite(th) || th < 1) return null;
    return { type: 'checkin', params: { thresholdDays: th } };
  }
  if (v === 'price') {
    var val = parseFloat(f.value.value);
    if (!isFinite(val) || val <= 0) return null;
    return { type: 'price', params: { asset: 'BTC', op: f.op.value, value: val } };
  }
  if (v === 'utxo') {
    var out = f.outpoint.value.trim();
    if (!/^[0-9a-fA-F]{64}:[0-9]+$/.test(out)) return null;
    var ecf = utxoConfsFromPanel(panel);
    if (ecf === null) return null;
    return { type: 'utxo', params: { outpoint: out.toLowerCase(), condition: 'spent', confirmations: ecf } };
  }
  if (v === 'blockheight') {
    var bh = parseInt(f.blockheight.value, 10);
    if (!isFinite(bh) || bh < 1) return null;
    return { type: 'blockheight', params: { targetHeight: bh } };
  }
  if (v === 'setdate') {
    var sdv = f.setdate.value;
    if (!sdv || !isFinite(Date.parse(sdv))) return null;
    return { type: 'setdate', params: { fireAt: new Date(Date.parse(sdv)).toISOString() } };
  }
  if (v === 'feemarket') {
    var fm = parseFloat(f.feemarket.value);
    if (!isFinite(fm) || fm <= 0) return null;
    return { type: 'feemarket', params: { maxFeeRate: fm, direction: f.feemarketDir.value === 'above' ? 'above' : 'below' } };
  }
  return { type: 'manual', params: {} };
}
function ruleErrorHint(type) {
  return type === 'price' ? 'a BTC price above $0.'
    : type === 'utxo' ? 'an outpoint like txid:vout.'
    : type === 'blockheight' ? 'a block height above 0.'
    : type === 'setdate' ? 'a date and time.'
    : type === 'feemarket' ? 'a fee rate above 0 sat/vB.'
    : 'a number of days.';
}
// Read the rule set one form describes, or {set: null,
// error} naming the first incomplete rule.
function ruleSetFromForm(prefix) {
  var list = ruleLists[prefix];
  var rules = [];
  for (var i = 0; i < list.panels.length; i++) {
    var r = ruleFromPanel(list.panels[i]);
    if (!r) return { set: null, error: 'Fill in rule ' + (i + 1) + ': ' + ruleErrorHint(list.panels[i].typeSel.value) };
    rules.push(r);
  }
  if (!rules.length) return { set: null, error: 'Add at least one rule.' };
  return { set: { op: list.op, rules: rules }, error: null };
}
// Default params for a fresh rule, so empty fields render instead of
// "undefined".
function defaultRuleParams(type) {
  if (type === 'checkin') return { thresholdDays: 35 };
  if (type === 'price') return { op: '>=', value: '' };
  if (type === 'utxo') return { outpoint: '', condition: 'spent', confirmations: 1 };
  if (type === 'blockheight') return { targetHeight: '' };
  if (type === 'setdate') return { fireAt: '' };
  if (type === 'feemarket') return { maxFeeRate: '', direction: 'below' };
  return {};
}
// A new panel gets the first type no other panel uses.
function defaultRuleFor(prefix) {
  var list = ruleLists[prefix];
  var used = {};
  list.panels.forEach(function (p) { used[p.typeSel.value] = true; });
  var t = null;
  TRIGGER_TYPE_OPTIONS.some(function (o) { if (!used[o.value]) { t = o.value; return true; } return false; });
  if (!t) t = 'checkin';
  return { type: t, params: defaultRuleParams(t) };
}
// No duplicate rule types: types used by other panels are disabled as
// "(already used)".
function syncRuleTypeOptions(prefix) {
  var list = ruleLists[prefix];
  var used = {};
  list.panels.forEach(function (p) { used[p.typeSel.value] = true; });
  list.panels.forEach(function (p) {
    var own = p.typeSel.value;
    Array.prototype.forEach.call(p.typeSel.children, function (o) {
      if (o.tagName !== 'OPTION') return;
      var taken = o.value !== own && !!used[o.value];
      o.disabled = taken;
      var base = null;
      TRIGGER_TYPE_OPTIONS.some(function (t) { if (t.value === o.value) { base = t.label; return true; } return false; });
      o.textContent = taken ? (base || o.value) + ' (already used)' : (base || o.value);
    });
  });
}
function addRulePanel(prefix, rule) {
  var list = ruleLists[prefix];
  if (list.panels.length >= MAX_RULES_PER_TX) return null;
  var panel = buildRulePanel(prefix, list.nextIdx++, rule || defaultRuleFor(prefix));
  list.panels.push(panel);
  $(prefix + '-rules-list').appendChild(panel.root);
  syncRuleListChrome(prefix);
  return panel;
}
function removeRulePanel(prefix, panel) {
  var list = ruleLists[prefix];
  if (list.panels.length <= 1) return;
  var i = list.panels.indexOf(panel);
  if (i === -1) return;
  list.panels.splice(i, 1);
  $(prefix + '-rules-list').removeChild(panel.root);
  syncRuleListChrome(prefix);
}
// The combine cards, notes and buttons follow the list: no Remove on a
// single rule, Add disabled at the 5-rule cap.
function syncRuleListChrome(prefix) {
  var list = ruleLists[prefix];
  list.panels.forEach(function (p, i) {
    p.titleEl.textContent = 'Rule ' + (i + 1);
    p.removeBtn.style.display = list.panels.length > 1 ? '' : 'none';
  });
  var anyBtn = $(prefix + '-op-any');
  var allBtn = $(prefix + '-op-all');
  if (anyBtn) anyBtn.className = list.op === 'OR' ? 'op-card selected' : 'op-card';
  if (allBtn) allBtn.className = list.op === 'AND' ? 'op-card selected' : 'op-card';
  // The one-rule note: combining matters from the second rule, but the
  // section is visible from the first.
  var opNote = $(prefix + '-op-note');
  if (opNote) opNote.style.display = list.panels.length <= 1 ? '' : 'none';
  var addBtn = $(prefix + '-add-rule');
  var atCap = list.panels.length >= MAX_RULES_PER_TX;
  if (addBtn) addBtn.disabled = atCap;
  var capNote = $(prefix + '-rules-cap-note');
  if (capNote) capNote.style.display = atCap ? '' : 'none';
  syncRuleTypeOptions(prefix);
}
function resetRuleList(prefix, set) {
  var list = ruleLists[prefix];
  var listEl = $(prefix + '-rules-list');
  if (listEl) listEl.innerHTML = '';
  list.panels = [];
  list.nextIdx = 0;
  list.op = (set && set.op === 'AND') ? 'AND' : 'OR';
  var rules = (set && set.rules && set.rules.length) ? set.rules : [{ type: 'checkin', params: { thresholdDays: 35 } }];
  rules.forEach(function (r) { addRulePanel(prefix, r); });
  syncRuleListChrome(prefix);
}
function setRuleListLocked(prefix, locked) {
  var list = ruleLists[prefix];
  [$(prefix + '-op-any'), $(prefix + '-op-all'), $(prefix + '-add-rule')].forEach(function (b) { if (b) b.disabled = locked; });
  list.panels.forEach(function (p) {
    p.typeSel.disabled = locked;
    p.typeSel.title = locked ? 'The trigger cannot be changed once the transaction has been broadcast' : '';
    Object.keys(p.f).forEach(function (k) { p.f[k].disabled = locked; });
    p.removeBtn.disabled = locked;
  });
}
// The toggle and "+ Add rule" wiring, then the boot state: one default
// check-in rule.
$('set-op-any').addEventListener('click', function () { ruleLists.set.op = 'OR'; syncRuleListChrome('set'); });
$('set-op-all').addEventListener('click', function () { ruleLists.set.op = 'AND'; syncRuleListChrome('set'); });
$('set-add-rule').addEventListener('click', function () { addRulePanel('set'); });
resetRuleList('set');
$('set-modal-x').addEventListener('click', function () { cancelSet(); });
$('set-modal').addEventListener('click', function (e) {
  if (e.target === $('set-modal')) cancelSet();
});

// Save, in an order where no step leaves the set less safe than the
// result: Edit saves the set first (label, arm, trigger, route, and the
// members, a deleted one left out), then the new entries join it, then
// each changed note. Replacing every member: the set is saved unarmed,
// the new entries join, then the old members go and it is armed last.
// Add: one entry creates the set; with several, the set is created
// unarmed, the rest join it, and it is armed last.
// Deleting asks first. An error before anything is saved stays in the
// popup; one part way closes it and says what was saved.
var setDeleteConfirmed = false;
var setSharedConfirmed = false;
// Before anything is saved, each new transaction is checked: one already
// stored (or pasted twice) stops the save with an error in the popup; one
// spending the same coins as another or carrying validity warnings asks
// first. Returns { error } or { shared: [lines], warnings: [lines] }.
async function checkNewTxs(newTxs, base) {
  var seen = {};
  var shared = [];
  var warnings = [];
  var q = function (n) { return n.charAt(0) === '"' ? n : '"' + n + '"'; };
  for (var i = 0; i < newTxs.length; i++) {
    var hex = newTxs[i].hex;
    var name = 'Transaction ' + (base + newTxs[i].n);
    var r = await api('POST', '/api/bitcoin/txs/preview', { format: /^[0-9a-fA-F]+$/.test(hex) ? 'hex' : 'psbt', data: hex });
    if (r.duplicateOf) return { error: name + ' is already stored as ' + q(r.duplicateOf) + ', and a transaction can only be in one set. Remove it here; to have it fire on more conditions, add a rule to that set instead.' };
    var also = (r.sharesInputWith || []).map(q);
    for (var key in seen) {
      if (seen[key].txid === r.txid) return { error: name + ' is the same transaction as ' + key + ' — remove one of them.' };
      if (seen[key].inputs.some(function (x) { return r.inputs.indexOf(x) !== -1; })) also.push(key);
    }
    seen[name] = r;
    if (also.length) shared.push(name + ' spends the same coins as ' + also.join(', ') + '.');
    if (Array.isArray(r.warnings) && r.warnings.length) {
      r.warnings.forEach(function (w) {
        warnings.push((newTxs.length > 1 ? name + ': ' : '') + w + (w.slice(-1) === '.' ? '' : '.'));
      });
    }
  }
  return { shared: shared, warnings: warnings };
}
function classifyTxWarning(text) {
  var s = String(text || '');
  if (/testmempoolaccept/i.test(s)) return { cls: 'bad', badge: 'Core' };
  if (/confirmed spent|\bstale\b|negative fee|outputs exceed inputs|only has \d+ output|script mismatch|does not match/i.test(s)) {
    return { cls: 'bad', badge: 'Error' };
  }
  if (/sub-dust|\bdust\b|maxtxfee|nonstandard|sighash|timelock|bip 68/i.test(s)) {
    return { cls: 'warn', badge: 'Policy' };
  }
  return { cls: 'warn', badge: 'Warning' };
}
function buildWarningChecklistHtml(warnings) {
  if (!warnings || !warnings.length) return '';
  return '<ul class="warn-list">' + warnings.map(function (w) {
    var c = classifyTxWarning(w);
    return '<li class="warn-item ' + c.cls + '"><span class="warn-badge ' + c.cls + '">' + escapeHtml(c.badge) + '</span><span class="warn-text">' + escapeHtml(w) + '</span></li>';
  }).join('') + '</ul>';
}
// One save at a time: a second click while one runs does nothing.
var setSaving = false;
$('btn-set-save').addEventListener('click', async function () {
  if (setSaving) return;
  var adding = setAdding;
  var verb = adding ? 'Add' : 'Save';
  var sres = ruleSetFromForm('set');
  var trig = sres.set;
  if (!trig) { setMsg($('set-msg'), sres.error, false); return; }
  var satisfiedTitle = verb + (trig.rules.length > 1 ? ' a rule set that is already satisfied?' : ' a rule that is already satisfied?');
  var oldSet = adding ? null : (S.bitcoin.sets || []).find(function (s) { return s.id === editingSetId; }) || null;
  var triggerChanged = !oldSet || (JSON.stringify(triggerSetOf(oldSet)) !== JSON.stringify(trig));
  var keptNow = setEditMembers.map(function (t) { return t.id; });
  var removedCount = oldSet ? (oldSet.txIds || []).filter(function (id) { return keptNow.indexOf(id) === -1; }).length : 0;
  var collected = collectNewTxEntries(setNewTxEntrySets());
  if (collected.noteless) { setMsg($('set-msg'), 'Transaction ' + (setEditMembers.length + collected.noteless.n) + ' has notes but no signed transaction — paste its hex or remove the entry.', false); return; }
  var newTxs = collected.filled;
  if (adding && !newTxs.length) { setMsg($('set-msg'), 'Paste the signed transaction hex first.', false); return; }
  // The route chosen applies to every member, new ones included; while it
  // reads "Mixed", new txs take the first member's.
  var members0 = oldSet ? setMembersOf(oldSet) : [];
  var pickedVia = $('set-route').value === 'mixed' ? null : $('set-route').value;
  var newVia = pickedVia || (members0[0] && members0[0].broadcastVia) || 'public';
  var setFbVal = $('set-fallback').value;
  var newFb = pickedVia ? (setFbVal === '' ? null : parseInt(setFbVal, 10))
    : ((members0[0] && members0[0].publicFallbackDays !== undefined && members0[0].publicFallbackDays !== null) ? members0[0].publicFallbackDays : null);
  var label = $('set-label').value;
  var armed = $('set-enabled').checked;
  function doSave(triggerConfirmed) {
    if (setSaving) return Promise.resolve();
    setSaving = true;
    $('btn-set-save').disabled = true;
    return doSaveOnce(triggerConfirmed).finally(function () { setSaving = false; $('btn-set-save').disabled = false; });
  }
  function doSaveOnce(triggerConfirmed) {
    return (async function () {
      var created = [];
      var setId = editingSetId;
      var saved = false; // something is stored: a later error is a partial save
      var checkinReset = false;
      var triggerWarning = null;
      var armLast = adding && armed && newTxs.length > 1;
      // A set cannot be left empty, so replacing every member drops the old
      // ones last, with the set unarmed until then.
      var replaceAll = !adding && !setEditLocked && removedCount > 0 && keptNow.length === 0 && newTxs.length > 0;
      function note(r) {
        if (r && r.checkinReset) checkinReset = true;
        if (r && r.triggerWarning) triggerWarning = r.triggerWarning;
      }
      try {
        if (!adding) {
          var body = setEditLocked ? { label: label } : { label: label, trigger: trig, enabled: armed && !replaceAll };
          if (!setEditLocked && pickedVia) { body.broadcastVia = pickedVia; body.publicFallbackDays = newFb; }
          // A member left out is deleted; with no deletion txIds is omitted.
          if (removedCount && !replaceAll) body.txIds = keptNow;
          if (triggerConfirmed) body.triggerConfirmed = true;
          note(await api('PUT', '/api/bitcoin/sets/' + encodeURIComponent(editingSetId), body));
          saved = true;
        }
        for (var i = 0; i < newTxs.length; i++) {
          var txBody = { txHex: newTxs[i].hex, notes: newTxs[i].notes, broadcastVia: newVia, publicFallbackDays: newFb };
          if (setId) txBody.setId = setId;
          else {
            if (newTxs.length > 1) txBody.setLabel = label; else txBody.label = label;
            txBody.trigger = trig; txBody.enabled = armed && !armLast;
          }
          if (triggerConfirmed) txBody.triggerConfirmed = true;
          var cr = await api('POST', '/api/bitcoin/txs', txBody);
          created.push(cr.tx);
          saved = true;
          if (!setId && cr.set) setId = cr.set.id;
          note(cr);
        }
        if (armLast || replaceAll) {
          // The trigger rides along, so the server's already-satisfied
          // gate checks it as it is armed.
          var armBody = { enabled: armed, trigger: trig };
          if (replaceAll) armBody.txIds = created.map(function (t) { return t.id; });
          if (triggerConfirmed) armBody.triggerConfirmed = true;
          note(await api('PUT', '/api/bitcoin/sets/' + encodeURIComponent(setId), armBody));
        }
        for (var n = 0; n < setEditMembers.length; n++) {
          var mt = setEditMembers[n];
          var notesEl = setMemberNotesEls[mt.id];
          if (notesEl && notesEl.value !== (mt.notes || '')) {
            await api('PUT', '/api/bitcoin/txs/' + encodeURIComponent(mt.id), { notes: notesEl.value });
          }
        }
        var doneMsg = adding
          ? (created.length === 1 ? 'Transaction added' : 'Trigger set "' + (label || 'Untitled set') + '" created with ' + created.length + ' transactions')
            + (armed ? ' and armed. ' : ', unarmed. ') + (created.length === 1 ? 'TXID ' : 'TXIDs ')
            + created.map(function (t) { return t.txid; }).join(', ') + (armed ? ' — use the switch to disarm it.' : ' — use the switch to arm it.')
          : 'Saved.'
            + (created.length ? ' Added ' + created.length + (created.length === 1 ? ' transaction.' : ' transactions.') : '')
            + (removedCount ? ' Deleted ' + removedCount + (removedCount === 1 ? ' transaction.' : ' transactions.') : '');
        if (checkinReset) doneMsg += ' Your check-in was reset to today.';
        if (triggerWarning) doneMsg += ' ' + triggerWarning;
        cancelSet();
        setMsg($('btc-all-msg'), doneMsg, true);
        await load();
      } catch (e) {
        // The server's already-satisfied gate backs up the pre-check (the
        // price can cross in between). Retrying with the confirm repeats
        // only steps that are safe to repeat.
        if (created.length === 0 && e.message && e.message.indexOf('would fire on the next evaluation') !== -1) {
          showConfirm(satisfiedTitle, 'This rule is already satisfied — it would fire on the next evaluation. ' + verb + ' it anyway?', function () { doSave(true); }, verb + ' anyway');
          return;
        }
        if (!saved) { setMsg($('set-msg'), e.message, false); return; }
        // Part saved: close, so a retry cannot send the same transactions
        // again, and say what is stored.
        var partMsg = replaceAll
          ? 'Saved the set and added ' + created.length + ' of ' + newTxs.length + ' new transactions before an error: ' + e.message
            + ' The set was left unarmed with its old transactions — use Edit to finish.'
          : armLast && created.length === newTxs.length
          ? 'Trigger set "' + (label || 'Untitled set') + '" was created with ' + created.length + ' transactions but left unarmed: ' + e.message + ' Use the switch to arm it.'
          : (adding ? 'Added ' + created.length + ' of ' + newTxs.length + ' transactions'
            : 'Saved the set' + (newTxs.length ? ' and added ' + created.length + ' of ' + newTxs.length + ' new transactions' : ''))
            + ' before an error: ' + e.message + (created.length < newTxs.length ? ' Use Edit to add the rest.' : '');
        cancelSet();
        setMsg($('btc-all-msg'), partMsg, false);
        await load();
      }
    })();
  }
  // Deleting transactions asks first.
  if (removedCount && !setDeleteConfirmed) {
    showConfirm(removedCount === 1 ? 'Delete a transaction?' : 'Delete ' + removedCount + ' transactions?',
      'Removing a transaction from its set deletes it from Standby. It will not be broadcast, and its signed transaction is gone from Standby (keep a copy if you may need it).',
      function () { setDeleteConfirmed = true; $('btn-set-save').click(); }, 'Delete and save');
    return;
  }
  if (newTxs.length && !setSharedConfirmed) {
    var pre;
    try { pre = await checkNewTxs(newTxs, setEditMembers.length); }
    catch (e) { setDeleteConfirmed = false; setMsg($('set-msg'), e.message, false); return; }
    if (pre.error) { setDeleteConfirmed = false; setMsg($('set-msg'), pre.error, false); return; }
    if (pre.shared.length || (pre.warnings && pre.warnings.length)) {
      var hasWarnings = !!(pre.warnings && pre.warnings.length);
      var confirmTitle = pre.shared.length ? 'Spends the same coins as another transaction?' : 'Transaction warning';
      var confirmBody = pre.shared.length
        ? pre.shared.join(' ') + ' Only one transaction spending the same coins can ever confirm.' + (hasWarnings ? ' Also review the warnings below.' : '') + ' ' + verb + ' anyway?'
        : 'Review these warnings before saving. ' + verb + ' anyway?';
      var warnHtml = hasWarnings ? buildWarningChecklistHtml(pre.warnings) : '';
      showConfirm(confirmTitle,
        confirmBody,
        function () { setSharedConfirmed = true; $('btn-set-save').click(); }, verb + ' anyway',
        function () { setDeleteConfirmed = false; },
        warnHtml);
      return;
    }
  }
  setDeleteConfirmed = false;
  setSharedConfirmed = false;
  // A price, UTXO, height, date or fee rule that is already satisfied
  // would fire on the next evaluation: ask the server once and confirm
  // first. Confirming sends triggerConfirmed. Runs after the check-in
  // reset confirm too, so confirming the reset does not skip it.
  async function checkSatisfiedThenSave() {
    if (triggerChanged && trig.rules.some(function (r) { return r.type === 'price' || r.type === 'utxo' || r.type === 'blockheight' || r.type === 'setdate' || r.type === 'feemarket'; })) {
      try {
        var chk = await api('POST', '/api/triggers/check', { trigger: trig });
        if (chk && chk.warning) {
          showConfirm(satisfiedTitle, chk.warning + ' ' + verb + ' it anyway?', function () { doSave(true); }, verb + ' anyway');
          return;
        }
      } catch (e) { /* the save proceeds — the server gates the price, UTXO, block-height, set-date, and fee-market cases */ }
    }
    doSave();
  }
  // Adding to an armed set, arming a set, or changing an armed set's
  // trigger, while its check-in rule is inside its danger zone resets the
  // check-in on the server (it could fire soon), so confirm first; an
  // unarmed set resets nothing. With several check-in rules, the soonest
  // measures the window, from the set's own clock (frozen time counts
  // out, as on the server).
  var arming = !!(editingSetId && oldSet && oldSet.enabled === false);
  if (armed && (newTxs.length || (editingSetId && (triggerChanged || arming)))) {
    var ckTh = minSetCheckinThreshold(trig);
    var dz = ckTh === null ? null : dangerZone(ckTh, oldSet ? liveOffsetMs(oldSet) : 0);
    if (dz) {
      var doing = newTxs.length ? 'Adding it' : (arming && !triggerChanged ? 'Arming it' : 'Saving this trigger');
      showConfirm('Reset your check-in?',
        dz.overdue
          ? 'The release is due — your last check-in was ' + dz.daysSince + ' day' + (dz.daysSince === 1 ? '' : 's') + ' ago, so an armed transaction would broadcast on the next check. ' + doing + ' will reset your check-in to today and restart the countdown.'
          : 'Only ' + dz.daysLeft + ' day' + (dz.daysLeft === 1 ? '' : 's') + ' left until the release is due. ' + doing + ' will reset your check-in to today and restart the countdown.',
        function () { checkSatisfiedThenSave(); }, newTxs.length ? 'Add and reset' : (arming && !triggerChanged ? 'Arm and reset' : 'Save and reset'));
      return;
    }
  }
  await checkSatisfiedThenSave();
});

// What deleting a transaction does, for the prompts: for an active one it
// stops a future broadcast; one already sent cannot be recalled, and only
// Standby's record goes.
function deleteTxBody(tx, st) {
  if (tx.release && tx.release.status === 'submitted-slipstream') {
    return 'It has already been submitted to MARA Slipstream and is waiting to be mined — deleting it here does NOT cancel or recall it, and MARA can still mine it.';
  }
  if (tx.broadcasted) {
    var conf = tx.broadcasted.confirmations;
    if (tx.broadcasted.found === false) return 'It was already broadcast, but the network no longer reports it — deleting it here only removes it from Standby; it does not undo the broadcast.';
    if ((typeof conf === 'number' && conf > 0) || tx.broadcasted.blockHeight != null) return 'It has already been broadcast and confirmed on the network — deleting it here does NOT undo the broadcast.';
    return 'It is already in the public mempool waiting for its first confirmation — deleting it here does NOT stop or recall it, and it can still confirm on the network.';
  }
  // A restored broadcast record without the fact: broadcast, confirmation
  // unknown.
  if (st.label === 'Stale') return 'Its inputs were spent, so it will never broadcast — deleting it here only removes the record from Standby.';
  if (st.label === 'Broadcasted') return 'It has already been broadcast — deleting it here only removes it from Standby; it does not undo the broadcast.';
  return 'It will no longer be broadcast if the release runs.';
}

// Ask before deleting a set: its transactions are deleted with it. A set
// of one reads as its transaction.
function confirmDeleteSet(set, members) {
  var name = set.label || (members.length === 1 ? txDisplayName(members[0]) : 'Untitled set');
  var body;
  var title;
  if (members.length === 1) {
    title = 'Delete this transaction?';
    body = 'This deletes "' + name + '" from Standby. ' + deleteTxBody(members[0], txStatus(members[0])) + ' Its history goes with it.';
  } else {
    title = 'Delete this trigger set?';
    var sent = members.filter(function (t) { var st = txStatus(t); return st.settled || st.pending; }).length;
    body = 'This deletes "' + name + '" and its ' + members.length + ' transactions from Standby, with the set\'s history.'
      + (sent ? ' Transactions already broadcast or with MARA cannot be recalled by deleting them.' : ' None of them will be broadcast.');
  }
  showConfirm(title, body, function () { deleteSet(set.id); }, 'Delete');
}

async function deleteSet(id) {
  try {
    await api('DELETE', '/api/bitcoin/sets/' + encodeURIComponent(id));
    if (editingSetId === id) cancelSet();
    setMsg($('btc-all-msg'), 'Deleted.', true);
    await load();
  } catch (e) { setMsg($('btc-all-msg'), e.message, false); }
}

async function saveBitcoinSettings() {
  var s = await api('PUT', '/api/settings', {
    primaryApiUrl: $('btc-primary-url').value,
    secondaryApiUrl: $('btc-secondary-url').value,
    primaryRpc: rpcFieldsBody('primary'),
    secondaryRpc: rpcFieldsBody('secondary'),
    // The secondary toggle saves with the node settings; its URL is kept
    // while off.
    secondaryEnabled: $('btc-secondary-enabled').checked,
  });
  S.settings = s;
  // Dry-run lines were checked on the old nodes.
  dryRunResults = {};
}

$('btn-btc-save-nodes').addEventListener('click', async function () {
  try {
    await saveBitcoinSettings();
    setMsg($('btc-nodes-msg'), 'Nodes saved.', true);
    await load();
  } catch (e) { setMsg($('btc-nodes-msg'), e.message, false); }
});

$('btn-btc-test-conn').addEventListener('click', async function () {
  try {
    await saveBitcoinSettings();
    await api('POST', '/api/bitcoin/connection/test', {});
    setMsg($('btc-nodes-msg'), '', true);
    await load();
    openFailedNodeDetails();
  } catch (e) { setMsg($('btc-nodes-msg'), e.message, false); }
});


// The secondary settings hide or show at once; the value saves with Save
// nodes.
$('btc-secondary-enabled').addEventListener('change', syncSecondaryEnabled);
// Show/hide on every password box.
var PASSWORD_BOXES = ['btc-primary-rpc-password', 'btc-secondary-rpc-password', 'login-password', 'backup-password', 'backup-password2', 'restore-password',
  'setup-pw1', 'setup-pw2', 'login-new1', 'login-new2', 'login-cur', 'login-chg1', 'login-chg2', 'fresh-password'];
// Back to hidden (when its pop-up closes or the box is cleared), so a
// shown password does not stay shown next time.
function hidePassword(id) {
  var input = $(id);
  var btn = $(id + '-show');
  if (!input || !btn || input.type === 'password') return;
  input.type = 'password';
  btn.classList.remove('on');
  btn.title = 'Show password';
  btn.setAttribute('aria-label', btn.title);
}
// The eye (show) and crossed eye (hide) icons, once for every box.
var EYE_ICONS = '<svg class="eye-show" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><svg class="eye-hide" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';
PASSWORD_BOXES.forEach(function (id) {
  var btn = $(id + '-show');
  if (!btn) return;
  btn.innerHTML = EYE_ICONS;
  btn.addEventListener('click', function () {
    var input = $(id);
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.classList.toggle('on', show);
    btn.title = show ? 'Hide password' : 'Show password';
    btn.setAttribute('aria-label', btn.title);
  });
});
$('btc-primary-rpc').addEventListener('change', function () { syncRpc('primary'); });
$('btc-secondary-rpc').addEventListener('change', function () { syncRpc('secondary'); });

// Import from a file fills the hex box only; adding stays a separate
// step. A PSBT is finalized by the server first (a not-fully-signed one
// is rejected with the inputs named). Each entry's import button fills
// its own box (hexEl / msgEl).
var pendingImportTarget = null;
function base64OfBytes(bytes) {
  var bin = '';
  var chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function importTxFile(file, hexEl, msgEl, fileId) {
  if (!file) return;
  var reader = new FileReader();
  reader.onload = async function () {
    try {
      var bytes = new Uint8Array(reader.result);
      var text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
      if (/^[0-9a-fA-F]+$/.test(text) && text.length > 0 && text.length % 2 === 0) {
        // Hex file: put the hex straight in the box.
        hexEl.value = text;
        syncSetRemoveButtons();
      } else if (bytes.length >= 5 && bytes[0] === 0x70 && bytes[1] === 0x73 && bytes[2] === 0x62 && bytes[3] === 0x74 && bytes[4] === 0xff) {
        // A binary PSBT is base64-encoded for the JSON body and
        // finalized server-side.
        var r = await api('POST', '/api/bitcoin/txs/preview', { format: 'psbt', data: base64OfBytes(bytes), offline: true });
        hexEl.value = r.hex;
        syncSetRemoveButtons();
      } else {
        // Base64 PSBT text: finalize it server-side the same way.
        var b64 = text.replace(/\s+/g, '');
        var decodesToPsbt = false;
        if (/^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0) {
          try { var raw = atob(b64); decodesToPsbt = raw.slice(0, 4) === 'psbt' && raw.charCodeAt(4) === 0xff; } catch (e) { /* not base64 */ }
        }
        if (decodesToPsbt) {
          var r2 = await api('POST', '/api/bitcoin/txs/preview', { format: 'psbt', data: text, offline: true });
          hexEl.value = r2.hex;
          syncSetRemoveButtons();
        } else {
          // Neither hex nor a PSBT — say so plainly instead of
          // sending it as a PSBT and getting a PSBT error back.
          setMsg(msgEl, 'This file does not look like a signed transaction. Import a plain hex file or a fully-signed PSBT (.psbt).', false);
        }
      }
    } catch (e) { setMsg(msgEl, e.message, false); }
    if (fileId && $(fileId)) $(fileId).value = '';
  };
  reader.onerror = function () { setMsg(msgEl, 'Could not read that file.', false); if (fileId && $(fileId)) $(fileId).value = ''; };
  reader.readAsArrayBuffer(file);
}
$('btc-file').addEventListener('change', function () {
  var t = pendingImportTarget;
  pendingImportTarget = null;
  if (t) importTxFile($('btc-file').files && $('btc-file').files[0], t.hex, t.msg, 'btc-file');
});
