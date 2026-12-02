'use strict';
// Minimal HTTP(S) client for node, price and Slipstream requests.
const http = require('http');
const https = require('https');

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024; // room for the outspends of a parent with tens of thousands of outputs; anything bigger is a faulty endpoint
// Reads give up after 8 s, so a hung node fails over to the secondary
// quickly; a broadcast waits longer (cutting one short only forces a retry).
const NET_TIMEOUT_MS = 8000;
const BROADCAST_TIMEOUT_MS = 15000;

// A wall-clock deadline guards every call: the
// socket timeout does not fire during a stalled TLS handshake, and a hung
// request would stall the release evaluation and the tick.
function requestText({ protocol, hostname, port, path: p, method, headers, body, timeoutMs }) {
  const timeout = timeoutMs || NET_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { req.destroy(err); } catch { /* already gone */ }
      reject(err);
    };
    const timer = setTimeout(
      () => fail(new Error('request timed out after ' + timeout + 'ms')),
      timeout,
    );
    if (timer.unref) timer.unref(); // don't keep the process alive for this alone
    const lib = protocol === 'https:' ? https : http;
    const req = lib.request(
      // An IPv6 literal arrives bracketed from URL parsing; the socket wants it bare.
      { hostname: String(hostname).replace(/^\[(.*)\]$/, '$1'), port, path: p, method, headers },
      (res) => {
        const chunks = [];
        let received = 0;
        res.on('data', (c) => {
          received += c.length;
          // Cap the body size: a faulty or hostile endpoint could
          // otherwise grow the process without bound (the timeout limits
          // time, not size).
          if (received > MAX_RESPONSE_BYTES) {
            return fail(new Error('response exceeded ' + MAX_RESPONSE_BYTES + ' bytes'));
          }
          chunks.push(c);
        });
        res.on('error', fail);
        res.on('end', () => {
          if (settled) return;
          if (!res.complete) return fail(new Error('response truncated'));
          settled = true;
          clearTimeout(timer);
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8'), date: res.headers.date });
        });
        res.on('close', () => {
          if (!settled && !res.complete) fail(new Error('response ended prematurely'));
        });
      },
    );
    req.on('timeout', () => fail(new Error('request timed out after ' + timeout + 'ms')));
    req.on('error', fail);
    req.setTimeout(timeout); // secondary signal; the wall-clock timer is the real guard
    if (body !== undefined) req.write(body);
    req.end();
  });
}

module.exports = { requestText, NET_TIMEOUT_MS, BROADCAST_TIMEOUT_MS };
