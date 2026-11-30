// Runs page checks in real Chromium. The checks live in this folder and
// run in a test page on the app's own origin; the app itself loads in a
// same-origin frame, so a check can reload it (a real page load) and keep
// going. Timers in the app frame are captured, not scheduled, so checks
// fire the 1-second tick by hand.
//   node test/page/run.js <base url> <data dir> <check file>...
// Prints PASS/FAIL per check and FAILURES: N; exits 1 on any failure.
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [BASE, DATA_DIR, ...FILES] = process.argv.slice(2);
if (!BASE || !DATA_DIR || !FILES.length) {
  console.error('usage: node test/page/run.js <base url> <data dir> <check file>...');
  process.exit(2);
}
const HERE = __dirname;
const STATE = path.join(DATA_DIR, 'state.json');
const APP_VERSION = require('../../standby/package.json').version;

// In the app frame only: capture timers, count fetches in flight, and add
// test-only helpers to elements (kids: the children as an array; fire: an
// event by name; a marker when scrolled into view).
function appFrameSetup() {
  if (window === window.top) return;
  window.__intervals = [];
  window.setInterval = (fn, ms) => { window.__intervals.push({ fn, ms }); return window.__intervals.length; };
  window.clearInterval = () => {};
  const f = window.fetch.bind(window);
  window.__inflight = 0;
  window.fetch = (...a) => {
    window.__inflight++;
    // A check may stand in for the server (kept on the test page, so it
    // lasts across reloads): hook(path, opts, realFetch).
    const hook = window.top.__appFetchHook;
    const p = hook ? hook(a[0], a[1], f) : f(...a);
    const done = () => { window.__inflight--; };
    p.then(done, done);
    return p;
  };
  Object.defineProperty(Element.prototype, 'kids', { get() { return Array.from(this.children); } });
  Element.prototype.fire = function (name) { this.dispatchEvent(new Event(name, { bubbles: true })); };
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { this.__scrolledIntoView = true; return scroll.apply(this, a); };
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    timezoneId: process.env.TZ || undefined,
  });
  const page = await context.newPage();
  await page.addInitScript(appFrameSetup);
  // The test page and the check files, served on the app's origin.
  const scripts = ['harness.js', ...FILES.map((f) => path.basename(f))];
  await page.route(BASE + '/__checks/**', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/__checks/', '');
    if (name === '') {
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><title>checks</title>'
          + '<iframe id="app" src="/" style="width:1280px;height:880px;border:0"></iframe>'
          + '<script>window.APP_VERSION = ' + JSON.stringify(APP_VERSION) + ';</script>'
          + scripts.map((s) => '<script src="/__checks/' + s + '"></script>').join('')
          + '<script>runChecks();</script>',
      });
    }
    if (!scripts.includes(name)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(HERE, name), 'utf8') });
  });
  // What the page cannot do itself: the data file, and calls to the stubs
  // (another origin).
  await page.exposeFunction('readStateText', () => fs.readFileSync(STATE, 'utf8'));
  await page.exposeFunction('writeStateText', (s) => { fs.writeFileSync(STATE, s); });
  await page.exposeFunction('unlinkHeartbeat', () => { try { fs.unlinkSync(path.join(DATA_DIR, 'heartbeat.json')); } catch (e) { /* none yet */ } });
  await page.exposeFunction('nodeFetch', async (url, opts) => {
    const r = await fetch(url, opts || {});
    return { status: r.status, body: await r.text() };
  });
  // A check file may come with <name>.node.js: functions the page calls
  // for what only Node can do (restart the app, break its files).
  for (const f of FILES) {
    const hooks = f.replace(/\.js$/, '.node.js');
    if (!fs.existsSync(hooks)) continue;
    for (const [name, fn] of Object.entries(require(path.resolve(hooks))(page))) await page.exposeFunction(name, fn);
  }
  let result = null;
  const finished = new Promise((resolve) => page.exposeFunction('checksDone', (r) => { result = r; resolve(); }));
  page.on('console', (m) => console.log(m.text()));
  page.on('pageerror', (e) => console.log('PAGE ERROR:', e.message));
  await page.goto(BASE + '/__checks/');
  await finished;
  await browser.close();
  if (result.error) console.log('CHECK SCRIPT ERROR:', result.error);
  console.log();
  console.log('FAILURES: ' + result.failures.length + (result.failures.length ? ' ' + JSON.stringify(result.failures) : ' (none)'));
  process.exit(result.failures.length || result.error ? 1 : 0);
})().catch((e) => { console.error('RUNNER ERROR:', e); process.exit(1); });
