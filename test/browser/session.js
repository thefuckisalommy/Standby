// What every browser driver shares: Chromium, a PASS/FAIL count, uncaught
// page errors counted as failures, a time limit (PAGE_TIMEOUT_S, default
// 600 s) and the browser closed on every way out.
//   const s = await session();  s.watch(page);  s.check(name, ok, detail);
//   await s.finish();           (prints FAILURES: N and exits)
'use strict';
const { chromium, devices } = require('playwright');

async function session(prefix = '') {
  const failures = [];
  const browser = await chromium.launch();
  let done = false;
  let timer = null;
  async function finish(extra) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (extra) { console.log(extra); failures.push(extra.split('\n')[0]); }
    try { await browser.close(); } catch (e) { /* already gone */ }
    console.log();
    console.log('FAILURES: ' + failures.length + (failures.length ? ' ' + JSON.stringify(failures) : ' (none)'));
    process.exit(failures.length ? 1 : 0);
  }
  const limit = Number(process.env.PAGE_TIMEOUT_S || 600);
  timer = setTimeout(() => finish('RUNNER TIMEOUT: no result after ' + limit + ' s'), limit * 1000);
  return {
    browser,
    devices,
    check(name, cond, detail) {
      console.log((cond ? 'PASS' : 'FAIL') + ' - ' + prefix + name + (cond ? '' : ' | ' + String(detail).slice(0, 200)));
      if (!cond) failures.push(prefix + name);
    },
    // Failures already printed elsewhere (the in-page checks).
    failed(names) { failures.push(...names); },
    // An uncaught error in this page (or its frames) fails the run.
    watch(page) {
      page.on('pageerror', (e) => {
        console.log('PAGE ERROR: ' + e.message);
        failures.push('page error: ' + e.message);
      });
      return page;
    },
    finish,
  };
}

module.exports = session;
