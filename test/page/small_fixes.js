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

  // Lock in another tab of this browser locks this one too (a reload to
  // the login screen); last, as it reloads the page.
  global.memToken = 'token-from-this-tab';
  const since = appLoads;
  appWin().dispatchEvent(new (appWin().StorageEvent)('storage', { key: 'standby.sessionToken', newValue: null }));
  check('small fixes: Lock in another tab reloads this one', await waitForLoad(since), 'loads=' + appLoads);
});
