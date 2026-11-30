// Helpers the page check files share: reading the Transactions list and
// detail, readiness rows, check-in bars and rule panels, and the set routes.
'use strict';
// --- Transactions (js/txview.js) ---
// A "card" is the detail of one transaction or set: its section is
// chosen, its row clicked and the detail panel's children kept. The
// list's own view (section, selection, phone screen) is put back after.
const TXV_SECS = ['active', 'pending', 'archived'];
function kidsWith(el, cls) { return ((el && el.kids) || []).filter((c) => (c.className || '').split(' ').includes(cls)); }
function kidWith(el, cls) { return kidsWith(el, cls)[0] || null; }
function txvListRows() { return kidsWith(els['txv-rows'], 'txv-row'); }
function txvRowName(r) { return elText(kidWith(kidWith(r, 'txv-r1'), 'txv-name')); }
function txvView() {
  return {
    sec: TXV_SECS.find((x) => els['txv-seg-' + x] && els['txv-seg-' + x].classList.contains('on')) || 'active',
    key: (txvListRows().find((r) => r.classList.contains('sel')) || { dataset: {} }).dataset.key || null,
    open: !!(els['txv'] && els['txv'].classList.contains('detail-open')),
  };
}
function txvRestore(v) {
  els['txv-seg-' + v.sec].click();
  const r = txvListRows().find((x) => x.dataset.key === v.key);
  if (r) r.click();
  if (!v.open) els['txv-back'].click();
}
function snapCard() {
  const p = els['txv-panel'];
  return p && p.style.display !== 'none' ? { kids: p.kids.slice() } : null;
}
// Every card in one section ('active', 'pending' or 'archived').
function listCards(sec) {
  const v = txvView();
  els['txv-seg-' + sec].click();
  const out = [];
  const n = txvListRows().length;
  for (let i = 0; i < n; i++) {
    const r = txvListRows()[i];
    if (!r) continue;
    r.click();
    const c = snapCard();
    if (c) out.push(c);
  }
  txvRestore(v);
  return out;
}
function txCards() {
  return TXV_SECS.reduce((a, x) => a.concat(listCards(x)), []);
}
function cardByTitle(title) {
  const v = txvView();
  let found = null;
  for (const x of TXV_SECS) {
    els['txv-seg-' + x].click();
    const r = txvListRows().find((y) => txvRowName(y) === title);
    if (r) { r.click(); found = snapCard(); break; }
  }
  txvRestore(v);
  return found;
}
// Select a card in the list (left selected) and return its detail.
function selectCard(title) {
  for (const x of TXV_SECS) {
    els['txv-seg-' + x].click();
    const r = txvListRows().find((y) => txvRowName(y) === title);
    if (r) { r.click(); return snapCard(); }
  }
  return null;
}
// Which section a card's row is in, or null.
function cardSection(title) {
  const v = txvView();
  let found = null;
  for (const x of TXV_SECS) {
    els['txv-seg-' + x].click();
    if (txvListRows().some((y) => txvRowName(y) === title)) { found = x; break; }
  }
  txvRestore(v);
  return found;
}
function cardHead(card) { return card ? kidWith(card, 'txv-dhead') : null; }
function cardTitle(card) {
  const h = kidWith(cardHead(card), 'txv-dt');
  const t = h && h.kids.find((c) => c.tagName === 'H2');
  return t ? t.textContent : null;
}
function cardStatus(card) {
  return kidWith(kidWith(kidWith(cardHead(card), 'txv-dt'), 'txv-armwrap'), 'pill');
}
function cardSwitch(card) {
  const sw = kidWith(kidWith(kidWith(cardHead(card), 'txv-dt'), 'txv-armwrap'), 'switch');
  return sw ? sw.kids.find((c) => c.tagName === 'INPUT') : null;
}
const BUTTON_NAMES = { 'Dry-run': 'Dry run', 'Broadcast Now': 'Broadcast' };
function cardButton(card, label) {
  const want = BUTTON_NAMES[label] || label;
  return (kidWith(cardHead(card), 'txv-acts') || { kids: [] }).kids.find((b) => b.textContent === want) || null;
}
// A section of the detail by its heading ("Fires when", "Transactions").
function cardSec(card, title) {
  return kidsWith(card, 'txv-sec').find((x) => elText(kidWith(kidWith(x, 'txv-sh'), 'txv-k')) === title) || null;
}
// One block per transaction in the detail.
function txBlocks(card) { return kidsWith(cardSec(card, 'Transactions'), 'txv-txb'); }
// Everything the detail shows, as text.
function cardFaceText(card) {
  return card ? card.kids.map(elText).join(' ') : '';
}
// One transaction's Details in the detail, opened, read and closed again:
// { Fee: '…', 'Broadcast via': '…', … }, or null.
function txDetailsOf(title, i = 0) {
  const v = txvView();
  let out = null;
  for (const x of TXV_SECS) {
    els['txv-seg-' + x].click();
    const r = txvListRows().find((y) => txvRowName(y) === title);
    if (!r) continue;
    r.click();
    const tog = () => kidWith(txBlocks(snapCard())[i], 'txv-more');
    if (tog()) {
      tog().click();
      const dl = kidWith(txBlocks(snapCard())[i], 'txv-dl');
      if (dl) {
        out = {};
        for (let k = 0; k + 1 < dl.kids.length; k += 2) out[elText(dl.kids[k])] = elText(dl.kids[k + 1]);
      }
      tog().click();
    }
    break;
  }
  txvRestore(v);
  return out;
}
// Readiness blocks: one .readiness-tx per active trigger set, a
// .readiness-tx-row (label, status pill, fee pill on a standalone row)
// over a .readiness-tx-state line.
function readinessBlocks() {
  const txs = els['readiness-txs'];
  if (!txs) return null;
  return txs.kids
    .filter((b) => (b.className || '').split(' ').includes('readiness-tx'))
    .map((b) => {
      const row = b.kids[0] || { kids: [] };
      const state = b.kids[1];
      // The fee pill is on the first transaction line.
      const line1 = (b.kids || []).find((c) => (c.className || '').split(' ').includes('readiness-tx-member')) || { kids: [] };
      const fee = (line1.kids || []).find((k) => (k.className || '').split(' ').includes('fee-pill'));
      return {
        // A row is label and status pill; the state line is the condition
        // text; each transaction line may carry a fee pill.
        label: elText(row.kids[0] || {}) || '',
        status: (row.kids[1] || {}).textContent || '',
        statusCls: (row.kids[1] || {}).className || '',
        fee: fee ? fee.textContent || '' : '',
        headFee: (row.kids[2] || {}).textContent || '',
        state: state ? (state.textContent || '') : '',
      };
    });
}
function readinessBlock(label) {
  const blocks = readinessBlocks();
  return blocks && blocks.find((x) => x.label === label);
}
// Transaction lines under a set's header: label, a fee pill when the
// fee risk is known, and the right-pinned amount.
function readinessMembers(label) {
  const txs = els['readiness-txs'];
  if (!txs) return null;
  const block = txs.kids.find((b) => (b.className || '').split(' ').includes('readiness-tx')
    && elText((b.kids[0] || {}).kids[0] || {}) === label);
  if (!block) return null;
  return block.kids.slice(2)
    .filter((c) => (c.className || '').split(' ').includes('readiness-tx-member'))
    .map((c) => ({
      left: elText(c.kids[0] || {}) || '',
      leftCls: (c.kids[0] || {}).className || '',
      link: ((c.kids[0] || {}).kids || []).find((k) => k.className === 'txid-link') || null,
      amt: ((c.kids || []).find((k) => k.className === 'readiness-tx-member-amt') || {}).textContent || '',
      amtCls: ((c.kids || []).find((k) => k.className === 'readiness-tx-member-amt') || {}).className || '',
      hasPill: (c.kids || []).some((k) => (k.className || '').split(' ').includes('pill') && !(k.className || '').split(' ').includes('fee-pill')),
      kids: (c.kids || []).filter((k) => !(k.className || '').split(' ').includes('fee-pill')).length,
    }));
}
// A card's status line (sent, submitted, failed) under its first
// transaction, or ''.
function statusLineOf(card) {
  return card ? elText(kidWith(txBlocks(card)[0], 'txv-txl')) : '';
}
// A card's warning lines (shared input, timelock), in order.
function warnLines(card) {
  if (!card) return null;
  const out = [];
  txBlocks(card).forEach((b) => kidsWith(b, 'txv-txw').forEach((k) => out.push({ el: k, text: k.textContent || '' })));
  return out;
}
// Check-in bars: label, fill width, caption and class ('frozen' when
// disarmed).
function checkinBars() {
  const wrap = els['checkin-tx-bars'];
  if (!wrap) return null;
  return wrap.kids
    .filter((b) => (b.className || '').split(' ').includes('ck-tx'))
    .map((b) => {
      const label = (b.kids[0] || {}).textContent || '';
      const bar = b.kids[1] || { kids: [] };
      const fill = bar.kids[0] || { style: {} };
      const cap = (b.kids[2] || {}).textContent || '';
      return { label, width: parseFloat((fill.style || {}).width) || 0, fillBg: (fill.style || {}).background || '', caption: cap, cls: b.className || '' };
    });
}
function checkinBar(label) {
  const bars = checkinBars();
  return bars && bars.find((x) => x.label === label);
}
// How many cards read "Grace": the per-card view the grace card's count
// must match.
function gracePillCount() {
  return txCards().filter((c) => { const p = cardStatus(c); return !!p && p.textContent === 'Grace'; }).length;
}
// The option values carried by a <select> in the served HTML, in
// order, or null when the select is missing.
function selectValues(html, id) {
  const start = html.indexOf('id="' + id + '"');
  if (start === -1) return null;
  const block = html.slice(start, html.indexOf('</select>', start));
  return [...block.matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
}
// A 1-in/1-out tx spending FINNEY:1 (same shape as helpers.craft).
function selectAddTrigger(v) {
  // (0.8.2) The Add form's first rule panel carries the type
  // select now — set it there and fire its change.
  const p = rulePanels('set')[0];
  if (!p) return;
  const sel = panelTypeSelect(p);
  sel.value = v;
  fireChange(sel);
}
// --- rule-list helpers ---
// Rule panels are built in JS (not in els): walk the list's children and
// find fields by id within each.
// Saving transactions that spend the same coins as stored ones asks
// first; tests not about that confirm go on.
async function acceptSharedCoins() {
  if (els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
      && els['confirm-title'].textContent === 'Spends the same coins as another transaction?') {
    els['confirm-proceed'].click();
    await waitForRender();
  }
}
// Save the Add/Edit pop-up as a user does: Save, then past the
// shared-coins question if it comes up.
async function settleSave() { await waitForRender(); await acceptSharedCoins(); }
async function saveSet() { els['btn-set-save'].click(); await settleSave(); }
// The set routes. setOf(txId) is the id of the set a transaction is in.
async function setOf(txId) {
  const st = await (await fetch('/api/state')).json();
  return ((st.bitcoin.sets || []).find((x) => (x.txIds || []).includes(txId)) || {}).id || null;
}
function putSet(setId, body) {
  return fetch('/api/bitcoin/sets/' + setId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
function deleteSet(setId) {
  return fetch('/api/bitcoin/sets/' + setId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
}
// The Add popup's entries: the fields of the first (or i-th) one.
function addEntry(i) { return (els['set-new-txs-list'] && els['set-new-txs-list'].kids || [])[i || 0] || {}; }
function addHex(i) { return addEntry(i).__hexEl || null; }
function addNotes(i) { return addEntry(i).__notesEl || null; }
function rulePanels(prefix) {
  return (els[prefix + '-rules-list'] && els[prefix + '-rules-list'].kids) || [];
}
function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const c of (root.kids || [])) { const f = findById(c, id); if (f) return f; }
  return null;
}
function panelTypeSelect(panel) {
  return panel && panel.kids.find((c) => c.tagName === 'SELECT');
}
function panelRemoveBtn(panel) {
  const head = panel && panel.kids[0];
  return head && head.kids[1];
}
function panelSelectValues(panel, selId) {
  const sel = findById(panel, selId);
  if (!sel) return null;
  return (sel.kids || []).filter((c) => c.tagName === 'OPTION').map((o) => o.value);
}
// One option of a panel's type select (used types are disabled "(already
// used)").
function panelOption(panel, value) {
  const sel = panelTypeSelect(panel);
  if (!sel) return null;
  return (sel.kids || []).find((c) => c.tagName === 'OPTION' && c.value === value) || null;
}
function panelRowVisible(panel, rowId) {
  const row = findById(panel, rowId);
  return !!(row && row.style.display !== 'none');
}
// The detail's trigger lines, one per rule ("Fires when").
function triggerBoxes(card) {
  return kidsWith(kidWith(cardSec(card, 'Fires when'), 'txv-rules'), 'txv-rl');
}
// One trigger line: its type word, AND / OR, its Met pill, and the full
// condition and state (the hover title, "condition · state").
function boxParts(box) {
  if (!box) return null;
  const ty = kidWith(box, 'txv-ty');
  const op = kidWith(ty, 'txv-op');
  const pill = kidWith(box, 'pill');
  const crt = kidWith(kidWith(box, 'txv-cr'), 'txv-crt');
  const title = (crt && crt.title) || '';
  const cut = title.indexOf(' · ');
  return {
    box,
    k: ty ? elText(ty.kids[ty.kids.length - 1]) : '',
    op: op ? op.textContent : null,
    pill: pill ? pill.textContent : null,
    pillCls: pill ? pill.className.split(' ').filter((c) => c !== 'txv-st').join(' ') : null,
    words: crt ? crt.textContent : '',
    cond: cut === -1 ? title : title.slice(0, cut),
    now: cut === -1 ? '' : title.slice(cut + 3),
  };
}
function triggerParts(card) {
  return card ? boxParts(triggerBoxes(card)[0]) : null;
}
// AND / OR between a card's rules, or null for one rule.
function comboLine(card) {
  const p = boxParts(triggerBoxes(card)[1]);
  return p ? p.op : null;
}

// Values one feature file sets and a later one reads.
let appJs, idx, css, st0, checkinId, checkin10Id, graceUntil, graceTriggeredAt, domPrice26, domOr26, liveNewId;

// Set a transaction's release and broadcasted in the state file.
async function setDomTxFate(label, release, broadcasted) {
  const st = (await readState());
  for (const t of (st.bitcoin.txs || [])) {
    if (t.label === label) {
      t.release = release;
      if (broadcasted !== undefined) t.broadcasted = broadcasted;
      break;
    }
  }
  await writeState(st);
}
// Seed the grace period in the state file.
async function setDomGrace(grace) {
  const st = (await readState());
  st.grace = grace;
  await writeState(st);
}
// A detail's History: its toggle and its list (newest first).
function cardHistory(card) {
  const sec = card && kidsWith(card, 'txv-sec').find((x) => elText(kidWith(x, 'txv-more')).indexOf('History') !== -1);
  return sec ? { sec, tog: kidWith(sec, 'txv-more'), list: sec.kids.find((c) => c.className === 'timeline') || null } : null;
}
// Wait ms milliseconds.
function sleep26(ms) { return new Promise((r) => setTimeout(r, ms)); }
// The page's 1-second timer (captured, fired by hand).
function liveTickFn() {
  const ivs = (global.__intervals || []).filter((x) => x.ms === 1000);
  return ivs.length ? ivs[ivs.length - 1].fn : null;
}
