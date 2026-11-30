// Node side of error_screen.js: stop, break and restart the error-phase
// app (by exact PID, never pkill), and fail one page load of the state.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

module.exports = (page) => {
  const DATA = process.env.ERR_DATA;
  const STUB_P = process.env.ERR_STUB_P || '18265';
  let appPid = process.env.ERR_APP_PID ? Number(process.env.ERR_APP_PID) : null;
  return {
    stopApp() {
      if (appPid) { try { process.kill(appPid, 'SIGTERM'); } catch (e) { /* already gone */ } }
      appPid = null;
    },
    startApp() {
      const env = Object.assign({}, process.env, {
        PORT: String(process.env.ERR_PORT || '3468'),
        DATA_DIR: DATA,
        CHECKIN_DIR: process.env.ERR_CHECKIN,
        SLIPSTREAM_API_URL: 'http://127.0.0.1:' + STUB_P,
        PRICE_API_URL: 'http://127.0.0.1:' + STUB_P,
      });
      appPid = spawn('node', ['server.js'], { cwd: process.env.ERR_APP_DIR, env, stdio: 'ignore' }).pid;
    },
    corruptState() {
      fs.writeFileSync(path.join(DATA, 'state.json'), 'GARBAGE');
      for (const f of fs.readdirSync(DATA)) {
        if (f.startsWith('state.json.bak')) fs.writeFileSync(path.join(DATA, f), 'GARBAGE');
      }
    },
    // The next page load of /api/state answers 500 with this error.
    async failNextStateLoad(error) {
      await page.route('**/api/state', (route) => route.fulfill({
        status: 500, contentType: 'application/json', body: JSON.stringify({ error }),
      }), { times: 1 });
    },
  };
};
