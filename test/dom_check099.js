// Standby DOM checks: runs the page's scripts (public/js/) in Node against a minimal DOM
// shim (El class, document/window/fetch stubs) and checks the rendered UI:
// the transactions list and detail, readiness rows, exchange and node rows,
// check-in bars, the grace card, Getting Started, the Add popup, status
// pills, Settings cards and help, history, rule sets, trigger sets
// and the live view. Runs against the app on :3478, seeded by
// dom_launcher099.py (armed txs of each trigger type, one check-in, one
// release check). setInterval is captured, not scheduled, so the process
// can exit.
'use strict';
const fs = require('fs');
const BASE = 'http://127.0.0.1:3478';
const DATA_FILE = require('os').tmpdir() + '/standby-test099-dom/state.json';
const els = {};
function elText(el) {
  // The shim stores textContent per element (no aggregation), so read the
  // children's text when an element's own is empty.
  if (!el) return '';
  if (el.textContent) return el.textContent;
  return (el.children || []).map(elText).join('');
}
// --- Transactions (js/txview.js) ---
// A "card" is the detail of one transaction or set: its section is
// chosen, its row clicked and the detail panel's children kept. The
// list's own view (section, selection, phone screen) is put back after.
const TXV_SECS = ['active', 'pending', 'archived'];
function kidsWith(el, cls) { return ((el && el.children) || []).filter((c) => (c.className || '').split(' ').includes(cls)); }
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
  return p && p.style.display !== 'none' ? { children: p.children.slice() } : null;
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
  const t = h && h.children.find((c) => c.tagName === 'H2');
  return t ? t.textContent : null;
}
function cardStatus(card) {
  return kidWith(kidWith(kidWith(cardHead(card), 'txv-dt'), 'txv-armwrap'), 'pill');
}
function cardSwitch(card) {
  const sw = kidWith(kidWith(kidWith(cardHead(card), 'txv-dt'), 'txv-armwrap'), 'switch');
  return sw ? sw.children.find((c) => c.tagName === 'INPUT') : null;
}
const BUTTON_NAMES = { 'Dry-run': 'Dry run', 'Broadcast Now': 'Broadcast' };
function cardButton(card, label) {
  const want = BUTTON_NAMES[label] || label;
  return (kidWith(cardHead(card), 'txv-acts') || { children: [] }).children.find((b) => b.textContent === want) || null;
}
// A section of the detail by its heading ("Fires when", "Transactions").
function cardSec(card, title) {
  return kidsWith(card, 'txv-sec').find((x) => elText(kidWith(kidWith(x, 'txv-sh'), 'txv-k')) === title) || null;
}
// One block per transaction in the detail.
function txBlocks(card) { return kidsWith(cardSec(card, 'Transactions'), 'txv-txb'); }
// Toggle a <details> by hand and fire its listener (the shim has no native
// behaviour).
function toggleDetails(el, open) {
  el.open = open;
  (el.listeners.toggle || []).forEach((f) => f({ target: el }));
}
// Everything the detail shows, as text.
function cardFaceText(card) {
  return card ? card.children.map(elText).join(' ') : '';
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
        for (let k = 0; k + 1 < dl.children.length; k += 2) out[elText(dl.children[k])] = elText(dl.children[k + 1]);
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
  return txs.children
    .filter((b) => (b.className || '').split(' ').includes('readiness-tx'))
    .map((b) => {
      const row = b.children[0] || { children: [] };
      const state = b.children[1];
      // The fee pill is on the first transaction line.
      const line1 = (b.children || []).find((c) => (c.className || '').split(' ').includes('readiness-tx-member')) || { children: [] };
      const fee = (line1.children || []).find((k) => (k.className || '').split(' ').includes('fee-pill'));
      return {
        // A row is label and status pill; the state line is the condition
        // text; each transaction line may carry a fee pill.
        label: elText(row.children[0] || {}) || '',
        status: (row.children[1] || {}).textContent || '',
        statusCls: (row.children[1] || {}).className || '',
        fee: fee ? fee.textContent || '' : '',
        headFee: (row.children[2] || {}).textContent || '',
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
  const block = txs.children.find((b) => (b.className || '').split(' ').includes('readiness-tx')
    && elText((b.children[0] || {}).children[0] || {}) === label);
  if (!block) return null;
  return block.children.slice(2)
    .filter((c) => (c.className || '').split(' ').includes('readiness-tx-member'))
    .map((c) => ({
      left: elText(c.children[0] || {}) || '',
      leftCls: (c.children[0] || {}).className || '',
      link: ((c.children[0] || {}).children || []).find((k) => k.className === 'txid-link') || null,
      amt: ((c.children || []).find((k) => k.className === 'readiness-tx-member-amt') || {}).textContent || '',
      amtCls: ((c.children || []).find((k) => k.className === 'readiness-tx-member-amt') || {}).className || '',
      hasPill: (c.children || []).some((k) => (k.className || '').split(' ').includes('pill') && !(k.className || '').split(' ').includes('fee-pill')),
      kids: (c.children || []).filter((k) => !(k.className || '').split(' ').includes('fee-pill')).length,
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
  return wrap.children
    .filter((b) => (b.className || '').split(' ').includes('ck-tx'))
    .map((b) => {
      const label = (b.children[0] || {}).textContent || '';
      const bar = b.children[1] || { children: [] };
      const fill = bar.children[0] || { style: {} };
      const cap = (b.children[2] || {}).textContent || '';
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
// A fingerprint of the whole shim DOM; equal 50 ms apart means the render
// has settled.
function renderFingerprint() {
  const out = [];
  const walk = (el) => {
    out.push(el.tagName, '|', el.textContent || '', '|', el.className || '', '|',
      (el.style && el.style.display) || '', '|', el.value || '', '|', el.checked ? '1' : '0',
      '|', (el.children || []).length, ';');
    (el.children || []).forEach(walk);
  };
  Object.keys(els).sort().forEach((k) => { out.push('#', k, ':'); walk(els[k]); });
  return out.join('');
}
// Wait until no fetch is in flight and the shim DOM is stable for one 50
// ms sample, up to 900 ms.
async function waitForRender(deadlineMs = 900) {
  const end = Date.now() + deadlineMs;
  let prev = null;
  while (Date.now() < end) {
    const fp = __inFlightFetches === 0 ? renderFingerprint() : null;
    if (fp !== null && fp === prev) return;
    if (fp !== null) prev = fp;
    await new Promise((r) => setTimeout(r, 50));
  }
}
// A fresh page load: wipe the shim DOM and eval app.js again,
// exactly like the 094 seedClock helper (minus the state.json edit).
async function rerender(appJs) {
  for (const k of Object.keys(els)) delete els[k];
  global.__loadError = undefined;
  eval(appJs);
  await waitForRender();
}
function fireChange(el) {
  (el.listeners.change || []).forEach((f) => f({ target: el }));
}
function fireInput(el) {
  (el.listeners.input || []).forEach((f) => f({ target: el }));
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
function craftHex(vout, value, prevTxid) {
  const FINNEY = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';
  const prev = Buffer.from(prevTxid || FINNEY, 'hex').reverse();
  const voutBuf = Buffer.alloc(4); voutBuf.writeUInt32LE(vout);
  const valBuf = Buffer.alloc(8); valBuf.writeBigUInt64LE(BigInt(value));
  const script = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), Buffer.alloc(20), Buffer.from([0x88, 0xac])]);
  return Buffer.concat([
    Buffer.from([0x01, 0x00, 0x00, 0x00]),
    Buffer.from([0x01]),
    prev, voutBuf, Buffer.from([0x00]), Buffer.from([0xff, 0xff, 0xff, 0xff]),
    Buffer.from([0x01]),
    valBuf, Buffer.from([script.length]), script,
    Buffer.from([0x00, 0x00, 0x00, 0x00]),
  ]).toString('hex');
}
function craftLocktimeHex(vout, locktime, value) {
  // Like craftHex with a locktime and sequence 0; above the stub tip
  // (900000) it dry-runs as timelocked.
  const FINNEY = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';
  const prev = Buffer.from(FINNEY, 'hex').reverse();
  const voutBuf = Buffer.alloc(4); voutBuf.writeUInt32LE(vout);
  const seqBuf = Buffer.alloc(4); seqBuf.writeUInt32LE(0);
  const valBuf = Buffer.alloc(8); valBuf.writeBigUInt64LE(BigInt(value));
  const script = Buffer.concat([Buffer.from([0x76, 0xa9, 0x14]), Buffer.alloc(20), Buffer.from([0x88, 0xac])]);
  const lockBuf = Buffer.alloc(4); lockBuf.writeUInt32LE(locktime);
  return Buffer.concat([
    Buffer.from([0x01, 0x00, 0x00, 0x00]),
    Buffer.from([0x01]),
    prev, voutBuf, Buffer.from([0x00]), seqBuf,
    Buffer.from([0x01]),
    valBuf, Buffer.from([script.length]), script,
    lockBuf,
  ]).toString('hex');
}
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
// Put transactions added on their own into one new set, by editing the
// state file (the API builds a set by adding into it). Answers like fetch.
async function groupTxs(body) {
  const st = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const id = 'set_' + require('crypto').randomBytes(4).toString('hex');
  st.bitcoin.sets = (st.bitcoin.sets || []).filter((x) => !(x.txIds || []).some((t) => body.txIds.includes(t)));
  st.bitcoin.sets.push({ id, label: body.label || '', enabled: body.enabled !== false, txIds: body.txIds.slice(),
    trigger: body.trigger || { type: 'checkin', params: { thresholdDays: 35 } }, createdAt: new Date().toISOString() });
  fs.writeFileSync(DATA_FILE, JSON.stringify(st, null, 2));
  const served = await (await fetch('/api/state')).json();
  const set = (served.bitcoin.sets || []).find((x) => x.id === id);
  return { status: set ? 201 : 500, json: async () => ({ set }) };
}
// Saving transactions that spend the same coins as stored ones asks
// first; tests not about that confirm go on.
async function acceptSharedCoins() {
  if (els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
      && els['confirm-title'].textContent === 'Spends the same coins as another transaction?') {
    els['confirm-proceed'].click();
    await waitForRender();
  }
}
// Change or delete a transaction as the page does: through its set (a
// set of one goes with its transaction). Answer like fetch.
async function setOfTx(id) {
  const st = await (await fetch('/api/state')).json();
  return (st.bitcoin.sets || []).find((x) => (x.txIds || []).includes(id)) || null;
}
async function putTx(id, body) {
  const x = await setOfTx(id);
  if (!x) return { status: 404, json: async () => ({ error: 'no such transaction' }) };
  return fetch('/api/bitcoin/sets/' + x.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
async function deleteTx(id) {
  const x = await setOfTx(id);
  if (!x) return { status: 404, json: async () => ({ error: 'no such transaction' }) };
  if (x.txIds.length === 1) return fetch('/api/bitcoin/sets/' + x.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  return fetch('/api/bitcoin/sets/' + x.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txIds: x.txIds.filter((t) => t !== id) }) });
}
// The Add popup's entries: the fields of the first (or i-th) one.
function addEntry(i) { return (els['set-new-txs-list'] && els['set-new-txs-list'].children || [])[i || 0] || {}; }
function addHex(i) { return addEntry(i).__hexEl || null; }
function addNotes(i) { return addEntry(i).__notesEl || null; }
function rulePanels(prefix) {
  return (els[prefix + '-rules-list'] && els[prefix + '-rules-list'].children) || [];
}
function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  for (const c of (root.children || [])) { const f = findById(c, id); if (f) return f; }
  return null;
}
function panelTypeSelect(panel) {
  return panel && panel.children.find((c) => c.tagName === 'SELECT');
}
function panelRemoveBtn(panel) {
  const head = panel && panel.children[0];
  return head && head.children[1];
}
function panelSelectValues(panel, selId) {
  const sel = findById(panel, selId);
  if (!sel) return null;
  return (sel.children || []).filter((c) => c.tagName === 'OPTION').map((o) => o.value);
}
// One option of a panel's type select (used types are disabled "(already
// used)").
function panelOption(panel, value) {
  const sel = panelTypeSelect(panel);
  if (!sel) return null;
  return (sel.children || []).find((c) => c.tagName === 'OPTION' && c.value === value) || null;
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
    k: ty ? elText(ty.children[ty.children.length - 1]) : '',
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

class El {
  constructor(tag) {
    this.tagName = (tag || 'div').toUpperCase();
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.style = {};
    this.classList = {
      _s: new Set(),
      toggle: (c, on) => { if (on === undefined) on = !this.classList._s.has(c); on ? this.classList._s.add(c) : this.classList._s.delete(c); },
      add: (c) => this.classList._s.add(c),
      remove: (c) => this.classList._s.delete(c),
      contains: (c) => this.classList._s.has(c),
    };
    this.textContent = '';
    this._html = '';
    Object.defineProperty(this, 'innerHTML', {
      get() { return this._html; },
      set(v) {
        this._html = v;
        if (this.tagName === 'TR') {
          const n = (String(v).match(/<td/g) || []).length;
          this.children = Array.from({ length: n }, () => new El('td'));
        } else if (!String(v)) {
          this.children = [];
        }
      },
      configurable: true,
    });
    this.value = '';
    this.checked = false;
    this.className = '';
    this.id = '';
  }
  appendChild(c) { this.children.push(c); return c; }
  insertBefore(c, ref) {
    // The load-failure notice uses insertBefore on <main>; the shim
    // captures it.
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
    return c;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; }
  addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
  setAttribute() {}
  focus() {}
  scrollIntoView() { this.__scrolledIntoView = true; }
  select() { this.__selected = true; }
  click() { (this.listeners.click || []).forEach((f) => f({ target: this, preventDefault: function () {} })); }
  change() { (this.listeners.change || []).forEach((f) => f({ target: this, preventDefault: function () {} })); }
  fire(ev) { (this.listeners[ev] || []).forEach((f) => f({ target: this, preventDefault: function () {} })); }
  closest() { return this; }
  querySelectorAll(sel) {
    // The one selector the app uses: checked checkboxes in the set modal's
    // checklist.
    const out = [];
    const wantChecked = sel.indexOf(':checked') !== -1;
    const walk = (el) => {
      (el.children || []).forEach((c) => {
        if (c.tagName === 'INPUT' && c.type === 'checkbox' && (!wantChecked || c.checked)) out.push(c);
        walk(c);
      });
    };
    if (sel.indexOf('input[type="checkbox"]') !== -1) walk(this);
    return out;
  }
}

// The tab bar and the tab sections, modelled so
// the app's tab code has something to switch (copied from 094).
function tabModels() {
  if (!els.__tabbtn) {
    els.__tabbtn = {};
    els.__tabsec = {};
    ['dashboard', 'bitcoin', 'settings', 'logs'].forEach(function (t) {
      var b = new El('button');
      b.dataset.tab = t;
      if (t === 'dashboard') b.classList.add('active');
      els.__tabbtn[t] = b;
      var s = new El('section');
      s.id = 'tab-' + t;
      if (t === 'dashboard') s.classList.add('active');
      els.__tabsec[t] = s;
    });
  }
  return els;
}
function tabEls() {
  tabModels();
  return Object.values(els.__tabbtn);
}
function tabSections() {
  tabModels();
  return Object.values(els.__tabsec);
}

global.document = {
  getElementById: (id) => els[id] || (els[id] = Object.assign(new El('div'), { id })),
  querySelector: (sel) => (sel === 'main' ? Object.assign(new El('main'), { insertAdjacentHTML: (pos, html) => { global.__loadError = html; }, insertBefore: (el, ref) => { global.__loadNotice = el; } }) : new El('div')),
  querySelectorAll: (sel) => {
    if (sel === '#tabs button') return tabEls();
    if (sel === 'section.tab') return tabSections();
    return [];
  },
  createElement: (tag) => new El(tag),
  addEventListener: () => {},
  execCommand: () => true,
  body: new El('body'),
};
global.window = {
  location: { hostname: '127.0.0.1', hash: '' },
  addEventListener: function (ev, fn) { if (ev === 'hashchange') global.__hashchange = fn; },
};
global.Blob = class { constructor(parts) { this.parts = parts || []; } };
global.URL.createObjectURL = (b) => { global.__capturedBlob = b; return 'blob:test'; };
global.URL.revokeObjectURL = () => {};
global.FileReader = class {
  readAsText(f) { this.result = (f && f.__content) || ''; if (this.onload) this.onload(); }
  readAsArrayBuffer(f) { const s = (f && f.__content) || ''; this.result = new TextEncoder().encode(s).buffer; if (this.onload) this.onload(); }
};
const realFetch = fetch;
// In-flight fetch count, for waitForRender.
let __inFlightFetches = 0;
global.fetch = (path, opts) => {
  __inFlightFetches++;
  let p;
  try {
    p = realFetch(BASE + path, opts);
  } catch (e) {
    __inFlightFetches--;
    throw e;
  }
  const done = () => { __inFlightFetches--; };
  p.then(done, done);
  return p;
};
// Intervals are captured, not scheduled; __intervals lets checks fire the
// 1-second timer by hand.
global.setInterval = (fn, ms) => { (global.__intervals = global.__intervals || []).push({ fn: fn, ms: ms }); global.__pollFn = fn; return global.__intervals.length - 1; };
global.clearInterval = () => {};

const failures = [];
// The page's scripts, in the order index.html loads them, as one text
// (they share one scope, so one eval runs them as the browser does).
async function pageScript() {
  const idx = await realFetch(BASE + '/').then((r) => r.text());
  const srcs = [...idx.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  if (!srcs.length) throw new Error('no page scripts in index.html');
  const parts = await Promise.all(srcs.map((s) => realFetch(BASE + s).then((r) => r.text())));
  return parts.join('\n');
}
function check(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL'), '-', name, cond ? '' : '| ' + String(detail).slice(0, 200));
  if (!cond) failures.push(name);
}

(async () => {
  const appJs = await pageScript();
  const idx = await realFetch(BASE + '/').then((r) => r.text());
  const css = await realFetch(BASE + '/style.css').then((r) => r.text());
  eval(appJs);
  await waitForRender(); // load() fetches state + renders
  const st0 = await (await fetch('/api/state')).json();
  const checkinId = ((st0.bitcoin.txs || []).find((t) => t.label === 'Dom Check-in') || {}).id;

  check('load completed (no load error)', !global.__loadError, global.__loadError || '');
  check('no global threshold: the Settings page has no threshold input (static HTML)',
    idx.indexOf('id="set-threshold"') === -1 && idx.indexOf('Broadcast Threshold') === -1, '');
  check('no global threshold: no Save-settings button for it (static HTML)',
    idx.indexOf('id="btn-save-settings"') === -1, '');
  const cards0 = txCards();
  check('each seeded transaction rendered as its own card (7 txs)', cards0.length === 7, 'cards found: ' + cards0.length);
  // Static HTML: the check-in card's heading. (The "Liveness
  // trigger" muted line was removed — it must not appear.)
  const ccIdx = idx.indexOf('id="checkin-card"');
  const ccBlock = ccIdx === -1 ? '' : idx.slice(ccIdx, ccIdx + 600);
  check('check-in card static: h2 reads Check-in', ccBlock.indexOf('<h2>Check-in</h2>') !== -1, ccBlock.slice(0, 200));
  check('check-in card static: the "Liveness trigger" line is gone', ccBlock.indexOf('Liveness trigger') === -1, ccBlock.slice(0, 300));
  check('check-in card static: the "until check-in triggered transactions are broadcast" line is gone',
    idx.indexOf('until check-in triggered transactions are broadcast') === -1, '');
  check('check-in card static: the big countdown is gone (no #checkin-countdown)',
    idx.indexOf('id="checkin-countdown"') === -1, '');
  check('check-in card static: the single progress bar is gone (no #checkin-progress)',
    idx.indexOf('id="checkin-progress"') === -1, '');
  check('check-in card static: no "Next check-in due" row (no #next-due)',
    idx.indexOf('id="next-due"') === -1, '');
  check('check-in card static: the per-tx bars container is present (#checkin-tx-bars)',
    idx.indexOf('id="checkin-tx-bars"') !== -1, '');
  check('check-in card static: no total check-ins count anywhere on the page',
    idx.indexOf('total') === -1, '');

  // --- 1. the trigger line of each of the seven ---
  // The UTXO condition shows the outpoint as 'f4184f…:1'.
  const trigExpect = {
    'Dom Check-in': { k: 'Check-in', cond: 'Fires when you don\u2019t check in for 35 days', now: 'of 35 days since last check-in' },
    'Dom Price': { k: 'Price', cond: 'Fires when BTC price \u2265 $150,000', now: 'BTC price currently $98,200' },
    'Dom UTXO': { k: 'UTXO', cond: 'Fires when UTXO f4184f\u2026:1 is spent', now: 'still unspent' },
    'Dom Manual': { k: 'Manual', cond: 'Never fires \u2014 manual only', now: 'Waiting for manual broadcast' },
    'Dom Blockheight': { k: 'Block', cond: 'Fires when the chain reaches block 950,000', now: 'Chain at block 900,000 of 950,000' },
    'Dom Setdate': { k: 'Date', cond: 'Fires on Dec 31, 2029, 7:00 PM', now: 'fires on Dec 31, 2029, 7:00 PM' },
    'Dom Feemarket': { k: 'Fees', cond: 'Fires when tx fees are <= 0.5 sat/vB', now: 'Economy fee currently 1 sat/vB' },
  };
  for (const label of Object.keys(trigExpect)) {
    const card = cardByTitle(label);
    const parts = card && triggerParts(card);
    const exp = trigExpect[label];
    check('trigger: "' + label + '" has one trigger line and one transaction',
      !!card && triggerBoxes(card).length === 1 && txBlocks(card).length === 1, card ? triggerBoxes(card).length + '/' + txBlocks(card).length : 'no card');
    check('trigger 0.8.0: "' + label + '" has the type label "' + exp.k + '"', !!parts && parts.k === exp.k, parts ? parts.k : 'no subcard');
    check('trigger 0.8.0: "' + label + '" condition reads "' + exp.cond + '"', !!parts && parts.cond === exp.cond, parts ? parts.cond : 'no subcard');
    check('trigger 0.8.0: "' + label + '" state line reads "' + exp.now + '"', !!parts && parts.now.indexOf(exp.now) !== -1, parts ? parts.now : 'no subcard');
  }
  check('trigger: each detail reads head, the two boxes, Fires when, then Transactions',
    cards0.length === 7 && cards0.every((c) => c.children.slice(0, 4).map((x) => x.className).join(',') === 'txv-dhead,txv-boxes,txv-sec,txv-sec'
      && !!cardSec(c, 'Fires when') && c.children.indexOf(cardSec(c, 'Fires when')) < c.children.indexOf(cardSec(c, 'Transactions'))),
    cards0.map((c) => c.children.map((x) => x.className).join(',')).join(' | '));

  // --- 2. the readiness card: one block per armed tx ---
  const blocks = readinessBlocks();
  check('readiness 0.8.1: seven .readiness-tx blocks (one per armed tx)', !!blocks && blocks.length === 7, blocks ? blocks.length : 'no readiness list');
  // No trigger-type pill on a readiness row; the state line is the
  // condition text.
  check('readiness 0.8.0: no trigger-type mode pill on any row (label + status + optional fee only)',
    !!blocks && blocks.every((b) => b.status !== '' && !['Check-in', 'BTC Price', 'UTXO', 'Manual'].includes(b.status)),
    blocks ? blocks.map((b) => b.label + '=' + b.status).join(', ') : '');
  check('readiness 0.8.0: every state line is the tx card condition summary ("Fires when ...", "Fires on ...", or "Never fires — manual only")',
    !!blocks && blocks.every((b) => b.state.indexOf('Fires when ') === 0 || b.state.indexOf('Fires on ') === 0 || b.state.indexOf('Never fires ') === 0),
    blocks ? blocks.map((b) => b.label + '=' + b.state).join(' | ') : '');
  check('readiness 0.8.0: every row still carries its status pill',
    !!blocks && blocks.every((b) => b.status !== '' && (b.statusCls || '').split(' ')[0] === 'pill'),
    blocks ? blocks.map((b) => b.label + '=' + b.status).join(', ') : '');
  check('readiness 0.8.0: every row has a state line underneath',
    !!blocks && blocks.every((b) => b.state !== ''),
    blocks ? blocks.map((b) => b.label + '=' + b.state).join(', ') : '');
  // The state line is the tx card's condition summary — the same
  // text as the subcard's second row — one row per rule.
  const rbExpect = {
    'Dom Check-in': 'Fires when you don\u2019t check in for 35 days',
    'Dom Price': 'Fires when BTC price \u2265 $150,000',
    'Dom UTXO': 'Fires when UTXO f4184f\u2026:1 is spent',
    'Dom Manual': 'Never fires \u2014 manual only',
    'Dom Blockheight': 'Fires when the chain reaches block 950,000',
    'Dom Setdate': 'Fires on Dec 31, 2029, 7:00 PM',
    'Dom Feemarket': 'Fires when tx fees are <= 0.5 sat/vB',
  };
  for (const label of Object.keys(rbExpect)) {
    const b = readinessBlock(label);
    check('readiness 0.8.0: "' + label + '" state line reads "' + rbExpect[label] + '"', !!b && b.state.indexOf(rbExpect[label]) !== -1, b ? b.state : 'no block');
  }

  // --- 3. Fee and route live inside Details ---
  for (const label of Object.keys(trigExpect)) {
    const card = cardByTitle(label);
    const blk = card && txBlocks(card)[0];
    check('details: "' + label + '" Details starts closed (no Fee or Broadcast via showing)',
      !!blk && !kidWith(blk, 'txv-dl') && !!kidWith(blk, 'txv-more'), blk ? blk.children.map((x) => x.className).join(',') : 'no card');
    const det = txDetailsOf(label);
    check('details: "' + label + '" Details holds the Fee and Broadcast via once opened',
      !!det && 'Fee' in det && 'Broadcast via' in det, det ? Object.keys(det).join(',') : 'no Details');
  }

  // --- 4. the check-in strip is visible with an armed check-in tx ---
  check('check-in strip 0.8.0: visible with an armed check-in tx', els['checkin-card'] && els['checkin-card'].style.display !== 'none', els['checkin-card'] && els['checkin-card'].style.display);

  // --- 4b. per-tx check-in bars ---
  // The seeded tx reads 0 of 35; a second tx at 10 days proves the bars
  // are per tx.
  const bar0 = checkinBar('Dom Check-in');
  check('per-tx bars: one bar for the armed check-in tx',
    (checkinBars() || []).length === 1, JSON.stringify(checkinBars()));
  check('per-tx bars: the Dom Check-in bar label reads "Dom Check-in"',
    !!bar0 && bar0.label === 'Dom Check-in', bar0 ? bar0.label : 'no bar');
  check('per-tx bars: the Dom Check-in bar reads "0 of 35 days elapsed" (checked in just now)',
    !!bar0 && bar0.caption === '0 of 35 days elapsed', bar0 ? bar0.caption : 'no bar');
  check('per-tx bars: the Dom Check-in bar fill is 0% wide',
    !!bar0 && bar0.width === 0, bar0 ? bar0.width : 'no bar');
  const add10 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200201), label: 'Dom Check-in 10d', trigger: { type: 'checkin', params: { thresholdDays: 10 } } }) });
  check('per-tx bars: a second check-in tx (10-day threshold) adds via the API', add10.status === 201, 'status=' + add10.status);
  const add10Json = add10.status === 201 ? await add10.json() : {};
  const checkin10Id = (add10Json.tx || {}).id || null;
  await rerender(appJs);
  check('per-tx bars: two bars once two check-in txs are armed',
    (checkinBars() || []).length === 2, JSON.stringify(checkinBars()));
  const bar10 = checkinBar('Dom Check-in 10d');
  check('per-tx bars: the 10d bar label reads "Dom Check-in 10d"',
    !!bar10 && bar10.label === 'Dom Check-in 10d', bar10 ? bar10.label : 'no bar');
  check('per-tx bars: the 10d bar reads "0 of 10 days elapsed" — its OWN window, not the 35d one',
    !!bar10 && bar10.caption === '0 of 10 days elapsed', bar10 ? bar10.caption : 'no bar');
  check('per-tx bars: the 10d bar fill is 0% wide',
    !!bar10 && bar10.width === 0, bar10 ? bar10.width : 'no bar');
  const bar35b = checkinBar('Dom Check-in');
  check('per-tx bars: the 35d bar still reads "0 of 35 days elapsed" alongside it',
    !!bar35b && bar35b.caption === '0 of 35 days elapsed', bar35b ? bar35b.caption : 'no bar');
  // Removed elements are proven gone by the app never touching them.
  check('per-tx bars: the app never touches the removed elements (no #next-due / #checkin-countdown / #checkin-progress / #set-threshold in the DOM)',
    !('next-due' in els) && !('checkin-countdown' in els) && !('checkin-countdown-sub' in els)
    && !('checkin-progress' in els) && !('checkin-progress-fill' in els) && !('checkin-progress-label' in els)
    && !('set-threshold' in els) && !('btn-save-settings' in els),
    Object.keys(els).filter((k) => k.indexOf('checkin-') === 0 || k.indexOf('set-') === 0).join(', '));
  check('per-tx bars: the card still shows the Last check-in date',
    els['last-checkin'] && els['last-checkin'].textContent !== '' && els['last-checkin'].textContent !== '—',
    els['last-checkin'] && els['last-checkin'].textContent);

  // --- 5. the Add form rule list (0.8.2) ---
  const addPanel0 = rulePanels('set')[0];
  check('add rule list 0.8.2: the Add form boots with one rule panel (check-in, 35 days)',
    rulePanels('set').length === 1 && !!addPanel0 && panelTypeSelect(addPanel0).value === 'checkin'
    && findById(addPanel0, 'set-rule-0-threshold').value === '35',
    'panels=' + rulePanels('set').length);
  check('add rule list 0.8.2: the panel type select has the seven options (checkin/price/utxo/blockheight/setdate/feemarket/manual)',
    JSON.stringify(panelSelectValues(addPanel0, 'set-rule-0-trigger')) === JSON.stringify(['checkin', 'price', 'utxo', 'blockheight', 'setdate', 'feemarket', 'manual']),
    JSON.stringify(panelSelectValues(addPanel0, 'set-rule-0-trigger')));
  check('add rule list 0.8.2 v2: the static HTML has the combine section (both op cards, the one-rule note), the rules list, the Add-rule button and the cap note',
    idx.indexOf('id="set-op-section"') !== -1 && idx.indexOf('id="set-op-any"') !== -1 && idx.indexOf('id="set-op-all"') !== -1
    && idx.indexOf('id="set-op-note"') !== -1 && idx.indexOf('id="set-rules-list"') !== -1
    && idx.indexOf('id="set-add-rule"') !== -1 && idx.indexOf('id="set-rules-cap-note"') !== -1, '');
  check('add rule list 0.8.2 v2: the combine cards carry the owner\'s exact descriptions',
    idx.indexOf('Broadcasts when any one rule is met') !== -1 && idx.indexOf('Broadcasts when all rules are simultaneously met') !== -1, '');
  check('add rule list 0.8.2 v2: the static HTML has no once-per-type note (the disabled option says it)',
    idx.indexOf('only once per transaction') === -1, '');
  check('add rule list 0.8.2 v2: with one panel the OR card is selected and the one-rule note shows',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected'
    && els['set-op-all'] && els['set-op-all'].className === 'op-card'
    && els['set-op-note'] && els['set-op-note'].style.display !== 'none',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className)
    + ' note=' + (els['set-op-note'] && els['set-op-note'].style.display));
  check('add rule list 0.8.2: one panel hides its Remove button (a tx always has a rule)',
    !!panelRemoveBtn(addPanel0) && panelRemoveBtn(addPanel0).style.display === 'none',
    panelRemoveBtn(addPanel0) ? panelRemoveBtn(addPanel0).style.display : 'no button');
  check('add rule list 0.8.2: the checkin threshold input is a number input with bounds 1-3650, default 35',
    !!findById(addPanel0, 'set-rule-0-threshold') && findById(addPanel0, 'set-rule-0-threshold').type === 'number'
    && findById(addPanel0, 'set-rule-0-threshold').min === '1' && findById(addPanel0, 'set-rule-0-threshold').max === '3650'
    && findById(addPanel0, 'set-rule-0-threshold').value === '35',
    findById(addPanel0, 'set-rule-0-threshold') ? JSON.stringify({ type: findById(addPanel0, 'set-rule-0-threshold').type, min: findById(addPanel0, 'set-rule-0-threshold').min, max: findById(addPanel0, 'set-rule-0-threshold').max, value: findById(addPanel0, 'set-rule-0-threshold').value }) : 'no field');
  selectAddTrigger('price');
  check('add picker 0.8.2: price shows only the price row (checkin + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  check('add picker 0.8.2: the price guard note names the primary-decides rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent.indexOf('the primary price source decides') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent);
  selectAddTrigger('utxo');
  check('add picker 0.8.2: utxo shows only the utxo row (checkin + price hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row'),
    'utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row'));
  check('add picker 0.8.2: the utxo guard note names the confirmed-only rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('only a confirmed spend fires') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  selectAddTrigger('manual');
  check('add picker 0.8.2: manual shows only the manual row ("Never fires — manual only")',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-manual-row')
    && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row')
    && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')
    && findById(rulePanels('set')[0], 'set-rule-0-trigger-manual-note').textContent === 'Never fires \u2014 manual only',
    'manual=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-manual-row'));
  selectAddTrigger('checkin');
  check('add picker 0.8.2: checkin shows only the checkin row (price + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  // --- 5b. the Add form rule panel: the three new rows (0.8.1) ---
  selectAddTrigger('blockheight');
  check('add picker 0.8.2: blockheight shows only the blockheight row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row'),
    'blockheight=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the blockheight row has a number input (placeholder 1000000)',
    !!findById(rulePanels('set')[0], 'set-rule-0-blockheight') && findById(rulePanels('set')[0], 'set-rule-0-blockheight').type === 'number'
    && findById(rulePanels('set')[0], 'set-rule-0-blockheight').placeholder === '1000000',
    findById(rulePanels('set')[0], 'set-rule-0-blockheight') ? JSON.stringify({ type: findById(rulePanels('set')[0], 'set-rule-0-blockheight').type, placeholder: findById(rulePanels('set')[0], 'set-rule-0-blockheight').placeholder }) : 'no field');
  selectAddTrigger('setdate');
  check('add picker 0.8.2: setdate shows only the setdate row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row'),
    'setdate=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the setdate row is a datetime-local input',
    !!findById(rulePanels('set')[0], 'set-rule-0-setdate') && findById(rulePanels('set')[0], 'set-rule-0-setdate').type === 'datetime-local',
    findById(rulePanels('set')[0], 'set-rule-0-setdate') ? findById(rulePanels('set')[0], 'set-rule-0-setdate').type : 'no field');
  selectAddTrigger('feemarket');
  check('add picker 0.8.2: feemarket shows only the feemarket row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row'),
    'feemarket=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the feemarket row has a sat/vB unit',
    !!findById(rulePanels('set')[0], 'set-rule-0-feemarket') && elText(findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')).indexOf('sat/vB') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') ? elText(findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')) : 'no row');
  // --- 5c. fee-market direction ---
  // A Direction select in Add and Edit, 'below' by default; 'above'
  // renders "tx fees are >=".
  check('add picker 0.8.2: the feemarket row has a Direction select with below/above ("Fee falls to or below" / "Fee rises to or above"), below by default',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')) === JSON.stringify(['below', 'above'])
    && findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').value === 'below'
    && JSON.stringify((findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').children || []).map((o) => o.textContent)) === JSON.stringify(['Fee falls to or below', 'Fee rises to or above']),
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')));
  check('add picker 0.8.2: the Edit feemarket row has the same Direction select, below by default',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')) === JSON.stringify(['below', 'above'])
    && findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').value === 'below',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')));
  const fmId = ((st0.bitcoin.txs || []).find((t) => t.label === 'Dom Feemarket') || {}).id;
  check('feemarket direction: the seeded feemarket tx id is known', !!fmId, 'id=' + fmId);
  const fmFlip = fmId ? await putTx(fmId, { trigger: { type: 'feemarket', params: { maxFeeRate: 2, direction: 'above' } }, triggerConfirmed: true }) : null;
  check('feemarket direction: flipping the rule to above via the API succeeds', !!fmFlip && fmFlip.status === 200, fmFlip ? 'status=' + fmFlip.status : 'no id');
  await rerender(appJs);
  const fmCard = cardByTitle('Dom Feemarket');
  const fmParts = fmCard && triggerParts(fmCard);
  check('feemarket direction: the subcard condition now reads "tx fees are >= 2 sat/vB"',
    !!fmParts && fmParts.cond === 'Fires when tx fees are >= 2 sat/vB', fmParts ? fmParts.cond : 'no subcard');
  // Flip it back so later sections see the default 'below' rule.
  const fmBack = fmId ? await putTx(fmId, { trigger: { type: 'feemarket', params: { maxFeeRate: 0.5, direction: 'below' } }, triggerConfirmed: true }) : null;
  check('feemarket direction: flipping the rule back to below via the API succeeds', !!fmBack && fmBack.status === 200, fmBack ? 'status=' + fmBack.status : 'no id');
  await rerender(appJs);
  selectAddTrigger('checkin');

  // --- 6. disarm freezes a bar, re-arm resumes it ---
  // The card stays while any check-in tx is active.
  check('dynamic strip 0.8.0: the seeded check-in tx id is known', !!checkinId, 'id=' + checkinId);
  const dis = await putTx(checkinId, { enabled: false });
  check('dynamic strip 0.8.0: the check-in tx disarms via the API', dis.status === 200, 'status=' + dis.status);
  await rerender(appJs);
  check('dynamic strip 0.8.0: disarming one check-in tx leaves BOTH bars (its own frozen, the 10d tx live)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  check('dynamic strip 0.8.0: the disarmed bar is frozen (class frozen, caption names it disarmed)',
    (checkinBar('Dom Check-in') || {}).cls.split(' ').includes('frozen')
    && (checkinBar('Dom Check-in') || {}).caption.indexOf('disarmed, frozen') !== -1,
    JSON.stringify(checkinBar('Dom Check-in')));
  check('dynamic strip 0.8.0: the 10d bar stays live (no frozen class)',
    !((checkinBar('Dom Check-in 10d') || {}).cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBar('Dom Check-in 10d')));
  check('dynamic strip 0.8.0: the card stays visible while a check-in tx is disarmed',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  const dis10 = checkin10Id ? await putTx(checkin10Id, { enabled: false }) : null;
  check('dynamic strip 0.8.0: the 10d check-in tx disarms via the API', !!dis10 && dis10.status === 200, dis10 ? 'status=' + dis10.status : 'no id');
  await rerender(appJs);
  check('dynamic strip 0.8.0: with both check-in txs disarmed, BOTH frozen bars remain',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  check('dynamic strip 0.8.0: with both disarmed the check-in card stays visible (frozen bars, not hidden)',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  check('dynamic strip 0.8.1: the other six cards are still rendered while the strip is frozen',
    ['Dom Price', 'Dom UTXO', 'Dom Manual', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket'].every((t) => !!cardByTitle(t)), txCards().map(cardTitle).join(', '));
  check('dynamic strip 0.8.1: the readiness rows remain (eight blocks) while the strip is frozen',
    (readinessBlocks() || []).length === 8, (readinessBlocks() || []).length);
  const rearm = await putTx(checkinId, { enabled: true });
  check('dynamic strip 0.8.0: the check-in tx re-arms via the API', rearm.status === 200, 'status=' + rearm.status);
  const rearm10 = checkin10Id ? await putTx(checkin10Id, { enabled: true }) : null;
  check('dynamic strip 0.8.0: the 10d check-in tx re-arms via the API', !!rearm10 && rearm10.status === 200, rearm10 ? 'status=' + rearm10.status : 'no id');
  await rerender(appJs);
  check('dynamic strip 0.8.0: re-arming the check-in txs unfreezes both bars (no frozen class, card visible)',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none' && (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => !b.cls.split(' ').includes('frozen')),
    els['checkin-card'] && els['checkin-card'].style.display + ' bars=' + JSON.stringify(checkinBars()));

  // --- 7. the Edit popup's trigger picker populates from the tx ---
  const priceCard = cardByTitle('Dom Price');
  const priceEdit = priceCard && cardButton(priceCard, 'Edit');
  check('edit picker 0.8.0: the price card has an Edit button', !!priceEdit, '');
  if (priceEdit) priceEdit.click();
  check('edit picker 0.8.0: opening Edit on the price tx opens the modal',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  // The confirm modal stacks above the Edit modal (higher z-index), so a
  // warning while editing is visible.
  const cssText = await realFetch(BASE + '/style.css').then((r) => r.text());
  const overlayZ = parseInt((cssText.match(/\.modal-overlay\s*\{[^}]*z-index:\s*(\d+)/) || [])[1] || '0', 10);
  const confirmZ = parseInt((cssText.match(/#confirm-modal\s*\{[^}]*z-index:\s*(\d+)/) || [])[1] || '0', 10);
  check('modal stacking: #confirm-modal z-index beats .modal-overlay so a confirm opened while editing is visible',
    confirmZ > overlayZ && overlayZ > 0, 'overlay=' + overlayZ + ' confirm=' + confirmZ);
  // Both can be open at once, the confirm on top.
  els['help-vacation'].click();
  check('modal stacking: opening the confirm while the edit modal is open leaves both open',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
    && els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  els['confirm-cancel'].click();
  check('modal stacking: closing the confirm leaves the edit modal open',
    !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open'))
    && els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('edit picker 0.8.2: the price tx populates the first rule panel as price with value 150000',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'price' && !!findById(rulePanels('set')[0], 'set-rule-0-value') && findById(rulePanels('set')[0], 'set-rule-0-value').value === '150000',
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' value=' + (findById(rulePanels('set')[0], 'set-rule-0-value') && findById(rulePanels('set')[0], 'set-rule-0-value').value));
  check('edit picker 0.8.2: the price tx shows only the price row (checkin + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  check('edit picker 0.8.2: the edit price guard note names the primary-decides rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent.indexOf('the primary price source decides') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent);
  const checkinCard = cardByTitle('Dom Check-in');
  const checkinEdit = checkinCard && cardButton(checkinCard, 'Edit');
  check('edit picker 0.8.0: the check-in card has an Edit button', !!checkinEdit, '');
  if (checkinEdit) checkinEdit.click();
  check('edit picker 0.8.2: the check-in tx populates the first rule panel as checkin with threshold 35',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'checkin' && !!findById(rulePanels('set')[0], 'set-rule-0-threshold') && (findById(rulePanels('set')[0], 'set-rule-0-threshold').value === '35' || findById(rulePanels('set')[0], 'set-rule-0-threshold').value === 35),
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' threshold=' + (findById(rulePanels('set')[0], 'set-rule-0-threshold') && findById(rulePanels('set')[0], 'set-rule-0-threshold').value));
  check('edit picker 0.8.2: the check-in tx shows only the checkin row (price + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));

  // --- 8. the UTXO confirmation modes (picker + subcard) ---
  // Add form: the Fire-on select, the confirmations row, the guard note.
  selectAddTrigger('utxo');
  check('utxo modes: the Add UTXO row has a Fire-on select with confirmed/unconfirmed',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-utxo-mode')) === JSON.stringify(['confirmed', 'unconfirmed']),
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-utxo-mode')));
  check('utxo modes: the Add mode defaults to confirmed',
    findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'confirmed', '');
  check('utxo modes: the Add confirmations input defaults to 1',
    findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === '1', '');
  // The shim does not parse the selected option, so set the mode
  // explicitly (a real browser defaults it to confirmed).
  findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value = 'confirmed';
  fireChange(findById(rulePanels('set')[0], 'set-rule-0-utxo-mode'));
  check('utxo modes: confirmed shows the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display !== 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the Add guard note names the confirmed-only rule at N=1',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('only a confirmed spend fires') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value = 'unconfirmed';
  fireChange(findById(rulePanels('set')[0], 'set-rule-0-utxo-mode'));
  check('utxo modes: unconfirmed hides the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display === 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the unconfirmed guard note warns the spend can be evicted',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('evicted') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value = 'confirmed';
  fireChange(findById(rulePanels('set')[0], 'set-rule-0-utxo-mode'));
  findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value = '6';
  fireInput(findById(rulePanels('set')[0], 'set-rule-0-utxo-confs'));
  check('utxo modes: confirmed with N=6 shows the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display !== 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the N=6 guard note names 6 confirmations',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('6 confirmations') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  // Add one unconfirmed-mode and one 6-confirmation tx (both already
  // spent) and read their subcards.
  const CONFLICT = 'cc'.repeat(32);
  const FINNEY = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';
  const addU = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200001), label: 'Dom UTXO unconfirmed', trigger: { type: 'utxo', params: { outpoint: CONFLICT + ':0', confirmations: 0 } }, triggerConfirmed: true }) });
  check('utxo modes: the unconfirmed-mode tx adds via the API', addU.status === 201, 'status=' + addU.status);
  // The override goes in before the 6-confirmation add: the outspend cache
  // would otherwise serve the stub's default FINNEY:0 answer to the next
  // add's gate too.
  const ovr = await realFetch('http://127.0.0.1:18275/__test__/outspend', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txid: FINNEY, vout: 0, blockHeight: 899999 }) });
  check('utxo modes: the outspend override sets FINNEY:0 to 2 confirmations', ovr.status === 200, 'status=' + ovr.status);
  const add6 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200003), label: 'Dom UTXO 6 conf', trigger: { type: 'utxo', params: { outpoint: FINNEY + ':0', confirmations: 6 } }, triggerConfirmed: true }) });
  check('utxo modes: the 6-confirmation tx adds via the API', add6.status === 201, 'status=' + add6.status);
  await rerender(appJs);
  const cardU = cardByTitle('Dom UTXO unconfirmed');
  const partsU = cardU && triggerParts(cardU);
  check('utxo modes: the unconfirmed tx subcard reads "(unconfirmed)"',
    !!partsU && partsU.cond === 'Fires when UTXO cccccc\u2026:0 is spent (unconfirmed)', partsU ? partsU.cond : 'no subcard');
  const card6 = cardByTitle('Dom UTXO 6 conf');
  const parts6 = card6 && triggerParts(card6);
  check('utxo modes: the 6-confirmation tx subcard reads "(6 confirmations)"',
    !!parts6 && parts6.cond === 'Fires when UTXO f4184f\u2026:0 is spent (6 confirmations)', parts6 ? parts6.cond : 'no subcard');
  // Edit popup: the mode and N populate from the rule being edited.
  const edit6 = card6 && cardButton(card6, 'Edit');
  check('utxo modes: the 6-confirmation card has an Edit button', !!edit6, '');
  if (edit6) edit6.click();
  check('utxo modes: Edit on the 6-confirmation tx populates mode confirmed and N 6',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'utxo'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'confirmed'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-confs') && (findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === '6' || findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === 6),
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' mode=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value) + ' confs=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-confs') && findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value));
  const editU = cardU && cardButton(cardU, 'Edit');
  check('utxo modes: the unconfirmed card has an Edit button', !!editU, '');
  if (editU) editU.click();
  check('utxo modes: Edit on the unconfirmed tx populates mode unconfirmed and hides the confirmations row',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'utxo'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'unconfirmed'
    && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display === 'none',
    'mode=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value) + ' confsRow=' + (findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display));

  // Catch-up waiting state: FINNEY:0 sits at 2 confirmations, so an N=3
  // rule shows "2 of 3" after a release check.
  const add3 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200005), label: 'Dom UTXO 2 of 3', trigger: { type: 'utxo', params: { outpoint: FINNEY + ':0', confirmations: 3 } } }) });
  check('utxo modes: the 3-confirmation tx adds via the API (below threshold, no confirm needed)', add3.status === 201, 'status=' + add3.status);
  const rel3 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('utxo modes: a release check runs so the waiting state is recorded', rel3.status === 200, 'status=' + rel3.status);
  await rerender(appJs);
  const card3 = cardByTitle('Dom UTXO 2 of 3');
  const parts3 = card3 && triggerParts(card3);
  check('utxo modes: the waiting tx subcard state line reads "2 of 3 confirmations"',
    !!parts3 && parts3.now.indexOf('2 of 3 confirmations') !== -1, parts3 ? parts3.now : 'no subcard');
  check('utxo modes: the waiting tx subcard condition reads "(3 confirmations)"',
    !!parts3 && parts3.cond === 'Fires when UTXO f4184f\u2026:0 is spent (3 confirmations)', parts3 ? parts3.cond : 'no subcard');
  const rb3 = readinessBlock('Dom UTXO 2 of 3');
  check('utxo modes: the readiness block for the waiting tx reads its condition ("Fires when UTXO f4184f…:0 is spent (3 confirmations)")',
    !!rb3 && rb3.state === 'Fires when UTXO f4184f\u2026:0 is spent (3 confirmations)', rb3 ? rb3.state : 'no block');
  // Clear the override so the suite ends clean.
  const ovrClear = await realFetch('http://127.0.0.1:18275/__test__/outspend', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txid: FINNEY, vout: 0, clear: true }) });
  check('utxo modes: the outspend override is cleared', ovrClear.status === 200, 'status=' + ovrClear.status);

  // --- 9. price sources (Settings) ---
  // Static HTML: the card, two selects, the 5% note, per-source display,
  // Save.
  check('price sources: the Settings card has a "Bitcoin price source" heading (static HTML)',
    idx.indexOf('<h2>Bitcoin price source</h2>') !== -1, '');
  check('price sources: the card has two provider selects (static HTML)',
    idx.indexOf('id="set-price-source1"') !== -1 && idx.indexOf('id="set-price-source2"') !== -1, '');
  check('price sources: the note explains the 5% agreement rule (static HTML)',
    idx.indexOf('agree within <span id="price-sources-agreement">5%</span>') !== -1, '');
  check('price sources: the "?" pop-out names the primary-decides rule',
    appJs.indexOf('price decides') !== -1, '');
  check('price sources: the "?" pop-out names the single-source fallback',
    appJs.indexOf('the other is used alone') !== -1, '');
  check('price sources: the card has a per-source display with a status pill and a price value span (static HTML)',
    idx.indexOf('id="price-source1"') !== -1 && idx.indexOf('id="price-source2"') !== -1
    && idx.indexOf('id="price-source1-status"') !== -1 && idx.indexOf('id="price-source2-status"') !== -1
    && idx.indexOf('id="price-source1-price" class="node-check-detail"') !== -1 && idx.indexOf('id="price-source2-price" class="node-check-detail"') !== -1, '');
  check('price sources: the card has a Save button (static HTML)',
    idx.indexOf('id="btn-save-price-sources"') !== -1, '');
  // After load(): the selects are populated with the five providers
  // and default to CoinGecko + Coinbase.
  const s1opts = (els['set-price-source1'] && els['set-price-source1'].children || []).map((o) => o.value);
  const s2opts = (els['set-price-source2'] && els['set-price-source2'].children || []).map((o) => o.value);
  check('price sources: Primary price source offers all five providers plus Custom',
    JSON.stringify(s1opts) === JSON.stringify(['coingecko', 'coinbase', 'binance', 'kraken', 'bitstamp', 'custom']), JSON.stringify(s1opts));
  check('price sources: Secondary price source offers all five providers plus Custom',
    JSON.stringify(s2opts) === JSON.stringify(['coingecko', 'coinbase', 'binance', 'kraken', 'bitstamp', 'custom']), JSON.stringify(s2opts));
  check('price sources: Primary price source defaults to CoinGecko',
    els['set-price-source1'] && els['set-price-source1'].value === 'coingecko', els['set-price-source1'] && els['set-price-source1'].value);
  check('price sources: Secondary price source defaults to Coinbase',
    els['set-price-source2'] && els['set-price-source2'].value === 'coinbase', els['set-price-source2'] && els['set-price-source2'].value);
  // Each row: provider, pill, and the last price in muted text right of
  // the pill ("CoinGecko [OK] $98,200").
  check('price sources: Primary price source shows its provider name, and its price to the right of the pill (CoinGecko [OK] $98,200)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  check('price sources: Primary price source status pill reads OK (cached price)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: Secondary price source shows its provider name, and its price to the right of the pill (Coinbase [OK] $98,200)',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1 && els['price-source2'].textContent.indexOf('$') === -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  check('price sources: Secondary price source status pill reads OK (cached price)',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  check('price sources: no per-source status pill shows a dash',
    els['price-source1-status'] && els['price-source1-status'].textContent !== '—' && els['price-source2-status'] && els['price-source2-status'].textContent !== '—',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // Change persists: pick Kraken + Bitstamp, save, and the
  // settings (and the re-rendered selects) follow.
  els['set-price-source1'].value = 'kraken';
  els['set-price-source2'].value = 'bitstamp';
  // Changing a dropdown relabels the row at once, so the row and Test
  // connection always mean the same provider. (Setting .value fires no
  // change event, so the test fires it.)
  fireChange(els['set-price-source1']);
  fireChange(els['set-price-source2']);
  check('price sources: changing the Primary price source dropdown to Kraken updates the row label to Kraken immediately (before saving)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Kraken') !== -1 && els['price-source1'].textContent.indexOf('CoinGecko') === -1,
    els['price-source1'] && els['price-source1'].textContent);
  check('price sources: changing the Secondary price source dropdown to Bitstamp updates the row label to Bitstamp immediately (before saving)',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Bitstamp') !== -1 && els['price-source2'].textContent.indexOf('Coinbase') === -1,
    els['price-source2'] && els['price-source2'].textContent);
  // A dropdown change resets that row to Not Tested (never a dash).
  check('price sources: changing the Primary price source dropdown resets its status pill to Not Tested',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested' && els['price-source1-status'].className === 'pill muted',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: changing the Secondary price source dropdown resets its status pill to Not Tested',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'Not Tested' && els['price-source2-status'].className === 'pill muted',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  check('price sources: after a change the status pills show Not Tested, never a dash',
    els['price-source1-status'] && els['price-source1-status'].textContent !== '—' && els['price-source2-status'] && els['price-source2-status'].textContent !== '—',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stAfter = await (await fetch('/api/state')).json();
  check('price sources: saving Kraken + Bitstamp persists in /api/state',
    stAfter.settings && stAfter.settings.priceSources && stAfter.settings.priceSources.source1 === 'kraken' && stAfter.settings.priceSources.source2 === 'bitstamp',
    JSON.stringify(stAfter.settings && stAfter.settings.priceSources));
  check('price sources: after saving, the selects re-render as Kraken + Bitstamp',
    els['set-price-source1'] && els['set-price-source1'].value === 'kraken' && els['set-price-source2'] && els['set-price-source2'].value === 'bitstamp',
    's1=' + (els['set-price-source1'] && els['set-price-source1'].value) + ' s2=' + (els['set-price-source2'] && els['set-price-source2'].value));
  // After saving, the rows re-derive from the cache: Kraken and
  // Bitstamp have no cached reading yet, so both read Not Tested.
  check('price sources: after saving Kraken + Bitstamp both status pills read Not Tested (no cached reading)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'Not Tested',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // Restore the defaults so the suite ends on the default sources.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stRestored = await (await fetch('/api/state')).json();
  check('price sources: the defaults are restored (CoinGecko + Coinbase)',
    stRestored.settings && stRestored.settings.priceSources && stRestored.settings.priceSources.source1 === 'coingecko' && stRestored.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stRestored.settings && stRestored.settings.priceSources));
  // After restoring the sources, clear the price cache and run a release
  // check so the rows read live prices for them (a tick may have re-keyed
  // the cache meanwhile).
  const ccRestore = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('price sources: the price cache is cleared so the rows re-fetch for the restored sources', ccRestore.status === 200, 'status=' + ccRestore.status);
  const relRestore = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('price sources: a release check runs after the restore so the rows read live prices', relRestore.status === 200, 'status=' + relRestore.status);
  await rerender(appJs);
  check('price sources: after restoring the defaults both status pills read OK again',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));

  // --- 10. Test connection + Exchange Status ---
  // One Test connection button tests both sources; no per-source buttons.
  check('test button: the Settings card has exactly one "Test connection" button for the exchanges (static HTML)',
    idx.indexOf('id="btn-test-price-sources"') !== -1, '');
  // Test connection sits right of Save, as in the node card.
  check('test button: Test connection sits to the right of Save in the price sources card (static HTML)',
    idx.indexOf('id="btn-save-price-sources"') !== -1 && idx.indexOf('id="btn-test-price-sources"') !== -1
    && idx.indexOf('id="btn-save-price-sources"') < idx.indexOf('id="btn-test-price-sources"'), '');
  check('test button: the node card Save button is orange (class primary, static HTML)',
    idx.indexOf('id="btn-btc-save-nodes" class="primary"') !== -1, '');
  check('test button: the node card Test connection button is grey (no class primary, static HTML)',
    idx.indexOf('id="btn-btc-test-conn"') !== -1 && idx.indexOf('id="btn-btc-test-conn" class="primary"') === -1, '');
  check('test button: the price sources Save button is orange (class primary, static HTML)',
    idx.indexOf('id="btn-save-price-sources" class="primary"') !== -1, '');
  check('test button: the price sources Test connection button is grey (no class primary, static HTML)',
    idx.indexOf('id="btn-test-price-sources"') !== -1 && idx.indexOf('id="btn-test-price-sources" class="primary"') === -1, '');
  check('test button: there are NO per-source Test buttons (static HTML)',
    idx.indexOf('id="btn-test-price-source1"') === -1 && idx.indexOf('id="btn-test-price-source2"') === -1, '');
  check('test button: there is NO results line under the Test button (static HTML — the prices live on the rows)',
    idx.indexOf('id="price-sources-test"') === -1, '');
  check('test button: there are NO per-source result spans (static HTML)',
    idx.indexOf('id="price-source1-test"') === -1 && idx.indexOf('id="price-source2-test"') === -1, '');
  // It fetches both selected providers fresh and shows the prices on the
  // rows.
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection shows BOTH prices to the right of the pills ("CoinGecko [OK] $98,200" and "Coinbase [OK] $98,200")',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200'
    && els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1 && els['price-source2'].textContent.indexOf('$') === -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ' / ' + (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  // A successful test sets both status pills to OK — the rows
  // never sit on '—' after a test.
  check('test button: after a successful test both status pills read OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok'
    && els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  // It tests what the dropdowns hold (switch to Kraken: Kraken is tested).
  els['set-price-source1'].value = 'kraken';
  fireChange(els['set-price-source1']);
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection follows the displayed provider — after switching Primary price source to Kraken its row reads Kraken [OK] $98,200',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Kraken') !== -1
    && els['price-source1'].textContent.indexOf('CoinGecko') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  // Kraken went Not Tested on change, then OK after the test.
  check('test button: after testing the switched Primary price source (Kraken) its status pill reads OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('test button: the untouched Secondary price source pill still reads OK after the Kraken test',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    els['price-source2-status'] && els['price-source2-status'].textContent);
  // A source tested OK stays OK after Save.
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stSavedKraken = await (await fetch('/api/state')).json();
  check('price sources: saving Kraken + Coinbase after testing persists in /api/state',
    stSavedKraken.settings && stSavedKraken.settings.priceSources && stSavedKraken.settings.priceSources.source1 === 'kraken' && stSavedKraken.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stSavedKraken.settings && stSavedKraken.settings.priceSources));
  check('price sources: after a test-then-save the tested Primary price source (Kraken) status pill STAYS OK (not Not Tested)',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('price sources: after a test-then-save the tested Secondary price source (Coinbase) status pill STAYS OK',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK' && els['price-source2-status'].className === 'pill ok',
    els['price-source2-status'] && els['price-source2-status'].textContent + ' / ' + els['price-source2-status'].className);
  // Changing the dropdown AFTER saving still resets that row
  // to Not Tested until it is tested again.
  els['set-price-source1'].value = 'bitstamp';
  fireChange(els['set-price-source1']);
  check('price sources: changing the Primary price source dropdown after saving resets its status pill to Not Tested',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested' && els['price-source1-status'].className === 'pill muted',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  // Restore the default sources for the rest of the suite.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stRestored2 = await (await fetch('/api/state')).json();
  check('price sources: the defaults are restored after the save test (CoinGecko + Coinbase)',
    stRestored2.settings && stRestored2.settings.priceSources && stRestored2.settings.priceSources.source1 === 'coingecko' && stRestored2.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stRestored2.settings && stRestored2.settings.priceSources));
  // Restore the dropdown (unsaved — the saved sources are
  // still CoinGecko + Coinbase).
  els['set-price-source1'].value = 'coingecko';
  fireChange(els['set-price-source1']);
  // Custom price source (0.8.1): the dropdowns offer Custom, and
  // selecting it reveals the URL + JSON-path inputs for that row.
  check('custom price source: the card has URL + JSON-path inputs for both rows (static HTML)',
    idx.indexOf('id="set-price-source1-url"') !== -1 && idx.indexOf('id="set-price-source1-path"') !== -1
    && idx.indexOf('id="set-price-source2-url"') !== -1 && idx.indexOf('id="set-price-source2-path"') !== -1, '');
  check('custom price source: the custom inputs are hidden while a built-in is selected',
    els['price-source1-custom'] && els['price-source1-custom'].style.display === 'none'
    && els['price-source2-custom'] && els['price-source2-custom'].style.display === 'none',
    (els['price-source1-custom'] && els['price-source1-custom'].style.display) + ' / ' + (els['price-source2-custom'] && els['price-source2-custom'].style.display));
  els['set-price-source1'].value = 'custom';
  fireChange(els['set-price-source1']);
  check('custom price source: selecting Custom reveals the Primary row inputs',
    els['price-source1-custom'] && els['price-source1-custom'].style.display !== 'none',
    els['price-source1-custom'] && els['price-source1-custom'].style.display);
  check('custom price source: selecting Custom resets the Primary row to Not Tested with no price',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Not Tested'
    && els['price-source1'] && els['price-source1'].textContent === 'Custom',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-status'] && els['price-source1-status'].textContent));
  // The custom URL and path inputs are created lazily; create them before
  // filling.
  const customUrl = document.getElementById('set-price-source1-url');
  const customPath = document.getElementById('set-price-source1-path');
  customUrl.value = 'http://127.0.0.1:18275/api/v3/simple/price?ids=bitcoin&vs_currencies=usd';
  customPath.value = 'bitcoin.usd';
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('custom price source: Test shows the custom price to the right of the pill (Custom [OK] $98,200)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Custom') !== -1 && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent));
  check('custom price source: the tested Custom row pill reads OK',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'OK' && els['price-source1-status'].className === 'pill ok',
    els['price-source1-status'] && els['price-source1-status'].textContent);
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stCustom = await (await fetch('/api/state')).json();
  check('custom price source: saving stores the custom object in /api/state',
    stCustom.settings && stCustom.settings.priceSources
    && JSON.stringify(stCustom.settings.priceSources.source1) === JSON.stringify({ id: 'custom', url: 'http://127.0.0.1:18275/api/v3/simple/price?ids=bitcoin&vs_currencies=usd', path: 'bitcoin.usd' })
    && stCustom.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stCustom.settings && stCustom.settings.priceSources));
  check('custom price source: the tested Custom row STAYS OK with its price after saving',
    els['price-source1'] && els['price-source1'].textContent.indexOf('Custom') !== -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '$98,200'
    && els['price-source1-status'] && els['price-source1-status'].textContent === 'OK',
    (els['price-source1'] && els['price-source1'].textContent) + ' / ' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ' / ' + (els['price-source1-status'] && els['price-source1-status'].textContent));
  // Restore the defaults so the failing-provider section sees them.
  els['set-price-source1'].value = 'coingecko';
  els['set-price-source2'].value = 'coinbase';
  els['btn-save-price-sources'].click();
  await waitForRender();
  const stCustomRestored = await (await fetch('/api/state')).json();
  check('custom price source: the defaults are restored after the custom save test',
    stCustomRestored.settings && stCustomRestored.settings.priceSources && stCustomRestored.settings.priceSources.source1 === 'coingecko' && stCustomRestored.settings.priceSources.source2 === 'coinbase',
    JSON.stringify(stCustomRestored.settings && stCustomRestored.settings.priceSources));
  check('custom price source: the custom inputs hide again once a built-in is selected',
    els['price-source1-custom'] && els['price-source1-custom'].style.display === 'none',
    els['price-source1-custom'] && els['price-source1-custom'].style.display);
  // A failing provider shows the failure inline, with the
  // error — while the other source still shows its price.
  const failCg = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: true }) });
  check('test button: the stub CoinGecko feed is set to fail', failCg.status === 200, 'status=' + failCg.status);
  els['btn-test-price-sources'].click();
  await waitForRender();
  check('test button: Test connection on a failing CoinGecko drops its price from the row (name only, price span empty)',
    els['price-source1'] && els['price-source1'].textContent.indexOf('CoinGecko') !== -1
    && els['price-source1'].textContent.indexOf('$') === -1
    && els['price-source1-price'] && els['price-source1-price'].textContent === '',
    (els['price-source1'] && els['price-source1'].textContent) + ' / price=[' + (els['price-source1-price'] && els['price-source1-price'].textContent) + ']');
  check('test button: Test connection still shows the working source price to the right of the pill (Coinbase [OK] $98,200) when CoinGecko fails',
    els['price-source2'] && els['price-source2'].textContent.indexOf('Coinbase') !== -1
    && els['price-source2-price'] && els['price-source2-price'].textContent === '$98,200',
    (els['price-source2'] && els['price-source2'].textContent) + ' / ' + (els['price-source2-price'] && els['price-source2-price'].textContent));
  // A failing test shows Failed (not the error text); the other row stays
  // OK.
  check('test button: after a failing test the failed row status pill reads Failed',
    els['price-source1-status'] && els['price-source1-status'].textContent === 'Failed' && els['price-source1-status'].className === 'pill bad',
    els['price-source1-status'] && els['price-source1-status'].textContent + ' / ' + els['price-source1-status'].className);
  check('test button: after a failing test the working row status pill still reads OK',
    els['price-source2-status'] && els['price-source2-status'].textContent === 'OK',
    els['price-source2-status'] && els['price-source2-status'].textContent);
  check('test button: no status pill shows a dash or an error reason after the failing test',
    els['price-source1-status'] && els['price-source1-status'].textContent.indexOf('—') === -1 && els['price-source1-status'].textContent.indexOf('answered') === -1
    && els['price-source2-status'] && els['price-source2-status'].textContent.indexOf('—') === -1,
    (els['price-source1-status'] && els['price-source1-status'].textContent) + ' / ' + (els['price-source2-status'] && els['price-source2-status'].textContent));
  const unFailCg = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: false }) });
  check('test button: the stub CoinGecko feed is restored', unFailCg.status === 200, 'status=' + unFailCg.status);
  // Exactly one Exchange Status section; both sources agree, so OK.
  check('exchange status: the readiness card has exactly one "Exchange Status" section (static HTML)',
    (idx.match(/Exchange Status/g) || []).length === 1, 'count=' + (idx.match(/Exchange Status/g) || []).length);
  // Exchange rows use .node-lines like the node rows, so pills align
  // (proved by the width check).
  const nodeLinesCount = (idx.match(/class="node-lines"/g) || []).length;
  check('exchange status: the per-exchange rows use the same .node-lines container as the Node rows (2 blocks: Node + Exchange)',
    nodeLinesCount === 2, 'count=' + nodeLinesCount);
  const exLinesIdx = idx.lastIndexOf('class="node-lines"', idx.indexOf('id="readiness-exchange-1"'));
  check('exchange status: the exchange rows sit inside a .node-lines block (no closing div between it and row 1)',
    exLinesIdx !== -1 && idx.slice(exLinesIdx, idx.indexOf('id="readiness-exchange-1"')).indexOf('</div>') === -1, '');
  check('exchange status: the section is visible while a price rule exists',
    els['readiness-exchange-item'] && els['readiness-exchange-item'].style.display !== 'none',
    els['readiness-exchange-item'] && els['readiness-exchange-item'].style.display);
  // There is NO overall agreement pill next to the header:
  // the status (OK / Failed) lives only on each exchange row.
  check('exchange status: there is NO agreement pill next to the Exchange Status header (static HTML)',
    idx.indexOf('id="readiness-exchange-status"') === -1, '');
  check('exchange status: no header pill element exists in the DOM',
    !els['readiness-exchange-status'], els['readiness-exchange-status'] ? 'present' : 'absent');
  check('exchange status: each row has a price value span to the left of the pill (static HTML)',
    idx.indexOf('id="readiness-exchange-1-price" class="node-check-detail"') !== -1 && idx.indexOf('id="readiness-exchange-2-price" class="node-check-detail"') !== -1, '');
  // Per-exchange rows: each has its own pill and last price (left of the
  // pill); no overall pill on the header. The cache is still keyed to the
  // sources used above, so clear it and run a release check first.
  const ccWarm = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the rows re-fetch for the restored sources', ccWarm.status === 200, 'status=' + ccWarm.status);
  const relWarm = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the cache clear so the rows read live prices', relWarm.status === 200, 'status=' + relWarm.status);
  await rerender(appJs);
  check('exchange status: the section has a row for CoinGecko (row 1), price to the left of the pill (CoinGecko checked … - $98,200 [OK])',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('CoinGecko') !== -1
    && els['readiness-exchange-1'].textContent.indexOf('$') === -1
    && els['readiness-exchange-1-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-1-price'].textContent),
    (els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent) + ' / ' + (els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent));
  check('exchange status: the CoinGecko row pill reads OK',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'OK',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent);
  check('exchange status: the CoinGecko row pill uses the ok class',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className === 'pill ok',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className);
  check('exchange status: the section has a row for Coinbase (row 2), price to the left of the pill (Coinbase checked … - $98,200 [OK])',
    els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent.indexOf('Coinbase') !== -1
    && els['readiness-exchange-2'].textContent.indexOf('$') === -1
    && els['readiness-exchange-2-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-2-price'].textContent),
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  check('exchange status: the Coinbase row pill reads OK',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent);
  check('exchange status: the Coinbase row pill uses the ok class',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].className === 'pill ok',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].className);
  // The price readiness line and subcard are trigger-only (no source
  // notes; those are in Exchange Status and dry runs).
  const rbPrice = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line is trigger-only (no source names)',
    !!rbPrice && rbPrice.state.indexOf('CoinGecko') === -1 && rbPrice.state.indexOf('Coinbase') === -1 && rbPrice.state.indexOf('·') === -1,
    rbPrice ? rbPrice.state : 'no block');
  check('exchange status: the Dom Price readiness line is its condition now ("Fires when BTC price ≥ $150,000") — the current price lives on the subcard, not the readiness line',
    !!rbPrice && rbPrice.state === 'Fires when BTC price \u2265 $150,000', rbPrice ? rbPrice.state : 'no block');
  const priceCard2 = cardByTitle('Dom Price');
  const partsPrice = priceCard2 && triggerParts(priceCard2);
  check('exchange status: the Dom Price trigger line is the Price type',
    !!partsPrice && partsPrice.k === 'Price', partsPrice ? partsPrice.k : 'no subcard');
  check('exchange status: the Dom Price trigger condition is the condition "Fires when BTC price ≥ $150,000"',
    !!partsPrice && partsPrice.cond === 'Fires when BTC price \u2265 $150,000', partsPrice ? partsPrice.cond : 'no subcard');
  check('exchange status: the Dom Price trigger state is only the current price "BTC price currently $98,200"',
    !!partsPrice && partsPrice.now === 'BTC price currently $98,200', partsPrice ? partsPrice.now : 'no subcard');
  check('exchange status: the Dom Price trigger state has no source note (no provider names, no parenthesis)',
    !!partsPrice && partsPrice.now.indexOf('CoinGecko') === -1 && partsPrice.now.indexOf('Coinbase') === -1
    && partsPrice.now.indexOf('(') === -1 && partsPrice.now.indexOf('·') === -1,
    partsPrice ? partsPrice.now : 'no subcard');
  // A dry run of the price tx shows the source detail in its line.
  const priceDry = priceCard2 && cardButton(priceCard2, 'Dry-run');
  check('dry-run source detail: the Dom Price card has a Dry-run button', !!priceDry, '');
  if (priceDry) priceDry.click();
  await new Promise((r) => setTimeout(r, 2500));
  // The detail shows the last dry run (its full note, with the price
  // sources, is in the Logs; the API tests check its text).
  const priceCard3 = cardByTitle('Dom Price');
  const drySec = priceCard3 && kidsWith(priceCard3, 'txv-sec').find((x) => elText(kidWith(kidWith(x, 'txv-sh'), 'txv-k')).indexOf('Last dry run') === 0);
  const dryLine = drySec ? elText(kidWith(drySec, 'txv-checks')) : '';
  check('dry-run source detail: the Dom Price detail shows its last dry run',
    dryLine.indexOf('ready, nothing broadcast') !== -1, dryLine || 'no dry-run section');
  // Degraded: clear the price cache, then a release check shows one source
  // down.
  const failCg2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: true }) });
  check('exchange status: the stub CoinGecko feed is set to fail (degraded)', failCg2.status === 200, 'status=' + failCg2.status);
  const ccDeg = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches (degraded)', ccDeg.status === 200, 'status=' + ccDeg.status);
  const relDeg = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the caches are cleared (degraded)', relDeg.status === 200, 'status=' + relDeg.status);
  await rerender(appJs);
  // Degraded: the CoinGecko row reads Failed, Coinbase stays OK; the
  // readiness row never shows the error reason.
  check('exchange status: the CoinGecko row pill reads Failed when it is down',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'Failed',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent);
  check('exchange status: the CoinGecko row pill uses the bad class when down',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className === 'pill bad',
    els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].className);
  check('exchange status: the CoinGecko row does NOT name the error when it is down (no "answered" / HTTP code text)',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('answered') === -1
    && els['readiness-exchange-1'].textContent.indexOf('500') === -1,
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent);
  check('exchange status: the CoinGecko row drops its price when it is down (no price, checked time only)',
    els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent.indexOf('$') === -1
    && /^checked /.test(els['readiness-exchange-1-price'].textContent),
    els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent);
  check('exchange status: the CoinGecko row still names the exchange when it is down',
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent.indexOf('CoinGecko') !== -1,
    els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent);
  check('exchange status: the Coinbase row stays OK with its price in single-source mode',
    els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK'
    && els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent.indexOf('Coinbase') !== -1
    && els['readiness-exchange-2-price'] && /^checked .+ - \$98,200$/.test(els['readiness-exchange-2-price'].textContent),
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  const rbDeg = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line stays trigger-only in single-source mode',
    !!rbDeg && rbDeg.state.indexOf('CoinGecko') === -1 && rbDeg.state.indexOf('Coinbase') === -1,
    rbDeg ? rbDeg.state : 'no block');
  const unFailCg2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', fail: false }) });
  check('exchange status: the stub CoinGecko feed is restored (degraded)', unFailCg2.status === 200, 'status=' + unFailCg2.status);
  // Error: the sources disagree by more than 5%. Same clear for
  // the cache, then a release check + re-render.
  const setDis1 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', usd: 100000 }) });
  check('exchange status: the stub CoinGecko is set to $100,000 (disagree)', setDis1.status === 200, 'status=' + setDis1.status);
  const setDis2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coinbase', usd: 106000 }) });
  check('exchange status: the stub Coinbase is set to $106,000 (6% apart)', setDis2.status === 200, 'status=' + setDis2.status);
  const ccDis = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches (disagree)', ccDis.status === 200, 'status=' + ccDis.status);
  const relDis = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the caches are cleared (disagree)', relDis.status === 200, 'status=' + relDis.status);
  await rerender(appJs);
  // Disagree: each source is up, so each row pill stays OK and
  // shows its own price; there is still no overall pill.
  check('exchange status: the CoinGecko row still shows $100,000 and OK when the sources disagree',
    els['readiness-exchange-1-price'] && /^checked .+ - \$100,000$/.test(els['readiness-exchange-1-price'].textContent)
    && els['readiness-exchange-1-status'] && els['readiness-exchange-1-status'].textContent === 'OK',
    (els['readiness-exchange-1'] && els['readiness-exchange-1'].textContent) + ' / ' + (els['readiness-exchange-1-price'] && els['readiness-exchange-1-price'].textContent));
  check('exchange status: the Coinbase row still shows $106,000 and OK when the sources disagree',
    els['readiness-exchange-2-price'] && /^checked .+ - \$106,000$/.test(els['readiness-exchange-2-price'].textContent)
    && els['readiness-exchange-2-status'] && els['readiness-exchange-2-status'].textContent === 'OK',
    (els['readiness-exchange-2'] && els['readiness-exchange-2'].textContent) + ' / ' + (els['readiness-exchange-2-price'] && els['readiness-exchange-2-price'].textContent));
  const rbDis = readinessBlock('Dom Price');
  check('exchange status: the Dom Price readiness line stays its condition when the sources disagree (no feed state on the line)',
    !!rbDis && rbDis.state === 'Fires when BTC price \u2265 $150,000', rbDis ? rbDis.state : 'no block');
  // Restore the stub so the suite ends on the default.
  const setBack1 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coingecko', usd: 98200 }) });
  check('exchange status: the stub CoinGecko is restored to $98,200', setBack1.status === 200, 'status=' + setBack1.status);
  const setBack2 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'coinbase', usd: 98200 }) });
  check('exchange status: the stub Coinbase is restored to $98,200', setBack2.status === 200, 'status=' + setBack2.status);
  // Heal the price state the disagree test left: clear the price cache and
  // run a release check, before §14 starts a grace (which blocks re-
  // fetching).
  const ccOk = await fetch('/api/__test__/clear-caches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: ['price'] }) });
  check('exchange status: the price cache is cleared so the release check re-fetches the restored prices', ccOk.status === 200, 'status=' + ccOk.status);
  const relOk = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('exchange status: a release check runs after the restore so the price state reads $98,200 again', relOk.status === 200, 'status=' + relOk.status);
  await rerender(appJs);

  // --- 10b. node details ---
  // Each node is a <details>: name and pill in the summary, four
  // label/value lines inside.
  for (const lbl of ['primary', 'secondary']) {
    check('node checks static: the ' + lbl + ' node is a <details> with a capability block (static HTML)',
      idx.indexOf('<details id="btc-' + lbl + '-details" class="node-details">') !== -1
      && idx.indexOf('id="btc-' + lbl + '-checks"') !== -1, '');
    check('node checks static: the ' + lbl + ' detail has Broadcast / Fee estimates / Block height / Output lookup value spans (static HTML)',
      idx.indexOf('id="btc-' + lbl + '-broadcast-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-fees-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-height-value"') !== -1
      && idx.indexOf('id="btc-' + lbl + '-outputLookup-value"') !== -1, '');
    check('node checks static: the ' + lbl + ' detail has no per-check pills (static HTML)',
      idx.indexOf('id="btc-' + lbl + '-broadcast"') === -1
      && idx.indexOf('id="btc-' + lbl + '-fees"') === -1
      && idx.indexOf('id="btc-' + lbl + '-height"') === -1, '');
  }
  check('node checks static: the capability labels read Broadcast / Fee estimates / Block height / Output lookup (static HTML)',
    (idx.match(/>Broadcast</g) || []).length >= 2 && (idx.match(/>Fee estimates</g) || []).length >= 2 && (idx.match(/>Block height</g) || []).length >= 2 && (idx.match(/>Output lookup</g) || []).length >= 2, '');
  // After the launcher's test both nodes are OK with measured values (tip
  // 900,000, fee 1 sat/vB), in Settings and on the Dashboard. OK nodes
  // stay closed.
  await rerender(appJs);
  for (const lbl of ['primary', 'secondary']) {
    check('node checks: the ' + lbl + ' pill reads OK after the connection test',
      els['btc-' + lbl + '-status'] && els['btc-' + lbl + '-status'].textContent === 'OK',
      els['btc-' + lbl + '-status'] && els['btc-' + lbl + '-status'].textContent);
    check('node checks: the ' + lbl + ' capability block is visible after the connection test',
      els['btc-' + lbl + '-checks'] && els['btc-' + lbl + '-checks'].style.display !== 'none',
      els['btc-' + lbl + '-checks'] && els['btc-' + lbl + '-checks'].style.display);
    check('node checks: the ' + lbl + ' Broadcast value reads Reachable',
      els['btc-' + lbl + '-broadcast-value'] && els['btc-' + lbl + '-broadcast-value'].textContent === 'Reachable',
      els['btc-' + lbl + '-broadcast-value'] && els['btc-' + lbl + '-broadcast-value'].textContent);
    check('node checks: the ' + lbl + ' Fee estimates value reads 1 sat/vB',
      els['btc-' + lbl + '-fees-value'] && els['btc-' + lbl + '-fees-value'].textContent === '1 sat/vB',
      els['btc-' + lbl + '-fees-value'] && els['btc-' + lbl + '-fees-value'].textContent);
    check('node checks: the ' + lbl + ' Block height value reads Height 900,000',
      els['btc-' + lbl + '-height-value'] && els['btc-' + lbl + '-height-value'].textContent === 'Height 900,000',
      els['btc-' + lbl + '-height-value'] && els['btc-' + lbl + '-height-value'].textContent);
    check('node checks: the ' + lbl + ' Output lookup value reads Full answers',
      els['btc-' + lbl + '-outputLookup-value'] && els['btc-' + lbl + '-outputLookup-value'].textContent === 'Full answers',
      els['btc-' + lbl + '-outputLookup-value'] && els['btc-' + lbl + '-outputLookup-value'].textContent);
    check('node checks: the Dashboard Node Status ' + lbl + ' pill reads OK too',
      els['readiness-' + lbl + '-status'] && els['readiness-' + lbl + '-status'].textContent === 'OK',
      els['readiness-' + lbl + '-status'] && els['readiness-' + lbl + '-status'].textContent);
    const det = document.getElementById('btc-' + lbl + '-details');
    check('node checks: the ' + lbl + ' details stay closed for an OK node after the connection test',
      det && det.open !== true, det ? 'open=' + det.open : 'no details el');
  }
  // Behaviour: the details open and close on tap.
  const detP = document.getElementById('btc-primary-details');
  toggleDetails(detP, true);
  check('node checks: opening the primary details shows the checks', detP.open === true, 'open=' + detP.open);
  toggleDetails(detP, false);
  check('node checks: closing the primary details hides them again', detP.open === false, 'open=' + detP.open);
  // Test connection must not close node details the owner opened.
  toggleDetails(detP, true);
  check('node checks: the primary details open before the Test connection click', detP.open === true, 'open=' + detP.open);
  els['btn-btc-test-conn'].click();
  await new Promise((r) => setTimeout(r, 1500));
  check('node checks: the primary details stay open across a Test connection click (OK node)', detP.open === true, 'open=' + detP.open);
  check('node checks: the primary pill still reads OK after the Test connection click',
    els['btc-primary-status'] && els['btc-primary-status'].textContent === 'OK',
    els['btc-primary-status'] && els['btc-primary-status'].textContent);
  toggleDetails(detP, false);

  // --- 10d. secondary-node toggle ---
  // Inline with the Secondary node heading; off hides the URL box without
  // clearing it and the pill reads Disabled. The readiness row reads
  // "Secondary Node" only while disabled. Save round-trips it.
  check('secondary toggle static: the toggle exists in the HTML',
    idx.indexOf('id="btc-secondary-enabled"') !== -1, '');
  check('secondary toggle static: the toggle is the same switch as the arm/disarm toggle (class "switch green")',
    idx.indexOf('class="switch green" id="btc-secondary-enabled-wrap"') !== -1, '');
  check('secondary toggle static: the toggle sits inline with the Secondary node heading (label, then switch, in the heading row)',
    idx.indexOf('class="node-subhead"') !== -1
    && idx.indexOf('class="node-subhead"') < idx.indexOf('<label for="btc-secondary-url">Secondary node</label>')
    && idx.indexOf('<label for="btc-secondary-url">Secondary node</label>') < idx.indexOf('id="btc-secondary-enabled"'), '');
  check('secondary toggle static: the heading row spreads label and switch apart (space-between, so the switch sits right-aligned)',
    /\.node-subhead\s*\{[^}]*justify-content:\s*space-between/.test(css), '');
  check('secondary toggle static: the toggle sits before the secondary URL box',
    idx.indexOf('id="btc-secondary-enabled"') !== -1 && idx.indexOf('id="btc-secondary-enabled"') < idx.indexOf('id="btc-secondary-url"'), '');
  check('secondary toggle static: the toggle sits outside the secondary fields wrapper (it never hides with them)',
    idx.indexOf('id="btc-secondary-enabled"') !== -1 && idx.indexOf('id="btc-secondary-enabled"') < idx.indexOf('id="btc-secondary-fields"'), '');
  check('secondary toggle static: the secondary fields wrapper exists in the HTML',
    idx.indexOf('id="btc-secondary-fields"') !== -1, '');
  await rerender(appJs);
  check('secondary toggle: the toggle starts checked (secondary on by default)',
    els['btc-secondary-enabled'] && els['btc-secondary-enabled'].checked === true, '');
  check('secondary toggle: the secondary fields show while enabled',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display !== 'none', '');
  check('secondary toggle: the Dashboard readiness row shows the node name (host) while enabled',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === '127.0.0.1:18276',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the readiness row shows the same host as the Settings row while enabled',
    els['readiness-secondary'] && els['btc-secondary']
    && els['readiness-secondary'].textContent === els['btc-secondary'].textContent,
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the Settings row still shows the configured host',
    els['btc-secondary'] && els['btc-secondary'].textContent === '127.0.0.1:18276',
    els['btc-secondary'] && els['btc-secondary'].textContent);
  // Uncheck: the fields hide immediately (values untouched).
  els['btc-secondary-enabled'].checked = false;
  fireChange(els['btc-secondary-enabled']);
  check('secondary toggle: unchecking hides the secondary fields',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display === 'none', '');
  check('secondary toggle: the toggle itself stays visible while disabled (it lives in the heading row, not the fields)',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].style.display !== 'none', '');
  check('secondary toggle: the switch title names the off state while disabled',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title === 'Secondary node off — primary only',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title);
  check('secondary toggle: hiding keeps the saved URL in the box',
    els['btc-secondary-url'] && els['btc-secondary-url'].value === 'http://127.0.0.1:18276',
    els['btc-secondary-url'] && els['btc-secondary-url'].value);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stSecOff = await (await fetch('/api/state')).json();
  check('secondary toggle: the toggle saves off (state secondaryEnabled false)',
    stSecOff.settings.secondaryEnabled === false, JSON.stringify(stSecOff.settings));
  check('secondary toggle: the secondary setting survives the disable (URL kept)',
    stSecOff.settings.secondaryApiUrl === 'http://127.0.0.1:18276', JSON.stringify(stSecOff.settings));
  check('secondary toggle: the Settings secondary pill reads Disabled',
    els['btc-secondary-status'] && els['btc-secondary-status'].textContent === 'Disabled',
    els['btc-secondary-status'] && els['btc-secondary-status'].textContent);
  check('secondary toggle: the Dashboard readiness secondary pill reads Disabled',
    els['readiness-secondary-status'] && els['readiness-secondary-status'].textContent === 'Disabled',
    els['readiness-secondary-status'] && els['readiness-secondary-status'].textContent);
  check('secondary toggle: the disabled readiness row falls back to "Secondary Node" (no real name)',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === 'Secondary Node',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  check('secondary toggle: the disabled readiness row shows no provider hostname',
    els['readiness-secondary'] && els['readiness-secondary'].textContent.indexOf('127.0.0.1') === -1,
    els['readiness-secondary'] && els['readiness-secondary'].textContent);
  // Re-enable: the fields return with their saved values intact.
  els['btc-secondary-enabled'].checked = true;
  fireChange(els['btc-secondary-enabled']);
  check('secondary toggle: re-checking shows the secondary fields again',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display !== 'none',
    els['btc-secondary-fields'] && els['btc-secondary-fields'].style.display);
  check('secondary toggle: the switch title names the on state again after re-enabling',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title === 'Secondary node on — used if the primary fails',
    els['btc-secondary-enabled-wrap'] && els['btc-secondary-enabled-wrap'].title);
  check('secondary toggle: the URL box still holds the saved secondary URL after re-enabling',
    els['btc-secondary-url'] && els['btc-secondary-url'].value === 'http://127.0.0.1:18276',
    els['btc-secondary-url'] && els['btc-secondary-url'].value);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stSecOn = await (await fetch('/api/state')).json();
  check('secondary toggle: the toggle saves back on',
    stSecOn.settings.secondaryEnabled === true, JSON.stringify(stSecOn.settings));
  // Re-test so the pills read OK again for the later sections.
  els['btn-btc-test-conn'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  check('secondary toggle: both pills read OK again after re-enabling + re-test',
    els['btc-primary-status'] && els['btc-primary-status'].textContent === 'OK'
    && els['btc-secondary-status'] && els['btc-secondary-status'].textContent === 'OK', '');
  check('secondary toggle: the readiness row shows the host name again after re-enabling',
    els['readiness-secondary'] && els['readiness-secondary'].textContent === '127.0.0.1:18276',
    els['readiness-secondary'] && els['readiness-secondary'].textContent);

  // --- 10e. RPC toggle per node ---
  // On shows the RPC fields instead of the mempool URL; Save sends them;
  // the password never comes back. No RPC node here, so no test is run.
  check('rpc toggle static: each node has an RPC switch and fields',
    ['primary', 'secondary'].every((n) => idx.indexOf('id="btc-' + n + '-rpc"') !== -1 && idx.indexOf('id="btc-' + n + '-rpc-fields"') !== -1), '');
  check('rpc toggle static: the secondary RPC row hides with the secondary fields',
    idx.indexOf('id="btc-secondary-fields"') < idx.indexOf('id="btc-secondary-rpc"'), '');
  check('rpc toggle: off by default, the URL box shows and the RPC fields are hidden',
    els['btc-primary-rpc'].checked === false && els['btc-primary-url'].style.display !== 'none'
    && els['btc-primary-rpc-fields'].style.display === 'none', '');
  els['btc-primary-rpc'].checked = true;
  fireChange(els['btc-primary-rpc']);
  check('rpc toggle: on hides the URL box and shows the RPC fields',
    els['btc-primary-url'].style.display === 'none' && els['btc-primary-rpc-fields'].style.display !== 'none', '');
  els['btc-primary-rpc-url'].value = '127.0.0.1:18299';
  els['btc-primary-rpc-user'].value = 'standby';
  els['btc-primary-rpc-password'].value = 'dom-secret';
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stRpc = await (await fetch('/api/state')).json();
  check('rpc toggle: Save stores the RPC node, and the state never carries the password',
    stRpc.settings.primaryRpc && stRpc.settings.primaryRpc.enabled === true && stRpc.settings.primaryRpc.hasPassword === true
    && JSON.stringify(stRpc).indexOf('dom-secret') === -1, JSON.stringify(stRpc.settings.primaryRpc));
  check('rpc toggle: after the save the password box is empty and says a password is saved',
    els['btc-primary-rpc-password'].value === '' && /Saved/.test(els['btc-primary-rpc-password'].placeholder || ''),
    els['btc-primary-rpc-password'].placeholder);
  check('rpc toggle: the address reads back normalised',
    els['btc-primary-rpc-url'].value === 'http://127.0.0.1:18299', els['btc-primary-rpc-url'].value);
  check('rpc toggle: the node row names the RPC node',
    els['btc-primary'] && els['btc-primary'].textContent === '127.0.0.1:18299 \u00b7 RPC',
    els['btc-primary'] && els['btc-primary'].textContent);
  // With an RPC password saved, the unencrypted-backup notice says the file holds it.
  els['btn-backup-download'].click();
  els['backup-encrypt'].checked = false;
  fireChange(els['backup-encrypt']);
  check('rpc toggle: the unencrypted backup warns that it holds the RPC password',
    els['backup-rpc-warning'] && els['backup-rpc-warning'].style.display !== 'none', '');
  els['backup-encrypt'].checked = true;
  fireChange(els['backup-encrypt']);
  els['btn-backup-modal-cancel'].click();
  els['btc-primary-rpc'].checked = false;
  fireChange(els['btc-primary-rpc']);
  els['btn-btc-save-nodes'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await waitForRender();
  const stRpcOff = await (await fetch('/api/state')).json();
  check('rpc toggle: off saves back to the mempool node and forgets the login',
    stRpcOff.settings.primaryRpc.enabled === false && stRpcOff.settings.primaryRpc.user === ''
    && stRpcOff.settings.primaryRpc.hasPassword === false
    && els['btc-primary'].textContent === '127.0.0.1:18275', JSON.stringify(stRpcOff.settings.primaryRpc) + ' ' + els['btc-primary'].textContent);

  els['btn-backup-download'].click();
  els['backup-encrypt'].checked = false;
  fireChange(els['backup-encrypt']);
  check('rpc toggle: with no RPC password saved, the unencrypted backup has no RPC notice',
    els['backup-rpc-warning'] && els['backup-rpc-warning'].style.display === 'none', '');
  els['backup-encrypt'].checked = true;
  fireChange(els['backup-encrypt']);
  els['btn-backup-modal-cancel'].click();

  // --- 10f. show/hide on password boxes ---
  for (const id of ['btc-primary-rpc-password', 'login-password', 'backup-password', 'backup-password2', 'restore-password']) {
    check('password toggle: ' + id + ' has a show button', idx.indexOf('id="' + id + '-show"') !== -1, '');
  }
  els['btc-primary-rpc-password'].type = 'password';
  els['btc-primary-rpc-password-show'].click();
  check('password toggle: tapping shows the text',
    els['btc-primary-rpc-password'].type === 'text' && els['btc-primary-rpc-password-show'].title === 'Hide password',
    els['btc-primary-rpc-password'].type);
  els['btc-primary-rpc-password-show'].click();
  check('password toggle: tapping again hides it',
    els['btc-primary-rpc-password'].type === 'password' && els['btc-primary-rpc-password-show'].title === 'Show password',
    els['btc-primary-rpc-password'].type);

  // --- 11. The old full cards are gone ---
  check('tx tab static: the old Active / Pending / Archived cards are gone',
    ['btc-card', 'pending-card', 'archived-card', 'btc-active-list', 'btn-btc-add-pill'].every((id) => idx.indexOf('id="' + id + '"') === -1), '');
  check('tx tab static: the old "Pre-signed Bitcoin transactions" title is gone (static HTML)',
    idx.indexOf('Pre-signed Bitcoin transactions') === -1, '');

  // --- 11b. Add popup ---
  // Add is the one set popup, opened by Getting Started and the list's
  // "+ Add". There is no Broadcast all button.
  check('add popup static: the list has its "+ Add" button',
    idx.indexOf('id="btn-btc-add-open"') !== -1 && idx.indexOf('id="btn-btc-add-open" class="primary add-open-full"') !== -1, '');
  check('add popup static: one popup for Add and Edit (no separate Add modal)',
    idx.indexOf('id="add-modal"') === -1 && idx.indexOf('id="set-modal"') !== -1
    && idx.indexOf('id="set-rules-list"') !== -1 && idx.indexOf('id="btn-set-save"') !== -1, '');
  check('add popup static: "Broadcast all" is gone (no such button)',
    idx.indexOf('btn-btc-broadcast-all') === -1 && idx.indexOf('Broadcast all') === -1, '');
  check('add popup static: "Broadcast armed" stays',
    idx.indexOf('id="btn-btc-broadcast-armed"') !== -1, '');
  check('add popup static: "+ New trigger set" button is gone (removed Nov 21 — "+ Add Tx" is the way to create a set)',
    idx.indexOf('btn-btc-new-set') === -1 && idx.indexOf('New trigger set') === -1, '');
  els['btn-btc-add-open'].click();
  check('add popup: "+ Add" opens the popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // The X closes it.
  els['set-modal-x'].click();
  check('add popup: the X closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  els['btn-btc-add-open'].click();
  check('add popup: it opens again after the X',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  els['btn-set-cancel'].click();
  check('add popup: Cancel closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');

  // --- 11c. Transactions list and detail (js/txview.js) ---
  // One row per active transaction or set (none a set member), the
  // Active count matches, and exactly one is selected and shown (the
  // first row's).
  const txvRows = () => els['txv-rows'].children.filter((r) => r.className === 'txv-row');
  const st11 = await (await fetch('/api/state')).json();
  // Every transaction is in a set; a set is active until one of its
  // transactions has gone out.
  const txById11 = new Map((st11.bitcoin.txs || []).map((t) => [t.id, t]));
  const activeN = (st11.bitcoin.sets || []).filter((x) => (x.txIds || []).every((id) => {
    const t = txById11.get(id);
    return t && !t.broadcasted && !t.release;
  })).length;
  const shownTitle = () => cardTitle(snapCard());
  const selRows = () => txvRows().filter((r) => r.classList.contains('sel'));
  check('tx list: one row per active transaction or set',
    txvRows().length === activeN && activeN >= 2, 'rows=' + txvRows().length + ' want=' + activeN);
  check('tx list: the Active count matches the rows',
    els['txv-n-active'].textContent === String(txvRows().length), 'count=' + els['txv-n-active'].textContent);
  check('tx list: exactly one card is selected and shown, the first row’s',
    selRows().length === 1 && selRows()[0] === txvRows()[0] && shownTitle() === txvRowName(txvRows()[0]),
    'selected=' + selRows().length + ' shown=' + shownTitle());
  // A list card: name, then its arm switch; one line per trigger; one
  // line per transaction. The detail: two boxes (Sends, Made of).
  const firstRow = txvRows()[0];
  const rowKids = firstRow.children.map((c) => c.className);
  check('tx list: a card is the name line, the trigger lines and the transaction lines',
    rowKids[0] === 'txv-r1' && rowKids[1] === 'txv-rules' && rowKids[2] === 'txv-txs', JSON.stringify(rowKids));
  check('tx list: an active card carries its arm switch',
    firstRow.children[0].children.some((c) => (c.className || '').indexOf('txv-arm') !== -1), '');
  check('tx list: no trigger line says ALL or ANY (AND / OR only)',
    txvRows().every((r) => r.children[1].children.every((l) => !/\b(ALL|ANY)\b/.test(elText(l)))), '');
  const boxes = els['txv-panel'].children.find((c) => c.className === 'txv-boxes');
  check('tx detail: two boxes, Sends and Made of',
    !!boxes && boxes.children.length === 2 && elText(boxes.children[0].children[0]) === 'Sends' && elText(boxes.children[1].children[0]) === 'Made of', '');
  // A row opens its card (on a phone, its own screen); back returns.
  const row2 = txvRows()[1];
  const row2Name = elText(row2.children[0].children[0]);
  row2.click();
  check('tx list: tapping a row shows that card',
    shownTitle() === row2Name, 'want ' + row2Name + ' got ' + shownTitle());
  check('tx list: tapping a row opens its screen (phone)', els['txv'].classList.contains('detail-open'), '');
  els['txv-back'].click();
  check('tx list: back returns to the list', !els['txv'].classList.contains('detail-open'), '');
  check('tx list: the selection stays after going back',
    shownTitle() === row2Name && selRows().length === 1, '');
  // Search narrows the rows; clearing it brings them back.
  els['txv-search'].value = 'zz-no-such-transaction';
  els['txv-search'].fire('input');
  check('tx list: a search with no match shows no rows and says so',
    txvRows().length === 0 && els['txv-rows'].children.some((c) => (c.className || '').indexOf('txv-none') !== -1), '');
  els['txv-search'].value = '';
  els['txv-search'].fire('input');
  check('tx list: clearing the search brings the rows back', txvRows().length === activeN, 'rows=' + txvRows().length);
  // The Archived switch lists archived items (none yet, so it says so).
  els['txv-seg-archived'].click();
  check('tx list: the Archived switch is selected and its list is shown',
    els['txv-seg-archived'].classList.contains('on') && !els['txv-seg-active'].classList.contains('on'), '');
  els['txv-seg-active'].click();
  check('tx list: back on Active, its rows return', txvRows().length === activeN, 'rows=' + txvRows().length);

  // --- 11d. Settings groups and the Save bar (js/setview.js) ---
  // An edit in a section that saves shows the bar, naming the section;
  // Save presses that section's own (hidden) Save, once; Discard redraws.
  const navNames = () => els['setnav-groups'].children.flatMap((g) => (g.children[1] || { children: [] }).children)
    .map((it) => elText(it.children.find((c) => c.className === 'setnav-name') || {}));
  check('settings nav: lists the sections by group (Vacation mode, Bitcoin nodes, App login)',
    ['Vacation mode', 'Bitcoin nodes', 'App login'].every((n) => navNames().includes(n)), JSON.stringify(navNames()));
  check('settings nav: the Save bar is hidden with nothing changed', els['savebar'].style.display === 'none', '');
  els['card-cadence'].fire('input');
  check('settings nav: an edit shows the Save bar naming the section',
    els['savebar'].style.display === '' && els['savebar-what'].textContent === 'Check cadence', els['savebar-what'].textContent);
  const cadSave = els['btn-save-check-cadence'];
  const cadListeners = cadSave.listeners.click;
  let cadPressed = 0;
  cadSave.listeners.click = [() => { cadPressed += 1; }];
  els['savebar-save'].click();
  cadSave.listeners.click = cadListeners;
  check('settings nav: Save presses the section’s own Save once and hides the bar',
    cadPressed === 1 && els['savebar'].style.display === 'none', 'pressed=' + cadPressed);
  els['card-vacation'].fire('change');
  els['savebar-discard'].click();
  check('settings nav: Discard redraws and hides the bar', els['savebar'].style.display === 'none', '');
  els['set-search'].value = 'cadence';
  els['set-search'].fire('input');
  check('settings nav: search narrows the list', navNames().length >= 1 && navNames().every((n) => n === 'Check cadence'), JSON.stringify(navNames()));
  els['set-search'].value = '';
  els['set-search'].fire('input');

  // --- 11e. Logs: Activity and App log (js/logs.js) ---
  els['logs-seg-app'].click();
  check('logs: App log shows its view and hides Activity',
    els['logs-app'].style.display === '' && els['logs-activity'].style.display === 'none', '');
  els['logs-seg-activity'].click();
  check('logs: Activity comes back', els['logs-activity'].style.display === '' && els['logs-app'].style.display === 'none', '');

  // --- 11f. Hide BTC amounts (js/amounts.js) ---
  // Shown by default with the eye button on and Hide again after Never;
  // hidden, every amount reads as dots and the eye is marked, while fee
  // rates stay; shown again, the numbers return.
  check('hide amounts: the eye button shows by default', els['btn-amounts'].style.display === '', els['btn-amounts'].style.display);
  check('hide amounts: Hide again after defaults to Never', els['set-hide-again'].value === '0', els['set-hide-again'].value);
  const amtTexts = () => txvRows().flatMap((r) => r.children[2].children.map((l) => elText(l.children[3])));
  check('hide amounts: amounts show as numbers by default', amtTexts().length > 0 && amtTexts().every((t) => /^\d/.test(t)), JSON.stringify(amtTexts()));
  await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hideAmounts: true }) });
  await rerender(appJs);
  check('hide amounts: hidden, every list amount reads as dots', amtTexts().length > 0 && amtTexts().every((t) => t === '••••••'), JSON.stringify(amtTexts()));
  const sendsBox = els['txv-panel'].children.find((c) => c.className === 'txv-boxes');
  check('hide amounts: hidden, the Sends box reads as dots', !!sendsBox && elText(sendsBox.children[0].children[1]) === '•••••• BTC', sendsBox && elText(sendsBox.children[0].children[1]));
  const feeDots = txvRows().flatMap((r) => r.children[2].children.map((l) => elText(l.children[2])));
  check('hide amounts: fee rates stay visible', feeDots.some((t) => /\d sat\/vB/.test(t)), JSON.stringify(feeDots));
  check('hide amounts: the eye button is marked while hidden', els['btn-amounts'].classList.contains('on'), '');
  await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hideAmounts: false }) });
  await rerender(appJs);
  check('hide amounts: shown again, the numbers return', amtTexts().length > 0 && amtTexts().every((t) => /^\d/.test(t)), JSON.stringify(amtTexts()));

  // --- 12. status pill: "armed", not "Ready + armed" ---
  // A problem state reads "Label + armed"; disarmed reads "unarmed". A
  // shared input turns the card pill amber (the seeded txs all spend
  // FINNEY:1), but readiness pills stay green.
  for (const label of ['Dom Check-in', 'Dom Price', 'Dom UTXO', 'Dom Manual']) {
    const card = cardByTitle(label);
    const pill = card && cardStatus(card);
    check('pill 0.8.0: "' + label + '" card pill reads just "armed" (shared input, amber)',
      !!pill && pill.textContent === 'armed' && pill.className === 'pill warn',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
    const rb = readinessBlock(label);
    check('pill 0.8.0: "' + label + '" readiness pill reads just "armed" (green)',
      !!rb && rb.status === 'armed' && rb.statusCls === 'pill ok',
      rb ? rb.status + ' / ' + rb.statusCls : 'no block');
  }
  // A healthy tx with a unique input (FINNEY:2, spent by no other
  // tx) reads "armed" on a GREEN card pill.
  const addHealthy = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 200101), label: 'Dom Pill healthy', trigger: { type: 'manual', params: {} } }) });
  check('pill 0.8.0: a tx with a unique input adds via the API', addHealthy.status === 201, 'status=' + addHealthy.status);
  const healthyJson = addHealthy.status === 201 ? await addHealthy.json() : {};
  const healthyId = (healthyJson.tx || {}).id || null;
  await rerender(appJs);
  const healthyCard = cardByTitle('Dom Pill healthy');
  const healthyPill = healthyCard && cardStatus(healthyCard);
  check('pill 0.8.0: the healthy tx card pill reads "armed" on green',
    !!healthyPill && healthyPill.textContent === 'armed' && healthyPill.className === 'pill ok',
    healthyPill ? healthyPill.textContent + ' / ' + healthyPill.className : 'no pill');
  const healthyRb = readinessBlock('Dom Pill healthy');
  check('pill 0.8.0: the healthy tx readiness pill reads "armed" on green',
    !!healthyRb && healthyRb.status === 'armed' && healthyRb.statusCls === 'pill ok',
    healthyRb ? healthyRb.status + ' / ' + healthyRb.statusCls : 'no block');
  // Disarming it reads "unarmed" (unchanged by this change); re-arm
  // so the instance ends as it started.
  const disH = healthyId ? await putTx(healthyId, { enabled: false }) : null;
  check('pill 0.8.0: disarming the healthy tx via the API', !!disH && disH.status === 200, disH ? 'status=' + disH.status : 'no id');
  await rerender(appJs);
  const disPill = cardByTitle('Dom Pill healthy') && cardStatus(cardByTitle('Dom Pill healthy'));
  check('pill 0.8.0: the disarmed tx card pill reads "unarmed"',
    !!disPill && disPill.textContent === 'unarmed',
    disPill ? disPill.textContent + ' / ' + disPill.className : 'no pill');
  const rearmH = healthyId ? await putTx(healthyId, { enabled: true }) : null;
  check('pill 0.8.0: re-arming the healthy tx via the API', !!rearmH && rearmH.status === 200, rearmH ? 'status=' + rearmH.status : 'no id');
  await rerender(appJs);
  // A timelocked tx (locktime 950000) reads "Timelocked + armed" after a
  // dry run.
  const addTl = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftLocktimeHex(3, 950000, 200103), label: 'Dom Pill timelocked', trigger: { type: 'manual', params: {} } }) });
  check('pill 0.8.0: the timelocked tx adds via the API', addTl.status === 201, 'status=' + addTl.status);
  await rerender(appJs);
  const tlCard = cardByTitle('Dom Pill timelocked');
  const tlDry = tlCard && cardButton(tlCard, 'Dry-run');
  check('pill 0.8.0: the timelocked card has a Dry-run button', !!tlDry, '');
  if (tlDry) tlDry.click();
  await new Promise((r) => setTimeout(r, 2500));
  const tlCard2 = cardByTitle('Dom Pill timelocked');
  const tlPill = tlCard2 && cardStatus(tlCard2);
  check('pill 0.8.0: the timelocked tx pill reads "Timelocked + armed"',
    !!tlPill && tlPill.textContent === 'Timelocked + armed',
    tlPill ? tlPill.textContent + ' / ' + tlPill.className : 'no pill');
  const tlRb = readinessBlock('Dom Pill timelocked');
  check('pill 0.8.0: the timelocked readiness pill reads "Timelocked + armed"',
    !!tlRb && tlRb.status === 'Timelocked + armed',
    tlRb ? tlRb.status + ' / ' + tlRb.statusCls : 'no block');

  // --- 13. a very long label ---
  // The shim cannot measure layout: this only proves the row renders
  // (labels are capped at 80 chars); width_check099.js proves it stays one
  // line at 390px.
  const LONG_LABEL = 'A very long transaction label that must be truncated with an ellipsis on the readiness row, never wrapping the status pill';
  const STORED_LABEL = LONG_LABEL.slice(0, 80);
  const longAdd = await realFetch(BASE + '/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(4, 200105), label: LONG_LABEL, trigger: { type: 'manual', params: {} } }) });
  check('readiness rows: the long-label tx adds (201)', longAdd.status === 201, 'status=' + longAdd.status);
  await rerender(appJs);
  const longRb = readinessBlock(STORED_LABEL);
  check('readiness rows: the long-label tx renders in the readiness list with its stored (80-char) label',
    !!longRb && longRb.label === STORED_LABEL, longRb ? longRb.label : 'no block');
  check('readiness rows: the long-label row state line reads "Never fires — manual only"',
    !!longRb && longRb.state === 'Never fires \u2014 manual only',
    longRb ? longRb.state : 'no block');
  check('readiness rows: the long-label row status pill reads "armed"',
    !!longRb && longRb.status === 'armed', longRb ? longRb.status : 'no block');

  // --- 14. held window + shared check-in reset ---
  // Backdate the clock and lastOnlineAt 40 days: a grace sets on the read,
  // both bars read past due in their own windows as 'grace', the pill
  // reads Grace period, and the card shows. Check in resets both bars to 0
  // (the grace stays).
  const heldSt = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const heldNow = Date.now();
  // The 30 s margin keeps the floored day count exact despite the freeze
  // offset banked earlier.
  heldSt.checkin.lastCheckinAt = new Date(heldNow - 40 * 86400000 - 30000).toISOString();
  heldSt.checkin.lastOnlineAt = new Date(heldNow - 40 * 86400000).toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(heldSt, null, 2) + '\n');
  // Drop the heartbeat too, or the running app's would override the seeded
  // 40-day gap.
  try { fs.unlinkSync(DATA_FILE.replace('state.json', 'heartbeat.json')); } catch (e) { /* no heartbeat yet */ }
  await rerender(appJs);
  const heldBar35 = checkinBar('Dom Check-in');
  const heldBar10 = checkinBar('Dom Check-in 10d');
  check('held bars: the 35d bar reads "40 of 35 days elapsed — held by grace" (its own window, not pushed out)',
    !!heldBar35 && heldBar35.caption === '40 of 35 days elapsed — held by grace', heldBar35 ? heldBar35.caption : 'no bar');
  check('held bars: the 10d bar reads "40 of 10 days elapsed — held by grace" too',
    !!heldBar10 && heldBar10.caption === '40 of 10 days elapsed — held by grace', heldBar10 ? heldBar10.caption : 'no bar');
  check('held bars: both bars are full (40 of 35 / 40 of 10) with an amber fill',
    !!heldBar35 && heldBar35.width === 100 && heldBar35.fillBg === 'var(--warn)'
    && !!heldBar10 && heldBar10.width === 100 && heldBar10.fillBg === 'var(--warn)',
    (heldBar35 ? heldBar35.width + '/' + heldBar35.fillBg : '—') + ' / ' + (heldBar10 ? heldBar10.width + '/' + heldBar10.fillBg : '—'));
  check('held bars: the status pill reads "Grace period"',
    els['status-pill'] && els['status-pill'].textContent === 'Grace period',
    els['status-pill'] && els['status-pill'].textContent);
  // Held count 9: the 7 trigger txs plus the two FINNEY:0 txs from §8 (the
  // conflict tx already broadcast, so it is pending, not held). It must
  // match the per-card pills.
  const heldN14 = gracePillCount();
  check('held bars: the grace card shows the 40-day gap and the held txs',
    els['grace-card'] && els['grace-card'].style.display !== 'none'
    && els['grace-text'] && elText(els['grace-text']) === 'Grace period has been activated because the device was offline for 40 days.'
    && els['grace-held'] && elText(els['grace-held']) === '9 transactions are held by grace, 2 of them would fire now.',
    elText(els['grace-text']) + ' / ' + elText(els['grace-held']));
  check('held bars: the held count is 9 (7 trigger txs + the 2 FINNEY:0 txs from §8)',
    heldN14 === 9, 'grace pills: ' + heldN14);
  // 2 of the 9 would fire now: the two past-due check-ins. The rest read
  // watching on their stored slices; the conflict tx is not held.
  const st14 = await (await fetch('/api/state')).json();
  const heldLabels14 = txCards().filter((c) => { const p = cardStatus(c); return !!p && p.textContent === 'Grace'; }).map(cardTitle);
  const wf14 = (st14.bitcoin.txs || []).filter((t) => heldLabels14.includes(t.label) && (t.triggerStatus || {}).wouldFire).map((t) => t.label);
  check('held bars: 2 of the 9 held would fire now (the two past-due check-ins)',
    wf14.length === 2 && wf14.includes('Dom Check-in') && wf14.includes('Dom Check-in 10d'), wf14.join(', '));
  check('held bars: the grace countdown starts at "Day 0 of 7" with "7 days left"',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 0 of 7'
    && els['grace-bar-left'] && (els['grace-bar-left'].textContent || '').indexOf('7 days left · until ') === 0
    && els['grace-bar-fill'] && els['grace-bar-fill'].style.width === '0%',
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent) + ' / ' + (els['grace-bar-fill'] && els['grace-bar-fill'].style.width));
  // The shared Check in button resets every bar to 0.
  els['btn-checkin'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await rerender(appJs);
  const resetBar35 = checkinBar('Dom Check-in');
  const resetBar10 = checkinBar('Dom Check-in 10d');
  check('check-in resets: the 35d bar reads "0 of 35 days elapsed" after checking in',
    !!resetBar35 && resetBar35.caption === '0 of 35 days elapsed', resetBar35 ? resetBar35.caption : 'no bar');
  check('check-in resets: the 10d bar reads "0 of 10 days elapsed" after checking in',
    !!resetBar10 && resetBar10.caption === '0 of 10 days elapsed', resetBar10 ? resetBar10.caption : 'no bar');
  check('check-in resets: both bar fills are 0% wide after checking in',
    !!resetBar35 && resetBar35.width === 0 && !!resetBar10 && resetBar10.width === 0,
    (resetBar35 ? resetBar35.width : '—') + ' / ' + (resetBar10 ? resetBar10.width : '—'));
  check('check-in resets: the status pill reads "On track" again (clock fresh, nothing past due)',
    els['status-pill'] && els['status-pill'].textContent === 'On track',
    els['status-pill'] && els['status-pill'].textContent);
  // Every check-in holder disarmed: the pill reads a grey "Disarmed" and
  // the card is marked off; arming them again restores it.
  const stOff = await (await fetch('/api/state')).json();
  const armedTx = (stOff.bitcoin.txs || []).filter((t) => t.enabled).map((t) => t.id);
  const armedSets = (stOff.bitcoin.sets || []).filter((s) => s.enabled).map((s) => s.id);
  for (const id of armedTx) await putTx(id, { enabled: false });
  for (const id of armedSets) await fetch('/api/bitcoin/sets/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  await rerender(appJs);
  check('check-in disarmed: with every check-in transaction disarmed the pill reads a grey "Disarmed"',
    els['status-pill'].textContent === 'Disarmed' && els['status-pill'].className === 'pill muted',
    els['status-pill'].textContent + ' / ' + els['status-pill'].className);
  check('check-in disarmed: the card is marked off and says none will broadcast',
    els['checkin-card'].classList.contains('ck-off') && /none will broadcast/.test(els['status-line'].textContent), els['status-line'].textContent);
  for (const id of armedTx) await putTx(id, { enabled: true });
  for (const id of armedSets) await fetch('/api/bitcoin/sets/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
  await rerender(appJs);
  check('check-in disarmed: armed again, the pill is back to "On track"',
    els['status-pill'].textContent === 'On track' && !els['checkin-card'].classList.contains('ck-off'), els['status-pill'].textContent);
  check('check-in resets: the grace card is still visible — checking in does not clear the grace',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);

  // --- 15. settled / pending check-in txs get no bar ---
  // Stale, broadcast, pending and Slipstream-pending txs lose their bar;
  // failed and conflict keep it. All archived hides the card; restoring
  // brings it back (also exercises the frontend's fallback filter).
  function setDomTxFate(label, release, broadcasted) {
    const st = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    for (const t of (st.bitcoin.txs || [])) {
      if (t.label === label) {
        t.release = release;
        if (broadcasted !== undefined) t.broadcasted = broadcasted;
        break;
      }
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(st, null, 2) + '\n');
  }
  const domTx = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).bitcoin.txs.find((t) => t.label === 'Dom Check-in') || {};
  const domTxid = domTx.txid || '';
  const domNow = new Date().toISOString();
  setDomTxFate('Dom Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  await rerender(appJs);
  check('archived bars: a stale check-in tx gets no bar (only the 10d bar remains)',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  check('archived bars: the card stays visible while the 10d check-in tx is still active',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  setDomTxFate('Dom Check-in', { status: 'broadcast', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', broadcastedAt: domNow },
    { txid: domTxid, broadcastedAt: domNow, method: 'mempool.space', confirmations: 5, blockHeight: 899995, found: true, checkedAt: domNow });
  await rerender(appJs);
  check('archived bars: a broadcasted (confirmed) check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  setDomTxFate('Dom Check-in', { status: 'broadcast', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', broadcastedAt: domNow },
    { txid: domTxid, broadcastedAt: domNow, method: 'mempool.space', confirmations: 0, blockHeight: null, found: true, checkedAt: domNow });
  await rerender(appJs);
  check('archived bars: a pending (broadcast, 0 confirmations) check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  setDomTxFate('Dom Check-in', { status: 'submitted-slipstream', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'slipstream', lastAttemptAt: domNow }, null);
  await rerender(appJs);
  check('archived bars: a slipstream-pending check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  setDomTxFate('Dom Check-in', { status: 'failed', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'simulated failure' }, null);
  await rerender(appJs);
  check('archived bars: a failed check-in tx KEEPS its bar (still owed a broadcast)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  setDomTxFate('Dom Check-in', { status: 'conflict', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent by an unconfirmed transaction' }, null);
  await rerender(appJs);
  check('archived bars: a conflict check-in tx KEEPS its bar (active with a warning)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  // Both archived: no bars and the card hides (both server and fallback
  // paths).
  setDomTxFate('Dom Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  const domTx10 = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).bitcoin.txs.find((t) => t.label === 'Dom Check-in 10d') || {};
  setDomTxFate('Dom Check-in 10d', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTx10.txid || '', method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  await rerender(appJs);
  check('archived bars: with every armed check-in tx archived the bars are gone',
    (checkinBars() || []).length === 0, JSON.stringify(checkinBars()));
  check('archived bars: with no active check-in tx the check-in card hides (display none)',
    els['checkin-card'] && els['checkin-card'].style.display === 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  // Restore both to active so the run ends clean.
  setDomTxFate('Dom Check-in', null, null);
  setDomTxFate('Dom Check-in 10d', null, null);
  await rerender(appJs);
  check('archived bars: clearing the fates restores both bars and the card',
    (checkinBars() || []).length === 2 && els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    JSON.stringify(checkinBars()) + ' display=' + (els['checkin-card'] && els['checkin-card'].style.display));

  // --- 18. grace period for all triggers ---
  // After more than graceOfflineDays offline, every trigger type is paused
  // for graceDurationDays (null = until resumed). The Settings toggle
  // turns it off (hiding, not clearing, the dropdowns); durations are
  // 1/3/7/14/30 days or indefinite. The dashboard card has the approved
  // copy, a countdown bar and Resume now; held armed cards read Grace.
  // Seeded directly in state.json.
  function setDomGrace(grace) {
    const st = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    st.grace = grace;
    fs.writeFileSync(DATA_FILE, JSON.stringify(st, null, 2) + '\n');
  }
  const graceNow = Date.now();
  // A grace 5 days into 7: "Day 5 of 7", "2 days left · until <date>", bar
  // ~71%.
  const graceUntil = new Date(graceNow + 2 * 86400000).toISOString();
  const graceTriggeredAt = new Date(graceNow - 5 * 86400000).toISOString();
  // Static HTML: the dashboard grace card and the Settings grace card,
  // with the approved copy.
  check('grace card static: the dashboard grace card exists (title, text, held count, countdown bar, Resume button, note)',
    idx.indexOf('id="grace-card"') !== -1 && idx.indexOf('Grace period active') !== -1
    && idx.indexOf('id="grace-text"') !== -1 && idx.indexOf('id="grace-held"') !== -1
    && idx.indexOf('id="grace-bar-day"') !== -1 && idx.indexOf('id="grace-bar-left"') !== -1
    && idx.indexOf('id="grace-bar-fill"') !== -1 && idx.indexOf('id="btn-resume-grace"') !== -1
    && idx.indexOf('Resuming will end the grace period immediately.') !== -1, '');
  check('grace card static: the grace card sits at the top of the dashboard (before the check-in card)',
    idx.indexOf('id="grace-card"') !== -1 && idx.indexOf('id="checkin-card"') !== -1
    && idx.indexOf('id="grace-card"') < idx.indexOf('id="checkin-card"'), '');
  check('grace card static: the Resume button reads "Resume now" and is orange (primary)',
    idx.indexOf('id="btn-resume-grace" class="primary"') !== -1, '');
  check('grace settings static: the Settings grace card exists (title, toggle, two dropdowns, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('Grace period</h2>') !== -1 && idx.indexOf('id="grace-enabled"') !== -1
    && idx.indexOf('id="set-grace-offline"') !== -1
    && idx.indexOf('id="set-grace-duration"') !== -1 && idx.indexOf('id="btn-save-grace"') !== -1
    && appJs.indexOf('A pause for ALL triggers') !== -1, '');
  check('grace settings static: the toggle is the first option on the grace card (in the heading, before the offline dropdown)',
    idx.indexOf('id="grace-enabled"') !== -1 && idx.indexOf('id="set-grace-offline"') !== -1
    && idx.indexOf('id="grace-enabled"') < idx.indexOf('id="set-grace-offline"'), '');
  check('grace settings static: the toggle is the same switch as the arm/disarm toggle (class "switch green")',
    idx.indexOf('class="switch green" id="grace-enabled-wrap"') !== -1, '');
  check('grace settings static: the toggle sits inline with the Grace period heading (heading, then switch, then the "?" button)',
    idx.indexOf('Grace period</h2>') !== -1 && idx.indexOf('id="grace-enabled"') !== -1 && idx.indexOf('id="help-grace"') !== -1
    && idx.indexOf('Grace period</h2>') < idx.indexOf('id="grace-enabled"')
    && idx.indexOf('id="grace-enabled"') < idx.indexOf('id="help-grace"'), '');
  check('grace settings static: the grace fields wrapper exists in the HTML',
    idx.indexOf('id="grace-fields"') !== -1, '');
  check('grace settings static: the grace card sits in Safety, after Vacation mode',
    idx.indexOf('id="sg-safety"') !== -1 && idx.indexOf('id="card-vacation"') > idx.indexOf('id="sg-safety"')
    && idx.indexOf('id="card-grace"') > idx.indexOf('id="card-vacation"') && idx.indexOf('id="card-grace"') < idx.indexOf('id="sg-connections"'), '');
  check('grace settings static: the offline dropdown offers 1/3/7/14/30 days',
    JSON.stringify(selectValues(idx, 'set-grace-offline')) === JSON.stringify(['1', '3', '7', '14', '30']),
    JSON.stringify(selectValues(idx, 'set-grace-offline')));
  check('grace settings static: the duration dropdown offers 1/3/7/14/30 days + indefinite (no 0 — the toggle is the off switch)',
    JSON.stringify(selectValues(idx, 'set-grace-duration')) === JSON.stringify(['1', '3', '7', '14', '30', 'indefinite']),
    JSON.stringify(selectValues(idx, 'set-grace-duration')));
  check('grace settings static: the Save button reads "Save grace period" and is orange (primary)',
    idx.indexOf('id="btn-save-grace" class="primary"') !== -1, '');
  // §14 left a grace active; reset liveness and clear it for a clean
  // start.
  const stClean = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  stClean.checkin.lastOnlineAt = new Date().toISOString();
  stClean.grace = { graceUntil: null, triggeredAt: null, offlineGapDays: null };
  fs.writeFileSync(DATA_FILE, JSON.stringify(stClean, null, 2) + '\n');
  await rerender(appJs);
  // No grace active: the card is hidden.
  check('grace card: hidden when no grace is active',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // The grace must not change the readiness lines (only the pill says
  // Grace).
  const priceLineBefore = (readinessBlock('Dom Price') || {}).state || '';
  const utxoLineBefore = (readinessBlock('Dom UTXO') || {}).state || '';
  const bhLineBefore = (readinessBlock('Dom Blockheight') || {}).state || '';
  const sdLineBefore = (readinessBlock('Dom Setdate') || {}).state || '';
  const fmLineBefore = (readinessBlock('Dom Feemarket') || {}).state || '';
  const ckLineBefore = (readinessBlock('Dom Check-in') || {}).state || '';
  // Seed a finite grace and check the copy, held count and bar.
  setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender(appJs);
  const graceText = elText(els['grace-text']);
  const graceHeldText = elText(els['grace-held']);
  check('grace card: appears when a grace is active',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace card: reads "Grace period has been activated because the device was offline for 8 days."',
    graceText === 'Grace period has been activated because the device was offline for 8 days.', graceText);
  check('grace card: the offline days are bolded (only that value is bold)',
    (function () {
      const gt = els['grace-text'];
      const bolds = (gt.children || []).filter((c) => c.tagName === 'B').map((c) => c.textContent);
      return bolds.length === 1 && bolds[0] === '8 days';
    })(), JSON.stringify((els['grace-text'].children || []).map((c) => c.tagName + ':' + c.textContent)));
  // The held count is 9 here too (same inventory as §14:
  // 7 trigger txs + the 2 FINNEY:0 txs from §8).
  const heldN18 = gracePillCount();
  check('grace card: reads "N transactions are held by grace, M of them would fire now." (N = the Grace pills)',
    graceHeldText === '9 transactions are held by grace, 0 of them would fire now.', graceHeldText);
  check('grace card: the held count is 9 (same inventory as §14)',
    heldN18 === 9, 'grace pills: ' + heldN18);
  // 0 of the 9 would fire now: the check-in clock is fresh after §14's
  // check-in.
  const st18 = await (await fetch('/api/state')).json();
  const heldLabels18 = txCards().filter((c) => { const p = cardStatus(c); return !!p && p.textContent === 'Grace'; }).map(cardTitle);
  const wf18 = (st18.bitcoin.txs || []).filter((t) => heldLabels18.includes(t.label) && (t.triggerStatus || {}).wouldFire).map((t) => t.label);
  check('grace card: 0 of the 9 held would fire now (clock fresh, everything watching)',
    wf18.length === 0, wf18.join(', '));
  check('grace card: the countdown reads "Day 5 of 7" with "2 days left · until <date>"',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 5 of 7'
    && els['grace-bar-left'] && els['grace-bar-left'].textContent === '2 days left · until ' + new Date(graceUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent));
  check('grace card: the countdown bar is ~71% wide (5 of 7 days elapsed)',
    els['grace-bar-fill'] && Math.abs(parseFloat(els['grace-bar-fill'].style.width) - 5 / 7 * 100) < 0.5,
    els['grace-bar-fill'] && els['grace-bar-fill'].style.width);
  // Held armed cards read "Grace" in amber (check-in included); manual
  // cards are untouched.
  for (const label of ['Dom Price', 'Dom UTXO', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket', 'Dom Check-in']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" card pill reads "Grace" on amber during the grace',
      !!pill && pill.textContent === 'Grace' && pill.className === 'pill warn',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
    const rb = readinessBlock(label);
    check('grace pill: "' + label + '" readiness pill reads "Grace" on amber too',
      !!rb && rb.status === 'Grace' && rb.statusCls === 'pill warn',
      rb ? rb.status + ' / ' + rb.statusCls : 'no block');
  }
  check('grace pill: the Dom Check-in readiness line is unchanged (condition + current value)',
    (readinessBlock('Dom Check-in') || {}).state === ckLineBefore,
    (readinessBlock('Dom Check-in') || {}).state + ' (was: ' + ckLineBefore + ')');
  check('grace pill: the Dom Price readiness line is unchanged (condition + current value)',
    (readinessBlock('Dom Price') || {}).state === priceLineBefore,
    (readinessBlock('Dom Price') || {}).state + ' (was: ' + priceLineBefore + ')');
  check('grace pill: the Dom UTXO readiness line is unchanged',
    (readinessBlock('Dom UTXO') || {}).state === utxoLineBefore,
    (readinessBlock('Dom UTXO') || {}).state + ' (was: ' + utxoLineBefore + ')');
  for (const [label, before] of [['Dom Blockheight', bhLineBefore], ['Dom Setdate', sdLineBefore], ['Dom Feemarket', fmLineBefore]]) {
    check('grace pill: the ' + label + ' readiness line is unchanged',
      (readinessBlock(label) || {}).state === before,
      (readinessBlock(label) || {}).state + ' (was: ' + before + ')');
  }
  for (const label of ['Dom Manual', 'Dom Pill healthy']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" keeps its normal pill during the grace (manual, not held)',
      !!pill && pill.textContent === 'armed',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
  }
  // A disarmed price tx still reads "unarmed" during the grace;
  // re-arming brings "Grace" back.
  const domPriceId = ((await (await fetch('/api/state')).json()).bitcoin.txs || []).find((t) => t.label === 'Dom Price') || {};
  const disP = await putTx(domPriceId.id, { enabled: false });
  check('grace pill: disarming the Dom Price tx via the API', disP.status === 200, 'status=' + disP.status);
  await rerender(appJs);
  const graceDisPill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
  check('grace pill: the disarmed price tx reads "unarmed" during the grace',
    !!graceDisPill && graceDisPill.textContent === 'unarmed',
    graceDisPill ? graceDisPill.textContent + ' / ' + graceDisPill.className : 'no pill');
  const rearmP = await putTx(domPriceId.id, { enabled: true });
  check('grace pill: re-arming the Dom Price tx via the API', rearmP.status === 200, 'status=' + rearmP.status);
  await rerender(appJs);
  const rearmPill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
  check('grace pill: the re-armed price tx reads "Grace" again',
    !!rearmPill && rearmPill.textContent === 'Grace' && rearmPill.className === 'pill warn',
    rearmPill ? rearmPill.textContent + ' / ' + rearmPill.className : 'no pill');
  // The card shows even with nothing held: disarm every Grace card (count
  // 0), then re-arm.
  const heldBefore = elText(els['grace-held']);
  const graceLabels = txCards().map((c) => ({ label: cardTitle(c), pill: cardStatus(c) }))
    .filter((x) => x.label && x.pill && x.pill.textContent === 'Grace').map((x) => x.label);
  check('grace card: the held set is the 9 Grace pills',
    graceLabels.length === 9, graceLabels.join(', '));
  const allIds = ((await (await fetch('/api/state')).json()).bitcoin.txs || [])
    .filter((t) => graceLabels.includes(t.label))
    .map((t) => t.id);
  for (const id of allIds) {
    await putTx(id, { enabled: false });
  }
  await rerender(appJs);
  check('grace card: still visible with nothing held (0 held)',
    els['grace-card'] && els['grace-card'].style.display !== 'none'
    && elText(els['grace-held']) === '0 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  for (const id of allIds) {
    await putTx(id, { enabled: true });
  }
  await rerender(appJs);
  check('grace card: the held count reads "' + heldBefore + '" again after re-arming',
    elText(els['grace-held']) === heldBefore,
    elText(els['grace-held']));
  // Under a day left reads "less than a day left". triggeredAt is 6.5 days
  // back so the duration is exactly 7 days (6 days back sits on the
  // rounding boundary).
  setDomGrace({ graceUntil: new Date(Date.now() + 12 * 3600000).toISOString(), triggeredAt: new Date(Date.now() - 6.5 * 86400000).toISOString(), offlineGapDays: 8 });
  await rerender(appJs);
  check('grace card: under a day left reads "less than a day left" (Day 6 of 7)',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 6 of 7'
    && els['grace-bar-left'] && (els['grace-bar-left'].textContent || '').indexOf('less than a day left · until ') === 0,
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent));
  // Resume now: the button clears the grace and the card hides;
  // the pills read "armed" again.
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace card: Resume now hides the card',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  const afterResume = await (await fetch('/api/state')).json();
  check('grace card: the grace is gone from /api/state after Resume',
    afterResume.grace === null, JSON.stringify(afterResume.grace));
  for (const label of ['Dom Price', 'Dom UTXO', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" reads "armed" again after Resume',
      !!pill && pill.textContent === 'armed',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
  }
  // An indefinite grace has no bar — the labels row reads
  // "until you resume" instead of a date.
  setDomGrace({ graceUntil: null, triggeredAt: graceTriggeredAt, offlineGapDays: 12 });
  await rerender(appJs);
  const indText = elText(els['grace-text']);
  check('grace card: an indefinite grace shows (offline 12 days)',
    els['grace-card'] && els['grace-card'].style.display !== 'none' && indText.indexOf('12 days') !== -1, indText);
  check('grace card: an indefinite grace reads "until you resume" in the labels row, with no bar',
    els['grace-bar-left'] && els['grace-bar-left'].textContent === 'until you resume'
    && els['grace-bar'] && els['grace-bar'].style.display === 'none',
    (els['grace-bar-left'] && els['grace-bar-left'].textContent) + ' / bar display=' + (els['grace-bar'] && els['grace-bar'].style.display));
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace card: Resume now hides the indefinite grace card too',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Toggle off hides the card and pills read "armed"; on brings it back.
  setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender(appJs);
  check('grace toggle: the card shows again with a seeded grace (toggle on)',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace toggle: the toggle starts checked (grace on by default)',
    els['grace-enabled'] && els['grace-enabled'].checked === true, '');
  check('grace toggle: the grace fields show while enabled',
    els['grace-fields'] && els['grace-fields'].style.display !== 'none', '');
  els['grace-enabled'].checked = false;
  fireChange(els['grace-enabled']);
  check('grace toggle: unchecking hides the grace fields',
    els['grace-fields'] && els['grace-fields'].style.display === 'none', '');
  check('grace toggle: the toggle itself stays visible while disabled (it lives in the heading, not the fields)',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].style.display !== 'none', '');
  check('grace toggle: the switch title names the off state while disabled',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title === 'Grace period off — triggers fire immediately',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title);
  check('grace toggle: hiding keeps the dropdown values (7 / 7)',
    els['set-grace-offline'] && els['set-grace-offline'].value === '7'
    && els['set-grace-duration'] && els['set-grace-duration'].value === '7',
    'offline=' + (els['set-grace-offline'] && els['set-grace-offline'].value)
    + ' duration=' + (els['set-grace-duration'] && els['set-grace-duration'].value));
  els['btn-save-grace'].click();
  await waitForRender();
  const gOff = await (await fetch('/api/state')).json();
  check('grace toggle: saving off persists graceEnabled false (dropdowns kept at 7 / 7)',
    gOff.settings && gOff.settings.graceEnabled === false
    && gOff.settings.graceOfflineDays === 7 && gOff.settings.graceDurationDays === 7,
    JSON.stringify(gOff.settings && { graceEnabled: gOff.settings.graceEnabled, graceOfflineDays: gOff.settings.graceOfflineDays, graceDurationDays: gOff.settings.graceDurationDays }));
  check('grace toggle: the dashboard card hides while the grace is off, even with a seeded active grace',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace toggle: held pills read "armed" again while the grace is off',
    (function () {
      const pill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
      return !!pill && pill.textContent === 'armed';
    })(), '');
  els['grace-enabled'].checked = true;
  fireChange(els['grace-enabled']);
  check('grace toggle: re-checking shows the grace fields again',
    els['grace-fields'] && els['grace-fields'].style.display !== 'none',
    els['grace-fields'] && els['grace-fields'].style.display);
  check('grace toggle: the switch title names the on state again after re-enabling',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title === 'Grace period on — triggers pause after an offline gap',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title);
  els['btn-save-grace'].click();
  await waitForRender();
  const gOn = await (await fetch('/api/state')).json();
  check('grace toggle: saving on persists graceEnabled true',
    gOn.settings && gOn.settings.graceEnabled === true,
    JSON.stringify(gOn.settings && { graceEnabled: gOn.settings.graceEnabled }));
  check('grace toggle: the dashboard card shows again with the toggle back on (the seeded grace survived)',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Clear the seeded grace so the settings tests below start clean.
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace toggle: Resume now hides the card after re-enabling',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Settings grace card: dropdowns show 7 / 7; a saved change persists;
  // defaults restored.
  check('grace settings: the offline dropdown defaults to 7 days',
    els['set-grace-offline'] && els['set-grace-offline'].value === '7',
    els['set-grace-offline'] && els['set-grace-offline'].value);
  check('grace settings: the duration dropdown defaults to 7 days',
    els['set-grace-duration'] && els['set-grace-duration'].value === '7',
    els['set-grace-duration'] && els['set-grace-duration'].value);
  els['set-grace-offline'].value = '14';
  els['set-grace-duration'].value = 'indefinite';
  els['btn-save-grace'].click();
  await waitForRender();
  const gAfter = await (await fetch('/api/state')).json();
  check('grace settings: saving 14 days + indefinite persists in /api/state',
    gAfter.settings && gAfter.settings.graceOfflineDays === 14 && gAfter.settings.graceDurationDays === null,
    JSON.stringify(gAfter.settings && { graceOfflineDays: gAfter.settings.graceOfflineDays, graceDurationDays: gAfter.settings.graceDurationDays }));
  check('grace settings: after saving, the dropdowns re-render as 14 / indefinite',
    els['set-grace-offline'] && els['set-grace-offline'].value === '14'
    && els['set-grace-duration'] && els['set-grace-duration'].value === 'indefinite',
    'offline=' + (els['set-grace-offline'] && els['set-grace-offline'].value)
    + ' duration=' + (els['set-grace-duration'] && els['set-grace-duration'].value));
  check('grace settings: the Save confirmation shows',
    els['grace-settings-msg'] && els['grace-settings-msg'].textContent === 'Grace period saved.',
    els['grace-settings-msg'] && els['grace-settings-msg'].textContent);
  // The toggle is the off switch now: saving with it off keeps the
  // dropdown values, and the duration dropdown has no 0 to save.
  check('grace settings: the toggle is on while saving the defaults',
    els['grace-enabled'] && els['grace-enabled'].checked === true, '');
  els['set-grace-offline'].value = '7';
  els['set-grace-duration'].value = '7';
  els['btn-save-grace'].click();
  await waitForRender();
  const gRestored = await (await fetch('/api/state')).json();
  check('grace settings: restoring the defaults (7 / 7, toggle on) persists',
    gRestored.settings && gRestored.settings.graceEnabled === true
    && gRestored.settings.graceOfflineDays === 7 && gRestored.settings.graceDurationDays === 7,
    JSON.stringify(gRestored.settings && { graceEnabled: gRestored.settings.graceEnabled, graceOfflineDays: gRestored.settings.graceOfflineDays, graceDurationDays: gRestored.settings.graceDurationDays }));
  // Leave a finite grace active at the end, so the width check
  // can measure the grace card at 390px.
  setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender(appJs);
  check('grace card: a finite grace is left active for the width check',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Grace counts ignore a member's parked trigger: a check-in member of a
  // manual set is not held; a manual member of a check-in set is, through
  // the set. The set card's pill reads the set's trigger.
  const addF3M1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 210001), label: 'Dom F3 member ck', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('grace counts: the check-in member tx adds', addF3M1.status === 201, 'status=' + addF3M1.status);
  const addF3M1Json = addF3M1.status === 201 ? await addF3M1.json() : {};
  const f3m1Id = (addF3M1Json.tx || {}).id || null;
  // Standalone first: the check-in member counts on its own
  // (held 9 -> 10), so the set step below proves the drop.
  await rerender(appJs);
  check('grace counts: the standalone check-in member counts as held (10 held)',
    elText(els['grace-held']) === '10 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const addF3S1 = await groupTxs({ label: 'Dom F3 manual set', txIds: [f3m1Id], trigger: { type: 'manual', params: {} } });
  check('grace counts: the manual set creates with the check-in member', addF3S1.status === 201, 'status=' + addF3S1.status);
  const addF3S1Json = addF3S1.status === 201 ? await addF3S1.json() : {};
  const f3s1Id = (addF3S1Json.set || {}).id || null;
  await rerender(appJs);
  check('grace counts: attaching the member to a manual set drops the held count back to 9 (parked trigger ignored)',
    elText(els['grace-held']) === '9 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const f3s1Card = cardByTitle('Dom F3 manual set');
  const f3s1Pill = f3s1Card && cardStatus(f3s1Card);
  check('grace counts: the manual set card pill reads "armed", not "Grace"',
    !!f3s1Pill && f3s1Pill.textContent === 'armed',
    f3s1Pill ? f3s1Pill.textContent + ' / ' + f3s1Pill.className : 'no pill');
  check('grace counts: no "Grace" anywhere on the manual set card (member subcard reads the set, not its parked trigger)',
    !!f3s1Card && cardFaceText(f3s1Card).indexOf('Grace') === -1,
    f3s1Card ? cardFaceText(f3s1Card) : 'no card');
  check('grace counts: the member has no standalone card while attached',
    !cardByTitle('Dom F3 member ck'), '');
  // Reverse: a manual member in a check-in set IS held, counted
  // through the set (held 9 -> 10), and the set pill reads Grace.
  const addF3M2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 210002), label: 'Dom F3 member manual', trigger: { type: 'manual', params: {} } }) });
  check('grace counts: the manual member tx adds', addF3M2.status === 201, 'status=' + addF3M2.status);
  const addF3M2Json = addF3M2.status === 201 ? await addF3M2.json() : {};
  const f3m2Id = (addF3M2Json.tx || {}).id || null;
  const addF3S2 = await groupTxs({ label: 'Dom F3 checkin set', txIds: [f3m2Id], trigger: { type: 'checkin', params: { thresholdDays: 35 } } });
  check('grace counts: the check-in set creates with the manual member', addF3S2.status === 201, 'status=' + addF3S2.status);
  const addF3S2Json = addF3S2.status === 201 ? await addF3S2.json() : {};
  const f3s2Id = (addF3S2Json.set || {}).id || null;
  await rerender(appJs);
  check('grace counts: the manual member in a check-in set counts through the set (10 held)',
    elText(els['grace-held']) === '10 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const f3s2Card = cardByTitle('Dom F3 checkin set');
  const f3s2Pill = f3s2Card && cardStatus(f3s2Card);
  check('grace counts: the check-in set card pill reads "Grace"',
    !!f3s2Pill && f3s2Pill.textContent === 'Grace' && f3s2Pill.className === 'pill warn',
    f3s2Pill ? f3s2Pill.textContent + ' / ' + f3s2Pill.className : 'no pill');
  // Clean up: delete both sets, and their txs with them (back to 9
  // held). The grace stays.
  const delF3S1 = await fetch('/api/bitcoin/sets/' + f3s1Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('grace counts: the manual set deletes', delF3S1.status === 200, 'status=' + delF3S1.status);
  const delF3S2 = await fetch('/api/bitcoin/sets/' + f3s2Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('grace counts: the check-in set deletes', delF3S2.status === 200, 'status=' + delF3S2.status);
  const st3g = await (await fetch('/api/state')).json();
  check('grace counts: the member txs went with their sets',
    !(st3g.bitcoin.txs || []).some((t) => t.id === f3m1Id || t.id === f3m2Id), '');
  await rerender(appJs);
  check('grace counts: the held count is back to 9 after cleanup',
    elText(els['grace-held']) === '9 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));

  // --- 19. Getting Started card ---
  // Shown at the top of the Dashboard while no transaction is staged
  // (archived and pending do not count), with the exact copy and a button
  // that opens the Add popup. Static HTML first.
  check('getting started static: the card exists (title, body verbatim, button)',
    idx.indexOf('id="getting-started-card"') !== -1 && idx.indexOf('<h2>Getting Started</h2>') !== -1
    && idx.indexOf('Standby broadcasts presigned transactions based on the trigger criteria you define. Sign a transaction on your wallet, then add it here.') !== -1
    && idx.indexOf('id="btn-getting-started-add"') !== -1
    && idx.indexOf('+ Add a pre-signed transaction') !== -1, '');
  check('getting started static: the card sits at the top of the dashboard (before the grace card)',
    idx.indexOf('id="getting-started-card"') !== -1 && idx.indexOf('id="grace-card"') !== -1
    && idx.indexOf('id="getting-started-card"') < idx.indexOf('id="grace-card"'), '');
  check('getting started static: the button reads "+ Add a pre-signed transaction" and is orange (primary)',
    idx.indexOf('id="btn-getting-started-add" class="primary"') !== -1, '');
  check('getting started static: the card is a plain card (no grace-card class)',
    idx.indexOf('class="card empty-state"') !== -1, '');
  // Static CSS: the .empty-state rules (centered welcome layout,
  // full-width button) are in the served stylesheet.
  const css19 = await realFetch(BASE + '/style.css').then((r) => r.text());
  check('getting started static: the .empty-state rules are in the served stylesheet',
    css19.indexOf('.empty-state { text-align: center; padding: 28px 20px 24px; }') !== -1
    && css19.indexOf('.empty-state h2 { font-size: 20px;') !== -1
    && css19.indexOf('.empty-state p { color: var(--muted); font-size: 15px;') !== -1
    && css19.indexOf('.empty-state button { width: 100%; padding: 14px 20px; font-size: 17px; font-weight: 600; }') !== -1, '');
  // With the 4 seeded txs the card is hidden.
  check('getting started: hidden while transactions are staged',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Delete all txs via the API: the card shows.
  const st19 = await (await fetch('/api/state')).json();
  for (const t of (st19.bitcoin.txs || [])) {
    // DELETE needs the JSON content type for the CSRF gate.
    const d = await deleteTx(t.id);
    check('getting started: deleting "' + t.label + '" via the API', d.status === 200, 'status=' + d.status);
  }
  await rerender(appJs);
  check('getting started: shows when no transactions are staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // The button opens #add-modal without switching tabs or scrolling.
  els['btn-getting-started-add'].click();
  check('getting started button: clicking it opens the Add popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  check('getting started button: it does NOT switch tabs (dashboard stays active)',
    els.__tabbtn && els.__tabbtn.dashboard && els.__tabbtn.dashboard.classList.contains('active')
    && els.__tabbtn.bitcoin && !els.__tabbtn.bitcoin.classList.contains('active'),
    'dashboard active=' + (els.__tabbtn && els.__tabbtn.dashboard && els.__tabbtn.dashboard.classList.contains('active')));
  check('getting started button: the add form title is NOT scrolled into view (no scroll)',
    !els['btc-form-title'] || els['btc-form-title'].__scrolledIntoView !== true,
    els['btc-form-title'] ? '__scrolledIntoView=' + els['btc-form-title'].__scrolledIntoView : 'never touched');
  // Closing the popup (Cancel) hides it again.
  els['btn-set-cancel'].click();
  check('getting started button: Cancel closes the Add popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // Add one tx and the card hides (value 300001, a hex no other section
  // uses).
  const add19 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txHex: craftHex(1, 300001), label: 'GS Check-in' }) });
  check('getting started: adding a tx via the API', add19.status === 201, 'status=' + add19.status);
  await rerender(appJs);
  check('getting started: hides as soon as the first transaction is added',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // A pending fate is NOT staged: the card shows when the only
  // tx is pending (submitted-slipstream).
  const gsTx = (await (await fetch('/api/state')).json()).bitcoin.txs.find((t) => t.label === 'GS Check-in') || {};
  const gsNow = new Date().toISOString();
  setDomTxFate('GS Check-in', { status: 'submitted-slipstream', kind: 'release', trigger: 'checkin', txid: gsTx.txid || '', method: 'slipstream', lastAttemptAt: gsNow }, null);
  await rerender(appJs);
  check('getting started: shows when the only tx is pending (submitted-slipstream) — pending is not staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // An archived fate (stale) is NOT staged either: the card shows.
  setDomTxFate('GS Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: gsTx.txid || '', method: 'mempool.space', lastAttemptAt: gsNow, error: 'inputs spent: staged' }, null);
  await rerender(appJs);
  check('getting started: shows when the only tx is archived (stale) — archived is not staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Delete the tx: the card shows again.
  const del19 = await deleteTx(gsTx.id);
  check('getting started: deleting the tx via the API', del19.status === 200, 'status=' + del19.status);
  await rerender(appJs);
  check('getting started: shows again after the last tx is deleted',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Re-seed the txs the delete removed (the width check needs at least 7
  // readiness rows); the §8 UTXO txs stay out.
  const LONG_LABEL19 = 'A very long transaction label that must be truncated with an ellipsis on the readiness row, never wrapping the status pill';
  for (const [hexs, label, trig] of [
    [craftHex(1, 100001), 'Dom Check-in', null],
    [craftHex(1, 100003), 'Dom Price', { type: 'price', params: { op: '>=', value: 150000 } }],
    [craftHex(1, 100005), 'Dom UTXO', { type: 'utxo', params: { outpoint: 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16:1' } }],
    [craftHex(1, 100007), 'Dom Manual', { type: 'manual', params: {} }],
    [craftHex(1, 200201), 'Dom Check-in 10d', { type: 'checkin', params: { thresholdDays: 10 } }],
    [craftHex(2, 200101), 'Dom Pill healthy', { type: 'manual', params: {} }],
    [craftLocktimeHex(3, 950000, 200103), 'Dom Pill timelocked', { type: 'manual', params: {} }],
    [craftHex(4, 200105), LONG_LABEL19, { type: 'manual', params: {} }],
  ]) {
    const body = { txHex: hexs, label, notes: '' };
    if (trig !== null) body.trigger = trig;
    const rs = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    check('getting started restore: re-adding "' + label + '"', rs.status === 201, 'status=' + rs.status);
  }
  await rerender(appJs);
  const restored19 = (await (await fetch('/api/state')).json()).bitcoin.txs || [];
  check('getting started restore: all 8 txs are back (4 Dom + 10d + 2 pill + long-label)',
    restored19.length === 8, 'txs=' + restored19.length);
  check('getting started restore: hidden again with the txs staged',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // With txs staged and a grace active, the grace card shows and Getting
  // Started stays hidden.
  setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender(appJs);
  check('getting started + grace: the grace card shows while txs are staged',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('getting started + grace: the Getting Started card stays hidden while txs are staged (grace does not summon it)',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Leave the finite grace active for the width check (as §18 did).

  // --- 20. user controls ---
  // Price agreement, check cadence and fee verdict cards: bounded inputs
  // with units and Save. The agreement span tracks the saved setting; the
  // readiness fee pill flips with the multipliers (4.0 sat/vB over a 2.0
  // peak: Low at 2x/1x, Med at 3x/1.5x).
  check('user controls static: the Price agreement card exists (title, input, unit, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Price agreement</h2>') !== -1 && idx.indexOf('id="set-price-agreement"') !== -1
    && idx.indexOf('id="btn-save-price-agreement"') !== -1 && idx.indexOf('id="price-agreement-msg"') !== -1
    && appJs.indexOf('How closely the two price sources must agree') !== -1, '');
  check('user controls static: the Price agreement input is a number input with bounds 1-20 and a % unit',
    idx.indexOf('id="set-price-agreement" type="number" min="1" max="20"') !== -1
    && idx.indexOf('<span>%</span>') !== -1, '');
  check('user controls static: the Check cadence card exists (title, input, unit, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Check cadence</h2>') !== -1 && idx.indexOf('id="set-check-cadence"') !== -1
    && idx.indexOf('id="btn-save-check-cadence"') !== -1 && idx.indexOf('id="check-cadence-msg"') !== -1
    && appJs.indexOf('How often every trigger is checked') !== -1, '');
  // The cadence card says it applies to every trigger, including check-in.
  check('user controls static: the Check cadence card says on the card that it applies to every trigger, including check-in',
    idx.indexOf('Applies to every trigger, including check-in.') > idx.indexOf('<h2>Check cadence</h2>')
    && idx.indexOf('Applies to every trigger, including check-in.') < idx.indexOf('id="btn-save-check-cadence"'), '');
  check('user controls static: the Check cadence input is a number input with bounds 10-3600 and a seconds unit',
    idx.indexOf('id="set-check-cadence" type="number" min="10" max="3600"') !== -1
    && idx.indexOf('<span>seconds</span>') !== -1, '');
  check('user controls static: the Broadcast Fee Risk card exists (title, two inputs, units, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Broadcast Fee Risk</h2>') !== -1 && idx.indexOf('id="set-fee-low"') !== -1
    && idx.indexOf('id="set-fee-medium"') !== -1 && idx.indexOf('id="btn-save-fee-verdict"') !== -1
    && idx.indexOf('id="fee-verdict-msg"') !== -1
    && appJs.indexOf('Where the Low / Medium / High fee pill flips') !== -1, '');
  check('user controls static: the Broadcast Fee Risk inputs are number inputs with bounds 1-10 and 0.5-5 and a x peak tx fee unit',
    idx.indexOf('id="set-fee-low" type="number" min="1" max="10"') !== -1
    && idx.indexOf('id="set-fee-medium" type="number" min="0.5" max="5"') !== -1
    && idx.indexOf('<span>× peak tx fee</span>') !== -1, '');
  check('user controls static: the three cards sit after the Grace period card, in order (agreement, cadence, fee)',
    idx.indexOf('id="btn-save-grace"') !== -1 && idx.indexOf('id="btn-save-price-agreement"') !== -1
    && idx.indexOf('id="btn-save-check-cadence"') !== -1 && idx.indexOf('id="btn-save-fee-verdict"') !== -1
    && idx.indexOf('id="btn-save-grace"') < idx.indexOf('id="btn-save-price-agreement"')
    && idx.indexOf('id="btn-save-price-agreement"') < idx.indexOf('id="btn-save-check-cadence"')
    && idx.indexOf('id="btn-save-check-cadence"') < idx.indexOf('id="btn-save-fee-verdict"'), '');
  check('user controls static: each Save button is orange (primary)',
    idx.indexOf('id="btn-save-price-agreement" class="primary"') !== -1
    && idx.indexOf('id="btn-save-check-cadence" class="primary"') !== -1
    && idx.indexOf('id="btn-save-fee-verdict" class="primary"') !== -1, '');
  // Inputs show the saved values (5, 60, 2 / 1); the note shows 5%.
  check('user controls: the inputs reflect the saved defaults on load (5 / 60 / 2 / 1)',
    els['set-price-agreement'] && els['set-price-agreement'].value === '5'
    && els['set-check-cadence'] && els['set-check-cadence'].value === '60'
    && els['set-fee-low'] && els['set-fee-low'].value === '2'
    && els['set-fee-medium'] && els['set-fee-medium'].value === '1',
    'agreement=' + (els['set-price-agreement'] && els['set-price-agreement'].value)
    + ' cadence=' + (els['set-check-cadence'] && els['set-check-cadence'].value)
    + ' low=' + (els['set-fee-low'] && els['set-fee-low'].value)
    + ' medium=' + (els['set-fee-medium'] && els['set-fee-medium'].value));
  check('user controls: the price-sources note shows the agreement as 5% by default',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '5%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent);
  // Fee zone bar: always shown, moves as you type.
  check('fee zone bar static: the second input reads "High Risk at or below" and both units read "× peak tx fee"',
    idx.indexOf('<label for="set-fee-medium">High Risk at or below</label>') !== -1
    && idx.indexOf('<span>× peak tx fee</span>') !== -1, '');
  check('fee zone bar static: the zone bar exists with three segments and their ranges',
    idx.indexOf('id="zone-bar"') !== -1 && idx.indexOf('id="seg-high"') !== -1
    && idx.indexOf('id="seg-med"') !== -1 && idx.indexOf('id="seg-low"') !== -1
    && idx.indexOf('id="range-high"') !== -1 && idx.indexOf('id="range-med"') !== -1
    && idx.indexOf('id="range-low"') !== -1
    && idx.indexOf('>High Risk<') !== -1 && idx.indexOf('>Medium Risk<') !== -1
    && idx.indexOf('>Low Risk<') !== -1, '');
  check('fee zone bar static: the served CSS styles the zone bar and its three segments',
    (await realFetch(BASE + '/style.css').then((r) => r.text())).indexOf('.zone-bar .seg-high') !== -1, '');
  check('fee zone bar static: the bar is always visible (no open class and no hidden-by-default rule in the CSS)',
    (await realFetch(BASE + '/style.css').then((r) => r.text())).indexOf('.zone-bar.open') === -1, '');
  // The ranges are populated on load, with no focus needed — the
  // bar is visible by default and reflects the saved values.
  check('fee zone bar: the ranges read 1× and below / 1× – 2× / 2× and up at the defaults',
    els['range-high'] && els['range-high'].textContent === '1× and below'
    && els['range-med'] && els['range-med'].textContent === '1× – 2×'
    && els['range-low'] && els['range-low'].textContent === '2× and up',
    (els['range-high'] && els['range-high'].textContent) + ' / '
    + (els['range-med'] && els['range-med'].textContent) + ' / '
    + (els['range-low'] && els['range-low'].textContent));
  // Typing Low 5 moves the zones live (no focus needed).
  els['set-fee-low'].value = '5';
  els['set-fee-low'].fire('input');
  check('fee zone bar: typing Low 5 moves the ranges live (Medium 1× – 5×, Low 5× and up)',
    els['range-med'] && els['range-med'].textContent === '1× – 5×'
    && els['range-low'] && els['range-low'].textContent === '5× and up',
    (els['range-med'] && els['range-med'].textContent) + ' / '
    + (els['range-low'] && els['range-low'].textContent));
  check('fee zone bar: typing Low 5 widens the Medium segment and narrows High and Low',
    els['seg-high'] && els['seg-med'] && els['seg-low']
    && parseFloat(els['seg-high'].style.flexBasis) < parseFloat(els['seg-med'].style.flexBasis)
    && parseFloat(els['seg-low'].style.flexBasis) < parseFloat(els['seg-med'].style.flexBasis),
    'high=' + (els['seg-high'] && els['seg-high'].style.flexBasis)
    + ' med=' + (els['seg-med'] && els['seg-med'].style.flexBasis)
    + ' low=' + (els['seg-low'] && els['seg-low'].style.flexBasis));
  // Restore the defaults so the fee-pill checks that follow see 2/1.
  els['set-fee-low'].value = '2';
  els['set-fee-medium'].value = '1';
  els['set-fee-low'].fire('input');
  // A 4.0 sat/vB tx (340 sats over 85 bytes) against the launcher's seeded
  // 2.0 peak: Low at the defaults.
  const feeTx = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txHex: craftHex(1, 149660), label: 'Dom Fee 4', trigger: { type: 'manual', params: {} } }) });
  check('user controls fee pill: adding the 4.0 sat/vB tx (201)', feeTx.status === 201, 'status=' + feeTx.status);
  const stFee = await (await fetch('/api/state')).json();
  const feeTxState = (stFee.bitcoin.txs || []).find((t) => t.label === 'Dom Fee 4') || {};
  check('user controls fee pill: the tx fee rate is 4.0 sat/vB (peak 2.0)',
    feeTxState.feeRateSatVb === 4 && stFee.bitcoin.feePeak === 2,
    'feeRate=' + feeTxState.feeRateSatVb + ' peak=' + stFee.bitcoin.feePeak);
  await rerender(appJs);
  check('user controls fee pill: at the defaults (Low 2 / Medium 1) the readiness fee pill reads Low Fee Risk',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Low Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // Save 3 / 1.5 from the UI: persists, confirms, and the pill flips to
  // Medium.
  els['set-fee-low'].value = '3';
  els['set-fee-medium'].value = '1.5';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  const stFeeSaved = await (await fetch('/api/state')).json();
  check('user controls fee save: saving Low 3 / Medium 1.5 from the UI persists in /api/state',
    stFeeSaved.settings && stFeeSaved.settings.feeLowMultiplier === 3 && stFeeSaved.settings.feeMediumMultiplier === 1.5,
    JSON.stringify(stFeeSaved.settings && { low: stFeeSaved.settings.feeLowMultiplier, med: stFeeSaved.settings.feeMediumMultiplier }));
  check('user controls fee save: the msg line confirms the save',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent === 'Broadcast fee risk saved.',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent);
  await rerender(appJs);
  check('user controls fee pill: at Low 3 / Medium 1.5 the same 4.0 sat/vB fee reads Med Fee Risk',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Med Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // Restore the fee defaults from the UI: the pill flips back.
  els['set-fee-low'].value = '2';
  els['set-fee-medium'].value = '1';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  const stFeeRestored = await (await fetch('/api/state')).json();
  check('user controls fee save: restoring Low 2 / Medium 1 from the UI persists',
    stFeeRestored.settings && stFeeRestored.settings.feeLowMultiplier === 2 && stFeeRestored.settings.feeMediumMultiplier === 1,
    JSON.stringify(stFeeRestored.settings && { low: stFeeRestored.settings.feeLowMultiplier, med: stFeeRestored.settings.feeMediumMultiplier }));
  await rerender(appJs);
  check('user controls fee pill: back at the defaults the fee pill reads Low Fee Risk again',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Low Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // A fee pair with Low <= Medium is rejected from the UI: the
  // msg line shows the error and the settings do not change.
  els['set-fee-low'].value = '1';
  els['set-fee-medium'].value = '1';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  check('user controls fee save: Low 1 + Medium 1 shows an error in the msg line',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].style.color === '#f87171'
    && (els['fee-verdict-msg'].textContent || '').indexOf('greater than') !== -1,
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent + ' / color=' + els['fee-verdict-msg'].style.color);
  const stFeeBad = await (await fetch('/api/state')).json();
  check('user controls fee save: the rejected save changed nothing (still Low 2 / Medium 1)',
    stFeeBad.settings && stFeeBad.settings.feeLowMultiplier === 2 && stFeeBad.settings.feeMediumMultiplier === 1,
    JSON.stringify(stFeeBad.settings && { low: stFeeBad.settings.feeLowMultiplier, med: stFeeBad.settings.feeMediumMultiplier }));
  // Delete the fee-pill tx so the width check's row count is
  // unaffected (it expects the 8 restored txs).
  const delFee = await deleteTx(feeTxState.id);
  check('user controls fee pill: deleting the 4.0 sat/vB tx', delFee.status === 200, 'status=' + delFee.status);
  await rerender(appJs);
  // Save the price agreement from the UI: the setting persists,
  // the msg line confirms, and the price-sources note tracks it.
  els['set-price-agreement'].value = '2';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  const stAgree = await (await fetch('/api/state')).json();
  check('user controls agreement save: saving 2% from the UI persists in /api/state',
    stAgree.settings && stAgree.settings.priceAgreementPct === 2,
    JSON.stringify(stAgree.settings && stAgree.settings.priceAgreementPct));
  check('user controls agreement save: the msg line confirms the save',
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent === 'Price agreement saved.',
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent);
  check('user controls agreement save: the price-sources note now shows 2%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '2%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent);
  // An out-of-range agreement is rejected from the UI: the msg
  // line shows the error and the setting does not change.
  els['set-price-agreement'].value = '0';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  check('user controls agreement save: 0% shows an error in the msg line',
    els['price-agreement-msg'] && els['price-agreement-msg'].style.color === '#f87171'
    && (els['price-agreement-msg'].textContent || '').indexOf('priceAgreementPct') !== -1,
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent + ' / color=' + els['price-agreement-msg'].style.color);
  const stAgreeBad = await (await fetch('/api/state')).json();
  check('user controls agreement save: the rejected save changed nothing (still 2%)',
    stAgreeBad.settings && stAgreeBad.settings.priceAgreementPct === 2,
    JSON.stringify(stAgreeBad.settings && stAgreeBad.settings.priceAgreementPct));
  // Restore the agreement default from the UI.
  els['set-price-agreement'].value = '5';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  const stAgreeRestored = await (await fetch('/api/state')).json();
  check('user controls agreement save: restoring 5% from the UI persists (and the note shows 5% again)',
    stAgreeRestored.settings && stAgreeRestored.settings.priceAgreementPct === 5
    && els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '5%',
    JSON.stringify(stAgreeRestored.settings && stAgreeRestored.settings.priceAgreementPct) + ' note=' + (els['price-sources-agreement'] && els['price-sources-agreement'].textContent));
  // Save the check cadence from the UI, then restore it.
  els['set-check-cadence'].value = '10';
  els['btn-save-check-cadence'].click();
  await waitForRender();
  const stCad = await (await fetch('/api/state')).json();
  check('user controls cadence save: saving 10 seconds from the UI persists in /api/state',
    stCad.settings && stCad.settings.checkCadenceSeconds === 10,
    JSON.stringify(stCad.settings && stCad.settings.checkCadenceSeconds));
  check('user controls cadence save: the msg line confirms the save',
    els['check-cadence-msg'] && els['check-cadence-msg'].textContent === 'Check cadence saved.',
    els['check-cadence-msg'] && els['check-cadence-msg'].textContent);
  els['set-check-cadence'].value = '60';
  els['btn-save-check-cadence'].click();
  await waitForRender();
  const stCadRestored = await (await fetch('/api/state')).json();
  check('user controls cadence save: restoring 60 seconds from the UI persists',
    stCadRestored.settings && stCadRestored.settings.checkCadenceSeconds === 60,
    JSON.stringify(stCadRestored.settings && stCadRestored.settings.checkCadenceSeconds));

  // --- 21. vacation / disarm redesign ---
  // No Pause card; the vacation card is check-in-only with an indefinite
  // option; Global Arm/Disarm acts on every tx. Absence is checked on the
  // served HTML (the shim invents any id).
  check('redesign static: the old Pause / resume card is gone (no heading, buttons, state pill, or msg line)',
    idx.indexOf('Pause / resume') === -1 && idx.indexOf('id="btn-pause"') === -1
    && idx.indexOf('id="btn-resume"') === -1 && idx.indexOf('id="pause-state"') === -1
    && idx.indexOf('id="pause-msg"') === -1, '');
  check('redesign static: no "Releases are paused" text anywhere in the served page or script',
    idx.indexOf('Releases are paused') === -1 && appJs.indexOf('Releases are paused') === -1, '');
  check('redesign static: no /api/pause or /api/resume call in the served script',
    appJs.indexOf('/api/pause') === -1 && appJs.indexOf('/api/resume') === -1, '');
  const vacIdx = idx.indexOf('<h2>Vacation mode</h2>');
  const vacBlock = vacIdx === -1 ? '' : idx.slice(vacIdx, vacIdx + 900);
  // The "Applies to" label is built at runtime, so this checks the pop-out
  // body text (§22 checks the label). ASCII substrings only (the source
  // has \u2019 escapes).
  check('redesign static: the vacation "?" pop-out says the countdown freezes and the five fast triggers keep firing (check-in-only)',
    appJs.indexOf('Freezes the check-in countdown') !== -1
    && appJs.indexOf('price, UTXO, block-height, set-date, and fee-market triggers keep firing') !== -1,
    '');
  check('redesign static: the vacation card has the indefinite option ("Until I say I\'m back")',
    idx.indexOf('id="set-vacation-indefinite"') !== -1 && idx.indexOf("Until I say I'm back") !== -1, '');
  const armIdx = idx.indexOf('<h2>All transactions</h2>');
  const armBlock = armIdx === -1 ? '' : idx.slice(armIdx, armIdx + 900);
  check('redesign static: the Global Arm/Disarm card exists with Arm all / Disarm all buttons',
    armIdx !== -1 && idx.indexOf('id="btn-arm-all"') !== -1 && idx.indexOf('id="btn-disarm-all"') !== -1,
    armBlock.slice(0, 300));
  check('redesign static: the Global Arm/Disarm "?" pop-out says it applies to General and manual broadcasts still work',
    appJs.indexOf('General — not tied to a specific trigger') !== -1 && appJs.indexOf('A manual broadcast still works while disarmed') !== -1,
    '');
  check('redesign static: the frozen-bar CSS is in the served stylesheet',
    (await realFetch(BASE + '/style.css').then((r) => r.text())).indexOf('.ck-tx.frozen') !== -1, '');
  // Indefinite vacation from the UI: null vacationUntil, pill Vacation
  // mode, frozen countdown.
  els['set-vacation'].checked = true;
  els['set-vacation-indefinite'].checked = true;
  fireChange(els['set-vacation-indefinite']);
  check('redesign vacation UI: checking indefinite disables the date input',
    els['set-vacation-until'] && els['set-vacation-until'].disabled === true, '');
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacInd = await (await fetch('/api/state')).json();
  check('redesign vacation UI: saving indefinite vacation persists (mode on, until null)',
    stVacInd.settings && stVacInd.settings.vacationMode === true && stVacInd.settings.vacationUntil === null,
    JSON.stringify(stVacInd.settings && { mode: stVacInd.settings.vacationMode, until: stVacInd.settings.vacationUntil }));
  await rerender(appJs);
  check('redesign vacation UI: the status pill reads "Vacation mode" while on vacation',
    els['status-pill'] && els['status-pill'].textContent === 'Vacation mode',
    els['status-pill'] && els['status-pill'].textContent);
  check('redesign vacation UI: the status line says the countdown is frozen',
    els['status-line'] && els['status-line'].textContent.indexOf('frozen') !== -1,
    els['status-line'] && els['status-line'].textContent);
  check('redesign vacation UI: after re-render the indefinite checkbox stays checked and the date stays disabled',
    els['set-vacation-indefinite'] && els['set-vacation-indefinite'].checked === true
    && els['set-vacation-until'] && els['set-vacation-until'].disabled === true, '');
  check('redesign vacation UI: no "Paused" state anywhere while on vacation',
    els['status-pill'] && els['status-pill'].textContent !== 'Paused', '');
  // Vacation from the UI, dated: uncheck indefinite, pick a
  // date, save — the date persists.
  els['set-vacation-indefinite'].checked = false;
  fireChange(els['set-vacation-indefinite']);
  check('redesign vacation UI: unchecking indefinite re-enables the date input',
    els['set-vacation-until'] && els['set-vacation-until'].disabled === false, '');
  els['set-vacation-until'].value = '2026-12-31';
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacDated = await (await fetch('/api/state')).json();
  check('redesign vacation UI: saving a dated vacation persists the date',
    stVacDated.settings && stVacDated.settings.vacationMode === true && stVacDated.settings.vacationUntil === '2026-12-31',
    JSON.stringify(stVacDated.settings && { mode: stVacDated.settings.vacationMode, until: stVacDated.settings.vacationUntil }));
  await rerender(appJs);
  check('redesign vacation UI: the dated status line names the date and the freeze',
    els['status-line'] && els['status-line'].textContent.indexOf('2026-12-31') !== -1
    && els['status-line'].textContent.indexOf('frozen') !== -1,
    els['status-line'] && els['status-line'].textContent);
  // Vacation off from the UI.
  els['set-vacation'].checked = false;
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacOff = await (await fetch('/api/state')).json();
  check('redesign vacation UI: turning vacation off from the UI persists',
    stVacOff.settings && stVacOff.settings.vacationMode === false, JSON.stringify(stVacOff.settings && stVacOff.settings.vacationMode));
  await rerender(appJs);
  check('redesign vacation UI: the pill is back to "On track" after vacation off',
    els['status-pill'] && els['status-pill'].textContent === 'On track',
    els['status-pill'] && els['status-pill'].textContent);
  // Disarm all and Arm all act on every tx; the message confirms each.
  els['btn-disarm-all'].click();
  await waitForRender();
  const stDisAll = await (await fetch('/api/state')).json();
  check('redesign arm-all UI: Disarm all disarms every staged tx',
    stDisAll.bitcoin && (stDisAll.bitcoin.txs || []).length > 0
    && (stDisAll.bitcoin.txs || []).every((t) => t.enabled === false),
    (stDisAll.bitcoin.txs || []).map((t) => t.label + '=' + t.enabled).join(', '));
  check('redesign arm-all UI: the msg line confirms the disarm',
    els['arm-all-msg'] && els['arm-all-msg'].textContent === 'Active sets disarmed.',
    els['arm-all-msg'] && els['arm-all-msg'].textContent);
  await rerender(appJs);
  check('redesign arm-all UI: while globally disarmed the check-in bars are frozen, not gone',
    (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => b.cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBars()));
  els['btn-arm-all'].click();
  await waitForRender();
  const stArmAll = await (await fetch('/api/state')).json();
  check('redesign arm-all UI: Arm all re-arms every staged tx',
    stArmAll.bitcoin && (stArmAll.bitcoin.txs || []).length > 0
    && (stArmAll.bitcoin.txs || []).every((t) => t.enabled === true),
    (stArmAll.bitcoin.txs || []).map((t) => t.label + '=' + t.enabled).join(', '));
  check('redesign arm-all UI: the msg line confirms the arm',
    els['arm-all-msg'] && els['arm-all-msg'].textContent === 'Active sets armed.',
    els['arm-all-msg'] && els['arm-all-msg'].textContent);
  await rerender(appJs);
  check('redesign arm-all UI: after Arm all the check-in bars are live again (no frozen class)',
    (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => !b.cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBars()));

  // --- 22. Settings help ---
  // Every card's "?" opens a pop-out with title, description and "Applies
  // to"; it closes via Close and X.
  const HELP_KEYS = [
    { key: 'vacation', title: 'Vacation mode', bodyPhrase: 'Freezes the check-in countdown', appliesPhrase: 'Check-in triggers only' },
    { key: 'arm', title: 'All transactions', bodyPhrase: 'Arms or disarms sets in the Active category', appliesPhrase: 'General' },
    { key: 'nodes', title: 'Bitcoin nodes', bodyPhrase: 'The Bitcoin nodes Standby talks to', appliesPhrase: 'General' },
    { key: 'price-sources', title: 'Bitcoin price source', bodyPhrase: 'The two price sources Standby reads', appliesPhrase: 'BTC price triggers only' },
    { key: 'grace', title: 'Grace period', bodyPhrase: 'A pause for ALL triggers', appliesPhrase: 'Check-in, BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'agreement', title: 'Price agreement', bodyPhrase: 'How closely the two price sources must agree', appliesPhrase: 'BTC price triggers only' },
    { key: 'cadence', title: 'Check cadence', bodyPhrase: 'How often every trigger is checked', bodyPhrase2: 'refreshes once every 5 minutes regardless of this setting', bodyPhrase3: 'Public nodes rate-limit heavy use', appliesPhrase: 'BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'fee', title: 'Broadcast Fee Risk', bodyPhrase: 'Where the Low / Medium / High fee pill flips', appliesPhrase: 'General' },
    { key: 'keys', title: 'Check-in API keys', bodyPhrase: 'The keys that can check in through the API', appliesPhrase: 'Check-in triggers only' },
    { key: 'backup', title: 'Data backup', bodyPhrase: 'Back up or restore everything Standby knows', appliesPhrase: 'General' },
  ];
  // The App version card has no "?".
  for (const h of HELP_KEYS) {
    check('help static: the ' + h.title + ' card has a "?" button in the served HTML',
      idx.indexOf('id="help-' + h.key + '"') !== -1, h.key);
    check('help static: the ' + h.title + ' button sits after its heading in the card header row',
      idx.indexOf('id="help-' + h.key + '"') > idx.indexOf('<h2>' + h.title + '</h2>'), h.key);
  }
  check('help static: all ten "?" buttons carry the accessible label',
    (idx.match(/aria-label="About this setting"/g) || []).length === 10,
    'count=' + ((idx.match(/aria-label="About this setting"/g) || []).length));
  check('help static: the served CSS styles the "?" button',
    (await realFetch(BASE + '/style.css').then((r) => r.text())).indexOf('.help-btn') !== -1, '');
  for (const h of HELP_KEYS) {
    els['help-' + h.key].click();
    check('help ' + h.key + ': clicking "?" opens the pop-out',
      els['confirm-modal'] && els['confirm-modal'].classList.contains('open'), h.key);
    check('help ' + h.key + ': the pop-out title is "' + h.title + '"',
      els['confirm-title'] && els['confirm-title'].textContent === h.title,
      els['confirm-title'] && els['confirm-title'].textContent);
    check('help ' + h.key + ': the pop-out body says what the setting does',
      els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase) !== -1,
      els['confirm-body'] && els['confirm-body'].textContent.slice(0, 80));
    if (h.bodyPhrase2) {
      check('help ' + h.key + ': the pop-out body also says the fee cache refreshes on its own 5-minute interval',
        els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase2) !== -1,
        els['confirm-body'] && els['confirm-body'].textContent.slice(0, 160));
    }
    if (h.bodyPhrase3) {
      check('help ' + h.key + ': the pop-out body also warns that public nodes rate-limit heavy use',
        els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase3) !== -1,
        els['confirm-body'] && els['confirm-body'].textContent.slice(0, 320));
    }
    check('help ' + h.key + ': the pop-out names the trigger types under "Applies to:"',
      els['modal-details'] && els['modal-details'].innerHTML.indexOf('Applies to:') !== -1
      && els['modal-details'].innerHTML.indexOf(h.appliesPhrase) !== -1,
      els['modal-details'] && els['modal-details'].innerHTML);
    els['confirm-cancel'].click();
    check('help ' + h.key + ': the Close button closes the pop-out',
      !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open')), h.key);
  }
  // The X closes it too.
  els['help-vacation'].click();
  check('help X: the pop-out opens for the X check',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open'), '');
  els['modal-x'].click();
  check('help X: the X closes the pop-out',
    !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open')), '');
  // The cadence help no longer says the fee cache follows the cadence (it
  // is fixed at 5 minutes).
  check('help cadence: the served app.js no longer says the price and fee caches match the interval',
    appJs.indexOf('The price and fee caches match this interval') === -1, '');

  // --- 23. Settings card text and the "?" pop-outs ---
  // Each card keeps at most one short hint; the "?" pop-out names the
  // trigger types a setting applies to (SETTINGS_HELP).
  const CARD_KEYS = ['vacation', 'arm', 'amounts', 'nodes', 'price-sources', 'grace', 'agreement', 'cadence', 'fee', 'keys', 'backup', 'version'];
  for (const k of CARD_KEYS) {
    check('settings static: the ' + k + ' card has its id',
      idx.indexOf('id="card-' + k + '"') !== -1, k);
  }
  check('settings static: the old "Show:" filter is gone (the list\u2019s search replaced it)',
    idx.indexOf('id="filter-select"') === -1 && idx.indexOf('id="settings-filter"') === -1, '');
  // Long descriptions are gone from the page; each card keeps at most one
  // hint.
  const TRIMMED_GONE = [
    'Vacation applies to check-in rules only',
    'Disarming a check-in transaction freezes its countdown',
    'Where the app checks your transactions and broadcasts them',
    'Leave the secondary blank',
    'it never fires on a disagreement',
    'When Standby comes back after being offline',
    'Tighter is safer',
    'Faster catches an unconfirmed spend',
    'Where the fee pill flips',
    'The Low threshold must stay above the Medium one',
    'A key lets a service or app check in for you',
    'To add it as a custom integration',
    'Download a backup of everything needed',
  ];
  for (const phrase of TRIMMED_GONE) {
    check('trim static: the long paragraph is gone from the page — "' + phrase.slice(0, 40) + '"',
      idx.indexOf(phrase) === -1, phrase);
  }
  check('trim static: the kept short hints are still in the page',
    idx.indexOf('A mempool API endpoint, or Bitcoin Core over RPC.') !== -1
    && idx.indexOf('Download an encrypted backup (recommended) or an unencrypted one.') !== -1
    && idx.indexOf('POST /checkin to check in, GET /health to test') !== -1
    && idx.indexOf('A reading is only trusted when the two agree within <span id="price-sources-agreement">5%</span>.') !== -1, '');
  // The trimmed text lives in the "?" pop-outs (ASCII substrings: the
  // source has \u2019 escapes).
  check('trim static: the moved facts still live in the "?" pop-outs',
    appJs.indexOf('price, UTXO, block-height, set-date, and fee-market triggers keep firing') !== -1
    && appJs.indexOf('which reveal the destination addresses and amounts') !== -1
    && appJs.indexOf('A key can only check in') !== -1
    && appJs.indexOf('The Low multiplier must stay above the Medium one') !== -1
    && appJs.indexOf('or your own mempool on the LAN') !== -1
    && appJs.indexOf('Toggle the secondary off to use the primary alone') !== -1
    && appJs.indexOf('price decides') !== -1
    && appJs.indexOf('Standby evaluates all triggers together every X seconds') !== -1, '');
  function helpLabel(key) {
    els['help-' + key].click();
    const details = els['modal-details'] && els['modal-details'].innerHTML;
    const m = (details || '').match(/Applies to:<\/strong> ([^<]*)/);
    els['confirm-cancel'].click();
    return m ? m[1] : '';
  }
  const TRUTH = [
    { key: 'vacation', label: 'Check-in triggers only' },
    { key: 'grace', label: 'Check-in, BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'cadence', label: 'BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'fee', label: 'General — not tied to a specific trigger' },
    { key: 'keys', label: 'Check-in triggers only' },
    { key: 'nodes', label: 'General — not tied to a specific trigger' },
  ];
  for (const t of TRUTH) {
    const label = helpLabel(t.key);
    check('help: the ' + t.key + ' "?" pop-out says it applies to "' + t.label + '"',
      label === t.label, label);
  }
  // App version card: last in General settings, from /api/health.
  check('app version static: the card exists after the backup card, with the version line',
    idx.indexOf('id="card-version"') !== -1 && idx.indexOf('id="card-version"') > idx.indexOf('id="card-backup"')
    && idx.indexOf('<h2>App version</h2>') !== -1
    && idx.indexOf('Installed version:') !== -1 && idx.indexOf('id="app-version"') !== -1, '');
  check('app version static: the card has no "?" button and no details (just the version line)',
    idx.indexOf('id="help-version"') === -1, '');
  const APP_VERSION = require('../standby/package.json').version;
  check('app version: the installed version reads ' + APP_VERSION + ' (from /api/health)',
    els['app-version'] && els['app-version'].textContent === APP_VERSION,
    els['app-version'] && els['app-version'].textContent);

  // --- 24. per-tx History ---
  // Nested in Details, collapsed, oldest first: 'added' naming the rule
  // (server wording, straight apostrophe), then §21's 'disarmed' and
  // 'armed'.
  // A detail's History: its toggle and its list (newest first).
  function cardHistory(card) {
    const sec = card && kidsWith(card, 'txv-sec').find((x) => elText(kidWith(x, 'txv-more')).indexOf('History') !== -1);
    return sec ? { sec, tog: kidWith(sec, 'txv-more'), list: sec.children.find((c) => c.className === 'timeline') || null } : null;
  }
  // Its rows, oldest first.
  function histRows(card) {
    const h = cardHistory(card);
    return h && h.list ? h.list.children.slice().reverse() : null;
  }
  const histCard = cardByTitle('Dom Check-in');
  const hist0 = cardHistory(histCard);
  check('history 0.8.2: the detail has a History toggle', !!hist0 && !!hist0.list, hist0 ? 'has history' : 'no history');
  check('history 0.8.2: History is closed by default',
    !!hist0 && !!hist0.list && hist0.list.style.display === 'none', hist0 && hist0.list ? 'display=' + hist0.list.style.display : 'no history');
  check('history: History is the last section of the detail',
    !!hist0 && histCard.children[histCard.children.length - 1] === hist0.sec, '');
  check('history: the detail lists it newest first',
    !!hist0 && !!hist0.list && elText(hist0.list.children[0].children[1]).indexOf('Armed') === 0, hist0 && hist0.list && hist0.list.children[0] ? elText(hist0.list.children[0].children[1]) : 'no rows');
  const hRows = histCard ? histRows(histCard) : null;
  const hTypes = hRows ? hRows.map((r) => elText(r.children[1])) : [];
  check('history 0.8.2: the oldest row is the added event',
    !!hRows && hRows.length >= 1 && elText(hRows[0].children[1]) === 'Transaction added',
    hRows ? hRows.length + ' rows, first=' + (hRows[0] ? elText(hRows[0].children[1]) : '') : 'no rows');
  check('history 0.8.2: the arm-all disarm + re-arm from §21 logged too',
    JSON.stringify(hTypes) === JSON.stringify(['Transaction added', 'Disarmed', 'Armed']), JSON.stringify(hTypes));
  check('history 0.8.2: the added row shows the rule as its detail',
    !!hRows && hRows.length >= 1 && hRows[0].children.length === 3
    && elText(hRows[0].children[2]) === "Fires when you don't check in for 35 days",
    hRows && hRows[0].children[2] ? elText(hRows[0].children[2]) : 'no detail');
  check('history 0.8.2: the added row has a plain grey dot',
    !!hRows && hRows.length >= 1 && hRows[0].children[0].className === 'dot',
    hRows ? hRows[0].children[0].className : 'no dot');
  check('history 0.8.2: the added row carries a short time ("Nov 18, 8:52 AM")',
    !!hRows && hRows.length >= 1 && hRows[0].children[1].children.length === 1
    && /[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M/.test(hRows[0].children[1].children[0].textContent),
    hRows ? elText(hRows[0].children[1]) : 'no row');
  // Every seeded card carries History — the manual one too.
  const histManual = cardByTitle('Dom Manual');
  const hRowsM = histManual ? histRows(histManual) : null;
  const hTypesM = hRowsM ? hRowsM.map((r) => elText(r.children[1])) : [];
  check('history 0.8.2: the manual card has History with the manual line first',
    !!hRowsM && hRowsM.length >= 1 && hRowsM[0].children.length === 3
    && elText(hRowsM[0].children[2]) === 'Never fires — manual only'
    && JSON.stringify(hTypesM) === JSON.stringify(['Transaction added', 'Disarmed', 'Armed']),
    hRowsM ? JSON.stringify(hTypesM) + ' / ' + elText(hRowsM[0].children[2]) : 'no manual history');
  // The toggle opens it, and closes it again.
  if (hist0 && hist0.tog) hist0.tog.click();
  check('history 0.8.2: the History toggle opens it',
    !!hist0 && !!hist0.list && hist0.list.style.display === '', hist0 && hist0.list ? 'display=' + hist0.list.style.display : 'no history');
  if (hist0 && hist0.tog) hist0.tog.click();

  // --- 25. rule sets ---
  // An OR set (price >= 150000 or height 1,000,000) and an AND set (check-
  // in 35d and price >= 90000); neither is already satisfied.
  const addOr = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200301), label: 'Dom Rules OR', trigger: { op: 'OR', rules: [{ type: 'price', params: { op: '>=', value: 150000 } }, { type: 'blockheight', params: { targetHeight: 1000000 } }] } }) });
  check('rule sets 0.8.2: the 2-rule OR tx adds via the API', addOr.status === 201, 'status=' + addOr.status);
  const addAnd = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200302), label: 'Dom Rules AND', trigger: { op: 'AND', rules: [{ type: 'checkin', params: { thresholdDays: 35 } }, { type: 'price', params: { op: '>=', value: 90000 } }] } }) });
  check('rule sets 0.8.2: the 2-rule AND tx adds via the API', addAnd.status === 201, 'status=' + addAnd.status);
  // Two more txs for pill states: a UTXO rule on an outpoint the stubs 404
  // (Unknown) and a check-in tx that reads Held under vacation.
  const addUnk = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200303), label: 'Dom Rules Unknown', trigger: { type: 'utxo', params: { outpoint: '0000000000000000000000000000000000000000000000000000000000000000:0', condition: 'spent', confirmations: 1 } } }) });
  check('rule sets 0.8.2 v2: the UTXO-unknown tx adds via the API', addUnk.status === 201, 'status=' + addUnk.status);
  const addHeld = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200304), label: 'Dom Rules Held', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('rule sets 0.8.2 v2: the check-in Held tx adds via the API', addHeld.status === 201, 'status=' + addHeld.status);
  // Resume the grace first (it holds block-height, so the slices would not
  // land), then one release check. The price cache is already warm, so it
  // is not cleared. The grace is re-seeded at the end for the width check.
  const resGrace25 = await fetch('/api/grace/resume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('rule sets 0.8.2: the grace is resumed so the rules evaluate', resGrace25.status === 200, 'status=' + resGrace25.status);
  const rel25 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('rule sets 0.8.2: a release check runs so the rule state lines are fresh', rel25.status === 200, 'status=' + rel25.status);
  await rerender(appJs);
  const orCard = cardByTitle('Dom Rules OR');
  const orBoxes = orCard ? triggerBoxes(orCard) : [];
  check('rule sets 0.8.2: the OR card has two subcards', orBoxes.length === 2, 'boxes=' + orBoxes.length);
  check('rule sets: the OR card joins its rules with OR',
    !!orCard && comboLine(orCard) === 'OR', orCard ? comboLine(orCard) : 'no card');
  check('rule sets: the OR card\'s lines read Price / Block',
    orBoxes.length === 2 && boxParts(orBoxes[0]).k === 'Price' && boxParts(orBoxes[1]).k === 'Block',
    orBoxes.map((b) => boxParts(b) && boxParts(b).k).join(' / '));
  check('rule sets 0.8.2: the OR subcard conditions are the two rules',
    orBoxes.length === 2 && boxParts(orBoxes[0]).cond === 'Fires when BTC price \u2265 $150,000' && boxParts(orBoxes[1]).cond === 'Fires when the chain reaches block 1,000,000',
    orBoxes.map((b) => boxParts(b) && boxParts(b).cond).join(' / '));
  check('rule sets 0.8.2: the OR subcard state lines read the live values (price $98,200, tip 900,000)',
    orBoxes.length === 2 && boxParts(orBoxes[0]).now === 'BTC price currently $98,200' && boxParts(orBoxes[1]).now === 'Chain at block 900,000 of 1,000,000',
    orBoxes.map((b) => boxParts(b) && boxParts(b).now).join(' / '));
  const andCard = cardByTitle('Dom Rules AND');
  const andBoxes = andCard ? triggerBoxes(andCard) : [];
  check('rule sets 0.8.2: the AND card has two subcards', andBoxes.length === 2, 'boxes=' + andBoxes.length);
  check('rule sets: the AND card joins its rules with AND',
    !!andCard && comboLine(andCard) === 'AND', andCard ? comboLine(andCard) : 'no card');
  check('rule sets: the AND card\'s lines read Check-in / Price',
    andBoxes.length === 2 && boxParts(andBoxes[0]).k === 'Check-in' && boxParts(andBoxes[1]).k === 'Price',
    andBoxes.map((b) => boxParts(b) && boxParts(b).k).join(' / '));
  check('rule sets 0.8.2: the AND check-in condition keeps the app wording (don\u2019t)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).cond === 'Fires when you don\u2019t check in for 35 days',
    andBoxes.length ? boxParts(andBoxes[0]).cond : 'no box');
  check('rule sets 0.8.2: the AND subcard state lines read the live values (check-in 0 of 35, price $98,200)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).now === '0 of 35 days since last check-in' && boxParts(andBoxes[1]).now === 'BTC price currently $98,200',
    andBoxes.map((b) => boxParts(b) && boxParts(b).now).join(' / '));
  // Per-rule pills: AND shows Not met (check-in) and Met (price); OR shows
  // two Not met. Only Met is green.
  const pillStr = (boxes) => boxes.map((b) => boxParts(b) && (boxParts(b).pill + '/' + boxParts(b).pillCls)).join(' / ');
  check('rule sets 0.8.2 v2: the AND pills read "Not met" (muted) / "Met" (green)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).pill === 'Not met' && boxParts(andBoxes[0]).pillCls === 'pill muted'
    && boxParts(andBoxes[1]).pill === 'Met' && boxParts(andBoxes[1]).pillCls === 'pill ok',
    pillStr(andBoxes));
  check('rule sets 0.8.2 v2: the OR pills both read "Not met" (muted)',
    orBoxes.length === 2 && boxParts(orBoxes[0]).pill === 'Not met' && boxParts(orBoxes[0]).pillCls === 'pill muted'
    && boxParts(orBoxes[1]).pill === 'Not met' && boxParts(orBoxes[1]).pillCls === 'pill muted',
    pillStr(orBoxes));
  const rbOr = readinessBlock('Dom Rules OR');
  check('rule sets 0.8.2: the OR readiness line joins the conditions with OR',
    !!rbOr && rbOr.state === 'Fires when BTC price \u2265 $150,000 OR the chain reaches block 1,000,000', rbOr ? rbOr.state : 'no block');
  const rbAnd = readinessBlock('Dom Rules AND');
  check('rule sets 0.8.2: the AND readiness line joins the conditions with AND',
    !!rbAnd && rbAnd.state === 'Fires when you don\u2019t check in for 35 days AND BTC price \u2265 $90,000', rbAnd ? rbAnd.state : 'no block');
  // A one-rule card is unchanged: one subcard, no combination line.
  const oneCard = cardByTitle('Dom Price');
  check('rule sets 0.8.2: a one-rule card still has exactly one subcard and no combination line',
    !!oneCard && triggerBoxes(oneCard).length === 1 && comboLine(oneCard) === null,
    oneCard ? 'boxes=' + triggerBoxes(oneCard).length + ' combo=' + comboLine(oneCard) : 'no card');
  check('rule sets: the one-rule line reads Price, with no AND / OR',
    !!oneCard && boxParts(triggerBoxes(oneCard)[0]).k === 'Price' && boxParts(triggerBoxes(oneCard)[0]).op === null,
    oneCard ? boxParts(triggerBoxes(oneCard)[0]).k : 'no card');
  // (0.8.2 v2) A one-rule card gets the same pill; a manual rule
  // gets none; the UTXO-unknown tx reads "Unknown" (amber).
  check('rule sets 0.8.2 v2: the one-rule Dom Price subcard has a "Not met" pill',
    !!oneCard && boxParts(triggerBoxes(oneCard)[0]).pill === 'Not met' && boxParts(triggerBoxes(oneCard)[0]).pillCls === 'pill muted',
    oneCard ? pillStr(triggerBoxes(oneCard)) : 'no card');
  const manCard = cardByTitle('Dom Manual');
  check('rule sets 0.8.2 v2: the one-rule Dom Manual subcard has NO pill',
    !!manCard && triggerBoxes(manCard).length === 1 && boxParts(triggerBoxes(manCard)[0]).pill === null,
    manCard ? ('pill=' + boxParts(triggerBoxes(manCard)[0]).pill) : 'no card');
  const unkCard = cardByTitle('Dom Rules Unknown');
  check('rule sets 0.8.2 v2: the UTXO-unknown subcard has an "Unknown" amber pill',
    !!unkCard && triggerBoxes(unkCard).length === 1 && boxParts(triggerBoxes(unkCard)[0]).pill === 'Unknown' && boxParts(triggerBoxes(unkCard)[0]).pillCls === 'pill warn',
    unkCard ? pillStr(triggerBoxes(unkCard)) : 'no card');
  // The AND set's check-in rule gets its own bar; the OR set
  // has no check-in rule and gets none.
  check('rule sets 0.8.2: the AND tx has a check-in bar (its check-in rule)',
    !!checkinBar('Dom Rules AND'), JSON.stringify(checkinBars()));
  check('rule sets 0.8.2: the OR tx has no check-in bar (no check-in rule)',
    !checkinBar('Dom Rules OR'), JSON.stringify(checkinBars()));
  // Rule-list interactions on the Add form.
  check('rule sets 0.8.2: the Add form starts §25 with one panel', rulePanels('set').length === 1, 'panels=' + rulePanels('set').length);
  els['set-add-rule'].click();
  check('rule sets 0.8.2: Add-rule appends a second panel titled "Rule 2"',
    rulePanels('set').length === 2 && rulePanels('set')[1].children[0].children[0].textContent === 'Rule 2',
    'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2: with two panels both Remove buttons show',
    !!panelRemoveBtn(rulePanels('set')[0]) && panelRemoveBtn(rulePanels('set')[0]).style.display !== 'none'
    && !!panelRemoveBtn(rulePanels('set')[1]) && panelRemoveBtn(rulePanels('set')[1]).style.display !== 'none', '');
  els['set-op-all'].click();
  check('rule sets 0.8.2 v2: with two panels the one-rule note hides',
    els['set-op-note'] && els['set-op-note'].style.display === 'none',
    els['set-op-note'] && els['set-op-note'].style.display);
  check('rule sets 0.8.2 v2: the All card selects ("op-card selected") and the Any card deselects',
    els['set-op-all'] && els['set-op-all'].className === 'op-card selected' && els['set-op-any'] && els['set-op-any'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  els['set-op-any'].click();
  check('rule sets 0.8.2 v2: the Any card selects back',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected' && els['set-op-all'] && els['set-op-all'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  // The 5-rule cap: three more adds reach 5, the Add button
  // disables and the note shows, and a 6th add does nothing.
  els['set-add-rule'].click();
  els['set-add-rule'].click();
  els['set-add-rule'].click();
  check('rule sets 0.8.2: three more adds reach the 5-rule cap',
    rulePanels('set').length === 5, 'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2: at the cap the Add-rule button disables and the cap note shows',
    els['set-add-rule'] && els['set-add-rule'].disabled === true
    && els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display !== 'none',
    'disabled=' + (els['set-add-rule'] && els['set-add-rule'].disabled) + ' note=' + (els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display));
  els['set-add-rule'].click();
  check('rule sets 0.8.2: a 6th add at the cap adds nothing', rulePanels('set').length === 5, 'panels=' + rulePanels('set').length);
  // Removing a panel renumbers the rest and re-enables Add.
  panelRemoveBtn(rulePanels('set')[4]).click();
  check('rule sets 0.8.2: removing the last panel leaves 4, renumbered "Rule 1".."Rule 4"',
    rulePanels('set').length === 4
    && rulePanels('set').map((p) => p.children[0].children[0].textContent).join(',') === 'Rule 1,Rule 2,Rule 3,Rule 4',
    'panels=' + rulePanels('set').length + ' titles=' + rulePanels('set').map((p) => p.children[0].children[0].textContent).join(','));
  check('rule sets 0.8.2: below the cap the Add-rule button re-enables and the cap note hides',
    els['set-add-rule'] && els['set-add-rule'].disabled === false
    && els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display === 'none',
    'disabled=' + (els['set-add-rule'] && els['set-add-rule'].disabled) + ' note=' + (els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display));
  // A manual rule shows the manual row in its own panel.
  const mp = rulePanels('set')[1];
  const msel = panelTypeSelect(mp);
  msel.value = 'manual';
  fireChange(msel);
  check('rule sets 0.8.2: a manual rule shows only its manual row ("Never fires \u2014 manual only")',
    panelRowVisible(mp, 'set-rule-1-trigger-manual-row')
    && !panelRowVisible(mp, 'set-rule-1-trigger-checkin-row') && !panelRowVisible(mp, 'set-rule-1-trigger-price-row')
    && findById(mp, 'set-rule-1-trigger-manual-note').textContent === 'Never fires \u2014 manual only',
    'manual=' + panelRowVisible(mp, 'set-rule-1-trigger-manual-row'));
  // No duplicate types: types used elsewhere are disabled "(already
  // used)".
  const dup0 = rulePanels('set')[0];
  check('rule sets 0.8.2 v2: panel 1 (check-in) greys out manual, utxo and blockheight but keeps check-in and price',
    panelOption(dup0, 'manual') && panelOption(dup0, 'manual').disabled === true && panelOption(dup0, 'manual').textContent === 'Manual only — no trigger (already used)'
    && panelOption(dup0, 'utxo').disabled === true && panelOption(dup0, 'blockheight').disabled === true
    && panelOption(dup0, 'checkin').disabled === false && panelOption(dup0, 'price').disabled === false,
    ['manual', 'utxo', 'blockheight', 'checkin', 'price'].map((v) => v + '=' + (panelOption(dup0, v) && panelOption(dup0, v).disabled)).join(' '));
  const dup1 = rulePanels('set')[1];
  check('rule sets 0.8.2 v2: panel 2 (manual) greys out check-in but keeps manual',
    panelOption(dup1, 'checkin').disabled === true && panelOption(dup1, 'manual').disabled === false,
    'checkin=' + panelOption(dup1, 'checkin').disabled + ' manual=' + panelOption(dup1, 'manual').disabled);
  // Changing a type frees the old one and takes the new one.
  const dupSel2 = panelTypeSelect(rulePanels('set')[2]);
  dupSel2.value = 'setdate';
  fireChange(dupSel2);
  check('rule sets 0.8.2 v2: changing panel 3 to set-date frees utxo and takes set-date in the other pickers',
    panelOption(rulePanels('set')[0], 'utxo').disabled === false
    && panelOption(rulePanels('set')[0], 'setdate').disabled === true
    && panelOption(rulePanels('set')[0], 'setdate').textContent === 'Set date (already used)',
    'utxo=' + panelOption(rulePanels('set')[0], 'utxo').disabled + ' setdate=' + panelOption(rulePanels('set')[0], 'setdate').disabled);
  // Removing a panel frees its type.
  panelRemoveBtn(rulePanels('set')[3]).click();
  check('rule sets 0.8.2 v2: removing panel 4 frees blockheight in the other pickers',
    rulePanels('set').length === 3 && panelOption(rulePanels('set')[0], 'blockheight').disabled === false
    && panelOption(rulePanels('set')[0], 'blockheight').textContent === 'Block height',
    'panels=' + rulePanels('set').length + ' blockheight=' + panelOption(rulePanels('set')[0], 'blockheight').disabled);
  // Edit pre-fills the OR set: two panels, OR toggle, both rules.
  const orEdit = orCard && cardButton(orCard, 'Edit');
  check('rule sets 0.8.2: the OR card has an Edit button', !!orEdit, '');
  if (orEdit) orEdit.click();
  check('rule sets 0.8.2: Edit on the OR tx pre-fills two panels',
    rulePanels('set').length === 2, 'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2 v2: Edit on the OR tx shows the OR card selected',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected'
    && els['set-op-all'] && els['set-op-all'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  check('rule sets 0.8.2 v2: Edit pre-fill greys out the other panel\'s type in each picker',
    panelOption(rulePanels('set')[0], 'blockheight').disabled === true
    && panelOption(rulePanels('set')[0], 'price').disabled === false
    && panelOption(rulePanels('set')[1], 'price').disabled === true
    && panelOption(rulePanels('set')[1], 'blockheight').disabled === false,
    'edit0 blockheight=' + panelOption(rulePanels('set')[0], 'blockheight').disabled
    + ' edit1 price=' + panelOption(rulePanels('set')[1], 'price').disabled);
  check('rule sets 0.8.2: Edit on the OR tx pre-fills rule 1 price 150000 and rule 2 blockheight 1000000',
    rulePanels('set').length === 2
    && panelTypeSelect(rulePanels('set')[0]).value === 'price' && findById(rulePanels('set')[0], 'set-rule-0-value').value === '150000'
    && panelTypeSelect(rulePanels('set')[1]).value === 'blockheight' && findById(rulePanels('set')[1], 'set-rule-1-blockheight').value === '1000000',
    'r1=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' r2=' + (rulePanels('set')[1] && panelTypeSelect(rulePanels('set')[1]).value));
  // Vacation turns the check-in slice 'vacation' (amber Held); turned off
  // again at once.
  const vacOn = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacationMode: true, vacationUntil: null }) });
  check('rule sets 0.8.2 v2: vacation mode turns on for the Held check', vacOn.status === 200, 'status=' + vacOn.status);
  await rerender(appJs);
  const heldCard = cardByTitle('Dom Rules Held');
  check('rule sets 0.8.2 v2: with vacation on, the check-in subcard has a "Held" amber pill',
    !!heldCard && triggerBoxes(heldCard).length === 1 && boxParts(triggerBoxes(heldCard)[0]).pill === 'Held' && boxParts(triggerBoxes(heldCard)[0]).pillCls === 'pill warn',
    heldCard ? pillStr(triggerBoxes(heldCard)) : 'no card');
  const vacOff = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacationMode: false, vacationUntil: null }) });
  check('rule sets 0.8.2 v2: vacation mode turns back off', vacOff.status === 200, 'status=' + vacOff.status);
  await rerender(appJs);

  // --- 26. live view ---
  // The 1-second timer updates the countdown and refreshes once per
  // cadence; values patch in place, structure re-renders only with no
  // popup open or field focused. Timers are fired by hand.
  function sleep26(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function liveTickFn() {
    const ivs = (global.__intervals || []).filter((x) => x.ms === 1000);
    return ivs.length ? ivs[ivs.length - 1].fn : null;
  }
  // Poll until the price slice shows the new stub price (up to a tick).
  async function waitPriceSlice26(label, want, timeoutMs) {
    const t0 = Date.now();
    for (;;) {
      const st = await (await fetch('/api/state')).json();
      const tx = (st.bitcoin.txs || []).find((t) => t.label === label);
      const ts = tx && tx.triggerStatus;
      if (ts && ts.lastPrice === want) return true;
      if (Date.now() - t0 > timeoutMs) return false;
      await sleep26(3000);
    }
  }
  // (a) Values update without a reload, in place.
  const st26a = await (await fetch('/api/state')).json();
  const domPrice26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Price');
  const domCheckin26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Check-in');
  const domUtxo26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom UTXO');
  const domOr26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Rules OR');
  const cad10 = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checkCadenceSeconds: 10 }) });
  check('live view: the check cadence drops to 10s for this section', cad10.status === 200, 'status=' + cad10.status);
  // Disarm Dom Price first, so the $160,000 crossing can never
  // broadcast it (it would fire the moment the slice updates).
  const disP26 = await putTx(domPrice26.id, { enabled: false });
  check('live view: Dom Price disarms before the price move', disP26.status === 200, 'status=' + disP26.status);
  // Disarm Dom Rules OR while the stub price is $160,000 (its price rule
  // would fire); its block-height rule still provides the primary-only
  // call the stamp check needs. It is re-armed once the price is back.
  const disOr26 = await putTx(domOr26.id, { enabled: false });
  check('live view: Dom Rules OR disarms (its price rule would fire at $160,000)', disOr26.status === 200, 'status=' + disOr26.status);
  await rerender(appJs);
  const priceCard26 = cardByTitle('Dom Price');
  check('live view: the Dom Price card exists after the re-render', !!priceCard26, '');
  const parts26a = priceCard26 ? boxParts(triggerBoxes(priceCard26)[0]) : null;
  check('live view: before the move the price pill reads Not met',
    !!parts26a && parts26a.pill === 'Not met', parts26a ? parts26a.pill : 'no box');
  check('live view: before the move the price line reads $98,200',
    !!parts26a && parts26a.now.indexOf('$98,200') !== -1, parts26a ? parts26a.now : 'no box');
  const rRow26 = priceCard26 ? (els['readiness-txs'].children || []).find((c) => c.dataset && c.dataset.setId === domPrice26.setId) : null;
  check('live view: the Dom Price readiness row exists', !!rRow26, '');
  // Leave Dom Price selected with its Details open, to see both survive
  // the tick.
  const sel26 = selectCard('Dom Price');
  const more26 = sel26 && kidWith(txBlocks(sel26)[0], 'txv-more');
  if (more26) more26.click();
  const det26open = () => { const c = snapCard(); return !!c && cardTitle(c) === 'Dom Price' && !!kidWith(txBlocks(c)[0], 'txv-dl'); };
  check('live view: the Dom Price Details open before the tick', det26open(), '');
  // Open the cadence gate: the last fetch was the re-render load.
  await sleep26(11000);
  const setP160 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usd: 160000 }) });
  check('live view: the stub price moves to $160,000', setP160.status === 200, 'status=' + setP160.status);
  const got160 = await waitPriceSlice26('Dom Price', 160000, 100000);
  check('live view: the Dom Price slice reaches $160,000', got160, '');
  // A fresh connection test, so the node rows have a checked
  // time to show (the DOM app's nodes point at the local stubs).
  const connTest26 = await fetch('/api/bitcoin/connection/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('live view: the connection test runs for the node rows', connTest26.status === 200, 'status=' + connTest26.status);
  const tick26 = liveTickFn();
  check('live view: the app registers a 1-second live timer', !!tick26, '');
  if (tick26) await tick26();
  const parts26b = boxParts(triggerBoxes(snapCard())[0]);
  check('live view: after the tick the price pill reads Met',
    !!parts26b && parts26b.pill === 'Met', parts26b ? parts26b.pill : 'no box');
  check('live view: after the tick the price line reads $160,000',
    !!parts26b && parts26b.now.indexOf('$160,000') !== -1, parts26b ? parts26b.now : 'no box');
  check('live view: the readiness row is the SAME element after the tick',
    !!rRow26 && (els['readiness-txs'].children || []).indexOf(rRow26) !== -1, '');
  check('live view: the selection and its open Details stay across the tick', det26open(), '');
  const less26 = kidWith(txBlocks(snapCard())[0], 'txv-more');
  if (less26) less26.click();
  check('live view: the Dashboard tab stays active across the tick',
    !!(els.__tabbtn && els.__tabbtn.dashboard && els.__tabbtn.dashboard.classList.contains('active')), '');
  check('live view: no overall freshness line — the element is gone',
    !els['live-updated'], '');
  const exPrice26 = els['readiness-exchange-1-price'] ? els['readiness-exchange-1-price'].textContent : '';
  check('live view: the exchange row reads checked time, dash, price',
    /^checked .+ - \$160,000$/.test(exPrice26), exPrice26);
  const nodeChecked26a = els['readiness-primary-checked'] ? els['readiness-primary-checked'].textContent : '';
  const nodeChecked26b = els['readiness-secondary-checked'] ? els['readiness-secondary-checked'].textContent : '';
  check('live view: each node row carries its own checked time left of the pill',
    /^checked /.test(nodeChecked26a) && /^checked /.test(nodeChecked26b), nodeChecked26a + ' / ' + nodeChecked26b);
  // Per-node stamps: a watched nonexistent outpoint makes every tick ask
  // both nodes ~1 ms apart, so ordering is a lottery. Instead, check the
  // primary stamp advances: poll until a later reading is newer.
  async function waitNodeStamps26(timeoutMs) {
    const t0 = Date.now();
    // Baseline: the primary stamp as it stands when the poll
    // starts. A missing baseline is a failure, not a pass.
    let start = null;
    while (start === null) {
      const st = await (await fetch('/api/state')).json();
      const nc = (st.bitcoin && st.bitcoin.connection && st.bitcoin.connection.nodeCheckedAt) || {};
      if (nc.primary) { start = nc.primary; break; }
      if (Date.now() - t0 > timeoutMs) return { start: null, end: null };
      await sleep26(3000);
    }
    for (;;) {
      const st = await (await fetch('/api/state')).json();
      const nc = (st.bitcoin && st.bitcoin.connection && st.bitcoin.connection.nodeCheckedAt) || {};
      if (nc.primary && nc.primary > start) return { start: start, end: nc.primary };
      if (Date.now() - t0 > timeoutMs) return { start: start, end: nc.primary || null };
      await sleep26(3000);
    }
  }
  const nc26 = await waitNodeStamps26(60000);
  check('live view: the primary node stamp advances during the poll (tick asks primary)',
    !!(nc26.start && nc26.end && nc26.end > nc26.start), JSON.stringify(nc26));
  // Dom Rules OR stays disarmed until the end of (d) (its price rule would
  // trip the gate at $160,000).

  // (b) The refresh runs while the Add popup is open and typing survives;
  // structure waits.
  els['btn-btc-add-open'].click();
  check('live view: the Add popup opens for the modal test',
    !!(els['set-modal'] && els['set-modal'].classList.contains('open')), '');
  const typedHex26 = craftHex(1, 200401);
  addHex().value = typedHex26;
  const addLive = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200402), label: 'Dom Live New', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('live view: a new tx adds via the API while the popup is open', addLive.status === 201, 'status=' + addLive.status);
  const addLiveJson = addLive.status === 201 ? await addLive.json() : {};
  const liveNewId = (addLiveJson.tx || {}).id || null;
  const setP98 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usd: 98200 }) });
  check('live view: the stub price moves back to $98,200', setP98.status === 200, 'status=' + setP98.status);
  const got98 = await waitPriceSlice26('Dom Price', 98200, 100000);
  check('live view: the Dom Price slice returns to $98,200', got98, '');
  await sleep26(11000);
  const tick26b = liveTickFn();
  if (tick26b) await tick26b();
  check('live view: the popup is still open after the tick',
    !!(els['set-modal'] && els['set-modal'].classList.contains('open')), '');
  check('live view: the typed hex survives the tick untouched',
    !!(addHex() && addHex().value === typedHex26), addHex() ? addHex().value : 'no hex field');
  const parts26c = priceCard26 ? boxParts(triggerBoxes(priceCard26)[0]) : null;
  check('live view: the price line behind the popup updates to $98,200',
    !!parts26c && parts26c.now.indexOf('$98,200') !== -1, parts26c ? parts26c.now : 'no box');
  check('live view: the list behind the popup shows the new tx (only the popup is left alone)',
    !!cardByTitle('Dom Live New'), '');
  els['btn-set-cancel'].click();
  check('live view: Cancel closes the popup', !!(els['set-modal'] && !els['set-modal'].classList.contains('open')), '');
  const tick26c = liveTickFn();
  if (tick26c) await tick26c();
  check('live view: the new tx appears once the popup closes (pending structural load)',
    !!cardByTitle('Dom Live New'), '');

  // (c) A local-only tick (no fetch) leaves the values alone.
  await sleep26(2500);
  const tick26d = liveTickFn();
  if (tick26d) await tick26d();
  const parts26d = cardByTitle('Dom Price') ? boxParts(triggerBoxes(cardByTitle('Dom Price'))[0]) : null;
  check('live view: the price line is still $98,200 after the local-only tick',
    !!parts26d && parts26d.now.indexOf('$98,200') !== -1, parts26d ? parts26d.now : 'no box');

  // (d) The check-in countdown ticks locally, and a disarmed
  // (frozen) bar is not rewritten by the local tick.
  const disC26 = await putTx(domCheckin26.id, { enabled: false });
  check('live view: Dom Check-in disarms for the frozen-bar test', disC26.status === 200, 'status=' + disC26.status);
  await sleep26(11000);
  const tick26e = liveTickFn();
  if (tick26e) await tick26e();
  const frozenBar = checkinBar('Dom Check-in');
  check('live view: the disarmed check-in bar reads frozen',
    !!frozenBar && frozenBar.caption.indexOf('disarmed, frozen') !== -1, frozenBar ? frozenBar.caption : 'no bar');
  const frozenCap = frozenBar ? frozenBar.caption : '';
  const tick26f = liveTickFn();
  if (tick26f) await tick26f();
  const frozenBar2 = checkinBar('Dom Check-in');
  check('live view: the local-only tick leaves the frozen caption unchanged',
    !!frozenBar2 && frozenBar2.caption === frozenCap, frozenBar2 ? frozenBar2.caption : 'no bar');
  const reC26 = await putTx(domCheckin26.id, { enabled: true });
  check('live view: Dom Check-in re-arms', reC26.status === 200, 'status=' + reC26.status);
  await sleep26(11000);
  const tick26g = liveTickFn();
  if (tick26g) await tick26g();
  const liveBar = checkinBar('Dom Check-in');
  check('live view: the re-armed check-in bar is live again (0 of 35 days elapsed)',
    !!liveBar && liveBar.caption === '0 of 35 days elapsed', liveBar ? liveBar.caption : 'no bar');

  // --- 27. archived tx renders its settled state ---
  // A hand-broadcast tx confirmed at 899,995 shows in Archived with a
  // Broadcasted pill, read from the broadcasted fact.
  const addArch27 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 300010), label: 'Dom Archived', trigger: { type: 'manual', params: {} } }) });
  check('archived row: the tx adds', addArch27.status === 201, 'status=' + addArch27.status);
  const addArch27Json = addArch27.status === 201 ? await addArch27.json() : {};
  const arch27Id = (addArch27Json.tx || {}).id || null;
  const bcArch27 = arch27Id ? await fetch('/api/bitcoin/sets/' + (addArch27Json.set || {}).id + '/broadcast', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }) : null;
  check('archived row: the manual broadcast succeeds', !!bcArch27 && bcArch27.status === 200, bcArch27 ? 'status=' + bcArch27.status : 'no id');
  const conf27 = await fetch('/api/bitcoin/confirmations');
  check('archived row: the confirmations refresh runs', conf27.status === 200, 'status=' + conf27.status);
  await rerender(appJs);
  const archCards27 = listCards('archived');
  const archCard27 = archCards27.find((c) => cardTitle(c) === 'Dom Archived');
  check('archived row: the broadcasted tx renders in the Archived Transactions card',
    !!archCard27, archCards27.map((c) => cardTitle(c)).join(','));
  check('archived row: its face reads Broadcasted',
    !!archCard27 && cardFaceText(archCard27).indexOf('Broadcasted') !== -1, archCard27 ? cardFaceText(archCard27) : 'no card');
  const activeCards27 = listCards('active');
  check('archived row: it leaves the staged list',
    !activeCards27.some((c) => cardTitle(c) === 'Dom Archived'), activeCards27.map((c) => cardTitle(c)).join(','));
  if (arch27Id) {
    const delArch27 = await deleteTx(arch27Id);
    check('archived row: the tx is removed again (fixture restored)', delArch27.status === 200, 'status=' + delArch27.status);
  }
  await rerender(appJs);

  // --- 28. a trigger set renders as one card ---
  // Label and total, one toggle, blue tx subcards (each with Details and
  // note), the trigger subcards, one collapsed shared History, then
  // actions. Members have no card of their own. The set and the solo tx
  // add two readiness rows.
  const rbBefore28 = (readinessBlocks() || []).length;
  const addSetM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 140001), label: 'Dom Set M1', notes: 'M1 note', trigger: { type: 'setdate', params: { fireAt: '2020-01-01T00:00:00.000Z' } }, triggerConfirmed: true }) });
  check('set card: member 1 adds (own past setdate trigger)', addSetM1.status === 201, 'status=' + addSetM1.status);
  const addSetM1Json = addSetM1.status === 201 ? await addSetM1.json() : {};
  const setM1Id = (addSetM1Json.tx || {}).id || null;
  const setM1Txid = (addSetM1Json.tx || {}).txid || '';
  const addSetM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 420002), label: 'Dom Set M2', notes: 'M2 note', trigger: { type: 'setdate', params: { fireAt: '2020-01-01T00:00:00.000Z' } }, triggerConfirmed: true }) });
  check('set card: member 2 adds (own past setdate trigger)', addSetM2.status === 201, 'status=' + addSetM2.status);
  const addSetM2Json = addSetM2.status === 201 ? await addSetM2.json() : {};
  const setM2Id = (addSetM2Json.tx || {}).id || null;
  const setM2Txid = (addSetM2Json.tx || {}).txid || '';
  const addSolo28 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(3, 430003), label: 'Dom Solo', trigger: { type: 'manual', params: {} } }) });
  check('set card: the standalone tx adds', addSolo28.status === 201, 'status=' + addSolo28.status);
  const addSolo28Json = addSolo28.status === 201 ? await addSolo28.json() : {};
  const solo28Id = (addSolo28Json.tx || {}).id || null;
  const addSet28 = await groupTxs({ label: 'Dom Set', txIds: [setM1Id, setM2Id], trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } } });
  check('set card: the set creates', addSet28.status === 201, 'status=' + addSet28.status);
  const addSet28Json = addSet28.status === 201 ? await addSet28.json() : {};
  const set28Id = (addSet28Json.set || {}).id || null;
  const rel28 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('set card: the release check runs (evaluates the set trigger)', rel28.status === 200, 'status=' + rel28.status);
  await rerender(appJs);
  // Readiness: one card per set, with the set's label and pill.
  const rbDomSet = readinessBlock('Dom Set');
  check('readiness set: exactly ONE row headed by the set label', !!rbDomSet, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness set: the set row pill matches the set card (armed)',
    !!rbDomSet && rbDomSet.status === 'armed', rbDomSet ? rbDomSet.status : 'no block');
  check('readiness set: the set row pill class is ok',
    !!rbDomSet && rbDomSet.statusCls === 'pill ok', rbDomSet ? rbDomSet.statusCls : 'no block');
  check('readiness set: the set row state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbDomSet && rbDomSet.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbDomSet ? rbDomSet.state : 'no block');
  check('readiness set: the set heading carries NO fee pill (the fee is per tx, on its line)',
    !!rbDomSet && rbDomSet.headFee === '', rbDomSet ? 'fee=' + rbDomSet.headFee : 'no block');
  check('readiness set: no readiness row for either member',
    !readinessBlock('Dom Set M1') && !readinessBlock('Dom Set M2'), '');
  check('readiness set: the standalone tx still has its own row',
    !!readinessBlock('Dom Solo'), '');
  check('readiness set: two new rows for three new txs (the set counts once, not per member)',
    (readinessBlocks() || []).length === rbBefore28 + 2,
    'before=' + rbBefore28 + ' after=' + (readinessBlocks() || []).length);
  const setCard28 = listCards('active').find((c) => cardTitle(c) === 'Dom Set');
  check('set card: the set is listed under Active', !!setCard28,
    listCards('active').map((c) => cardTitle(c)).join(','));
  const boxes28 = setCard28 ? kidWith(setCard28, 'txv-boxes') : null;
  check('set card: Sends shows the summed total (0.00560003 BTC)',
    !!boxes28 && elText(boxes28.children[0]).indexOf('0.00560003 BTC') !== -1, boxes28 ? elText(boxes28.children[0]) : 'no card');
  check('set card: its pill reads armed',
    !!setCard28 && !!cardStatus(setCard28) && cardStatus(setCard28).textContent === 'armed', setCard28 && cardStatus(setCard28) ? cardStatus(setCard28).textContent : 'no card');
  check('set card: Made of names 2 transactions and 1 trigger',
    !!boxes28 && elText(boxes28.children[1]).indexOf('2 transactions') !== -1 && elText(boxes28.children[1]).indexOf('1 trigger') !== -1, boxes28 ? elText(boxes28.children[1]) : 'no card');
  check('set card: members have no standalone card',
    !cardByTitle('Dom Set M1') && !cardByTitle('Dom Set M2'), '');
  check('set card: the standalone tx still renders alongside',
    !!cardByTitle('Dom Solo'), '');
  const items28 = setCard28 ? txBlocks(setCard28) : [];
  check('set card: one block per transaction', items28.length === 2, 'got ' + items28.length);
  check('set card: Fires when sits above Transactions',
    !!setCard28 && setCard28.children.indexOf(cardSec(setCard28, 'Fires when')) < setCard28.children.indexOf(cardSec(setCard28, 'Transactions')), '');
  const itemHead28 = items28.length ? elText(kidWith(items28[0], 'txv-txb1')) : '';
  check('set card: member 1 names its txid',
    itemHead28.indexOf(setM1Txid.slice(0, 16)) !== -1, itemHead28);
  const itemHead28b = items28.length > 1 ? elText(kidWith(items28[1], 'txv-txb1')) : '';
  check('set card: member 2 names its txid',
    itemHead28b.indexOf(setM2Txid.slice(0, 16)) !== -1, itemHead28b);
  check('set card: member 1 carries its BTC amount (0.00140001 BTC)',
    !!items28.length && kidsWith(items28[0].children[0], 'txv-v').some((x) => elText(x) === '0.00140001 BTC'),
    items28.length ? itemHead28 : 'no items');
  check('set card: member 1 has its own Details toggle', !!items28.length && !!kidWith(items28[0], 'txv-more'), '');
  const itemDet28 = txDetailsOf('Dom Set', 0);
  check('set card: the member Details carries the per-tx note',
    !!itemDet28 && itemDet28.Notes === 'M1 note', itemDet28 ? JSON.stringify(itemDet28) : 'no details');
  check('set card: member 1 shows no Fee until Details open',
    !!items28.length && !kidWith(items28[0], 'txv-dl'), '');
  check('set card: member 1 Details holds the Fee row',
    !!itemDet28 && 'Fee' in itemDet28, itemDet28 ? Object.keys(itemDet28).join(',') : 'no details');
  const trig28 = setCard28 ? triggerBoxes(setCard28) : [];
  check('set card: exactly one trigger line', trig28.length === 1, 'got ' + trig28.length);
  const trigParts28 = trig28.length ? boxParts(trig28[0]) : null;
  check('set card: the trigger line reads Date',
    !!trigParts28 && trigParts28.k === 'Date', trigParts28 ? trigParts28.k : 'no box');
  check('set card: the trigger pill reads Not met (future date)',
    !!trigParts28 && trigParts28.pill === 'Not met', trigParts28 ? trigParts28.pill : 'no box');
  // The set's shared History is the only one: members' trails are
  // backfilled into it, tagged with the member.
  const hist28 = cardHistory(setCard28);
  check('set card: ONE shared History', !!hist28 && kidsWith(setCard28, 'txv-sec').filter((x) => !!kidWith(x, 'txv-more') && elText(kidWith(x, 'txv-more')).indexOf('History') !== -1).length === 1, '');
  check('set card: the shared History is closed by default',
    !!hist28 && hist28.list.style.display === 'none', hist28 ? 'display=' + hist28.list.style.display : 'no history');
  check('set card: the History names the creation',
    !!hist28 && elText(hist28.list).indexOf('Set created with 2 transactions') !== -1, hist28 ? elText(hist28.list) : 'no history');
  check('set card: the shared History shows the backfilled member trails, tagged',
    !!hist28 && elText(hist28.list).indexOf('"Dom Set" - Tx 1') !== -1 && elText(hist28.list).indexOf('"Dom Set" - Tx 2') !== -1, hist28 ? elText(hist28.list) : 'no history');
  check('set card: the standalone tx keeps its own History',
    !!cardHistory(cardByTitle('Dom Solo')), '');
  check('set card: the buttons are Dry run / Edit / Broadcast / Delete',
    !!setCard28 && ['Dry-run', 'Edit', 'Delete', 'Broadcast Now'].every((b) => !!cardButton(setCard28, b))
    && !cardButton(setCard28, 'Broadcast publicly'), '');
  check('set card: one arm/disarm switch in the header', !!cardSwitch(setCard28), '');
  if (set28Id) {
    const delSet28 = await fetch('/api/bitcoin/sets/' + set28Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('set card: the set deletes', delSet28.status === 200, 'status=' + delSet28.status);
  }
  await rerender(appJs);
  check('set card: the set card is gone after the delete', !cardByTitle('Dom Set'), '');
  check('set card: the members went with the set',
    !cardByTitle('Dom Set M1') && !cardByTitle('Dom Set M2'), '');
  for (const id of [solo28Id]) {
    if (!id) continue;
    const del28 = await deleteTx(id);
    check('set card: fixture tx removed', del28.status === 200, 'status=' + del28.status);
  }
  await rerender(appJs);

  // --- 28b. a stale member ---
  // A dry run marks the spent member stale (its own pill); the set stays
  // live.
  const addStaleM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(0, 440004), label: 'Dom Stale M1', trigger: { type: 'manual', params: {} } }) });
  check('set stale pill: the spent member adds (FINNEY:0)', addStaleM1.status === 201, 'status=' + addStaleM1.status);
  const addStaleM1Json = addStaleM1.status === 201 ? await addStaleM1.json() : {};
  const staleM1Id = (addStaleM1Json.tx || {}).id || null;
  const addStaleM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 440005), label: 'Dom Stale M2', trigger: { type: 'manual', params: {} } }) });
  check('set stale pill: the live member adds (FINNEY:2)', addStaleM2.status === 201, 'status=' + addStaleM2.status);
  const addStaleM2Json = addStaleM2.status === 201 ? await addStaleM2.json() : {};
  const staleM2Id = (addStaleM2Json.tx || {}).id || null;
  const addStaleSet = await groupTxs({ label: 'Dom Stale Set', txIds: [staleM1Id, staleM2Id], trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } } });
  check('set stale pill: the set creates', addStaleSet.status === 201, 'status=' + addStaleSet.status);
  const addStaleSetJson = addStaleSet.status === 201 ? await addStaleSet.json() : {};
  const staleSet28Id = (addStaleSetJson.set || {}).id || null;
  const dryStale = await fetch('/api/broadcast/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId: staleSet28Id }) });
  check('set stale pill: the set dry-run runs', dryStale.status === 200, 'status=' + dryStale.status);
  await rerender(appJs);
  const staleCard28 = listCards('active').find((c) => cardTitle(c) === 'Dom Stale Set');
  check('set stale pill: the set stays under Active (not archived)',
    !!staleCard28, listCards('active').map((c) => cardTitle(c)).join(','));
  check('set stale pill: the set is NOT under Archived',
    !listCards('archived').some((c) => cardTitle(c) === 'Dom Stale Set'), '');
  check('set stale pill: the set still reads armed',
    !!staleCard28 && !!cardStatus(staleCard28) && cardStatus(staleCard28).textContent === 'armed', staleCard28 && cardStatus(staleCard28) ? cardStatus(staleCard28).textContent : 'no card');
  const staleItems28 = staleCard28 ? txBlocks(staleCard28) : [];
  check('set stale pill: two transaction blocks', staleItems28.length === 2, 'got ' + staleItems28.length);
  const memberPill28 = (b) => kidWith(kidWith(b, 'txv-txs-state'), 'pill');
  const staleHead28 = staleItems28.length ? memberPill28(staleItems28[0]) : null;
  check('set stale pill: the spent member carries a pill saying Stale',
    !!staleHead28 && staleHead28.textContent === 'Stale', staleHead28 ? staleHead28.textContent : 'no pill');
  check('set stale pill: the stale pill is red',
    !!staleHead28 && staleHead28.className === 'pill bad', staleHead28 ? staleHead28.className : 'no pill');
  check('set stale pill: the live member carries no pill',
    staleItems28.length > 1 && !memberPill28(staleItems28[1]), '');
  if (staleSet28Id) {
    const delStaleSet = await fetch('/api/bitcoin/sets/' + staleSet28Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('set stale pill: the set deletes', delStaleSet.status === 200, 'status=' + delStaleSet.status);
  }
  await rerender(appJs);

  // --- 28c. "+ Add Tx" creates one trigger set ---
  // One label over repeatable entries and shared triggers; saving renders
  // a set card. A standalone card is the same shape with one tx. The label
  // element is reached via getElementById (els[...] is undefined until the
  // app touches it).
  const setLabelEl28c = () => document.getElementById('set-label');
  check('add trigger set: the popup has ONE label above the tx inputs (static HTML)',
    idx.indexOf('id="set-label"') !== -1 && idx.indexOf('id="set-new-txs-list"') !== -1
    && idx.indexOf('id="set-label"') < idx.indexOf('id="set-new-txs-list"'), '');
  check('add trigger set: the Add modal has NO set picker any more (static HTML)',
    idx.indexOf('id="btc-set"') === -1, '');
  check('add trigger set: the Add modal has NO per-entry label any more (static HTML)',
    idx.indexOf('add-tx-label') === -1, '');
  check('add trigger set: the popup has a repeatable entry list (static HTML)',
    idx.indexOf('id="set-new-txs-list"') !== -1 && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('add trigger set: the set modal has no transaction checklist any more (grouping removed Nov 21 — membership is fixed at creation)',
    idx.indexOf('set-txs-section') === -1 && idx.indexOf('set-txs-list') === -1, '');
  check('add trigger set: the set modal keeps its orange Triggers section (static HTML)',
    idx.indexOf('id="set-triggers-section" class="tx-trigger"') !== -1, '');
  check('add trigger set: the set modal has a Transactions section with an Add button (round 5 — Edit can add a transaction)',
    idx.indexOf('id="set-new-txs-section"') !== -1 && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('add trigger set: the import button lives inside a transaction entry, not as a global button (round 5)',
    idx.indexOf('btn-btc-import-file') === -1, '');
  check('add trigger set: the edit modal is set-shaped — Transactions blue, Triggers orange (static HTML)',
    idx.indexOf('id="set-new-txs-section" class="tx-trigger tx-item"') !== -1
    && idx.indexOf('id="set-triggers-section" class="tx-trigger"') !== -1, '');
  check('add trigger set: no standalone accent class left in the CSS (blue belongs to the tx subcard)',
    css.indexOf('.tx-card.tx-single') === -1 && css.indexOf('.tx-trigger.tx-item { border-left-color: #60a5fa; }') !== -1, '');
  // Narrow the Add form to one default check-in rule (0 days elapsed, so
  // no confirm).
  while (rulePanels('set').length > 1) panelRemoveBtn(rulePanels('set')[rulePanels('set').length - 1]).click();
  selectAddTrigger('checkin');
  check('add trigger set: the Add form is back to one check-in rule', rulePanels('set').length === 1
    && panelTypeSelect(rulePanels('set')[0]).value === 'checkin', 'panels=' + rulePanels('set').length);
  els['btn-btc-add-open'].click();
  check('add trigger set: the Add popup opens', els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the one label starts blank', setLabelEl28c().value === '', 'value=' + setLabelEl28c().value);
  // Add opens with one entry; append twice, remove one.
  const entryField28c = (entry, cls) => {
    let found = null;
    const walk = (el) => { (el.children || []).forEach((c) => { if ((c.className || '').split(' ').indexOf(cls) !== -1) found = c; walk(c); }); };
    walk(entry);
    return found;
  };
  const entryTitle28c = (entry) => entry.children[0] && entry.children[0].children[0] && entry.children[0].children[0].textContent;
  const entryRemove28c = (entry) => entry.children[0] && entry.children[0].children[1];
  els['btn-set-add-tx'].click();
  els['btn-set-add-tx'].click();
  check('add trigger set: "+ Add transaction" appends entries (three in all)',
    els['set-new-txs-list'].children.length === 3, 'children=' + els['set-new-txs-list'].children.length);
  check('add trigger set: the entries are titled Transaction 1, 2 and 3',
    entryTitle28c(els['set-new-txs-list'].children[0]) === 'Transaction 1'
    && entryTitle28c(els['set-new-txs-list'].children[1]) === 'Transaction 2'
    && entryTitle28c(els['set-new-txs-list'].children[2]) === 'Transaction 3', '');
  entryRemove28c(els['set-new-txs-list'].children[2]).click();
  check('add trigger set: removing an entry drops it and renumbers',
    els['set-new-txs-list'].children.length === 2
    && entryTitle28c(els['set-new-txs-list'].children[1]) === 'Transaction 2', 'children=' + els['set-new-txs-list'].children.length);
  check('add trigger set: each entry has its own import button (round 5)',
    !!entryField28c(els['set-new-txs-list'].children[1], 'set-new-tx-import'), '');
  setLabelEl28c().value = 'Dom Add Set';
  addNotes().value = 'M1 note';
  addHex().value = craftHex(1, 450001);
  const entry228c = els['set-new-txs-list'].children[1];
  entryField28c(entry228c, 'set-new-tx-notes').value = 'M2 note';
  entryField28c(entry228c, 'set-new-tx-hex').value = craftHex(2, 450002);
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('add trigger set: the popup closes on save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the confirmation names the new set and both transactions',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Trigger set "Dom Add Set" created with 2 transactions and armed') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  check('add trigger set: the form resets (no entries, a blank label)',
    els['set-new-txs-list'].children.length === 0 && setLabelEl28c().value === '',
    'children=' + els['set-new-txs-list'].children.length + ' label=' + setLabelEl28c().value);
  await rerender(appJs);
  const addCard28c = listCards('active').find((c) => cardTitle(c) === 'Dom Add Set');
  check('add trigger set: the set is listed under Active', !!addCard28c,
    listCards('active').map((c) => cardTitle(c)).join(','));
  check('add trigger set: its face shows the summed total (0.00900003 BTC)',
    !!addCard28c && cardFaceText(addCard28c).indexOf('0.00900003 BTC') !== -1,
    addCard28c ? cardFaceText(addCard28c) : 'no card');
  const addItems28c = addCard28c ? txBlocks(addCard28c) : [];
  check('add trigger set: one block per transaction', addItems28c.length === 2, 'got ' + addItems28c.length);
  check('add trigger set: each transaction has its own Details toggle',
    addItems28c.length === 2 && addItems28c.every((it) => !!kidWith(it, 'txv-more')), '');
  check('add trigger set: one shared trigger line',
    !!addCard28c && triggerBoxes(addCard28c).length === 1,
    addCard28c ? 'boxes=' + triggerBoxes(addCard28c).length : 'no card');
  const editBtn28c = addCard28c ? cardButton(addCard28c, 'Edit') : null;
  if (editBtn28c) editBtn28c.click();
  check('add trigger set: Edit opens the set modal',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the set modal lists the two members',
    els['set-members-list'] && els['set-members-list'].children.length === 2,
    els['set-members-list'] ? 'children=' + els['set-members-list'].children.length : 'no list');
  els['btn-set-add-tx'].click();
  check('add trigger set: "+ Add transaction" appends a blank entry in the set modal',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1,
    els['set-new-txs-list'] ? 'children=' + els['set-new-txs-list'].children.length : 'no list');
  check('add trigger set: the set-modal entry is numbered Transaction 3 (after the two members)',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1
    && entryTitle28c(els['set-new-txs-list'].children[0]) === 'Transaction 3', '');
  check('add trigger set: the set-modal entry has its own import button',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1
    && !!entryField28c(els['set-new-txs-list'].children[0], 'set-new-tx-import'), '');
  els['btn-set-cancel'].click();
  check('add trigger set: cancelling the set edit closes the modal',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  const st28c = await (await fetch('/api/state')).json();
  const set28c = (st28c.bitcoin.sets || []).find((x) => x.label === 'Dom Add Set');
  const mem28c = set28c ? (st28c.bitcoin.txs || []).filter((t) => set28c.txIds.indexOf(t.id) !== -1) : [];
  check('add trigger set: the set serves both members',
    !!set28c && set28c.txIds.length === 2 && mem28c.length === 2, set28c ? set28c.txIds.join(',') : 'no set');
  check('add trigger set: the new txs carry the shared 35-day check-in trigger',
    mem28c.length === 2 && mem28c.every((t) => t.trigger
      && t.trigger.type === 'checkin' && t.trigger.params && t.trigger.params.thresholdDays === 35),
    JSON.stringify(mem28c.map((t) => t.trigger)));
  // The members carry no label of their own — the set's label
  // is the card's label.
  check('add trigger set: the members carry no per-tx label',
    mem28c.length === 2 && mem28c.every((t) => !t.label), JSON.stringify(mem28c.map((t) => t.label)));
  // The set goes, and its transactions with it.
  if (set28c) {
    const delAddSet = await fetch('/api/bitcoin/sets/' + set28c.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('add trigger set: the set deletes', delAddSet.status === 200, 'status=' + delAddSet.status);
  }
  const st28cDel = await (await fetch('/api/state')).json();
  check('add trigger set: deleting the set deletes its transactions',
    !(st28cDel.bitcoin.txs || []).some((t) => (t.notes || '') === 'M1 note' || (t.notes || '') === 'M2 note')
    && !(st28cDel.bitcoin.sets || []).some((x) => x.label === 'Dom Add Set'), '');
  await rerender(appJs);

  // --- 28d. one construct ---
  // A transaction added on its own is a set of one: it reads as one
  // transaction, and its Edit is the set popup. Adding a transaction there
  // keeps the same set; deleting a member (on save, after a confirm)
  // deletes it; the last one cannot be deleted there.
  check('one construct: the edit modal is titled "Edit trigger set" (static HTML)',
    idx.indexOf('id="set-form-title">Edit trigger set<') !== -1, '');
  check('one construct: there is one edit popup (no separate transaction editor)',
    idx.indexOf('Edit transaction') === -1 && idx.indexOf('id="edit-modal"') === -1, '');
  check('one construct: the edit modal has a member list, a new-entry list and an Add button (static HTML)',
    idx.indexOf('id="set-members-list"') !== -1 && idx.indexOf('id="set-new-txs-list"') !== -1
    && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('one construct: the edit modal\'s rules cap note says "per trigger set" (static HTML)',
    idx.indexOf('id="set-rules-cap-note" class="muted" style="display:none">Maximum 5 rules per trigger set.') !== -1, '');
  check('one construct: the set modal\'s save button says "Save changes" (static HTML)',
    idx.indexOf('id="btn-set-save" class="primary">Save changes<') !== -1, '');
  const add28d = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(6, 450002), notes: 'M2 note', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('one construct: a transaction added on its own adds (201)', add28d.status === 201, 'status=' + add28d.status);
  const add28dJson = add28d.status === 201 ? await add28d.json() : {};
  const m2id28d = (add28dJson.tx || {}).id || null;
  const set28dId = (add28dJson.set || {}).id || null;
  const m2prefix28d = ((add28dJson.tx || {}).txid || '').slice(0, 16);
  check('one construct: it comes in a set of its own',
    !!set28dId && (add28dJson.tx || {}).setId === set28dId && JSON.stringify((add28dJson.set || {}).txIds) === JSON.stringify([m2id28d]), JSON.stringify(add28dJson.set));
  await rerender(appJs);
  const solo28d = listCards('active').find((c) => cardTitle(c) === m2prefix28d + '…');
  check('one construct: the set of one reads as its transaction (titled with its short txid)', !!solo28d,
    listCards('active').map((c) => cardTitle(c)).join(','));
  check('one construct: it shows one transaction and one trigger line',
    !!solo28d && txBlocks(solo28d).length === 1 && triggerBoxes(solo28d).length === 1, '');
  const soloEdit28d = solo28d && cardButton(solo28d, 'Edit');
  if (soloEdit28d) soloEdit28d.click();
  check('one construct: Edit opens the set popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  const memberBox28d = (i) => els['set-members-list'] && els['set-members-list'].children[i];
  const memberRemove28d = (box) => {
    let found = null;
    (((box || {}).children || [])[0] || { children: [] }).children.forEach((c) => { if ((c.className || '').split(' ').indexOf('set-member-remove') !== -1) found = c; });
    return found;
  };
  const memberNotes28d = (box) => ((box || {}).children || []).find((c) => (c.className || '') === 'set-member-notes') || null;
  check('one construct: the popup lists its transaction with its notes',
    els['set-members-list'].children.length === 1 && !!memberNotes28d(memberBox28d(0)) && memberNotes28d(memberBox28d(0)).value === 'M2 note',
    memberNotes28d(memberBox28d(0)) ? memberNotes28d(memberBox28d(0)).value : 'no notes box');
  check('one construct: the popup shows its check-in rule (35 days)',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'checkin'
    && !!findById(rulePanels('set')[0], 'set-rule-0-threshold') && findById(rulePanels('set')[0], 'set-rule-0-threshold').value === '35',
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value));
  check('one construct: its delete is disabled while it is the only transaction',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).disabled === true, '');
  els['btn-set-add-tx'].click();
  check('one construct: "+ Add transaction" appends a blank entry',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1,
    els['set-new-txs-list'] ? 'children=' + els['set-new-txs-list'].children.length : 'no list');
  check('one construct: the new entry is numbered Transaction 2 (after the first)',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1
    && entryTitle28c(els['set-new-txs-list'].children[0]) === 'Transaction 2', '');
  check('one construct: the new entry has its own import button',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 1
    && !!entryField28c(els['set-new-txs-list'].children[0], 'set-new-tx-import'), '');
  entryRemove28c(els['set-new-txs-list'].children[0]).click();
  check('one construct: removing a blank entry drops it',
    els['set-new-txs-list'] && els['set-new-txs-list'].children.length === 0, '');
  els['btn-set-add-tx'].click();
  const entry28d = els['set-new-txs-list'].children[0];
  entryField28c(entry28d, 'set-new-tx-notes').value = 'M3 note';
  entryField28c(entry28d, 'set-new-tx-hex').value = craftHex(5, 140001);
  entryField28c(entry28d, 'set-new-tx-hex').fire('input');
  check('one construct: once a second transaction exists, the first can be deleted',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).disabled === false, '');
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('one construct: the popup closes on save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('one construct: the confirmation says one transaction was added',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Added 1 transaction') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  const st28d = await (await fetch('/api/state')).json();
  const m3tx28d = (st28d.bitcoin.txs || []).find((t) => (t.notes || '') === 'M3 note');
  const set28d = (st28d.bitcoin.sets || []).find((x) => x.id === set28dId);
  check('one construct: the new transaction joined the same set (no new set)',
    !!set28d && !!m3tx28d && JSON.stringify(set28d.txIds) === JSON.stringify([m2id28d, m3tx28d.id])
    && (st28d.bitcoin.sets || []).filter((x) => (x.txIds || []).indexOf(m3tx28d.id) !== -1).length === 1,
    set28d ? set28d.txIds.join(',') : 'no set');
  check('one construct: the new transaction carries the set\'s 35-day check-in trigger',
    !!m3tx28d && m3tx28d.trigger && m3tx28d.trigger.type === 'checkin'
    && m3tx28d.trigger.params && m3tx28d.trigger.params.thresholdDays === 35,
    m3tx28d ? JSON.stringify(m3tx28d.trigger) : 'no tx');
  await rerender(appJs);
  const promo28d = listCards('active').find((c) => cardTitle(c) === 'Untitled set');
  check('one construct: with two transactions it reads as a set', !!promo28d, '');
  check('one construct: the set shows the summed total (0.00590003 BTC)',
    !!promo28d && cardFaceText(promo28d).indexOf('0.00590003 BTC') !== -1,
    promo28d ? cardFaceText(promo28d) : 'no card');
  check('one construct: the set says "2 transactions" and "1 trigger"',
    !!promo28d && txBlocks(promo28d).length === 2 && cardFaceText(promo28d).indexOf('2 transactions') !== -1 && cardFaceText(promo28d).indexOf('1 trigger') !== -1,
    promo28d ? cardFaceText(promo28d) : 'no card');
  // Deleting a member from the set: asked first, then it is deleted.
  const promoEdit28d = promo28d && cardButton(promo28d, 'Edit');
  if (promoEdit28d) promoEdit28d.click();
  check('one construct: the set popup lists the two transactions',
    els['set-members-list'] && els['set-members-list'].children.length === 2,
    els['set-members-list'] ? 'children=' + els['set-members-list'].children.length : 'no list');
  check('one construct: each one\'s delete says Delete',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).textContent === '× Delete', '');
  if (memberRemove28d(memberBox28d(0))) memberRemove28d(memberBox28d(0)).click();
  check('one construct: deleting a member drops its line and renumbers',
    els['set-members-list'] && els['set-members-list'].children.length === 1, '');
  els['btn-set-save'].click();
  check('one construct: saving with a deletion asks first',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
    && els['confirm-title'] && els['confirm-title'].textContent === 'Delete a transaction?',
    els['confirm-title'] && els['confirm-title'].textContent);
  els['confirm-proceed'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('one construct: the popup closes after the confirmed save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('one construct: the confirmation names the deleted transaction',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Deleted 1 transaction') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  const st28d2 = await (await fetch('/api/state')).json();
  const set28d2 = (st28d2.bitcoin.sets || []).find((x) => x.id === set28dId);
  check('one construct: the set keeps the other transaction',
    !!set28d2 && JSON.stringify(set28d2.txIds) === JSON.stringify([m3tx28d && m3tx28d.id]), set28d2 ? set28d2.txIds.join(',') : 'no set');
  check('one construct: the deleted transaction is gone from Standby',
    !(st28d2.bitcoin.txs || []).some((t) => t.id === m2id28d), '');
  await rerender(appJs);
  // With one left, its delete is disabled; clicking anyway changes nothing.
  const one28d = m3tx28d ? listCards('active').find((c) => cardTitle(c) === m3tx28d.txid.slice(0, 16) + '…') : null;
  check('one construct: with one transaction left it reads as that transaction again', !!one28d,
    listCards('active').map((c) => cardTitle(c)).join(','));
  const oneEdit28d = one28d && cardButton(one28d, 'Edit');
  if (oneEdit28d) oneEdit28d.click();
  check('one construct: the popup lists one transaction',
    els['set-members-list'] && els['set-members-list'].children.length === 1, '');
  const lastRm28d = memberRemove28d(memberBox28d(0));
  check('one construct: the last transaction\'s delete is disabled', !!lastRm28d && lastRm28d.disabled === true, '');
  if (lastRm28d) lastRm28d.click();
  check('one construct: clicking it anyway is refused with a message',
    els['set-msg'] && els['set-msg'].textContent.indexOf('last transaction') !== -1
    && els['set-members-list'].children.length === 1,
    els['set-msg'] && els['set-msg'].textContent);
  els['btn-set-cancel'].click();
  check('one construct: cancelling closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  const delSet28d = await fetch('/api/bitcoin/sets/' + set28dId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('one construct: fixture set removed', delSet28d.status === 200, 'status=' + delSet28d.status);
  await rerender(appJs);

  // --- 28e. readiness: one row per trigger set ---
  // Label-less members must not show as "Untitled transaction"; the set
  // gets its row. Cadence is 10 s here, so an 11 s sleep opens the refresh
  // gate.
  check('readiness set: no "Untitled transaction" row before the fixtures',
    !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  const addRdyM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(4, 440006), trigger: { type: 'manual', params: {} } }) });
  check('readiness set: label-less member 1 adds', addRdyM1.status === 201, 'status=' + addRdyM1.status);
  const addRdyM1Json = addRdyM1.status === 201 ? await addRdyM1.json() : {};
  const rdyM1Id = (addRdyM1Json.tx || {}).id || null;
  const addRdyM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(5, 440007), trigger: { type: 'manual', params: {} } }) });
  check('readiness set: label-less member 2 adds', addRdyM2.status === 201, 'status=' + addRdyM2.status);
  const addRdyM2Json = addRdyM2.status === 201 ? await addRdyM2.json() : {};
  const rdyM2Id = (addRdyM2Json.tx || {}).id || null;
  const addRdySet = await groupTxs({ label: 'Dom Ready Set', txIds: [rdyM1Id, rdyM2Id], trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } } });
  check('readiness set: the set creates', addRdySet.status === 201, 'status=' + addRdySet.status);
  const addRdySetJson = addRdySet.status === 201 ? await addRdySet.json() : {};
  const rdySetId = (addRdySetJson.set || {}).id || null;
  await rerender(appJs);
  const rbReady = readinessBlock('Dom Ready Set');
  check('readiness set: ONE row headed by the set label', !!rbReady, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness set: the row pill reads armed (the set card pill)',
    !!rbReady && rbReady.status === 'armed', rbReady ? rbReady.status : 'no block');
  check('readiness set: the row state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbReady && rbReady.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbReady ? rbReady.state : 'no block');
  check('readiness set: the row carries NO fee pill',
    !!rbReady && rbReady.headFee === '', rbReady ? 'fee=' + rbReady.headFee : 'no block');
  check('readiness set: NO "Untitled transaction" row for the label-less members',
    !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  // Disarm behind an open modal so the tick patches the set row in place.
  const rdyRowEl = (els['readiness-txs'].children || []).find((c) => c.dataset && c.dataset.setId === rdySetId);
  check('readiness set: the set row element exists', !!rdyRowEl, '');
  els['btn-btc-add-open'].click();
  check('readiness set: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disRdy = await fetch('/api/bitcoin/sets/' + rdySetId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('readiness set: the set disarms', disRdy.status === 200, 'status=' + disRdy.status);
  await sleep26(11000);
  const tickRdy = liveTickFn();
  check('readiness set: the app registers a 1-second live timer', !!tickRdy, '');
  if (tickRdy) await tickRdy();
  check('readiness set: the tick patches the set row in place (same element, no rebuild)',
    !!rdyRowEl && (els['readiness-txs'].children || []).indexOf(rdyRowEl) !== -1, '');
  const rbReadyAfter = readinessBlock('Dom Ready Set');
  check('readiness set: after the tick the set row pill reads unarmed',
    !!rbReadyAfter && rbReadyAfter.status === 'unarmed', rbReadyAfter ? rbReadyAfter.status : 'no block');
  check('readiness set: still exactly ONE row for the set after the tick (no member row resurrected)',
    (readinessBlocks() || []).filter((b) => b.label === 'Dom Ready Set').length === 1
    && !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  els['set-modal-x'].click();
  check('readiness set: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  if (rdySetId) {
    const delRdySet = await fetch('/api/bitcoin/sets/' + rdySetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness set: the set deletes', delRdySet.status === 200, 'status=' + delRdySet.status);
  }
  await rerender(appJs);
  check('readiness set: the set row is gone after the delete', !readinessBlock('Dom Ready Set'), '');

  // --- 28f. member lines under the set ---
  // "Tx N — <txid prefix>… <amount> BTC", pill on the set header only; a
  // standalone keeps its row. 11 s sleep as in §28e.
  const addRdyM1f = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(6, 100000), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: label-less member 1 adds', addRdyM1f.status === 201, 'status=' + addRdyM1f.status);
  const addRdyM1fJson = addRdyM1f.status === 201 ? await addRdyM1f.json() : {};
  const rdyM1fId = (addRdyM1fJson.tx || {}).id || null;
  const addRdyM2f = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(7, 250000), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: label-less member 2 adds', addRdyM2f.status === 201, 'status=' + addRdyM2f.status);
  const addRdyM2fJson = addRdyM2f.status === 201 ? await addRdyM2f.json() : {};
  const rdyM2fId = (addRdyM2fJson.tx || {}).id || null;
  // The members' txids, from the state — the expected member
  // lines are built from these, not from a re-derived hash.
  const stRdyF = await (await fetch('/api/state')).json();
  const rdyTx1f = (stRdyF.bitcoin.txs || []).find((t) => t.id === rdyM1fId) || {};
  const rdyTx2f = (stRdyF.bitcoin.txs || []).find((t) => t.id === rdyM2fId) || {};
  const rdyShort1 = (rdyTx1f.txid || '').slice(0, 16);
  const rdyShort2 = (rdyTx2f.txid || '').slice(0, 16);
  check('readiness members: member 1 has a txid to shorten', rdyShort1.length === 16, rdyShort1);
  check('readiness members: member 2 has a txid to shorten', rdyShort2.length === 16, rdyShort2);
  const addRdySolo = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(8, 50000), label: 'Dom Ready Solo', trigger: { type: 'manual', params: {} } }) });
  check('readiness members: the standalone tx adds', addRdySolo.status === 201, 'status=' + addRdySolo.status);
  const addRdySoloJson = addRdySolo.status === 201 ? await addRdySolo.json() : {};
  const rdySoloId = (addRdySoloJson.tx || {}).id || null;
  const addRdySetF = await groupTxs({ label: 'Dom Ready Members', txIds: [rdyM1fId, rdyM2fId], trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } } });
  check('readiness members: the set creates', addRdySetF.status === 201, 'status=' + addRdySetF.status);
  const addRdySetFJson = addRdySetF.status === 201 ? await addRdySetF.json() : {};
  const rdySetFId = (addRdySetFJson.set || {}).id || null;
  await rerender(appJs);
  const rbMembers = readinessBlock('Dom Ready Members');
  check('readiness members: ONE header headed by the set label', !!rbMembers, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness members: the header pill reads armed',
    !!rbMembers && rbMembers.status === 'armed', rbMembers ? rbMembers.status : 'no block');
  check('readiness members: the header state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbMembers && rbMembers.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbMembers ? rbMembers.state : 'no block');
  check('readiness members: the header carries NO fee pill',
    !!rbMembers && rbMembers.headFee === '', rbMembers ? 'fee=' + rbMembers.headFee : 'no block');
  const rdyLines = readinessMembers('Dom Ready Members');
  check('readiness members: exactly 2 member lines under the header',
    !!rdyLines && rdyLines.length === 2, rdyLines ? 'got ' + rdyLines.length : 'no lines');
  check('readiness members: member 1 line reads "Tx 1 — <first 16 of txid>…"',
    !!rdyLines && rdyLines[0].left === 'Tx 1 \u2014 ' + rdyShort1 + '\u2026', rdyLines ? rdyLines[0].left : 'no lines');
  check('readiness members: member 1 line reads its amount (0.001 BTC)',
    !!rdyLines && rdyLines[0].amt === '0.001 BTC', rdyLines ? rdyLines[0].amt : 'no lines');
  check('readiness members: member 2 line reads "Tx 2 — <first 16 of txid>…"',
    !!rdyLines && rdyLines[1].left === 'Tx 2 \u2014 ' + rdyShort2 + '\u2026', rdyLines ? rdyLines[1].left : 'no lines');
  check('readiness members: member 2 line reads its amount (0.0025 BTC)',
    !!rdyLines && rdyLines[1].amt === '0.0025 BTC', rdyLines ? rdyLines[1].amt : 'no lines');
  // The short txid opens the full one in the TXID pop-out.
  check('readiness members: each short txid is a link', !!rdyLines && rdyLines.every((l) => l.link), '');
  if (rdyLines && rdyLines[0].link) {
    rdyLines[0].link.click();
    check('readiness members: tapping it opens the TXID pop-out with the full txid',
      els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Transaction ID'
      && (els['modal-details'].innerHTML || '').indexOf(rdyShort1) !== -1,
      els['confirm-title'].textContent);
    els['confirm-cancel'].click();
  }
  check('readiness members: member lines are label span + amount span (plus a fee pill when known)',
    !!rdyLines && rdyLines.every((l) => l.kids === 2), rdyLines ? rdyLines.map((l) => l.kids).join(',') : 'no lines');
  check('readiness members: member lines carry no status pill (a fee pill only)',
    !!rdyLines && rdyLines.every((l) => !l.hasPill), rdyLines ? rdyLines.map((l) => l.hasPill).join(',') : 'no lines');
  check('readiness members: the left span is the label class, the right span the amount class',
    !!rdyLines && rdyLines.every((l) => l.leftCls === 'readiness-tx-member-label' && l.amtCls === 'readiness-tx-member-amt'),
    rdyLines ? rdyLines.map((l) => l.leftCls + '/' + l.amtCls).join(',') : 'no lines');
  // Right alignment is CSS (flex-shrink: 0 after a flexible label).
  const cssRdyF = await realFetch(BASE + '/style.css').then((r) => r.text());
  check('readiness members: the amount span is pinned right (flex-shrink: 0 in its CSS rule)',
    /\.readiness-tx-member-amt\s*\{[^}]*flex-shrink:\s*0/.test(cssRdyF), '');
  check('readiness members: the label span takes the free space (flex: 1 1 auto in its CSS rule)',
    /\.readiness-tx-member-label\s*\{[^}]*flex:\s*1 1 auto/.test(cssRdyF), '');
  check('readiness members: NO "Untitled" text anywhere in the readiness list',
    !((readinessBlocks() || []).map((b) => b.label + ' ' + b.state).join(' ')
      + ' ' + ((rdyLines || []).map((l) => l.left + ' ' + l.amt).join(' '))).includes('Untitled'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  const rbSolo = readinessBlock('Dom Ready Solo');
  check('readiness members: the standalone tx keeps its own single row',
    !!rbSolo && rbSolo.status === 'armed', rbSolo ? rbSolo.status : 'no block');
  // Disarm behind an open modal: the tick patches the header and member
  // lines in place.
  const rdyFRowEl = (els['readiness-txs'].children || []).find((c) => c.dataset && c.dataset.setId === rdySetFId);
  check('readiness members: the set row element exists', !!rdyFRowEl, '');
  const rdyFLineEls = (rdyFRowEl ? rdyFRowEl.children : []).filter((c) => (c.className || '').split(' ').includes('readiness-tx-member'));
  check('readiness members: the two member line elements exist',
    rdyFLineEls.length === 2, 'got ' + rdyFLineEls.length);
  els['btn-btc-add-open'].click();
  check('readiness members: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disRdyF = await fetch('/api/bitcoin/sets/' + rdySetFId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('readiness members: the set disarms', disRdyF.status === 200, 'status=' + disRdyF.status);
  await sleep26(11000);
  const tickRdyF = liveTickFn();
  check('readiness members: the app registers a 1-second live timer', !!tickRdyF, '');
  if (tickRdyF) await tickRdyF();
  check('readiness members: the tick patches the set row in place (same element, no rebuild)',
    !!rdyFRowEl && (els['readiness-txs'].children || []).indexOf(rdyFRowEl) !== -1, '');
  const rbMembersAfter = readinessBlock('Dom Ready Members');
  check('readiness members: after the tick the header pill reads unarmed',
    !!rbMembersAfter && rbMembersAfter.status === 'unarmed', rbMembersAfter ? rbMembersAfter.status : 'no block');
  const rdyLinesAfter = readinessMembers('Dom Ready Members');
  check('readiness members: after the tick the member lines are the SAME elements (patched, not rebuilt)',
    !!rdyLinesAfter && rdyLinesAfter.length === 2
    && (rdyFRowEl.children || []).filter((c) => (c.className || '').split(' ').includes('readiness-tx-member')).every((c, i) => c === rdyFLineEls[i]),
    rdyLinesAfter ? 'got ' + rdyLinesAfter.length : 'no lines');
  check('readiness members: after the tick member 1 line text is unchanged',
    !!rdyLinesAfter && rdyLinesAfter[0].left === 'Tx 1 \u2014 ' + rdyShort1 + '\u2026' && rdyLinesAfter[0].amt === '0.001 BTC',
    rdyLinesAfter ? rdyLinesAfter[0].left + ' / ' + rdyLinesAfter[0].amt : 'no lines');
  check('readiness members: after the tick member 2 line text is unchanged',
    !!rdyLinesAfter && rdyLinesAfter[1].left === 'Tx 2 \u2014 ' + rdyShort2 + '\u2026' && rdyLinesAfter[1].amt === '0.0025 BTC',
    rdyLinesAfter ? rdyLinesAfter[1].left + ' / ' + rdyLinesAfter[1].amt : 'no lines');
  check('readiness members: after the tick member lines still carry no status pill',
    !!rdyLinesAfter && rdyLinesAfter.every((l) => !l.hasPill), rdyLinesAfter ? rdyLinesAfter.map((l) => l.hasPill).join(',') : 'no lines');
  check('readiness members: after the tick still exactly 2 member lines (none duplicated, none resurrected)',
    !!rdyLinesAfter && rdyLinesAfter.length === 2, rdyLinesAfter ? 'got ' + rdyLinesAfter.length : 'no lines');
  els['set-modal-x'].click();
  check('readiness members: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  if (rdySetFId) {
    const delRdySetF = await fetch('/api/bitcoin/sets/' + rdySetFId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness members: the set deletes', delRdySetF.status === 200, 'status=' + delRdySetF.status);
  }
  for (const id of [rdySoloId]) {
    if (!id) continue;
    const delRdyF = await deleteTx(id);
    check('readiness members: fixture tx removed', delRdyF.status === 200, 'status=' + delRdyF.status);
  }
  await rerender(appJs);
  check('readiness members: the set row is gone after the delete', !readinessBlock('Dom Ready Members'), '');
  // A set with every member stale gets no readiness card.
  const addStaleR1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(0, 440008), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: all-stale member 1 adds (FINNEY:0)', addStaleR1.status === 201, 'status=' + addStaleR1.status);
  const addStaleR1Json = addStaleR1.status === 201 ? await addStaleR1.json() : {};
  const staleR1Id = (addStaleR1Json.tx || {}).id || null;
  const addStaleR2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(0, 440009), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: all-stale member 2 adds (FINNEY:0)', addStaleR2.status === 201, 'status=' + addStaleR2.status);
  const addStaleR2Json = addStaleR2.status === 201 ? await addStaleR2.json() : {};
  const staleR2Id = (addStaleR2Json.tx || {}).id || null;
  const addStaleRSet = await groupTxs({ label: 'Dom Ready Stale Set', txIds: [staleR1Id, staleR2Id], trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } } });
  check('readiness members: the all-stale set creates', addStaleRSet.status === 201, 'status=' + addStaleRSet.status);
  const addStaleRSetJson = addStaleRSet.status === 201 ? await addStaleRSet.json() : {};
  const staleRSetId = (addStaleRSetJson.set || {}).id || null;
  const dryStaleR = await fetch('/api/broadcast/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId: staleRSetId }) });
  check('readiness members: the all-stale set dry-run runs', dryStaleR.status === 200, 'status=' + dryStaleR.status);
  await rerender(appJs);
  check('readiness members: NO readiness card for the all-stale set',
    !readinessBlock('Dom Ready Stale Set'), (readinessBlocks() || []).map((b) => b.label).join(','));
  if (staleRSetId) {
    const delStaleRSet = await fetch('/api/bitcoin/sets/' + staleRSetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness members: the all-stale set deletes', delStaleRSet.status === 200, 'status=' + delStaleRSet.status);
  }
  await rerender(appJs);

  // --- 28g. warnings name a member as '"<set label>" - Tx #' ---
  // Two members and a labelled standalone sharing FINNEY:9. 11 s sleep as
  // in §28e.
  const addWarnM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(9, 100000), trigger: { type: 'manual', params: {} } }) });
  check('warnings name members: label-less member 1 adds', addWarnM1.status === 201, 'status=' + addWarnM1.status);
  const addWarnM1Json = addWarnM1.status === 201 ? await addWarnM1.json() : {};
  const warnM1Id = (addWarnM1Json.tx || {}).id || null;
  const addWarnM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(9, 250000), trigger: { type: 'manual', params: {} } }) });
  check('warnings name members: label-less member 2 adds', addWarnM2.status === 201, 'status=' + addWarnM2.status);
  const addWarnM2Json = addWarnM2.status === 201 ? await addWarnM2.json() : {};
  const warnM2Id = (addWarnM2Json.tx || {}).id || null;
  const addWarnSolo = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(9, 50000), label: 'Dom Warn Solo', trigger: { type: 'manual', params: {} } }) });
  check('warnings name members: the standalone sharing the input adds', addWarnSolo.status === 201, 'status=' + addWarnSolo.status);
  const addWarnSoloJson = addWarnSolo.status === 201 ? await addWarnSolo.json() : {};
  const warnSoloId = (addWarnSoloJson.tx || {}).id || null;
  const addWarnSet = await groupTxs({ label: 'Dom Warn Set', txIds: [warnM1Id, warnM2Id], trigger: { type: 'manual', params: {} } });
  check('warnings name members: the set creates', addWarnSet.status === 201, 'status=' + addWarnSet.status);
  const addWarnSetJson = addWarnSet.status === 201 ? await addWarnSet.json() : {};
  const warnSetId = (addWarnSetJson.set || {}).id || null;
  await rerender(appJs);
  const warnSetCard = cardByTitle('Dom Warn Set');
  const warnSetLines = warnLines(warnSetCard);
  check('warnings name members: the set carries 2 warning lines (one per member)',
    !!warnSetLines && warnSetLines.length === 2, warnSetLines ? 'got ' + warnSetLines.length : 'no lines');
  check('warnings name members: member 1 names the other member as "Dom Warn Set" - Tx 2',
    !!warnSetLines && warnSetLines[0].text === 'Shares an input with "Dom Warn Set" - Tx 2, "Dom Warn Solo": only one of them can confirm.',
    warnSetLines ? warnSetLines[0].text : 'no lines');
  check('warnings name members: member 2 names the other member as "Dom Warn Set" - Tx 1',
    !!warnSetLines && warnSetLines[1].text === 'Shares an input with "Dom Warn Set" - Tx 1, "Dom Warn Solo": only one of them can confirm.',
    warnSetLines ? warnSetLines[1].text : 'no lines');
  const warnSoloCard = cardByTitle('Dom Warn Solo');
  const warnSoloLines = warnLines(warnSoloCard);
  check('warnings name members: the standalone names both members by set + number',
    !!warnSoloLines && warnSoloLines.length === 1
    && warnSoloLines[0].text === 'Shares an input with "Dom Warn Set" - Tx 1, "Dom Warn Set" - Tx 2: only one of them can confirm.',
    warnSoloLines ? warnSoloLines.map((l) => l.text).join(' | ') : 'no lines');
  check('warnings name members: NO "Untitled" or "Unknown" in any warning line',
    !!warnSetLines && !!warnSoloLines
    && warnSetLines.concat(warnSoloLines).every((l) => l.text.indexOf('Untitled') === -1 && l.text.indexOf('Unknown') === -1),
    warnSetLines ? warnSetLines.map((l) => l.text).join(' | ') : 'no lines');
  // The tick leaves the warnings as they were.
  const warnElsBefore = warnLines(cardByTitle('Dom Warn Set'));
  els['btn-btc-add-open'].click();
  check('warnings name members: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disWarn = await fetch('/api/bitcoin/sets/' + warnSetId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('warnings name members: the set disarms', disWarn.status === 200, 'status=' + disWarn.status);
  await sleep26(11000);
  const tickWarn = liveTickFn();
  check('warnings name members: the app registers a 1-second live timer', !!tickWarn, '');
  if (tickWarn) await tickWarn();
  const warnLinesAfter = warnLines(cardByTitle('Dom Warn Set'));
  check('warnings name members: after the tick the warning lines read the same',
    !!warnLinesAfter && warnLinesAfter.length === 2
    && warnLinesAfter.every((l, i) => l.text === warnElsBefore[i].text),
    warnLinesAfter ? warnLinesAfter.map((l) => l.text).join(' | ') : 'no lines');
  check('warnings name members: after the tick still no "Untitled" or "Unknown" in the warnings',
    !!warnLinesAfter && warnLinesAfter.every((l) => l.text.indexOf('Untitled') === -1 && l.text.indexOf('Unknown') === -1),
    warnLinesAfter ? warnLinesAfter.map((l) => l.text).join(' | ') : 'no lines');
  els['set-modal-x'].click();
  check('warnings name members: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // A label-less standalone shows its short txid everywhere.
  const addWarnPlain = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(10, 60000), trigger: { type: 'manual', params: {} } }) });
  check('warnings sweep: label-less standalone adds', addWarnPlain.status === 201, 'status=' + addWarnPlain.status);
  const addWarnPlainJson = addWarnPlain.status === 201 ? await addWarnPlain.json() : {};
  const warnPlainId = (addWarnPlainJson.tx || {}).id || null;
  const addWarnBar = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(11, 60001), trigger: { type: 'checkin', params: { thresholdDays: 10 } } }) });
  check('warnings sweep: label-less check-in tx adds', addWarnBar.status === 201, 'status=' + addWarnBar.status);
  const addWarnBarJson = addWarnBar.status === 201 ? await addWarnBar.json() : {};
  const warnBarId = (addWarnBarJson.tx || {}).id || null;
  await rerender(appJs);
  const stWarn = await (await fetch('/api/state')).json();
  const plainTx = (stWarn.bitcoin.txs || []).find((t) => t.id === warnPlainId);
  const barTx = (stWarn.bitcoin.txs || []).find((t) => t.id === warnBarId);
  const plainShort = plainTx ? (plainTx.txid || '').slice(0, 16) + '…' : '';
  const barShort = barTx ? (barTx.txid || '').slice(0, 16) + '…' : '';
  check('warnings sweep: the label-less card title is its short txid',
    !!plainShort && !!cardByTitle(plainShort), plainShort || 'no txid');
  check('warnings sweep: the label-less tx keeps its own readiness row under its short txid',
    !!plainShort && !!readinessBlock(plainShort) && readinessBlock(plainShort).status === 'armed',
    plainShort ? JSON.stringify(readinessBlock(plainShort)) : 'no txid');
  check('warnings sweep: the label-less check-in tx gets a bar under its short txid',
    !!barShort && (checkinBars() || []).some((b) => b.label === barShort),
    JSON.stringify(checkinBars()));
  check('warnings sweep: no card title or bar reads "Untitled transaction"',
    !txCards().some((c) => cardTitle(c) === 'Untitled transaction')
    && !(checkinBars() || []).some((b) => b.label === 'Untitled transaction'),
    txCards().map((c) => cardTitle(c)).join(', '));
  if (warnSetId) {
    const delWarnSet = await fetch('/api/bitcoin/sets/' + warnSetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('warnings name members: the set deletes', delWarnSet.status === 200, 'status=' + delWarnSet.status);
  }
  for (const id of [warnSoloId, warnPlainId, warnBarId]) {
    if (!id) continue;
    const delWarn = await deleteTx(id);
    check('warnings name members: fixture tx removed', delWarn.status === 200, 'status=' + delWarn.status);
  }
  await rerender(appJs);
  check('warnings name members: the set card is gone after the delete', !cardByTitle('Dom Warn Set'), '');

  // --- 28h. the broadcast line follows the verdict ---
  // Four txs seeded broadcast: stale, dropped, unconfirmed, confirmed (3).
  // Green only for confirmed, amber for unconfirmed, red otherwise; the
  // stale line names the spender.
  function sentLineOf28h(card) {
    if (!card) return null;
    const stack = [card];
    while (stack.length) {
      const el = stack.pop();
      const cls = (el.className || '').split(' ');
      if ((cls.includes('tx-sent') || cls.includes('tx-warn') || cls.includes('tx-bad'))
        && (el.textContent || '').indexOf('Broadcast ') === 0) {
        return { el, cls: el.className, text: el.textContent || '' };
      }
      for (const c of (el.children || [])) stack.push(c);
    }
    return null;
  }
  const line28h = {};
  for (const [vout, value, label] of [[20, 113000, 'Dom Line Stale'], [21, 113001, 'Dom Line Dropped'],
      [22, 113002, 'Dom Line Unconf'], [23, 113003, 'Dom Line Conf']]) {
    const addL = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txHex: craftHex(vout, value), label, trigger: { type: 'manual', params: {} } }) });
    check('broadcast line: ' + label + ' adds', addL.status === 201, 'status=' + addL.status);
    if (addL.status === 201) line28h[label] = (await addL.json()).tx.id;
  }
  const lineNow28h = new Date().toISOString();
  const lineSt28h = await (await fetch('/api/state')).json();
  const lineTxid28h = {};
  for (const t of (lineSt28h.bitcoin.txs || [])) lineTxid28h[t.label] = t.txid || '';
  setDomTxFate('Dom Line Stale',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Stale'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Stale'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: false, checkedAt: lineNow28h,
      staleInput: { spentBy: 'aabbccdd', blockHeight: 899990 } });
  setDomTxFate('Dom Line Dropped',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Dropped'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Dropped'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: false, checkedAt: lineNow28h });
  setDomTxFate('Dom Line Unconf',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Unconf'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Unconf'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: true, checkedAt: lineNow28h });
  setDomTxFate('Dom Line Conf',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Conf'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Conf'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 3, blockHeight: 899997, found: true, checkedAt: lineNow28h });
  await rerender(appJs);
  const staleLine28h = sentLineOf28h(cardByTitle('Dom Line Stale'));
  check('broadcast line: the stale tx renders a sent line', !!staleLine28h, staleLine28h ? staleLine28h.text : 'no line');
  check('broadcast line: the stale line is red (tx-bad), not green',
    !!staleLine28h && staleLine28h.cls.split(' ').includes('tx-bad'), staleLine28h ? staleLine28h.cls : 'no line');
  check('broadcast line: the stale line names the spending transaction and its block, never "dropped"',
    !!staleLine28h && staleLine28h.text.indexOf('stale — input spent by aabbccdd (block 899,990)') !== -1
    && staleLine28h.text.indexOf('may have been dropped') === -1, staleLine28h ? staleLine28h.text : 'no line');
  check('broadcast line: the stale card pill still reads Failed (pill logic untouched)',
    !!cardByTitle('Dom Line Stale') && cardFaceText(cardByTitle('Dom Line Stale')).indexOf('Failed') !== -1,
    cardByTitle('Dom Line Stale') ? cardFaceText(cardByTitle('Dom Line Stale')) : 'no card');
  const droppedLine28h = sentLineOf28h(cardByTitle('Dom Line Dropped'));
  check('broadcast line: the plain not-found tx renders a sent line', !!droppedLine28h, droppedLine28h ? droppedLine28h.text : 'no line');
  check('broadcast line: the not-found line is red (tx-bad) and keeps the "dropped" wording',
    !!droppedLine28h && droppedLine28h.cls.split(' ').includes('tx-bad')
    && droppedLine28h.text.indexOf('may have been dropped from the mempool or replaced') !== -1,
    droppedLine28h ? droppedLine28h.cls + ' | ' + droppedLine28h.text : 'no line');
  const unconfLine28h = sentLineOf28h(cardByTitle('Dom Line Unconf'));
  check('broadcast line: the unconfirmed tx renders a sent line', !!unconfLine28h, unconfLine28h ? unconfLine28h.text : 'no line');
  check('broadcast line: the unconfirmed line is amber (tx-warn) with 0 confirmations',
    !!unconfLine28h && unconfLine28h.cls.split(' ').includes('tx-warn')
    && unconfLine28h.text.indexOf('0 confirmations — in the mempool, unconfirmed') !== -1,
    unconfLine28h ? unconfLine28h.cls + ' | ' + unconfLine28h.text : 'no line');
  const confLine28h = sentLineOf28h(cardByTitle('Dom Line Conf'));
  check('broadcast line: the confirmed tx renders a sent line', !!confLine28h, confLine28h ? confLine28h.text : 'no line');
  check('broadcast line: the confirmed line is green (tx-sent) with 3 confirmations',
    !!confLine28h && confLine28h.cls.split(' ').includes('tx-sent')
    && confLine28h.text.indexOf('3 confirmations') !== -1,
    confLine28h ? confLine28h.cls + ' | ' + confLine28h.text : 'no line');
  for (const label of ['Dom Line Stale', 'Dom Line Dropped', 'Dom Line Unconf', 'Dom Line Conf']) {
    if (!line28h[label]) continue;
    const delL = await deleteTx(line28h[label]);
    check('broadcast line: ' + label + ' removed', delL.status === 200, 'status=' + delL.status);
  }
  await rerender(appJs);

  // --- 28h2. a Slipstream submission: MARA's queue position on its line ---
  // Before MARA is first asked the line says it is waiting; once asked,
  // the position and how long ago (checked hourly).
  const addM28 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(25, 113005), label: 'Dom Line MARA', broadcastVia: 'slipstream', trigger: { type: 'manual', params: {} } }) });
  check('mara line: Dom Line MARA adds', addM28.status === 201, 'status=' + addM28.status);
  const addM28Json = addM28.status === 201 ? await addM28.json() : {};
  const m28 = addM28Json.tx || {};
  const sub28 = new Date(Date.now() - 2 * 3600000).toISOString();
  setDomTxFate('Dom Line MARA', { status: 'submitted-slipstream', kind: 'release', trigger: 'manual', txid: m28.txid, method: 'slipstream', submittedAt: sub28 }, null);
  await rerender(appJs);
  const maraLine0 = statusLineOf(cardByTitle('Dom Line MARA'));
  check('mara line: before MARA is asked, the line says it is waiting',
    /^Submitted to Slipstream \(MARA\) .+ — waiting for MARA to mine it\.$/.test(maraLine0), maraLine0 || 'no line');
  setDomTxFate('Dom Line MARA', { status: 'submitted-slipstream', kind: 'release', trigger: 'manual', txid: m28.txid, method: 'slipstream', submittedAt: sub28,
    mara: { position: 4, isNextBlock: false, last24hOdds: 0.3, last7dOdds: 0.9, checkedAt: new Date(Date.now() - 40 * 60000).toISOString() } }, null);
  await rerender(appJs);
  const maraLine1 = statusLineOf(cardByTitle('Dom Line MARA'));
  check('mara line: once asked, the line gives the queue position and when it was checked',
    /— #4 in MARA\u2019s queue, checked 40 min ago\.$/.test(maraLine1), maraLine1 || 'no line');
  check('mara line: no mined-odds percentage on the line', maraLine1.indexOf('%') === -1, maraLine1);
  if (m28.id) {
    const delM28 = await deleteTx(m28.id);
    check('mara line: Dom Line MARA removed', delM28.status === 200, 'status=' + delM28.status);
  }
  await rerender(appJs);

  // --- 28i. archived line shows the derived count ---
  // Past 6 confirmations the count is derived (900,000 - 899,993 + 1 = 8)
  // while the stored snapshot stays 7; wait for the poll to correct it.
  const addD28i = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(24, 113004), label: 'Dom Line Derived', trigger: { type: 'manual', params: {} } }) });
  check('broadcast line: Dom Line Derived adds', addD28i.status === 201, 'status=' + addD28i.status);
  const derivedId28i = addD28i.status === 201 ? (await addD28i.json()).tx.id : null;
  const derivedNow28i = new Date().toISOString();
  const derivedSt28i = await (await fetch('/api/state')).json();
  const derivedTxid28i = (derivedSt28i.bitcoin.txs || []).find((t) => t.label === 'Dom Line Derived');
  setDomTxFate('Dom Line Derived',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: derivedTxid28i ? derivedTxid28i.txid : '', method: 'mempool.space', broadcastedAt: derivedNow28i },
    { txid: derivedTxid28i ? derivedTxid28i.txid : '', broadcastedAt: derivedNow28i, method: 'mempool.space', confirmations: 7, blockHeight: 899993, found: true, checkedAt: derivedNow28i });
  await rerender(appJs);
  let derivedLine28i = null;
  for (let i = 0; i < 20; i++) {
    derivedLine28i = sentLineOf28h(cardByTitle('Dom Line Derived'));
    if (derivedLine28i && derivedLine28i.text.indexOf('8 confirmations') !== -1) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  check('broadcast line: the archived tx renders a sent line', !!derivedLine28i, derivedLine28i ? derivedLine28i.text : 'no line');
  check('broadcast line: the archived line shows the derived count (8), not the stored 7',
    !!derivedLine28i && derivedLine28i.text.indexOf('8 confirmations') !== -1
    && derivedLine28i.text.indexOf('7 confirmations') === -1,
    derivedLine28i ? derivedLine28i.text : 'no line');
  check('broadcast line: the derived line is still green (tx-sent)',
    !!derivedLine28i && derivedLine28i.cls.split(' ').includes('tx-sent'), derivedLine28i ? derivedLine28i.cls : 'no line');
  const derivedStored28i = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).bitcoin.txs.find((t) => t.label === 'Dom Line Derived');
  check('broadcast line: the stored snapshot is untouched (still 7, checkedAt still the seeded value)',
    !!derivedStored28i && (derivedStored28i.broadcasted || {}).confirmations === 7
    && (derivedStored28i.broadcasted || {}).checkedAt === derivedNow28i,
    derivedStored28i ? JSON.stringify(derivedStored28i.broadcasted) : 'no tx');
  if (derivedId28i) {
    const delD = await deleteTx(derivedId28i);
    check('broadcast line: Dom Line Derived removed', delD.status === 200, 'status=' + delD.status);
  }
  await rerender(appJs);

  // --- 29. save order, partial saves, the check-in confirm (0.8.30) ---
  // Every step of a save leaves the set no less safe than the result:
  // Add with several transactions creates the set unarmed and arms it
  // last; Edit saves the set before new transactions join it.
  const log29 = [];
  const fetch29 = global.fetch;
  let failHex29 = null; // an add of this hex answers a simulated server error
  global.fetch = (path, opts) => {
    const m = (opts && opts.method) || 'GET';
    if (failHex29 && path === '/api/bitcoin/txs' && m === 'POST' && opts.body.indexOf(failHex29) !== -1) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'simulated failure' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    }
    if (m !== 'GET' && !/\/api\/settings$/.test(path) && path !== '/api/bitcoin/txs/preview') log29.push({ m, path, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return fetch29(path, opts);
  };
  const steps29 = () => log29.map((x) => x.m + ' ' + x.path.replace(/\/[a-z]+_[0-9a-f]+$/, '/:id'));
  els['btn-btc-add-open'].click();
  document.getElementById('set-label').value = 'Dom Order Set';
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(1, 460001);
  addHex(1).value = craftHex(2, 460002);
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('save order: Add with two creates the set unarmed, adds the second, then arms it',
    JSON.stringify(steps29()) === JSON.stringify(['POST /api/bitcoin/txs', 'POST /api/bitcoin/txs', 'PUT /api/bitcoin/sets/:id'])
    && log29[0].body.enabled === false && log29[2].body.enabled === true && !!log29[2].body.trigger, JSON.stringify(log29));
  const st29 = await (await fetch('/api/state')).json();
  const set29 = (st29.bitcoin.sets || []).find((x) => x.label === 'Dom Order Set');
  check('save order: the set ends armed with both transactions', !!set29 && set29.enabled === true && set29.txIds.length === 2, JSON.stringify(set29));
  log29.length = 0;
  await rerender(appJs);
  const card29 = listCards('active').find((c) => cardTitle(c) === 'Dom Order Set');
  if (card29) cardButton(card29, 'Edit').click();
  els['set-enabled'].checked = false;
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(3, 460003);
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('save order: Edit saves the set (disarmed) before the new transaction joins',
    JSON.stringify(steps29()) === JSON.stringify(['PUT /api/bitcoin/sets/:id', 'POST /api/bitcoin/txs'])
    && log29[0].body.enabled === false, JSON.stringify(log29));
  const st29b = await (await fetch('/api/state')).json();
  const set29b = (st29b.bitcoin.sets || []).find((x) => x.label === 'Dom Order Set');
  check('save order: the set ends unarmed with three transactions', !!set29b && set29b.enabled === false && set29b.txIds.length === 3, JSON.stringify(set29b));
  // An invalid entry is caught by the check before anything is saved.
  log29.length = 0;
  els['btn-btc-add-open'].click();
  document.getElementById('set-label').value = 'Dom Partial Set';
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(4, 460004);
  addHex(1).value = 'abcd';
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: an invalid transaction stops the save in the popup (nothing sent)',
    els['set-modal'].classList.contains('open') && els['set-msg'].textContent.indexOf('invalid transaction') !== -1 && log29.length === 0,
    els['set-msg'].textContent + ' ' + JSON.stringify(steps29()));
  // A failure part way (here the server refusing the second add) closes
  // the popup and says what was stored.
  addHex(1).value = craftHex(5, 460014);
  failHex29 = addHex(1).value;
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  failHex29 = null;
  check('partial save: the popup closes', !els['set-modal'].classList.contains('open'), '');
  check('partial save: the list message says 1 of 2 was added and to use Edit for the rest',
    els['btc-all-msg'].textContent.indexOf('Added 1 of 2 transactions') !== -1 && els['btc-all-msg'].textContent.indexOf('Use Edit to add the rest') !== -1,
    els['btc-all-msg'].textContent);
  const st29c = await (await fetch('/api/state')).json();
  const set29c = (st29c.bitcoin.sets || []).find((x) => x.label === 'Dom Partial Set');
  check('partial save: the set holds the one that was added, unarmed (it was to be armed last)',
    !!set29c && set29c.txIds.length === 1 && set29c.enabled === false, JSON.stringify(set29c));
  // Replacing a set's only transaction: the set is saved unarmed, the new
  // one joins, then the old one goes and the set is armed in the last step.
  els['btn-btc-add-open'].click();
  document.getElementById('set-label').value = 'Dom Replace Set';
  addHex(0).value = craftHex(7, 460007);
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  const st29r = await (await fetch('/api/state')).json();
  const set29r = (st29r.bitcoin.sets || []).find((x) => x.label === 'Dom Replace Set');
  const old29r = set29r ? set29r.txIds[0] : null;
  await rerender(appJs);
  const card29r = listCards('active').find((c) => cardTitle(c) === 'Dom Replace Set');
  if (card29r) cardButton(card29r, 'Edit').click();
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(8, 460008);
  const box29r = els['set-members-list'].children[0];
  box29r.children[0].children[1].click();
  log29.length = 0;
  els['btn-set-save'].click();
  check('replace: deleting the only transaction asks first',
    els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Delete a transaction?', els['confirm-title'].textContent);
  els['confirm-proceed'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('replace: saved unarmed, the new one joins, then the old one goes and it is armed last',
    JSON.stringify(steps29()) === JSON.stringify(['PUT /api/bitcoin/sets/:id', 'POST /api/bitcoin/txs', 'PUT /api/bitcoin/sets/:id'])
    && log29[0].body.enabled === false && !('txIds' in log29[0].body)
    && log29[2].body.enabled === true && Array.isArray(log29[2].body.txIds) && log29[2].body.txIds.length === 1 && log29[2].body.txIds[0] !== old29r,
    JSON.stringify(log29));
  const st29r2 = await (await fetch('/api/state')).json();
  const set29r2 = (st29r2.bitcoin.sets || []).find((x) => x.label === 'Dom Replace Set');
  check('replace: the set ends armed with only the new transaction',
    !!set29r2 && set29r2.enabled === true && set29r2.txIds.length === 1 && set29r2.txIds[0] !== old29r
    && !(st29r2.bitcoin.txs || []).some((t) => t.id === old29r), JSON.stringify(set29r2));
  // Before saving, new transactions are checked: one already stored stops
  // the save in the popup; one spending the same coins asks first.
  const prev29 = 'ef'.repeat(32);
  const craftPrev29 = (vout, value) => craftHex(vout, value, prev29);
  const addDup29 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftPrev29(0, 470001), label: 'Dom Coins A', trigger: { type: 'manual', params: {} } }) });
  check('pre-save check: a fixture tx adds', addDup29.status === 201, 'status=' + addDup29.status);
  await rerender(appJs);
  log29.length = 0;
  els['btn-btc-add-open'].click();
  addHex(0).value = craftPrev29(0, 470001);
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: an already-stored transaction stops the save in the popup (nothing sent)',
    els['set-modal'].classList.contains('open') && els['set-msg'].textContent.indexOf('is already stored as "Dom Coins A"') !== -1
    && !log29.some((x) => x.path === '/api/bitcoin/txs' || x.path.indexOf('/api/bitcoin/sets/') === 0), els['set-msg'].textContent + ' ' + JSON.stringify(steps29()));
  addHex(0).value = craftPrev29(0, 470002);
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: one spending the same coins asks first',
    els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Spends the same coins as another transaction?'
    && els['confirm-body'].textContent.indexOf('"Dom Coins A"') !== -1, els['confirm-body'].textContent);
  els['confirm-cancel'].click();
  check('pre-save check: Cancel keeps the popup open with nothing added',
    els['set-modal'].classList.contains('open') && !log29.some((x) => x.path === '/api/bitcoin/txs'), JSON.stringify(steps29()));
  els['btn-set-save'].click();
  await waitForRender();
  els['confirm-proceed'].click();
  await waitForRender();
  const st29s = await (await fetch('/api/state')).json();
  check('pre-save check: Add anyway adds it', !els['set-modal'].classList.contains('open')
    && (st29s.bitcoin.txs || []).filter((t) => t.totalOutSats === '470001' || t.totalOutSats === '470002').length === 2, '');
  for (const t of (st29s.bitcoin.txs || []).filter((x) => x.totalOutSats === '470001' || x.totalOutSats === '470002')) await deleteTx(t.id);
  global.fetch = fetch29;
  // The check-in confirm shows only when the set ends up armed (the
  // server resets nothing for an unarmed one). The page clock is moved 34
  // days on, so a 35-day rule is in its danger zone.
  const now29 = Date.now;
  Date.now = () => now29() + 34 * 86400000;
  try {
    els['btn-btc-add-open'].click();
    addHex(0).value = craftHex(5, 460005);
    els['set-enabled'].checked = false;
    els['btn-set-save'].click();
    await waitForRender();
    await acceptSharedCoins();
    check('check-in confirm: none when adding unarmed', !els['confirm-modal'].classList.contains('open'),
      els['confirm-title'] && els['confirm-title'].textContent);
    els['btn-btc-add-open'].click();
    addHex(0).value = craftHex(6, 460006);
    els['btn-set-save'].click();
    await waitForRender();
    await acceptSharedCoins();
    check('check-in confirm: asked when adding armed', els['confirm-modal'].classList.contains('open')
      && els['confirm-title'].textContent === 'Reset your check-in?', els['confirm-title'] && els['confirm-title'].textContent);
    check('check-in confirm: no "armed by default" wording', elText(els['confirm-modal']).indexOf('armed by default') === -1, elText(els['confirm-modal']));
    els['confirm-cancel'].click();
    els['btn-set-cancel'].click();
  } finally { Date.now = now29; }
  const st29d = await (await fetch('/api/state')).json();
  for (const x of (st29d.bitcoin.sets || []).filter((y) => /^Dom (Order|Partial|Replace) Set$/.test(y.label) || (y.txIds.length === 1 && (st29d.bitcoin.txs || []).some((t) => t.id === y.txIds[0] && t.totalOutSats === '460005')))) {
    const d29 = await fetch('/api/bitcoin/sets/' + x.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('save order: fixture set removed', d29.status === 200, 'status=' + d29.status);
  }
  await rerender(appJs);

  // Restore the seeded state for the width check.
  const cad60 = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checkCadenceSeconds: 60 }) });
  check('live view: the check cadence restores to 60s', cad60.status === 200, 'status=' + cad60.status);
  const reP26 = await putTx(domPrice26.id, { enabled: true });
  check('live view: Dom Price re-arms', reP26.status === 200, 'status=' + reP26.status);
  const reOr26 = await putTx(domOr26.id, { enabled: true });
  check('live view: Dom Rules OR re-arms (stub price back to $98,200, so its price rule watches)', reOr26.status === 200, 'status=' + reOr26.status);
  if (liveNewId) {
    const delLive = await deleteTx(liveNewId);
    check('live view: the Dom Live New tx is removed', delLive.status === 200, 'status=' + delLive.status);
  }
  await rerender(appJs);

  // (0.8.8) Re-seed the finite grace §25 resumed: the width check
  // measures the grace card at 390px, so it must be visible.
  setDomGrace({ graceUntil: new Date(Date.now() + 7 * 86400000).toISOString(), triggeredAt: new Date().toISOString(), offlineGapDays: 8 });
  await rerender(appJs);
  check('live view: a finite grace is left active for the width check',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);

  console.log();
  console.log('FAILURES: ' + failures.length + (failures.length ? ' ' + JSON.stringify(failures) : ' (none)'));
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error('SHIM ERROR:', e); process.exit(1); });
