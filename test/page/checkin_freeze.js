'use strict';
section('checkin freeze', async () => {
  // --- 6. disarm freezes a bar, re-arm resumes it ---
  // The card stays while any check-in tx is active.
  check('dynamic strip 0.8.0: the seeded check-in tx id is known', !!checkinId, 'id=' + checkinId);
  const dis = await putSet(await setOf(checkinId), { enabled: false });
  check('dynamic strip 0.8.0: the check-in tx disarms via the API', dis.status === 200, 'status=' + dis.status);
  await rerender();
  check('dynamic strip 0.8.0: disarming one check-in tx leaves BOTH bars (its own frozen, the 10d tx live)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  check('dynamic strip 0.8.0: the disarmed bar is frozen (class frozen, caption names it disarmed)',
    (checkinBar('Dom Check-in') || {}).cls.split(' ').includes('frozen')
    && (checkinBar('Dom Check-in') || {}).caption.indexOf('disarmed, frozen') !== -1,
    JSON.stringify(checkinBar('Dom Check-in')));
  check('dynamic strip 0.8.0: the 10d bar stays live (no frozen class)',
    !((checkinBar('Dom Check-in 10d') || {}).cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBar('Dom Check-in 10d')));
  check('dynamic strip 0.8.0: the card stays visible while a check-in tx is disarmed',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  const dis10 = checkin10Id ? await putSet(await setOf(checkin10Id), { enabled: false }) : null;
  check('dynamic strip 0.8.0: the 10d check-in tx disarms via the API', !!dis10 && dis10.status === 200, dis10 ? 'status=' + dis10.status : 'no id');
  await rerender();
  check('dynamic strip 0.8.0: with both check-in txs disarmed, BOTH frozen bars remain',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  check('dynamic strip 0.8.0: with both disarmed the check-in card stays visible (frozen bars, not hidden)',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  check('dynamic strip 0.8.1: the other six cards are still rendered while the strip is frozen',
    ['Dom Price', 'Dom UTXO', 'Dom Manual', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket'].every((t) => !!cardByTitle(t)), txCards().map(cardTitle).join(', '));
  check('dynamic strip 0.8.1: the readiness rows remain (eight blocks) while the strip is frozen',
    (readinessBlocks() || []).length === 8, (readinessBlocks() || []).length);
  const rearm = await putSet(await setOf(checkinId), { enabled: true });
  check('dynamic strip 0.8.0: the check-in tx re-arms via the API', rearm.status === 200, 'status=' + rearm.status);
  const rearm10 = checkin10Id ? await putSet(await setOf(checkin10Id), { enabled: true }) : null;
  check('dynamic strip 0.8.0: the 10d check-in tx re-arms via the API', !!rearm10 && rearm10.status === 200, rearm10 ? 'status=' + rearm10.status : 'no id');
  await rerender();
  check('dynamic strip 0.8.0: re-arming the check-in txs unfreezes both bars (no frozen class, card visible)',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none' && (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => !b.cls.split(' ').includes('frozen')),
    els['checkin-card'] && els['checkin-card'].style.display + ' bars=' + JSON.stringify(checkinBars()));
});
