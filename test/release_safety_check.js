'use strict';
// Release controls, recovery, key revocation and backup safety. No external requests.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { Readable } = require('stream');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'standby-release-safety-'));
process.env.DATA_DIR = data;
process.env.CHECKIN_DIR = path.join(data, 'checkin');
const mod = (p) => require(path.join(__dirname, '..', 'standby', 'lib', p));
mod('net').requestText = async () => { throw new Error('Outbound network forbidden in release safety tests'); };
const store = mod('store');
const bitcoin = mod('bitcoin');
const rules = mod('rules');
const release = mod('release');
const checkin = mod('checkin');
release.rearmFullTick = () => {};
mod('verdicts').dryRunAndRecord = async () => [];
mod('remote-checkin').sync = () => {};
mod('autostart').sync = () => {};
mod('updates').sync = () => {};
const broadcastRoute = mod('routes/broadcast');
const backupRoute = mod('routes/backup');
let sent = [];
bitcoin.checkInputsUnspent = async () => ({ spent: [], own: [], conflict: [], unknown: [], unspent: [{}], checked: 1 });
bitcoin.broadcastTx = async (_dir, tx) => { sent.push(tx.txid); return { txid: tx.txid, method: 'test' }; };
const hex = '0100000001' + 'aa'.repeat(32) + '00000000' + '0151' + 'ffffffff01a0860100000000001976a914' + '00'.repeat(20) + '88ac00000000';
const parsed = bitcoin.parseTx(hex);
const manual = { op: 'OR', rules: [{ type: 'manual', params: {} }] };
function seed() {
  sent = [];
  const s = store.defaultState();
  s.checkin.lastOnlineAt = new Date().toISOString();
  s.bitcoin.txs = [{ id: 'tx_test', txid: parsed.txid, hex, enabled: true, trigger: manual, triggerState: [null], history: [], release: null, broadcasted: null }];
  store.saveState(data, s);
  return store.loadState(data);
}
function request(text, method = 'POST') {
  const r = Readable.from([Buffer.from(text)]);
  r.method = method; r.headers = { host: 'localhost', 'content-type': 'application/json' };
  return r;
}
function response() {
  return { setHeader() {}, writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
}
async function call(route, pathname, body, state, method) {
  const res = response();
  await route({ req: request(body, method), res, pathname, now: new Date(), state });
  return res;
}
let receiver;
(async () => {
  let s = seed();
  // A body that is not a JSON object is a 400 from readBody (the server
  // answers it), the rest from the route.
  for (const body of ['{"ids":', 'null', '[]']) {
    await assert.rejects(() => call(broadcastRoute, '/api/broadcast/all', body, s), { statusCode: 400 });
  }
  for (const body of ['{"ids":"bad"}', '{"armedOnly":"false"}']) {
    assert.equal((await call(broadcastRoute, '/api/broadcast/all', body, s)).status, 400);
  }
  assert.equal(sent.length, 0);
  console.log('PASS malformed broadcast requests never send a transaction');

  const tx = s.bitcoin.txs[0];
  s.bitcoin.txs = [
    { ...tx, id: 'active' },
    { ...tx, id: 'pending', release: { status: 'submitted-slipstream' } },
    { ...tx, id: 'pending-sibling' },
    { ...tx, id: 'confirmed', broadcasted: { confirmations: 1 } },
    { ...tx, id: 'public-pending', broadcasted: { confirmations: 0 } },
    { ...tx, id: 'stale', release: { status: 'stale' } },
  ];
  s.bitcoin.sets = [
    { id: 'active-set', enabled: true, txIds: ['active'], trigger: manual },
    { id: 'pending-set', enabled: true, txIds: ['pending', 'pending-sibling'], trigger: manual },
    { id: 'archived-set', enabled: true, txIds: ['confirmed'], trigger: manual },
  ];
  store.saveState(data, s);
  // Every transaction is in a set (the lone ones get a set of their own on
  // load); the arm is the set's.
  const setOf = (f, id) => f.bitcoin.sets.find((x) => x.txIds.includes(id));
  const others = ['pending', 'pending-sibling', 'confirmed', 'public-pending', 'stale'];
  await call(broadcastRoute, '/api/bitcoin/txs/arm-all', '{"enabled":false}', store.loadState(data));
  let fresh = store.loadState(data);
  assert.equal(setOf(fresh, 'active').enabled, false);
  assert.ok(others.every((id) => setOf(fresh, id).enabled));
  // Reverse the saved flags to prove Arm all also leaves non-active entries alone.
  fresh.bitcoin.sets.forEach((x) => { x.enabled = false; });
  store.saveState(data, fresh);
  await call(broadcastRoute, '/api/bitcoin/txs/arm-all', '{"enabled":true}', fresh);
  fresh = store.loadState(data);
  assert.equal(setOf(fresh, 'active').enabled, true);
  assert.ok(others.every((id) => !setOf(fresh, id).enabled));
  console.log('PASS global arm/disarm changes Active only, including whole pending sets');

  // Pending and archived sets are label-only on the server: trigger, arm
  // and member changes are rejected, label edits and identical-value
  // resends pass, and a transaction's own route takes only notes.
  const setsRoute = mod('routes/sets');
  const txsRoute = mod('routes/txs');
  const checkinTrig = { op: 'OR', rules: [{ type: 'checkin', params: { thresholdDays: 35 } }] };
  s = seed();
  s.bitcoin.txs = [
    { ...tx, id: 'pending', release: { status: 'submitted-slipstream' } },
    { ...tx, id: 'pending-sibling' },
    { ...tx, id: 'confirmed', broadcasted: { confirmations: 1 } },
  ];
  s.bitcoin.sets = [
    { id: 'pending-set', enabled: true, txIds: ['pending', 'pending-sibling'], trigger: manual },
    { id: 'archived-set', enabled: true, txIds: ['confirmed'], trigger: manual },
  ];
  store.saveState(data, s);
  let r = await call(setsRoute, '/api/bitcoin/sets/pending-set', JSON.stringify({ trigger: checkinTrig }), s, 'PUT');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /trigger cannot be changed/);
  r = await call(setsRoute, '/api/bitcoin/sets/pending-set', '{"enabled":false}', s, 'PUT');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /arm cannot be changed/);
  r = await call(setsRoute, '/api/bitcoin/sets/pending-set', '{"txIds":["pending"]}', s, 'PUT');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /cannot be added to or removed/);
  r = await call(setsRoute, '/api/bitcoin/sets/archived-set', JSON.stringify({ trigger: checkinTrig }), s, 'PUT');
  assert.equal(r.status, 400);
  r = await call(setsRoute, '/api/bitcoin/sets/archived-set', '{"enabled":false}', s, 'PUT');
  assert.equal(r.status, 400);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/pending-set', '{"label":"Renamed"}', s, 'PUT')).status, 200);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/pending-set', JSON.stringify({ trigger: manual, enabled: true, txIds: ['pending', 'pending-sibling'] }), s, 'PUT')).status, 200);
  r = await call(txsRoute, '/api/bitcoin/txs/pending', '{"enabled":false}', s, 'PUT');
  assert.equal(r.status, 400);
  assert.match(r.body.error, /only notes/);
  assert.equal((await call(txsRoute, '/api/bitcoin/txs/pending', '{"notes":"Tx note"}', s, 'PUT')).status, 200);
  fresh = store.loadState(data);
  assert.equal(fresh.bitcoin.sets.find((x) => x.id === 'pending-set').label, 'Renamed');
  assert.equal(fresh.bitcoin.sets.find((x) => x.id === 'pending-set').enabled, true);
  assert.equal(JSON.stringify(fresh.bitcoin.sets.find((x) => x.id === 'pending-set').trigger), JSON.stringify(manual));
  assert.equal(fresh.bitcoin.sets.find((x) => x.id === 'pending-set').txIds.length, 2);
  assert.equal(fresh.bitcoin.txs.find((x) => x.id === 'pending').notes, 'Tx note');
  console.log('PASS pending and archived sets are label-only on the server');

  // A stale member does not lock its set: trigger, arm, members and route
  // still change for the members that can be sent.
  s = seed();
  s.bitcoin.txs = [
    { ...tx, id: 'live', broadcastVia: 'public' },
    { ...tx, id: 'stale', broadcastVia: 'public', release: { status: 'stale', error: 'inputs spent' } },
  ];
  s.bitcoin.sets = [{ id: 'stale-set', enabled: true, txIds: ['live', 'stale'], trigger: manual }];
  store.saveState(data, s);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/stale-set', JSON.stringify({ trigger: checkinTrig, triggerConfirmed: true }), s, 'PUT')).status, 200);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/stale-set', '{"enabled":false}', s, 'PUT')).status, 200);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/stale-set', '{"broadcastVia":"slipstream"}', s, 'PUT')).status, 200);
  assert.equal((await call(setsRoute, '/api/bitcoin/sets/stale-set', '{"txIds":["live"]}', s, 'PUT')).status, 200);
  fresh = store.loadState(data);
  const staleSet = fresh.bitcoin.sets.find((x) => x.id === 'stale-set');
  assert.equal(JSON.stringify(staleSet.trigger.rules.map((x) => x.type)), '["checkin"]');
  assert.equal(staleSet.enabled, false);
  assert.equal(JSON.stringify(staleSet.txIds), '["live"]');
  assert.equal(fresh.bitcoin.txs.find((x) => x.id === 'live').broadcastVia, 'slipstream');
  assert.equal(fresh.bitcoin.txs.find((x) => x.id === 'stale'), undefined, 'a member dropped from the set is deleted');
  console.log('PASS a stale member does not lock its set');

  // A check-in clears only check-in records: one with MARA stays (pending),
  // a failed price release keeps its retry wait.
  s = seed();
  const ago = new Date(Date.now() - 3600000).toISOString();
  s.bitcoin.txs = [
    { ...tx, id: 'mara', broadcastVia: 'slipstream', publicFallbackDays: 1, slipstreamFirstAttemptAt: ago,
      release: { status: 'submitted-slipstream', kind: 'release', trigger: 'checkin', txid: parsed.txid, method: 'slipstream', submittedAt: ago } },
    { ...tx, id: 'pricefail', release: { status: 'failed', kind: 'release', trigger: 'price', txid: parsed.txid, method: 'primary', lastAttemptAt: ago, error: 'x' } },
    { ...tx, id: 'ckfail', release: { status: 'failed', kind: 'release', trigger: 'checkin', txid: parsed.txid, method: 'primary', lastAttemptAt: ago, error: 'x' } },
  ];
  s.bitcoin.sets = [
    { id: 'ck-mara', enabled: true, txIds: ['mara'], trigger: checkinTrig },
    { id: 'ck-price', enabled: true, txIds: ['pricefail', 'ckfail'],
      trigger: { op: 'OR', rules: [{ type: 'price', params: { op: '>=', value: 150000 } }, { type: 'checkin', params: { thresholdDays: 35 } }] } },
  ];
  store.saveState(data, s);
  assert.equal((await call(mod('routes/checkin'), '/api/checkin', '{"method":"app"}', store.loadState(data))).status, 200);
  fresh = store.loadState(data);
  const rel = (id) => fresh.bitcoin.txs.find((x) => x.id === id).release;
  assert.equal(rel('mara') && rel('mara').status, 'submitted-slipstream', 'a check-in keeps the record with MARA');
  assert.equal(rel('pricefail') && rel('pricefail').lastAttemptAt, ago, 'a check-in keeps a failed price release');
  assert.equal(rel('ckfail'), null, 'a check-in clears a failed check-in release');
  assert.equal(mod('routes/shared').setOutTheDoor(fresh, fresh.bitcoin.sets.find((x) => x.id === 'ck-mara')), true, 'the set stays pending');
  console.log('PASS a check-in keeps MARA and other-rule records');

  for (const missing of [false, true]) {
    s = seed(); s.settings.graceEnabled = false;
    store.saveState(data, s); store.saveState(data, s);
    if (missing) fs.unlinkSync(path.join(data, 'state.json'));
    else fs.writeFileSync(path.join(data, 'state.json'), '{broken');
    fresh = store.loadState(data);
    assert.equal(checkin.graceStatus(fresh, new Date()).reason, 'recovery');
    assert.equal(Date.parse(fresh.grace.graceUntil) - Date.parse(fresh.grace.triggeredAt), 7 * 86400000);
    assert.equal(rules.preBroadcastCheck(fresh.bitcoin.txs[0], 'release', {}).ok, false);
    assert.equal(store.loadState(data).grace.reason, 'recovery');
    await call(mod('routes/checkin'), '/api/grace/resume', '{}', fresh);
    assert.equal(checkin.graceStatus(store.loadState(data), new Date()), null);
  }
  console.log('PASS missing/corrupt recovery holds releases with offline grace disabled; resume works');

  s = seed();
  Object.assign(s.bitcoin.txs[0], { broadcastVia: 'slipstream', publicFallbackDays: 1,
    release: { status: 'submitted-slipstream', txid: parsed.txid, submittedAt: new Date(Date.now() - 3 * 86400000).toISOString(), kind: 'release' } });
  s.bitcoin.sets = [{ id: 'set_pending', enabled: false, txIds: ['tx_test'], trigger: manual }];
  s.grace = { reason: 'recovery', triggeredAt: new Date().toISOString(), graceUntil: new Date(Date.now() + 86400000).toISOString() };
  store.saveState(data, s);
  bitcoin.getConfirmations = async () => ({ found: false });
  await release.refreshPublicFallbacks(store.loadState(data));
  assert.equal(sent.length, 1);
  console.log('PASS already-authorized Slipstream fallback remains available');

  s = seed();
  const plain = 'test-key-only';
  s.checkinKeys = [{ id: 'key_test', label: 'Test', hash: checkin.hashCheckinKey(plain) }];
  store.saveState(data, s); checkin.writeReceiverKeys(s);
  const durable = store.writeFileDurable;
  store.writeFileDurable = (file, ...args) => {
    if (file.endsWith('keys.json')) throw new Error('simulated publication failure');
    return durable(file, ...args);
  };
  let res;
  try { res = await call(mod('routes/checkin'), '/api/checkin-keys/key_test', '', s, 'DELETE'); }
  finally { store.writeFileDurable = durable; }
  assert.equal(res.status, 202); assert.equal(res.body.receiverConfirmed, false);
  receiver = mod('receiver').createReceiverServer(process.env.CHECKIN_DIR);
  const requestWithKey = () => ({ method: 'POST', url: '/checkin', headers: { host: 'localhost', authorization: 'Bearer ' + plain }, socket: { remoteAddress: '127.0.0.1' } });
  const oldResponse = response(); receiver.emit('request', requestWithKey(), oldResponse);
  assert.equal(oldResponse.status, 200); // Receiver still has old keys: main app must reject its receipt.
  fresh = store.loadState(data);
  assert.equal(checkin.mergeExternalCheckin(fresh, new Date()), false);
  assert.equal(checkin.receiverKeysConfirmed(fresh), false);
  assert.equal(checkin.writeReceiverKeys(fresh), true);
  assert.equal(checkin.receiverKeysConfirmed(fresh), false); // Old ack cannot confirm new publication.
  await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  assert.equal(await checkin.waitForReceiverKeys(fresh), true);
  const denied = response(); receiver.emit('request', requestWithKey(), denied);
  assert.equal(denied.status, 401);
  // A healthy deletion returns success only after the receiver acknowledges it.
  s = seed(); s.checkinKeys = [{ id: 'key_test', label: 'Test', hash: checkin.hashCheckinKey(plain) }];
  store.saveState(data, s); checkin.writeReceiverKeys(s);
  res = await call(mod('routes/checkin'), '/api/checkin-keys/key_test', '', s, 'DELETE');
  assert.equal(res.status, 200); assert.equal(res.body.receiverConfirmed, true);
  await new Promise((resolve) => receiver.close(resolve)); receiver = null;
  console.log('PASS failed publication cannot reset clock; stale ack rejected; receiver confirms healthy deletion');

  s = seed();
  s.settings.acceptRemoteCheckins = true; s.settings.startAtLogin = false; s.settings.updateCheck = false;
  const backup = (await call(backupRoute, '/api/backup', '{}', s)).body;
  const destination = store.defaultState();
  store.saveState(data, destination);
  res = await call(backupRoute, '/api/restore', JSON.stringify(backup), destination);
  assert.equal(res.status, 200);
  fresh = store.loadState(data);
  for (const key of ['acceptRemoteCheckins', 'startAtLogin', 'updateCheck']) assert.equal(fresh.settings[key], destination.settings[key]);
  assert.ok(res.body.settingsNotice.kept.includes('remote check-ins'));
  console.log('PASS restore preserves destination device preferences and explains exclusions');

  s = seed();
  s.bitcoin.txs = Array.from({ length: 1600 }, (_, i) => {
    const raw = Buffer.from(hex, 'hex'); raw.writeBigUInt64LE(100000n + BigInt(i), 48); // the output value
    const uniqueHex = raw.toString('hex');
    return { ...s.bitcoin.txs[0], id: 'tx_' + i, hex: uniqueHex, txid: bitcoin.parseTx(uniqueHex).txid, notes: 'x'.repeat(500) };
  });
  for (const password of ['', 'test password']) {
    const exported = await call(backupRoute, '/api/backup', JSON.stringify({ password }), s);
    assert.equal(exported.status, 200);
    if (!password) assert.ok(Buffer.byteLength(JSON.stringify(exported.body)) > 1024 * 1024);
    if (password) exported.body.password = password;
    res = await call(backupRoute, '/api/restore', JSON.stringify(exported.body), s);
    assert.equal(res.status, 200); assert.equal(res.body.restoredTxs, 1600);
  }
  s.bitcoin.txs[0].notes = 'x'.repeat(16 * 1024 * 1024);
  assert.equal((await call(backupRoute, '/api/backup', '{}', s)).status, 413);
  const limit = 16 * 1024 * 1024;
  assert.deepEqual(await mod('util').readBody(request('{}' + ' '.repeat(limit - 2)), limit), {});
  await assert.rejects(() => mod('util').readBody(request('{}' + ' '.repeat(limit - 1)), limit), { statusCode: 413 });
  console.log('PASS large plaintext/encrypted backups restore; oversized exports/imports fail without truncation');

  // A node's "already known" answer counts as sent; a conflict does not.
  const { isAlreadyOut } = mod('bitcoin/broadcast');
  for (const body of ['sendrawtransaction RPC error: {"code":-26,"message":"txn-already-in-mempool"}',
    'sendrawtransaction RPC error: {"code":-27,"message":"Transaction already in block chain"}',
    'sendrawtransaction RPC error: {"code":-27,"message":"Transaction outputs already in utxo set"}',
    'Transaction already in mempool', 'sendrawtransaction RPC error: Transaction already in mempool', 'txn-already-known']) {
    assert.ok(isAlreadyOut(new Error(body)), body);
  }
  for (const body of ['sendrawtransaction RPC error: {"code":-26,"message":"txn-mempool-conflict"}',
    'bad-txns-inputs-missingorspent', 'insufficient fee, rejecting replacement',
    'conflicting transaction already in mempool']) {
    assert.ok(!isAlreadyOut(new Error(body)), body);
  }
  console.log('PASS Core\'s already-known answers count as sent; conflicts and rejections do not');

  // A failed Slipstream submission is in the broadcast log (the public
  // route logs its own failures).
  s = seed();
  s.bitcoin.txs[0].broadcastVia = 'slipstream';
  store.saveState(data, s);
  const realSlip = bitcoin.broadcastViaSlipstream;
  bitcoin.broadcastViaSlipstream = async () => { throw new Error('MARA said no'); };
  const logBefore = store.readBroadcastLog(data, 200).length;
  const rs = await rules.broadcastOne(store.loadState(data), store.loadState(data).bitcoin.txs[0], [], new Date(), 'broadcast');
  bitcoin.broadcastViaSlipstream = realSlip;
  const logged = store.readBroadcastLog(data, 200);
  assert.equal(rs.action, 'failed');
  assert.equal(logged.length, logBefore + 1, 'the failed Slipstream attempt is logged');
  assert.equal(logged[logged.length - 1].method, 'slipstream');
  console.log('PASS a failed Slipstream submission is in the broadcast log');

  // A backward clock step: the clock re-check is asked for again, not
  // held until the clock catches up.
  const clock = mod('clock');
  clock.reset();
  const realNow = Date.now;
  assert.equal(clock.shouldAsk(), true);
  Date.now = () => realNow() - 3600000;
  const askedAfterStepBack = clock.shouldAsk();
  Date.now = realNow;
  assert.equal(askedAfterStepBack, true, 'a backward step does not freeze the clock re-check');
  assert.equal(mod('util').within(realNow() + 5000, 60000), false, 'a future stamp counts as expired');
  console.log('PASS a backward clock step does not freeze timers');

  // Node replies that are not what they claim: a portal page is not a
  // height, and an outspend that is not an object with a boolean spent
  // is not "unspent". Run in its own process (this one forbids requests).
  const script = `
    const http = require('http');
    const lib = (p) => require(${JSON.stringify(path.join(__dirname, '..', 'standby', 'lib'))} + '/' + p);
    const parent = 'bb'.repeat(32);
    const bodies = { '/api/blocks/tip/height': '502 Bad Gateway', ['/api/tx/' + parent + '/outspends']: '"error"', ['/api/tx/' + parent + '/outspend/0']: '{}' };
    const srv = http.createServer((q, r) => { r.writeHead(200); r.end(bodies[q.url] || ''); });
    srv.listen(0, '127.0.0.1', async () => {
      const base = 'http://127.0.0.1:' + srv.address().port;
      const out = {};
      try { out.tip = await lib('bitcoin/nodes').mempoolTipHeight(base); } catch (e) { out.tip = 'error'; }
      try {
        const c = await lib('bitcoin/outspends').checkInputsUnspent({ txid: 'cc'.repeat(32), inputs: [{ prevTxid: parent, prevVout: 0 }] }, [{ base, label: 'primary' }], 1);
        out.unspent = c.unspent.length;
      } catch (e) { out.unspent = 'error'; }
      console.log(JSON.stringify(out));
      srv.close();
    });`;
  const got = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', script], { encoding: 'utf8', env: { ...process.env, DATA_DIR: data } }).trim());
  assert.equal(got.tip, 'error', 'a "502 Bad Gateway" page is not block height 502: ' + JSON.stringify(got));
  assert.notEqual(got.unspent, 1, 'a bad outspend reply is not read as unspent: ' + JSON.stringify(got));
  console.log('PASS a portal page is not a block height; a bad outspend reply is not unspent');

  // The release check fails closed when the grace cannot be saved: with
  // Standby offline 10 days and the check-in overdue, a failed grace save
  // must not let the set fire.
  s = seed();
  s.bitcoin.txs[0].trigger = { op: 'OR', rules: [{ type: 'checkin', params: { thresholdDays: 35 } }] };
  s.checkin.lastCheckinAt = new Date(Date.now() - 40 * 86400000).toISOString();
  s.checkin.lastOnlineAt = new Date(Date.now() - 10 * 86400000).toISOString();
  store.saveState(data, s);
  const realSave = store.saveState;
  store.saveState = () => { throw new Error('disk full (test)'); };
  let rg;
  try { rg = await release.evaluateRelease(); } finally { store.saveState = realSave; }
  assert.equal(sent.length, 0, 'nothing is sent when the grace cannot be saved');
  assert.equal(rg.reason, 'grace could not be saved');
  console.log('PASS the release check sends nothing when the grace cannot be saved');

  // A lock whose holder exits (and removes it) is taken at once, not after
  // the full wait.
  if (process.platform !== 'win32') {
    const instance2 = mod('instance');
    const lockDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'standby-lock-'));
    const lockFile = path.join(lockDir2, 'standby.lock');
    fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, id: 'another-container', refreshedAt: new Date().toISOString() }) + '\n');
    require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => require("fs").unlinkSync(' + JSON.stringify(lockFile) + '), 1000)'], { stdio: 'ignore' });
    const t0 = Date.now();
    const got2 = instance2.acquire(lockDir2, 0o600);
    const waited = Date.now() - t0;
    instance2.release();
    fs.rmSync(lockDir2, { recursive: true, force: true });
    assert.equal(got2.ok, true);
    assert.ok(waited < 10000, 'the lock is taken as soon as it is removed (waited ' + waited + ' ms)');
    console.log('PASS a removed lock is taken at once');
  }

  // The instance lock keeps its 0600 mode when it is written again.
  if (process.platform !== 'win32') {
    const instance = mod('instance');
    const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'standby-lock-'));
    assert.equal(instance.acquire(lockDir, 0o600).ok, true);
    fs.unlinkSync(path.join(lockDir, 'standby.lock'));
    instance.assertOwner(); // puts the missing lock back
    const mode = fs.statSync(path.join(lockDir, 'standby.lock')).mode & 0o777;
    instance.release();
    fs.rmSync(lockDir, { recursive: true, force: true });
    assert.equal(mode.toString(8), '600', 'the rewritten lock keeps mode 0600');
    console.log('PASS the instance lock keeps mode 0600 when rewritten');
  }

  // Price path prototype traversal & two-zero agreement checks.
  const bPrices = mod('bitcoin/prices');
  assert.strictEqual(bPrices.priceFromPath({ a: 1 }, 'constructor.length'), undefined, 'prototype property is not traversed');
  assert.strictEqual(bPrices.priceFromPath({ a: { b: 42 } }, 'a.b'), 42, 'own nested property resolves');
  const zeroComb = bPrices.combinePriceReadings({
    source1: { price: 0, label: 'A' },
    source2: { price: 0, label: 'B' },
  }, 5);
  assert.equal(zeroComb.valid, false, 'two zero prices must not agree via 0/0 = NaN');
  console.log('PASS priceFromPath blocks prototype traversal and combinePriceReadings rejects zero prices');

  // Truncated HTTP response in net.requestText and bounded outspendCache eviction
  // (run in a child process because this process stubs net.requestText).
  const netCacheScript = `
    const http = require('http');
    const net = require('net');
    const lib = (p) => require(${JSON.stringify(path.join(__dirname, '..', 'standby', 'lib'))} + '/' + p);
    (async () => {
      const out = {};
      // 1. Truncated HTTP response is rejected by net.requestText.
      const truncSrv = net.createServer((sock) => {
        sock.once('data', () => {
          sock.write('HTTP/1.1 200 OK\\r\\nContent-Length: 100\\r\\n\\r\\npartial');
          sock.destroy();
        });
      });
      await new Promise((r) => truncSrv.listen(0, '127.0.0.1', r));
      try {
        await lib('net').requestText({ protocol: 'http:', hostname: '127.0.0.1', port: truncSrv.address().port, path: '/', method: 'GET', timeoutMs: 2000 });
        out.truncErr = null;
      } catch (e) {
        out.truncErr = e.message;
      } finally {
        await new Promise((r) => truncSrv.close(r));
      }

      // 2. Bounded outspendCache: filling past 5000 entries evicts oldest entries.
      const outspends = lib('bitcoin/outspends');
      outspends.clearOutspendCache();
      let batchCalls = 0;
      let singCalls = 0;
      const cacheSrv = http.createServer((req, res) => {
        if (req.url.endsWith('/outspends')) {
          batchCalls++;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(Array.from({ length: 5005 }, () => ({ spent: false }))));
          return;
        }
        singCalls++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ spent: false }));
      });
      await new Promise((r) => cacheSrv.listen(0, '127.0.0.1', r));
      try {
        const base = 'http://127.0.0.1:' + cacheSrv.address().port;
        const txid = '11'.repeat(32);
        await outspends.checkOutspends(txid, [{ label: 'primary', base }]);
        out.batchCalls = batchCalls;
        await outspends.mempoolOutspend(txid, 5004, base, 60000, true);
        out.singAfterNewest = singCalls;
        await outspends.mempoolOutspend(txid, 0, base, 60000, true);
        out.singAfterOldest = singCalls;
      } finally {
        outspends.clearOutspendCache();
        await new Promise((r) => cacheSrv.close(r));
      }
      console.log(JSON.stringify(out));
    })().catch((e) => { console.error(e); process.exit(1); });`;
  const ncGot = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', netCacheScript], { encoding: 'utf8', env: { ...process.env, DATA_DIR: data } }).trim());
  assert.ok(ncGot.truncErr && /aborted|truncated|prematurely|hang up|ECONNRESET/i.test(ncGot.truncErr), 'truncated response must reject: ' + ncGot.truncErr);
  console.log('PASS net.requestText rejects truncated HTTP responses');
  assert.equal(ncGot.batchCalls, 1);
  assert.equal(ncGot.singAfterNewest, 0, 'newest outspend entry stays cached');
  assert.equal(ncGot.singAfterOldest, 1, 'oldest outspend entry was evicted past 5000 cap');
  console.log('PASS outspendCache evicts oldest entries past 5000');

  // recordFindings must not let a racing own-txid finding overwrite a fresh stale record.
  {
    const { recordFindings } = mod('verdicts');
    const st = store.defaultState();
    const tx = { id: 'tx_stale_own', txid: 'aa'.repeat(32), hex: '01000000', label: 'Stale race',
      release: { status: 'stale', kind: 'release', trigger: 'manual', txid: 'aa'.repeat(32), method: 'primary', lastAttemptAt: new Date().toISOString(), error: 'inputs spent: 111111111111:0' },
      history: [{ ts: new Date().toISOString(), type: 'stale', detail: 'inputs spent: 111111111111:0' }] };
    st.bitcoin.txs = [tx];
    st.bitcoin.sets = [{ id: 'set_stale_own', label: 'Stale race', enabled: true, txIds: ['tx_stale_own'], trigger: { op: 'OR', rules: [{ type: 'manual', params: {} }] }, history: [] }];
    store.saveState(data, st);
    recordFindings([{ id: 'tx_stale_own', txid: 'aa'.repeat(32), own: { method: 'primary', blockHeight: 900000 } }], new Date(), 'release');
    const after = store.loadState(data).bitcoin.txs[0];
    assert.equal(after.release.status, 'stale', 'stale status must stand against racing own finding');
    assert.ok(!after.broadcasted, 'stale tx must not be marked broadcasted by racing own finding');
    console.log('PASS recordFindings does not let own-txid overwrite a stale record');
  }
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (receiver) await new Promise((resolve) => receiver.close(resolve));
  fs.rmSync(data, { recursive: true, force: true });
});
