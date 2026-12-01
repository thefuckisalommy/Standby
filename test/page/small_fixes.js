'use strict';
section('small fixes', async () => {
  // Small page fixes from the audit: the set pill when every member
  // failed, broadcast status line colours, the UTXO label with a long
  // vout, the refresh guard, password boxes hidden again, one key per
  // click, Lock across tabs, the app log after a restart.

  // A set whose sent members were all not found reads Failed (red); one
  // broadcast and one stale still reads Broadcasted. Pure: S is swapped.
  const realS = global.S;
  const sent = (id, found) => ({ id, txid: id, hex: '', broadcasted: { txid: id, broadcastedAt: new Date().toISOString(), method: 'primary',
    confirmations: found ? 2 : null, blockHeight: found ? 899999 : null, found, checkedAt: new Date().toISOString() },
    release: { status: 'broadcast' } });
  try {
    global.S = { ...realS, bitcoin: { ...realS.bitcoin, txs: [sent('f1', false), sent('f2', false), sent('ok', true),
      { id: 'st', txid: 'st', hex: '', release: { status: 'stale' } }] } };
    const failed = global.setStatus({ id: 's1', txIds: ['f1', 'f2'], enabled: true });
    check('small fixes: a set whose members all failed reads Failed, red', failed.label === 'Failed' && failed.cls === 'bad', JSON.stringify(failed));
    const mixed = global.setStatus({ id: 's2', txIds: ['ok', 'st'], enabled: true });
    check('small fixes: a set with one broadcast and one stale member still reads Broadcasted', mixed.label === 'Broadcasted', JSON.stringify(mixed));
  } finally { global.S = realS; }

  // Status line colours exist (confirmed, not found, unconfirmed).
  const probe = doc().createElement('div');
  doc().body.appendChild(probe);
  const colour = (cls) => { probe.className = cls; return appWin().getComputedStyle(probe).color; };
  const plain = colour('');
  check('small fixes: confirmed, not-found and unconfirmed lines each have their own colour',
    [colour('tx-sent'), colour('tx-bad'), colour('tx-warn')].every((c, i, all) => c !== plain && all.indexOf(c) === i),
    [plain, colour('tx-sent'), colour('tx-bad'), colour('tx-warn')].join(' / '));
  probe.remove();

  // The UTXO rule text keeps the whole output number.
  const utxoText = global.triggerCondition({ type: 'utxo', params: { outpoint: FINNEY + ':100' } });
  check('small fixes: a UTXO rule on output 100 reads ":100", not "00"', utxoText.indexOf('…:100 is spent') !== -1, utxoText);

  // The refresh waits while any pop-up is open or Settings has unsaved
  // changes.
  if (doc().activeElement && doc().activeElement.blur) doc().activeElement.blur();
  check('small fixes: with nothing open, the page may redraw', global.safeToRestructure() === true, '');
  els['backup-modal'].classList.add('open');
  check('small fixes: the backup pop-up open holds the redraw', global.safeToRestructure() === false, '');
  els['backup-modal'].classList.remove('open');
  global.setvDirty = { nodes: true };
  check('small fixes: unsaved Settings changes hold the redraw', global.safeToRestructure() === false, '');
  global.setvDirty = {};

  // Adding a transaction no longer saves the node fields.
  check('small fixes: Add does not save the Settings node fields', appJs.indexOf('if (adding) await saveBitcoinSettings()') === -1, '');

  // A shown password is hidden again when its box is cleared.
  els['backup-password'].type = 'text';
  els['backup-password-show'].classList.add('on');
  global.clearFields(['backup-password']);
  check('small fixes: clearing a shown password box hides it again',
    els['backup-password'].type === 'password' && !els['backup-password-show'].classList.contains('on'), els['backup-password'].type);

  // One key per click: a double click makes one key.
  const keysBefore = (await (await fetch('/api/checkin-keys')).json()).length;
  els['btn-api-key-create'].click();
  els['btn-api-key-create'].click();
  for (let i = 0; i < 40 && els['btn-api-key-create'].disabled; i++) await new Promise((r) => setTimeout(r, 50));
  const keysAfter = await (await fetch('/api/checkin-keys')).json();
  check('small fixes: a double click on Generate key makes one key', keysAfter.length === keysBefore + 1, keysBefore + ' -> ' + keysAfter.length);
  const newest = keysAfter[keysAfter.length - 1];
  if (newest) await fetch('/api/checkin-keys/' + encodeURIComponent(newest.id), { method: 'DELETE' });
  els['confirm-modal'].classList.remove('open'); // the new key is shown in the confirm pop-up

  // The app log starts over when Standby has restarted (another start id).
  const logReply = await (await fetch('/api/logs/app')).json();
  check('small fixes: the app log reply names this start', typeof logReply.boot === 'string' && logReply.boot.length > 0, JSON.stringify(logReply.boot));
  global.appLog.boot = 'an earlier start';
  global.appLog.lines = [{ n: 999999, t: '', level: 'INFO', msg: 'from an earlier start' }];
  await global.loadAppLog();
  check('small fixes: after a restart the log starts over (old lines dropped)',
    global.appLog.boot === logReply.boot && !global.appLog.lines.some((l) => l.msg === 'from an earlier start'), global.appLog.boot);

  // Save bar: one section saves, one is refused. The refused one keeps
  // its value, its message and the bar; the saved one is no longer
  // unsaved.
  const st0 = (await (await fetch('/api/state')).json()).settings;
  els['set-price-agreement'].value = String(st0.priceAgreementPct === 6 ? 7 : 6);
  fireInput(els['set-price-agreement']);
  els['set-check-cadence'].value = '1';
  fireInput(els['set-check-cadence']);
  els['savebar-save'].click();
  for (let i = 0; i < 60 && els['savebar-save'].disabled !== false; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 300));
  check('small fixes: a refused section keeps its typed value and its message',
    els['set-check-cadence'].value === '1' && /10 to 3600/.test(els['check-cadence-msg'].textContent), els['check-cadence-msg'].textContent);
  check('small fixes: the Save bar stays for the refused section only',
    els['savebar'].style.display !== 'none' && global.setvDirty.cadence === true && !global.setvDirty.agreement, JSON.stringify(global.setvDirty));
  const st1 = (await (await fetch('/api/state')).json()).settings;
  check('small fixes: the other section was saved', st1.priceAgreementPct !== st0.priceAgreementPct, st1.priceAgreementPct);
  await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priceAgreementPct: st0.priceAgreementPct }) });
  global.setvDirty = {};
  await rerender();

  // Broadcast publicly: offered for a set with two transactions at MARA,
  // one confirm naming both.
  const mara = (id) => ({ id, txid: id, hex: '', name: 'Dom Mara ' + id, broadcastVia: 'slipstream', release: { status: 'submitted-slipstream' } });
  const maraSet = { id: 'sm', label: 'Dom Mara set', txIds: ['m1', 'm2'], enabled: true };
  const realS2 = global.S;
  try {
    global.S = { ...realS2, bitcoin: { ...realS2.bitcoin, txs: [mara('m1'), mara('m2')], sets: [maraSet] } };
    const acts = global.txvActions({ holder: maraSet, st: global.setStatus(maraSet), members: [mara('m1'), mara('m2')] });
    check('small fixes: a set with two transactions at MARA offers Broadcast publicly', acts.some((a) => a[0] === 'Broadcast publicly'), acts.map((a) => a[0]).join(', '));
    global.broadcastPublic(['m1', 'm2']);
    await waitForRender();
    check('small fixes: one confirm names both transactions',
      els['confirm-title'].textContent === 'Broadcast these 2 transactions publicly?' && /Dom Mara m1.*Dom Mara m2/.test(els['confirm-body'].textContent),
      els['confirm-title'].textContent);
  } finally {
    global.S = realS2;
    els['confirm-modal'].classList.remove('open');
  }

  // Edit pop-up: arming a disarmed check-in set inside its danger zone
  // asks to reset the check-in first.
  const addArm = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(6, 470006), label: 'Dom Arm reset', enabled: false, trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  const armId = addArm.status === 201 ? (await addArm.json()).tx.id : null;
  const stArm = await readState();
  const oldCheckin = stArm.checkin.lastCheckinAt;
  stArm.checkin.lastCheckinAt = new Date(Date.now() - 33 * 86400000).toISOString();
  await writeState(stArm);
  await rerender();
  const armCard = listCards('active').find((c) => cardTitle(c) === 'Dom Arm reset');
  if (armCard) cardButton(armCard, 'Edit').click();
  els['set-enabled'].checked = true;
  els['btn-set-save'].click();
  await waitForRender();
  check('small fixes: arming a set 2 days from due asks to reset the check-in (Arm and reset)',
    els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Reset your check-in?'
    && els['confirm-proceed'].textContent === 'Arm and reset', els['confirm-title'].textContent + ' / ' + els['confirm-proceed'].textContent);
  els['confirm-modal'].classList.remove('open');
  els['set-modal'].classList.remove('open');
  if (armId) await fetch('/api/bitcoin/sets/' + encodeURIComponent(await setOf(armId)), { method: 'DELETE' });
  const stArm2 = await readState();
  stArm2.checkin.lastCheckinAt = oldCheckin;
  await writeState(stArm2);
  await rerender();

  // Setting a password shows the Lock button at once (the request is
  // stubbed: this run has no password).
  const realApi = global.api;
  try {
    global.api = async () => ({ token: 'dom-token', required: true });
    await global.setAppPassword({ password: 'a long enough password' });
    check('small fixes: the Lock button shows as soon as a password is set', els['btn-lock'].style.display !== 'none', els['btn-lock'].style.display);
  } finally {
    global.api = realApi;
    global.setToken(null);
    global.authInfo.required = false;
    global.authInfo.source = 'none';
    global.renderHeaderButtons();
  }

  // Saving the nodes drops dry-run lines checked on the old nodes.
  global.dryRunResults['dom-old'] = { text: 'Dry-run: from the old nodes', ok: true };
  await global.saveBitcoinSettings();
  check('small fixes: saving the nodes drops old dry-run lines', !global.dryRunResults['dom-old'], Object.keys(global.dryRunResults).join(','));

  // A key's "last used" shows without a structural redraw.
  const realKeys = global.apiKeys;
  global.apiKeys = [{ id: 'dom-k', label: 'Dom key', createdAt: new Date(Date.now() - 86400000).toISOString(), lastUsedAt: new Date().toISOString() }];
  global.patchLive(global.lastStatus, [], []);
  check('small fixes: a key\'s last use shows on the live refresh', els['api-keys-list'].textContent.indexOf('last used never') === -1
    && els['api-keys-list'].textContent.indexOf('Dom key') !== -1, els['api-keys-list'].textContent.slice(0, 120));
  global.apiKeys = realKeys;
  global.renderApiKeys();

  // Editing a custom price source's URL drops its old test result.
  global.priceSourceStatus.source1 = 'failed';
  fireInput(els['set-price-source1-url']);
  check('small fixes: editing a custom source\'s URL drops its old test result', global.priceSourceStatus.source1 === undefined, global.priceSourceStatus.source1);

  // Lock in another tab of this browser locks this one too (a reload to
  // the login screen); last, as it reloads the page. Another key changing
  // does not.
  const storageEvent = (init) => appWin().dispatchEvent(new (appWin().StorageEvent)('storage', init));
  let since = appLoads;
  storageEvent({ key: 'standby.something-else', oldValue: 'a', newValue: null });
  check('small fixes: another stored key changing does not reload', !(await waitForLoad(since, 800)), 'loads=' + appLoads);
  // A tab opened after login read the token from storage: no in-memory
  // copy, but the removed token was there.
  global.memToken = null;
  since = appLoads;
  storageEvent({ key: 'standby.sessionToken', oldValue: 'token-from-login', newValue: null });
  check('small fixes: Lock in another tab reloads a tab opened after login', await waitForLoad(since), 'loads=' + appLoads);
  // Storage cleared in another tab (key null) with a password set.
  global.authInfo.required = true;
  since = appLoads;
  storageEvent({ key: null, oldValue: null, newValue: null });
  check('small fixes: storage cleared in another tab reloads this one when a password is set', await waitForLoad(since), 'loads=' + appLoads);
});
