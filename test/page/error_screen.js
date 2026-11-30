// The state-error screen (#state-error-card) and its restore and
// start-fresh flows, on the error-phase instance: its state is broken and
// the app restarted through error_screen.node.js. dom_launcher099.py boots
// it and seeds one tx.
'use strict';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The names in the Transactions list.
function txvRowNames() {
  return ((els['txv-rows'] && els['txv-rows'].kids) || []).filter((r) => r.classList.contains('txv-row'))
    .map((r) => elText(r.kids[0].kids[0]));
}
// Poll /api/health until it answers the wanted status (200 healthy, 500
// broken) or 15 s pass. Returns the last status, 0 if nothing answered.
async function waitHealth(want) {
  const t0 = Date.now();
  let last = 0;
  while (Date.now() - t0 < 15000) {
    try {
      last = (await fetch('/api/health')).status;
      if (last === want) return last;
    } catch (e) { last = 0; }
    await sleep(250);
  }
  return last;
}
async function waitPortClosed() {
  const t0 = Date.now();
  while (Date.now() - t0 < 10000) {
    try { await fetch('/api/health'); } catch (e) { return true; }
    await sleep(250);
  }
  return false;
}
async function restartBroken() {
  await stopApp();
  await waitPortClosed();
  await corruptState();
  await startApp();
}
function errorCardVisible() {
  const card = els['state-error-card'];
  return !!card && card.style.display !== 'none';
}
// The page asks for a file from the restore input: hand it one.
function chooseFile(input, text) {
  const dt = new DataTransfer();
  dt.items.add(new File([text], 'standby-backup.json', { type: 'application/json' }));
  input.files = dt.files;
  fireChange(input);
}

section('error screen', async () => {
  // --- healthy baseline ------------------------------------------------
  check('error: load completed (no load error)', !loadError(), loadError() || '');
  check('error: error card hidden on a healthy app', !errorCardVisible(), '');
  const st0 = await (await fetch('/api/state')).json();
  check('error: seeded tx present before breaking', (st0.bitcoin.txs || []).length === 1, (st0.bitcoin.txs || []).length);
  const backup = await (await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).text();
  check('error: backup downloads before breaking', backup.indexOf('Dom Error') !== -1, backup.slice(0, 120));

  // --- break the state, restart, the error view shows -----------------
  await restartBroken();
  check('error: health 500s after corrupting state + backups', (await waitHealth(500)) === 500, '');
  await rerender();
  check('error: error card shows on broken state', errorCardVisible(), '');
  check('error: tab bar hidden while the error view is up', els['tabs'].style.display === 'none', '');
  check('error: detail names the corrupt state file',
    elText(els['state-error-detail']).indexOf('state.json is corrupt') !== -1, elText(els['state-error-detail']));
  check('error: no plain notice — the state-error path was taken, not the generic one', !loadError(), loadError() || '');

  // --- restore from the backup file ------------------------------------
  els['btn-state-restore'].click();
  const loads = appLoads;
  chooseFile(els['state-restore-file'], backup);
  await sleep(800);
  const rpTitle = () => elText(els['restore-progress-title']);
  const rpItems = () => els['restore-progress-list'].kids.map((li) => li.textContent).join(' | ');
  check('error: the restore pop-out opens and ends on "Backup restored"',
    els['restore-progress-modal'].classList.contains('open') && rpTitle() === 'Backup restored', rpTitle());
  check('error: the pop-out lists the restored transaction', rpItems().indexOf('1 transaction restored') !== -1, rpItems());
  check('error: the pop-out offers Done', els['restore-progress-actions'].style.display === '', '');
  check('error: no reload until Done is pressed', appLoads === loads, '');
  els['btn-restore-progress-close'].click();
  check('error: Done closes the pop-out and reloads the page', await waitForLoad(loads), '');
  check('error: health 200 again after restore', (await waitHealth(200)) === 200, '');
  const st1 = await (await fetch('/api/state')).json();
  check('error: the seeded tx is back after restore',
    (st1.bitcoin.txs || []).length === 1 && (st1.bitcoin.txs[0] || {}).label === 'Dom Error', (st1.bitcoin.txs || []).length);
  await waitForRender(3000);
  check('error: error card hidden again after restore + reload', !errorCardVisible(), '');
  check('error: the tx is listed again after restore + reload', txvRowNames().includes('Dom Error'), txvRowNames().join(', '));

  // --- break it again, start fresh --------------------------------------
  await restartBroken();
  check('error: health 500s after breaking it a second time', (await waitHealth(500)) === 500, '');
  await rerender();
  check('error: error card shows again on the second break', errorCardVisible(), '');
  els['btn-state-reset'].click();
  await sleep(200);
  check('error: start-fresh opens the delete-all modal', els['fresh-modal'].classList.contains('open'), '');
  check('error: no "download a backup first" here (nothing loads to back up)',
    els['fresh-backup-row'].style.display === 'none', els['fresh-backup-row'].style.display);
  const loads2 = appLoads;
  els['btn-fresh-go'].click();
  await sleep(300);
  check('error: start fresh needs DELETE typed first',
    appLoads === loads2 && /Type DELETE/.test(elText(els['fresh-msg'])), elText(els['fresh-msg']));
  els['fresh-confirm'].value = 'DELETE';
  els['btn-fresh-go'].click();
  check('error: start-fresh reloads the page', await waitForLoad(loads2), '');
  check('error: health 200 again after start fresh', (await waitHealth(200)) === 200, '');
  const st2 = await (await fetch('/api/state')).json();
  check('error: state is a fresh default after start fresh (0 txs)', (st2.bitcoin.txs || []).length === 0, (st2.bitcoin.txs || []).length);
  await waitForRender(3000);
  check('error: error card hidden after start fresh + reload', !errorCardVisible(), '');
  check('error: a fresh state runs setup (setup.done false)',
    st2.setup && st2.setup.done === false && els['setup-card'].style.display !== 'none',
    JSON.stringify(st2.setup) + ' ' + els['setup-card'].style.display);

  // --- load-failure notice escapes markup ---
  // A non-state load error whose message is markup must render as text,
  // with no element children.
  await failNextStateLoad('<b>markup</b> & "quotes"');
  await rerender();
  const notice = doc().querySelector('main > .notice.bad');
  check('error: markup load failure takes the generic notice, not the state-error card',
    !!notice && !errorCardVisible(), notice ? notice.textContent : 'no notice');
  check('error: the notice text is literal markup, not parsed HTML',
    !!notice && notice.textContent.indexOf('<b>markup</b>') !== -1, notice ? notice.textContent : 'no notice');
  check('error: the notice has no element children (nothing was parsed as HTML)',
    !!notice && notice.children.length === 0, notice ? notice.children.length : 'no notice');
  check('error: the notice keeps the .notice.bad classes',
    !!notice && notice.className === 'notice bad', notice ? notice.className : 'no notice');

  await stopApp(); // leave nothing running: the launcher stops the receiver + stubs
});
