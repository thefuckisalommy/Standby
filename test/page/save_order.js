'use strict';
section('save order', async () => {
  // --- 29. save order, partial saves, the check-in confirm (0.8.30) ---
  // Every step of a save leaves the set no less safe than the result:
  // Add with several transactions creates the set unarmed and arms it
  // last; Edit saves the set before new transactions join it.
  const log29 = [];
  let failHex29 = null; // an add of this hex answers a simulated server error
  window.__appFetchHook = (path, opts, fetch29) => {
    const m = (opts && opts.method) || 'GET';
    if (failHex29 && path === '/api/bitcoin/txs' && m === 'POST' && opts.body.indexOf(failHex29) !== -1) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'simulated failure' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
    }
    if (m !== 'GET' && !/\/api\/settings$/.test(path) && path !== '/api/bitcoin/txs/preview') log29.push({ m, path, body: opts && opts.body ? JSON.parse(opts.body) : null });
    return fetch29(path, opts);
  };
  const steps29 = () => log29.map((x) => x.m + ' ' + x.path.replace(/\/[a-z]+_[0-9a-f]+$/, '/:id'));
  els['btn-btc-add-open'].click();
  doc().getElementById('set-label').value = 'Dom Order Set';
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(1, 460001);
  addHex(1).value = craftHex(2, 460002);
  await saveSet();
  check('save order: Add with two creates the set unarmed, adds the second, then arms it',
    JSON.stringify(steps29()) === JSON.stringify(['POST /api/bitcoin/txs', 'POST /api/bitcoin/txs', 'PUT /api/bitcoin/sets/:id'])
    && log29[0].body.enabled === false && log29[2].body.enabled === true && !!log29[2].body.trigger, JSON.stringify(log29));
  const st29 = await (await fetch('/api/state')).json();
  const set29 = (st29.bitcoin.sets || []).find((x) => x.label === 'Dom Order Set');
  check('save order: the set ends armed with both transactions', !!set29 && set29.enabled === true && set29.txIds.length === 2, JSON.stringify(set29));
  log29.length = 0;
  await rerender();
  const card29 = listCards('active').find((c) => cardTitle(c) === 'Dom Order Set');
  if (card29) cardButton(card29, 'Edit').click();
  els['set-enabled'].checked = false;
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(3, 460003);
  await saveSet();
  check('save order: Edit saves the set (disarmed) before the new transaction joins',
    JSON.stringify(steps29()) === JSON.stringify(['PUT /api/bitcoin/sets/:id', 'POST /api/bitcoin/txs'])
    && log29[0].body.enabled === false, JSON.stringify(log29));
  const st29b = await (await fetch('/api/state')).json();
  const set29b = (st29b.bitcoin.sets || []).find((x) => x.label === 'Dom Order Set');
  check('save order: the set ends unarmed with three transactions', !!set29b && set29b.enabled === false && set29b.txIds.length === 3, JSON.stringify(set29b));
  // An invalid entry is caught by the check before anything is saved.
  log29.length = 0;
  els['btn-btc-add-open'].click();
  doc().getElementById('set-label').value = 'Dom Partial Set';
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(4, 460004);
  addHex(1).value = 'abcd';
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: an invalid transaction stops the save in the popup (nothing sent)',
    els['set-modal'].classList.contains('open') && els['set-msg'].textContent.indexOf('invalid transaction') !== -1 && log29.length === 0,
    els['set-msg'].textContent + ' ' + JSON.stringify(steps29()));
  // A failure part way (here the server refusing the second add) closes
  // the popup and says what was stored.
  addHex(1).value = craftHex(5, 460014);
  failHex29 = addHex(1).value;
  await saveSet();
  failHex29 = null;
  check('partial save: the popup closes', !els['set-modal'].classList.contains('open'), '');
  check('partial save: the list message says 1 of 2 was added and to use Edit for the rest',
    els['btc-all-msg'].textContent.indexOf('Added 1 of 2 transactions') !== -1 && els['btc-all-msg'].textContent.indexOf('Use Edit to add the rest') !== -1,
    els['btc-all-msg'].textContent);
  const st29c = await (await fetch('/api/state')).json();
  const set29c = (st29c.bitcoin.sets || []).find((x) => x.label === 'Dom Partial Set');
  check('partial save: the set holds the one that was added, unarmed (it was to be armed last)',
    !!set29c && set29c.txIds.length === 1 && set29c.enabled === false, JSON.stringify(set29c));
  // Replacing a set's only transaction: the set is saved unarmed, the new
  // one joins, then the old one goes and the set is armed in the last step.
  els['btn-btc-add-open'].click();
  doc().getElementById('set-label').value = 'Dom Replace Set';
  addHex(0).value = craftHex(7, 460007);
  await saveSet();
  const st29r = await (await fetch('/api/state')).json();
  const set29r = (st29r.bitcoin.sets || []).find((x) => x.label === 'Dom Replace Set');
  const old29r = set29r ? set29r.txIds[0] : null;
  await rerender();
  const card29r = listCards('active').find((c) => cardTitle(c) === 'Dom Replace Set');
  if (card29r) cardButton(card29r, 'Edit').click();
  els['btn-set-add-tx'].click();
  addHex(0).value = craftHex(8, 460008);
  fireInput(addHex(0)); // as typing does: the old one's delete enables
  const box29r = els['set-members-list'].kids[0];
  box29r.kids[0].kids[1].click();
  log29.length = 0;
  els['btn-set-save'].click();
  check('replace: deleting the only transaction asks first',
    els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Delete a transaction?', els['confirm-title'].textContent);
  els['confirm-proceed'].click();
  await settleSave();
  check('replace: saved unarmed, the new one joins, then the old one goes and it is armed last',
    JSON.stringify(steps29()) === JSON.stringify(['PUT /api/bitcoin/sets/:id', 'POST /api/bitcoin/txs', 'PUT /api/bitcoin/sets/:id'])
    && log29[0].body.enabled === false && !('txIds' in log29[0].body)
    && log29[2].body.enabled === true && Array.isArray(log29[2].body.txIds) && log29[2].body.txIds.length === 1 && log29[2].body.txIds[0] !== old29r,
    JSON.stringify(log29));
  const st29r2 = await (await fetch('/api/state')).json();
  const set29r2 = (st29r2.bitcoin.sets || []).find((x) => x.label === 'Dom Replace Set');
  check('replace: the set ends armed with only the new transaction',
    !!set29r2 && set29r2.enabled === true && set29r2.txIds.length === 1 && set29r2.txIds[0] !== old29r
    && !(st29r2.bitcoin.txs || []).some((t) => t.id === old29r), JSON.stringify(set29r2));
  // Before saving, new transactions are checked: one already stored stops
  // the save in the popup; one spending the same coins asks first.
  const prev29 = 'ef'.repeat(32);
  const craftPrev29 = (vout, value) => craftHex(vout, value, prev29);
  const addDup29 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftPrev29(0, 470001), label: 'Dom Coins A', trigger: { type: 'manual', params: {} } }) });
  check('pre-save check: a fixture tx adds', addDup29.status === 201, 'status=' + addDup29.status);
  await rerender();
  log29.length = 0;
  els['btn-btc-add-open'].click();
  addHex(0).value = craftPrev29(0, 470001);
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: an already-stored transaction stops the save in the popup (nothing sent)',
    els['set-modal'].classList.contains('open') && els['set-msg'].textContent.indexOf('is already stored as "Dom Coins A"') !== -1
    && !log29.some((x) => x.path === '/api/bitcoin/txs' || x.path.indexOf('/api/bitcoin/sets/') === 0), els['set-msg'].textContent + ' ' + JSON.stringify(steps29()));
  addHex(0).value = craftPrev29(0, 470002);
  els['btn-set-save'].click();
  await waitForRender();
  check('pre-save check: one spending the same coins asks first',
    els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Spends the same coins as another transaction?'
    && els['confirm-body'].textContent.indexOf('"Dom Coins A"') !== -1, els['confirm-body'].textContent);
  els['confirm-cancel'].click();
  check('pre-save check: Cancel keeps the popup open with nothing added',
    els['set-modal'].classList.contains('open') && !log29.some((x) => x.path === '/api/bitcoin/txs'), JSON.stringify(steps29()));
  els['btn-set-save'].click();
  await waitForRender();
  els['confirm-proceed'].click();
  await waitForRender();
  const st29s = await (await fetch('/api/state')).json();
  check('pre-save check: Add anyway adds it', !els['set-modal'].classList.contains('open')
    && (st29s.bitcoin.txs || []).filter((t) => t.totalOutSats === '470001' || t.totalOutSats === '470002').length === 2, '');
  for (const t of (st29s.bitcoin.txs || []).filter((x) => x.totalOutSats === '470001' || x.totalOutSats === '470002')) await deleteSet(await setOf(t.id));
  window.__appFetchHook = null;
  // The check-in confirm shows only when the set ends up armed (the
  // server resets nothing for an unarmed one). The page clock is moved 34
  // days on, so a 35-day rule is in its danger zone.
  const now29 = global.Date.now;
  global.Date.now = () => now29() + 34 * 86400000;
  try {
    els['btn-btc-add-open'].click();
    addHex(0).value = craftHex(5, 460005);
    els['set-enabled'].checked = false;
    await saveSet();
    check('check-in confirm: none when adding unarmed', !els['confirm-modal'].classList.contains('open'),
      els['confirm-title'] && els['confirm-title'].textContent);
    els['btn-btc-add-open'].click();
    addHex(0).value = craftHex(6, 460006);
    await saveSet();
    check('check-in confirm: asked when adding armed', els['confirm-modal'].classList.contains('open')
      && els['confirm-title'].textContent === 'Reset your check-in?', els['confirm-title'] && els['confirm-title'].textContent);
    check('check-in confirm: no "armed by default" wording', elText(els['confirm-modal']).indexOf('armed by default') === -1, elText(els['confirm-modal']));
    els['confirm-cancel'].click();
    els['btn-set-cancel'].click();
    // Shortening an armed check-in rule inside its danger zone asks too.
    const ckEdit = cardButton(selectCard('Dom Check-in'), 'Edit');
    if (ckEdit) ckEdit.click();
    const ckDays = doc().getElementById('set-rule-0-threshold');
    if (ckDays) { ckDays.value = '30'; fireInput(ckDays); }
    els['btn-set-save'].click();
    await waitForRender();
    check('check-in confirm: asked when shortening an armed check-in rule ("Save and reset")',
      els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Reset your check-in?'
      && els['confirm-proceed'].textContent === 'Save and reset', els['confirm-title'] && els['confirm-title'].textContent);
    els['confirm-cancel'].click();
    els['btn-set-cancel'].click();
  } finally { global.Date.now = now29; }
  const st29d = await (await fetch('/api/state')).json();
  for (const x of (st29d.bitcoin.sets || []).filter((y) => /^Dom (Order|Partial|Replace) Set$/.test(y.label) || (y.txIds.length === 1 && (st29d.bitcoin.txs || []).some((t) => t.id === y.txIds[0] && t.totalOutSats === '460005')))) {
    const d29 = await fetch('/api/bitcoin/sets/' + x.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('save order: fixture set removed', d29.status === 200, 'status=' + d29.status);
  }
  await rerender();

  // Restore the seeded state for the width check.
  const cad60 = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checkCadenceSeconds: 60 }) });
  check('live view: the check cadence restores to 60s', cad60.status === 200, 'status=' + cad60.status);
  const reP26 = await putSet(await setOf(domPrice26.id), { enabled: true });
  check('live view: Dom Price re-arms', reP26.status === 200, 'status=' + reP26.status);
  const reOr26 = await putSet(await setOf(domOr26.id), { enabled: true });
  check('live view: Dom Rules OR re-arms (stub price back to $98,200, so its price rule watches)', reOr26.status === 200, 'status=' + reOr26.status);
  if (liveNewId) {
    const delLive = await deleteSet(await setOf(liveNewId));
    check('live view: the Dom Live New tx is removed', delLive.status === 200, 'status=' + delLive.status);
  }
  await rerender();

  // (0.8.8) Re-seed the finite grace §25 resumed: the width check
  // measures the grace card at 390px, so it must be visible.
  await setDomGrace({ graceUntil: new Date(Date.now() + 7 * 86400000).toISOString(), triggeredAt: new Date().toISOString(), offlineGapDays: 8 });
  await rerender();
  check('live view: a finite grace is left active for the width check',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
});
