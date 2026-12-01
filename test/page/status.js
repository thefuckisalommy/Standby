'use strict';
section('status', async () => {
  // --- 12. status pill: "armed", not "Ready + armed" ---
  // A problem state reads "Label + armed"; disarmed reads "unarmed". A
  // shared input turns the card pill amber (the seeded txs all spend
  // FINNEY:1), but readiness pills stay green.
  for (const label of ['Dom Check-in', 'Dom Price', 'Dom UTXO', 'Dom Manual']) {
    const card = cardByTitle(label);
    const pill = card && cardStatus(card);
    check('pill 0.8.0: "' + label + '" card pill reads just "armed" (shared input, amber)',
      !!pill && pill.textContent === 'armed' && pill.className === 'pill warn',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
    const rb = readinessBlock(label);
    check('pill 0.8.0: "' + label + '" readiness pill reads just "armed" (green)',
      !!rb && rb.status === 'armed' && rb.statusCls === 'pill ok',
      rb ? rb.status + ' / ' + rb.statusCls : 'no block');
  }
  // A healthy tx with a unique input (FINNEY:2, spent by no other
  // tx) reads "armed" on a GREEN card pill.
  const addHealthy = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 200101), label: 'Dom Pill healthy', trigger: { type: 'manual', params: {} } }) });
  check('pill 0.8.0: a tx with a unique input adds via the API', addHealthy.status === 201, 'status=' + addHealthy.status);
  const healthyJson = addHealthy.status === 201 ? await addHealthy.json() : {};
  const healthyId = (healthyJson.tx || {}).id || null;
  await rerender();
  const healthyCard = cardByTitle('Dom Pill healthy');
  const healthyPill = healthyCard && cardStatus(healthyCard);
  check('pill 0.8.0: the healthy tx card pill reads "armed" on green',
    !!healthyPill && healthyPill.textContent === 'armed' && healthyPill.className === 'pill ok',
    healthyPill ? healthyPill.textContent + ' / ' + healthyPill.className : 'no pill');
  const healthyRb = readinessBlock('Dom Pill healthy');
  check('pill 0.8.0: the healthy tx readiness pill reads "armed" on green',
    !!healthyRb && healthyRb.status === 'armed' && healthyRb.statusCls === 'pill ok',
    healthyRb ? healthyRb.status + ' / ' + healthyRb.statusCls : 'no block');
  // Disarming it reads "unarmed" (unchanged by this change); re-arm
  // so the instance ends as it started.
  const disH = healthyId ? await putSet(await setOf(healthyId), { enabled: false }) : null;
  check('pill 0.8.0: disarming the healthy tx via the API', !!disH && disH.status === 200, disH ? 'status=' + disH.status : 'no id');
  await rerender();
  const disPill = cardByTitle('Dom Pill healthy') && cardStatus(cardByTitle('Dom Pill healthy'));
  check('pill 0.8.0: the disarmed tx card pill reads "unarmed"',
    !!disPill && disPill.textContent === 'unarmed',
    disPill ? disPill.textContent + ' / ' + disPill.className : 'no pill');
  const rearmH = healthyId ? await putSet(await setOf(healthyId), { enabled: true }) : null;
  check('pill 0.8.0: re-arming the healthy tx via the API', !!rearmH && rearmH.status === 200, rearmH ? 'status=' + rearmH.status : 'no id');
  await rerender();
  // A timelocked tx (locktime 950000) reads "Timelocked + armed" after a
  // dry run.
  const addTl = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftLocktimeHex(3, 950000, 200103), label: 'Dom Pill timelocked', trigger: { type: 'manual', params: {} } }) });
  check('pill 0.8.0: the timelocked tx adds via the API', addTl.status === 201, 'status=' + addTl.status);
  await rerender();
  const tlCard = cardByTitle('Dom Pill timelocked');
  const tlDry = tlCard && cardButton(tlCard, 'Dry-run');
  check('pill 0.8.0: the timelocked card has a Dry-run button', !!tlDry, '');
  if (tlDry) tlDry.click();
  await new Promise((r) => setTimeout(r, 2500));
  const tlCard2 = cardByTitle('Dom Pill timelocked');
  const tlPill = tlCard2 && cardStatus(tlCard2);
  check('pill 0.8.0: the timelocked tx pill reads "Timelocked + armed"',
    !!tlPill && tlPill.textContent === 'Timelocked + armed',
    tlPill ? tlPill.textContent + ' / ' + tlPill.className : 'no pill');
  const tlRb = readinessBlock('Dom Pill timelocked');
  check('pill 0.8.0: the timelocked readiness pill reads "Timelocked + armed"',
    !!tlRb && tlRb.status === 'Timelocked + armed',
    tlRb ? tlRb.status + ' / ' + tlRb.statusCls : 'no block');

  // --- 13. a very long label ---
  // This proves the row renders (labels are capped at 80 chars); test/browser/width.js proves it stays one
  // line at 390px.
  const LONG_LABEL = 'A very long transaction label that must be truncated with an ellipsis on the readiness row, never wrapping the status pill';
  const STORED_LABEL = LONG_LABEL.slice(0, 80);
  const longAdd = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(4, 200105), label: LONG_LABEL, trigger: { type: 'manual', params: {} } }) });
  check('readiness rows: the long-label tx adds (201)', longAdd.status === 201, 'status=' + longAdd.status);
  await rerender();
  const longRb = readinessBlock(STORED_LABEL);
  check('readiness rows: the long-label tx renders in the readiness list with its stored (80-char) label',
    !!longRb && longRb.label === STORED_LABEL, longRb ? longRb.label : 'no block');
  check('readiness rows: the long-label row state line reads "Never fires — manual only"',
    !!longRb && longRb.state === 'Never fires \u2014 manual only',
    longRb ? longRb.state : 'no block');
  check('readiness rows: the long-label row status pill reads "armed"',
    !!longRb && longRb.status === 'armed', longRb ? longRb.status : 'no block');

  // --- 14. held window + shared check-in reset ---
  // Backdate the clock and lastOnlineAt 40 days: a grace sets on the read,
  // both bars read past due in their own windows as 'grace', the pill
  // reads Grace period, and the card shows. Check in resets both bars to 0
  // (the grace stays).
  const heldSt = (await readState());
  const heldNow = Date.now();
  // The 30 s margin keeps the floored day count exact despite the freeze
  // offset banked earlier.
  heldSt.checkin.lastCheckinAt = new Date(heldNow - 40 * 86400000 - 30000).toISOString();
  heldSt.checkin.lastOnlineAt = new Date(heldNow - 40 * 86400000).toISOString();
  await writeState(heldSt);
  // Drop the heartbeat too, or the running app's would override the seeded
  // 40-day gap.
  await unlinkHeartbeat();
  await rerender();
  const heldBar35 = checkinBar('Dom Check-in');
  const heldBar10 = checkinBar('Dom Check-in 10d');
  check('held bars: the 35d bar reads "40 of 35 days elapsed — held by grace" (its own window, not pushed out)',
    !!heldBar35 && heldBar35.caption === '40 of 35 days elapsed — held by grace', heldBar35 ? heldBar35.caption : 'no bar');
  check('held bars: the 10d bar reads "40 of 10 days elapsed — held by grace" too',
    !!heldBar10 && heldBar10.caption === '40 of 10 days elapsed — held by grace', heldBar10 ? heldBar10.caption : 'no bar');
  check('held bars: both bars are full (40 of 35 / 40 of 10) with an amber fill',
    !!heldBar35 && heldBar35.width === 100 && heldBar35.fillBg === 'var(--warn)'
    && !!heldBar10 && heldBar10.width === 100 && heldBar10.fillBg === 'var(--warn)',
    (heldBar35 ? heldBar35.width + '/' + heldBar35.fillBg : '—') + ' / ' + (heldBar10 ? heldBar10.width + '/' + heldBar10.fillBg : '—'));
  check('held bars: the status pill reads "Grace period"',
    els['status-pill'] && els['status-pill'].textContent === 'Grace period',
    els['status-pill'] && els['status-pill'].textContent);
  // Held count 9: the 7 trigger txs plus the two FINNEY:0 txs from §8 (the
  // conflict tx already broadcast, so it is pending, not held). It must
  // match the per-card pills.
  const heldN14 = gracePillCount();
  check('held bars: the grace card shows the 40-day gap and the held txs',
    els['grace-card'] && els['grace-card'].style.display !== 'none'
    && els['grace-text'] && elText(els['grace-text']) === 'Grace period has been activated because the device was offline for 40 days.'
    && els['grace-held'] && elText(els['grace-held']) === '9 transactions are held by grace, 2 of them would fire now.',
    elText(els['grace-text']) + ' / ' + elText(els['grace-held']));
  check('held bars: the held count is 9 (7 trigger txs + the 2 FINNEY:0 txs from §8)',
    heldN14 === 9, 'grace pills: ' + heldN14);
  // 2 of the 9 would fire now: the two past-due check-ins. The rest read
  // watching on their stored slices; the conflict tx is not held.
  const st14 = await (await fetch('/api/state')).json();
  const heldLabels14 = txCards().filter((c) => { const p = cardStatus(c); return !!p && p.textContent === 'Grace'; }).map(cardTitle);
  const wf14 = (st14.bitcoin.txs || []).filter((t) => heldLabels14.includes(t.label) && (t.triggerStatus || {}).wouldFire).map((t) => t.label);
  check('held bars: 2 of the 9 held would fire now (the two past-due check-ins)',
    wf14.length === 2 && wf14.includes('Dom Check-in') && wf14.includes('Dom Check-in 10d'), wf14.join(', '));
  check('held bars: the grace countdown starts at "Day 0 of 7" with "7 days left"',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 0 of 7'
    && els['grace-bar-left'] && (els['grace-bar-left'].textContent || '').indexOf('7 days left · until ') === 0
    && els['grace-bar-fill'] && els['grace-bar-fill'].style.width === '0%',
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent) + ' / ' + (els['grace-bar-fill'] && els['grace-bar-fill'].style.width));
  // The shared Check in button resets every bar to 0.
  els['btn-checkin'].click();
  await new Promise((r) => setTimeout(r, 1500));
  await rerender();
  const resetBar35 = checkinBar('Dom Check-in');
  const resetBar10 = checkinBar('Dom Check-in 10d');
  check('check-in resets: the 35d bar reads "0 of 35 days elapsed" after checking in',
    !!resetBar35 && resetBar35.caption === '0 of 35 days elapsed', resetBar35 ? resetBar35.caption : 'no bar');
  check('check-in resets: the 10d bar reads "0 of 10 days elapsed" after checking in',
    !!resetBar10 && resetBar10.caption === '0 of 10 days elapsed', resetBar10 ? resetBar10.caption : 'no bar');
  check('check-in resets: both bar fills are 0% wide after checking in',
    !!resetBar35 && resetBar35.width === 0 && !!resetBar10 && resetBar10.width === 0,
    (resetBar35 ? resetBar35.width : '—') + ' / ' + (resetBar10 ? resetBar10.width : '—'));
  check('check-in resets: the status pill reads "On track" again (clock fresh, nothing past due)',
    els['status-pill'] && els['status-pill'].textContent === 'On track',
    els['status-pill'] && els['status-pill'].textContent);
  // Every check-in holder disarmed: the pill reads a grey "Disarmed" and
  // the card is marked off; arming them again restores it.
  const stOff = await (await fetch('/api/state')).json();
  const armedTx = (stOff.bitcoin.txs || []).filter((t) => t.enabled).map((t) => t.id);
  const armedSets = (stOff.bitcoin.sets || []).filter((s) => s.enabled).map((s) => s.id);
  for (const id of armedTx) await putSet(await setOf(id), { enabled: false });
  for (const id of armedSets) await fetch('/api/bitcoin/sets/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  await rerender();
  check('check-in disarmed: with every check-in transaction disarmed the pill reads a grey "Disarmed"',
    els['status-pill'].textContent === 'Disarmed' && els['status-pill'].className === 'pill muted',
    els['status-pill'].textContent + ' / ' + els['status-pill'].className);
  check('check-in disarmed: the card is marked off and says none will broadcast',
    els['checkin-card'].classList.contains('ck-off') && /none will broadcast/.test(els['status-line'].textContent), els['status-line'].textContent);
  for (const id of armedTx) await putSet(await setOf(id), { enabled: true });
  for (const id of armedSets) await fetch('/api/bitcoin/sets/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
  await rerender();
  check('check-in disarmed: armed again, the pill is back to "On track"',
    els['status-pill'].textContent === 'On track' && !els['checkin-card'].classList.contains('ck-off'), els['status-pill'].textContent);
  check('check-in resets: the grace card is still visible — checking in does not clear the grace',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);

  // --- 15. settled / pending check-in txs get no bar ---
  // Stale, broadcast, pending and Slipstream-pending txs lose their bar;
  // failed and conflict keep it. All archived hides the card; restoring
  // brings it back (also exercises the frontend's fallback filter).
  const domTx = (await readState()).bitcoin.txs.find((t) => t.label === 'Dom Check-in') || {};
  const domTxid = domTx.txid || '';
  const domNow = new Date().toISOString();
  await setDomTxFate('Dom Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  await rerender();
  check('archived bars: a stale check-in tx gets no bar (only the 10d bar remains)',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  check('archived bars: the card stays visible while the 10d check-in tx is still active',
    els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  await setDomTxFate('Dom Check-in', { status: 'broadcast', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', broadcastedAt: domNow },
    { txid: domTxid, broadcastedAt: domNow, method: 'mempool.space', confirmations: 5, blockHeight: 899995, found: true, checkedAt: domNow });
  await rerender();
  check('archived bars: a broadcasted (confirmed) check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  await setDomTxFate('Dom Check-in', { status: 'broadcast', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', broadcastedAt: domNow },
    { txid: domTxid, broadcastedAt: domNow, method: 'mempool.space', confirmations: 0, blockHeight: null, found: true, checkedAt: domNow });
  await rerender();
  check('archived bars: a pending (broadcast, 0 confirmations) check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  await setDomTxFate('Dom Check-in', { status: 'submitted-slipstream', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'slipstream', lastAttemptAt: domNow }, null);
  await rerender();
  check('archived bars: a slipstream-pending check-in tx gets no bar',
    (checkinBars() || []).length === 1 && !!checkinBar('Dom Check-in 10d') && !checkinBar('Dom Check-in'),
    JSON.stringify(checkinBars()));
  await setDomTxFate('Dom Check-in', { status: 'failed', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'simulated failure' }, null);
  await rerender();
  check('archived bars: a failed check-in tx KEEPS its bar (still owed a broadcast)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  await setDomTxFate('Dom Check-in', { status: 'conflict', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent by an unconfirmed transaction' }, null);
  await rerender();
  check('archived bars: a conflict check-in tx KEEPS its bar (active with a warning)',
    (checkinBars() || []).length === 2 && !!checkinBar('Dom Check-in') && !!checkinBar('Dom Check-in 10d'),
    JSON.stringify(checkinBars()));
  // Both archived: no bars and the card hides (both server and fallback
  // paths).
  await setDomTxFate('Dom Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTxid, method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  const domTx10 = (await readState()).bitcoin.txs.find((t) => t.label === 'Dom Check-in 10d') || {};
  await setDomTxFate('Dom Check-in 10d', { status: 'stale', kind: 'release', trigger: 'checkin', txid: domTx10.txid || '', method: 'mempool.space', lastAttemptAt: domNow, error: 'inputs spent: staged' }, null);
  await rerender();
  check('archived bars: with every armed check-in tx archived the bars are gone',
    (checkinBars() || []).length === 0, JSON.stringify(checkinBars()));
  check('archived bars: with no active check-in tx the check-in card hides (display none)',
    els['checkin-card'] && els['checkin-card'].style.display === 'none',
    els['checkin-card'] && els['checkin-card'].style.display);
  // Restore both to active so the run ends clean.
  await setDomTxFate('Dom Check-in', null, null);
  await setDomTxFate('Dom Check-in 10d', null, null);
  await rerender();
  check('archived bars: clearing the fates restores both bars and the card',
    (checkinBars() || []).length === 2 && els['checkin-card'] && els['checkin-card'].style.display !== 'none',
    JSON.stringify(checkinBars()) + ' display=' + (els['checkin-card'] && els['checkin-card'].style.display));
});
