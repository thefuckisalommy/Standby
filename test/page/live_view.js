'use strict';
section('live view', async () => {
  // --- 26. live view ---
  // The 1-second timer updates the countdown and refreshes once per
  // cadence; values patch in place, structure re-renders only with no
  // popup open or field focused. Timers are fired by hand.
  // Poll until the price slice shows the new stub price (up to a tick).
  async function waitPriceSlice26(label, want, timeoutMs) {
    const t0 = Date.now();
    for (;;) {
      const st = await (await fetch('/api/state')).json();
      const tx = (st.bitcoin.txs || []).find((t) => t.label === label);
      const ts = tx && tx.triggerStatus;
      if (ts && ts.lastPrice === want) return true;
      if (Date.now() - t0 > timeoutMs) return false;
      await sleep26(3000);
    }
  }
  // (a) Values update without a reload, in place.
  const st26a = await (await fetch('/api/state')).json();
  domPrice26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Price');
  const domCheckin26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Check-in');
  const domUtxo26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom UTXO');
  domOr26 = (st26a.bitcoin.txs || []).find((t) => t.label === 'Dom Rules OR');
  const cad10 = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checkCadenceSeconds: 10 }) });
  check('live view: the check cadence drops to 10s for this section', cad10.status === 200, 'status=' + cad10.status);
  // Disarm Dom Price first, so the $160,000 crossing can never
  // broadcast it (it would fire the moment the slice updates).
  const disP26 = await putSet(await setOf(domPrice26.id), { enabled: false });
  check('live view: Dom Price disarms before the price move', disP26.status === 200, 'status=' + disP26.status);
  // Disarm Dom Rules OR while the stub price is $160,000 (its price rule
  // would fire); its block-height rule still provides the primary-only
  // call the stamp check needs. It is re-armed once the price is back.
  const disOr26 = await putSet(await setOf(domOr26.id), { enabled: false });
  check('live view: Dom Rules OR disarms (its price rule would fire at $160,000)', disOr26.status === 200, 'status=' + disOr26.status);
  await rerender();
  const priceCard26 = cardByTitle('Dom Price');
  check('live view: the Dom Price card exists after the re-render', !!priceCard26, '');
  const parts26a = priceCard26 ? boxParts(triggerBoxes(priceCard26)[0]) : null;
  check('live view: before the move the price pill reads Not met',
    !!parts26a && parts26a.pill === 'Not met', parts26a ? parts26a.pill : 'no box');
  check('live view: before the move the price line reads $98,200',
    !!parts26a && parts26a.now.indexOf('$98,200') !== -1, parts26a ? parts26a.now : 'no box');
  const rRow26 = priceCard26 ? (els['readiness-txs'].kids || []).find((c) => c.dataset && c.dataset.setId === domPrice26.setId) : null;
  check('live view: the Dom Price readiness row exists', !!rRow26, '');
  // Leave Dom Price selected with its Details open, to see both survive
  // the tick.
  const sel26 = selectCard('Dom Price');
  const more26 = sel26 && kidWith(txBlocks(sel26)[0], 'txv-more');
  if (more26) more26.click();
  const det26open = () => { const c = snapCard(); return !!c && cardTitle(c) === 'Dom Price' && !!kidWith(txBlocks(c)[0], 'txv-dl'); };
  check('live view: the Dom Price Details open before the tick', det26open(), '');
  // Open the cadence gate: the last fetch was the re-render load.
  await sleep26(11000);
  const setP160 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usd: 160000 }) });
  check('live view: the stub price moves to $160,000', setP160.status === 200, 'status=' + setP160.status);
  const got160 = await waitPriceSlice26('Dom Price', 160000, 100000);
  check('live view: the Dom Price slice reaches $160,000', got160, '');
  // A fresh connection test, so the node rows have a checked
  // time to show (the DOM app's nodes point at the local stubs).
  const connTest26 = await fetch('/api/bitcoin/connection/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('live view: the connection test runs for the node rows', connTest26.status === 200, 'status=' + connTest26.status);
  const tick26 = liveTickFn();
  check('live view: the app registers a 1-second live timer', !!tick26, '');
  if (tick26) await tick26();
  const parts26b = boxParts(triggerBoxes(snapCard())[0]);
  check('live view: after the tick the price pill reads Met',
    !!parts26b && parts26b.pill === 'Met', parts26b ? parts26b.pill : 'no box');
  check('live view: after the tick the price line reads $160,000',
    !!parts26b && parts26b.now.indexOf('$160,000') !== -1, parts26b ? parts26b.now : 'no box');
  check('live view: the readiness row is the SAME element after the tick',
    !!rRow26 && (els['readiness-txs'].kids || []).indexOf(rRow26) !== -1, '');
  check('live view: the selection and its open Details stay across the tick', det26open(), '');
  const less26 = kidWith(txBlocks(snapCard())[0], 'txv-more');
  if (less26) less26.click();
  check('live view: the Dashboard tab stays active across the tick',
    tabButton('dashboard').classList.contains('active'), '');
  check('live view: no overall freshness line — the element is gone',
    !els['live-updated'], '');
  const exPrice26 = els['readiness-exchange-1-price'] ? els['readiness-exchange-1-price'].textContent : '';
  check('live view: the exchange row reads checked time, dash, price',
    /^checked .+ - \$160,000$/.test(exPrice26), exPrice26);
  const nodeChecked26a = els['readiness-primary-checked'] ? els['readiness-primary-checked'].textContent : '';
  const nodeChecked26b = els['readiness-secondary-checked'] ? els['readiness-secondary-checked'].textContent : '';
  check('live view: each node row carries its own checked time left of the pill',
    /^checked /.test(nodeChecked26a) && /^checked /.test(nodeChecked26b), nodeChecked26a + ' / ' + nodeChecked26b);
  // Per-node stamps: a watched nonexistent outpoint makes every tick ask
  // both nodes ~1 ms apart, so ordering is a lottery. Instead, check the
  // primary stamp advances: poll until a later reading is newer.
  async function waitNodeStamps26(timeoutMs) {
    const t0 = Date.now();
    // Baseline: the primary stamp as it stands when the poll
    // starts. A missing baseline is a failure, not a pass.
    let start = null;
    while (start === null) {
      const st = await (await fetch('/api/state')).json();
      const nc = (st.bitcoin && st.bitcoin.connection && st.bitcoin.connection.nodeCheckedAt) || {};
      if (nc.primary) { start = nc.primary; break; }
      if (Date.now() - t0 > timeoutMs) return { start: null, end: null };
      await sleep26(3000);
    }
    for (;;) {
      const st = await (await fetch('/api/state')).json();
      const nc = (st.bitcoin && st.bitcoin.connection && st.bitcoin.connection.nodeCheckedAt) || {};
      if (nc.primary && nc.primary > start) return { start: start, end: nc.primary };
      if (Date.now() - t0 > timeoutMs) return { start: start, end: nc.primary || null };
      await sleep26(3000);
    }
  }
  const nc26 = await waitNodeStamps26(60000);
  check('live view: the primary node stamp advances during the poll (tick asks primary)',
    !!(nc26.start && nc26.end && nc26.end > nc26.start), JSON.stringify(nc26));
  // Dom Rules OR stays disarmed until the end of (d) (its price rule would
  // trip the gate at $160,000).

  // (b) The refresh runs while the Add popup is open and typing survives;
  // structure waits.
  els['btn-btc-add-open'].click();
  check('live view: the Add popup opens for the modal test',
    !!(els['set-modal'] && els['set-modal'].classList.contains('open')), '');
  const typedHex26 = craftHex(1, 200401);
  addHex().value = typedHex26;
  const addLive = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200402), label: 'Dom Live New', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('live view: a new tx adds via the API while the popup is open', addLive.status === 201, 'status=' + addLive.status);
  const addLiveJson = addLive.status === 201 ? await addLive.json() : {};
  liveNewId = (addLiveJson.tx || {}).id || null;
  const setP98 = await realFetch('http://127.0.0.1:18275/__test__/price', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usd: 98200 }) });
  check('live view: the stub price moves back to $98,200', setP98.status === 200, 'status=' + setP98.status);
  const got98 = await waitPriceSlice26('Dom Price', 98200, 100000);
  check('live view: the Dom Price slice returns to $98,200', got98, '');
  await sleep26(11000);
  const tick26b = liveTickFn();
  if (tick26b) await tick26b();
  check('live view: the popup is still open after the tick',
    !!(els['set-modal'] && els['set-modal'].classList.contains('open')), '');
  check('live view: the typed hex survives the tick untouched',
    !!(addHex() && addHex().value === typedHex26), addHex() ? addHex().value : 'no hex field');
  const parts26c = priceCard26 ? boxParts(triggerBoxes(priceCard26)[0]) : null;
  check('live view: the price line behind the popup updates to $98,200',
    !!parts26c && parts26c.now.indexOf('$98,200') !== -1, parts26c ? parts26c.now : 'no box');
  check('live view: the list behind the popup shows the new tx (only the popup is left alone)',
    !!cardByTitle('Dom Live New'), '');
  els['btn-set-cancel'].click();
  check('live view: Cancel closes the popup', !!(els['set-modal'] && !els['set-modal'].classList.contains('open')), '');
  const tick26c = liveTickFn();
  if (tick26c) await tick26c();
  check('live view: the new tx appears once the popup closes (pending structural load)',
    !!cardByTitle('Dom Live New'), '');

  // (c) A local-only tick (no fetch) leaves the values alone.
  await sleep26(2500);
  const tick26d = liveTickFn();
  if (tick26d) await tick26d();
  const parts26d = cardByTitle('Dom Price') ? boxParts(triggerBoxes(cardByTitle('Dom Price'))[0]) : null;
  check('live view: the price line is still $98,200 after the local-only tick',
    !!parts26d && parts26d.now.indexOf('$98,200') !== -1, parts26d ? parts26d.now : 'no box');

  // (d) The check-in countdown ticks locally, and a disarmed
  // (frozen) bar is not rewritten by the local tick.
  const disC26 = await putSet(await setOf(domCheckin26.id), { enabled: false });
  check('live view: Dom Check-in disarms for the frozen-bar test', disC26.status === 200, 'status=' + disC26.status);
  await sleep26(11000);
  const tick26e = liveTickFn();
  if (tick26e) await tick26e();
  const frozenBar = checkinBar('Dom Check-in');
  check('live view: the disarmed check-in bar reads frozen',
    !!frozenBar && frozenBar.caption.indexOf('disarmed, frozen') !== -1, frozenBar ? frozenBar.caption : 'no bar');
  const frozenCap = frozenBar ? frozenBar.caption : '';
  const tick26f = liveTickFn();
  if (tick26f) await tick26f();
  const frozenBar2 = checkinBar('Dom Check-in');
  check('live view: the local-only tick leaves the frozen caption unchanged',
    !!frozenBar2 && frozenBar2.caption === frozenCap, frozenBar2 ? frozenBar2.caption : 'no bar');
  const reC26 = await putSet(await setOf(domCheckin26.id), { enabled: true });
  check('live view: Dom Check-in re-arms', reC26.status === 200, 'status=' + reC26.status);
  await sleep26(11000);
  const tick26g = liveTickFn();
  if (tick26g) await tick26g();
  const liveBar = checkinBar('Dom Check-in');
  check('live view: the re-armed check-in bar is live again (0 of 35 days elapsed)',
    !!liveBar && liveBar.caption === '0 of 35 days elapsed', liveBar ? liveBar.caption : 'no bar');
});
