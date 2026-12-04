// In-page harness for the page checks (see run.js). The app runs in the
// #app frame; els, doc() and appWin() read whatever page it shows now, so
// they stay right across reloads.
'use strict';
const BASE = location.origin;
const failures = [];
const sections = [];
function appFrame() { return document.getElementById('app'); }
function appWin() { return appFrame().contentWindow; }
function doc() { return appFrame().contentDocument; }
// The app's elements by id.
const els = new Proxy({}, { get: (_, id) => (typeof id === 'string' ? doc().getElementById(id) : undefined) });
// The app frame's globals (its fetch, Date, captured timers).
const global = new Proxy({}, {
  get: (_, k) => appWin()[k],
  set: (_, k, v) => { appWin()[k] = v; return true; },
});
function check(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (cond ? '' : ' | ' + String(detail).slice(0, 200)));
  if (!cond) failures.push(name);
}
// An element's own text when it has any (a label with a child pill reads
// as the label), else all the text inside it.
function elText(el) {
  if (!el) return '';
  const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.data).join('');
  return own.trim() ? own : el.textContent || '';
}
// Calls to another origin (the stubs) go through the runner.
async function realFetch(url, opts) {
  if (url.startsWith(BASE)) return fetch(url, opts);
  const r = await nodeFetch(url, opts ? { method: opts.method, headers: opts.headers, body: opts.body } : {});
  return new Response(r.body, { status: r.status });
}
// The page's scripts, in the order index.html loads them, as one text
// (for checks on the page's wording).
async function pageScript() {
  const idx = await fetch('/').then((r) => r.text());
  const srcs = [...idx.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  if (!srcs.length) throw new Error('no page scripts in index.html');
  return (await Promise.all(srcs.map((s) => fetch(s).then((r) => r.text())))).join('\n');
}
// The load-failure notice main.js puts first in <main>, or undefined.
function loadError() {
  const d = doc();
  const n = d && d.querySelector('main > .notice.bad');
  return n && /^Could not load Standby state/.test(n.textContent) ? n.textContent : undefined;
}
function tabButton(name) { return doc().querySelector('#tabs button[data-tab="' + name + '"]'); }
// A fingerprint of the app's page; equal 50 ms apart means a render has
// settled.
function renderFingerprint() {
  const d = doc();
  if (!d || !d.body) return null;
  const fields = Array.from(d.querySelectorAll('input, select, textarea'))
    .map((e) => (e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? '1' : '0') : e.value));
  return d.body.innerHTML + '\u0001' + fields.join('\u0002');
}
// The boot render is done when the app has state (S, set in
// applyFullLoad), showed the state-error view, posted a load-failure
// notice, or is asking to log in; the skeleton satisfies none of these.
function bootRendered() {
  const w = appWin();
  if (!w) return false;
  if (w.S != null) return true;
  if (w.stateErrorShown) return true;
  if (loadError()) return true;
  const m = doc() && doc().getElementById('login-modal');
  return !!m && m.classList.contains('open');
}
// Wait until no fetch is in flight and the page is stable for one 50 ms
// sample — and the app has actually rendered (the skeleton is stable too,
// so fingerprint equality alone can't tell it from a finished render). A
// page that has not settled within deadlineMs fails a check naming the
// section and the caller.
let currentSection = '';
async function waitForRender(deadlineMs = 900) {
  const end = Date.now() + deadlineMs;
  let prev = null;
  while (Date.now() < end) {
    if (bootRendered()) {
      const fp = appWin().__inflight === 0 ? renderFingerprint() : null;
      if (fp !== null && fp === prev) return;
      if (fp !== null) prev = fp;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  const caller = (new Error().stack.split('\n')[2] || '').trim().replace(/^at /, '').replace(location.origin + '/__checks/', '');
  check('the page settles within ' + deadlineMs + ' ms (' + currentSection + ', ' + caller + ')', false,
    'fetches in flight: ' + appWin().__inflight);
}
// Page loads of the app so far, and a wait for the next one after a
// count (true when it came within ms).
let appLoads = 0;
appFrame().addEventListener('load', () => { appLoads++; });
async function waitForLoad(since, ms = 5000) {
  const end = Date.now() + ms;
  while (appLoads === since && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return appLoads !== since;
}
// A real page load of the app.
async function rerender() {
  await new Promise((resolve) => {
    appFrame().addEventListener('load', resolve, { once: true });
    appWin().location.reload();
  });
  await waitForRender(3000);
}
function fireChange(el) { el.dispatchEvent(new Event('change', { bubbles: true })); }
function fireInput(el) { el.dispatchEvent(new Event('input', { bubbles: true })); }
// Open or close a <details> and wait for its toggle event.
async function toggleDetails(el, open) {
  if (el.open === open) return;
  const seen = new Promise((r) => el.addEventListener('toggle', r, { once: true }));
  el.open = open;
  await seen;
}
async function readState() { return JSON.parse(await readStateText()); }
async function writeState(st) { await writeStateText(JSON.stringify(st, null, 2) + '\n'); }
// Transactions shaped like helpers.craft: 1 input, 1 P2PKH output.
const FINNEY = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';
function hexLE(n, bytes) {
  let b = BigInt(n);
  let s = '';
  for (let i = 0; i < bytes; i++) { s += (b & 0xffn).toString(16).padStart(2, '0'); b >>= 8n; }
  return s;
}
function revHex(h) { return h.match(/../g).reverse().join(''); }
const P2PKH = '76a914' + '00'.repeat(20) + '88ac';
function craftHex(vout, value, prevTxid) {
  return '01000000' + '01' + revHex(prevTxid || FINNEY) + hexLE(vout, 4) + '0151' + 'ffffffff'
    + '01' + hexLE(value, 8) + '19' + P2PKH + '00000000';
}
// Like craftHex with a locktime and sequence 0; above the stub tip
// (900000) it dry-runs as timelocked.
function craftLocktimeHex(vout, locktime, value) {
  return '01000000' + '01' + revHex(FINNEY) + hexLE(vout, 4) + '0151' + '00000000'
    + '01' + hexLE(value, 8) + '19' + P2PKH + hexLE(locktime, 4);
}
// Each check file adds its sections; runChecks runs them in order once the
// app has loaded.
function section(name, fn) { sections.push({ name, fn }); }
async function runChecks() {
  let error = null;
  try {
    if (!doc() || doc().readyState !== 'complete') await new Promise((r) => appFrame().addEventListener('load', r, { once: true }));
    await waitForRender(3000);
    for (const s of sections) { currentSection = s.name; await s.fn(); }
  } catch (e) {
    error = (e && e.stack) || String(e);
  }
  await checksDone({ failures, error });
}
