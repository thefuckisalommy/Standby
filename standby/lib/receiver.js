'use strict';
// The check-in receiver's request handling, shared by the separate
// receiver (checkin-receiver/server.js: Docker, Umbrel, a plain run) and
// the check-in port a desktop or plain run opens itself (lib/remote-
// checkin.js). Two routes:
// - GET /health: liveness
// - POST /checkin with a key (Authorization: Bearer <key> or X-Api-Key):
//   writes last.json in the check-in folder, which the app merges into its
//   clock, with the caller's address
// Nothing else is served: no route reaches transactions or settings.
// Keys are checked against the SHA-256 hashes in keys.json, read fresh per
// request (revocation is immediate), and never logged. Plain HTTP: the key
// is the only authentication, so treat it like a password.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hostAllowed } = require('./http');
const { writeFileDurable } = require('./store');
const { TEST_MODE } = require('./config');

const MAX_KEY_LEN = 256;

function sendJson(res, status, obj) {
  // JSON only, so just nosniff and frame-ancestors (no full CSP).
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

// Keys read fresh per request, so a revocation applies at once; a missing
// or unreadable file means nothing can check in.
function readKeys(checkinDir) {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(checkinDir, 'keys.json'), 'utf8'));
    if (!doc || !Array.isArray(doc.keys)) return [];
    const keys = doc.keys.filter((k) => k && typeof k.id === 'string' && typeof k.hash === 'string'
      && /^[0-9a-f]{64}$/.test(k.hash));
    // Only a fully valid list with a new revision earns an acknowledgement.
    if (keys.length === doc.keys.length && typeof doc.revision === 'string' && /^[0-9a-f]{32}$/.test(doc.revision)) {
      const ackFile = path.join(checkinDir, 'keys-ack.json');
      try {
        let previous = null;
        try { previous = JSON.parse(fs.readFileSync(ackFile, 'utf8')); } catch { /* first acknowledgement */ }
        if (!previous || previous.revision !== doc.revision) {
          writeFileDurable(ackFile, JSON.stringify({ revision: doc.revision, acknowledgedAt: new Date().toISOString() }) + '\n');
        }
      } catch { /* The app reports pending confirmation; authentication still uses the current keys. */ }
    }
    return keys;
  } catch (e) { return []; }
}

function hashKey(plain) {
  return crypto.createHash('sha256').update(plain, 'utf8').digest('hex');
}

// The key: a Bearer token, or X-Api-Key for clients that cannot set
// Authorization.
function presentedKey(req) {
  const auth = req.headers.authorization || '';
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const alt = req.headers['x-api-key'];
  return typeof alt === 'string' ? alt.trim() : '';
}

function cleanIp(ip) {
  if (typeof ip !== 'string' || !ip) return null;
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function writeLastCheckin(checkinDir, keyId, label, sourceIp) {
  const now = new Date().toISOString();
  fs.mkdirSync(checkinDir, { recursive: true });
  const file = path.join(checkinDir, 'last.json');
  // Each key's latest check-in is kept (byKey), not just the last one:
  // a key revoked in the app but not yet here must not overwrite a valid
  // key's check-in before the app merges it. The top-level fields are the
  // newest check-in, as before.
  let byKey = {};
  try {
    const prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (prev && prev.byKey && typeof prev.byKey === 'object' && !Array.isArray(prev.byKey)) byKey = prev.byKey;
    else if (prev && typeof prev.keyId === 'string' && typeof prev.lastCheckinAt === 'string') {
      byKey[prev.keyId] = { lastCheckinAt: prev.lastCheckinAt, label: prev.label, sourceIp: prev.sourceIp };
    }
  } catch (e) { /* none yet, or unreadable: start over */ }
  byKey[keyId] = { lastCheckinAt: now, label };
  if (sourceIp) byKey[keyId].sourceIp = sourceIp;
  const doc = { lastCheckinAt: now, keyId, label, receivedAt: now, byKey };
  if (sourceIp) doc.sourceIp = sourceIp;
  // Durable write: a lost last.json would silently move the broadcast
  // clock forward.
  writeFileDurable(file, JSON.stringify(doc, null, 2) + '\n');
  return now;
}

// Rejected check-ins per source address: after FAIL_LIMIT in a minute,
// that address is answered 429 for the rest of the minute, without
// reading keys or logging each one (a flood would otherwise rotate the
// log away). One line notes the limit. Valid check-ins are not counted.
const FAIL_WINDOW_MS = 60000;
const FAIL_LIMIT = 20;
const failures = new Map(); // address -> { since, count, noted }
function failureEntry(ip, nowMs) {
  for (const [k, e] of failures) if (nowMs - e.since >= FAIL_WINDOW_MS || nowMs < e.since) failures.delete(k);
  return failures.get(ip || '?');
}
function noteFailure(ip, nowMs) {
  const key = ip || '?';
  const e = failures.get(key) || { since: nowMs, count: 0, noted: false };
  e.count++;
  failures.set(key, e);
}

// The receiver as an HTTP server (not yet listening) for one check-in
// folder.
function createReceiverServer(checkinDir) {
  const server = http.createServer((req, res) => {
    // Host allowlist first: this port faces the LAN with no proxy, so it is
    // the rebinding defence here. 421, logged with the Host.
    if (!hostAllowed(req.headers.host)) {
      console.warn('Standby receiver: rejected request with unrecognised Host header: ' + JSON.stringify(req.headers.host));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
      res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Unrecognised Host header');
      return;
    }
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch (e) {
      // A malformed request target answers 400 instead of throwing.
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request URL');
      return;
    }
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true });
    }

    // POST /__test__/throw-uncaught: test mode only (else 404); answers 200,
    // then throws outside any handler.
    if (req.method === 'POST' && pathname === '/__test__/throw-uncaught') {
      if (!TEST_MODE) return sendJson(res, 404, { error: 'not found' });
      setTimeout(() => { throw new Error('test-only uncaught exception'); }, 0);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/checkin') {
      if (req.method !== 'POST') return sendJson(res, 405, { error: 'method not allowed' });
      const sourceIp = cleanIp(req.socket && req.socket.remoteAddress);
      const nowMs = Date.now();
      const fe = failureEntry(sourceIp, nowMs);
      if (fe && fe.count >= FAIL_LIMIT) {
        if (!fe.noted) {
          fe.noted = true;
          console.warn('Standby receiver: too many rejected check-ins' + (sourceIp ? ' from ' + sourceIp : '') + ' — refusing that address for a minute');
        }
        return sendJson(res, 429, { error: 'too many rejected check-ins — wait a minute' });
      }
      const reject = (why) => {
        noteFailure(sourceIp, nowMs);
        console.log('check-in rejected: ' + why + (sourceIp ? ' from ' + sourceIp : ''));
        return sendJson(res, 401, { error: 'invalid check-in key' });
      };
      const plain = presentedKey(req);
      if (!plain || plain.length > MAX_KEY_LEN) return reject('no key');
      const keys = readKeys(checkinDir);
      if (!keys.length) return reject('no keys configured');
      const digest = hashKey(plain);
      const match = keys.find((k) => {
        try {
          return crypto.timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(k.hash, 'hex'));
        } catch (e) { return false; }
      });
      if (!match) return reject('unknown key');
      try {
        writeLastCheckin(checkinDir, match.id, match.label, sourceIp);
      } catch (e) {
        console.error('check-in failed writing last.json:', e);
        return sendJson(res, 500, { error: 'could not record the check-in' });
      }
      console.log('check-in via key "' + match.label + '"' + (sourceIp ? ' from ' + sourceIp : ''));
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'not found' });
  });
  let keyPoll = null;
  server.on('listening', () => {
    readKeys(checkinDir);
    keyPoll = setInterval(() => readKeys(checkinDir), 500);
    keyPoll.unref();
  });
  server.on('close', () => { if (keyPoll) clearInterval(keyPoll); });
  return server;
}

module.exports = { createReceiverServer };
