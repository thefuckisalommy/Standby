'use strict';
section('dashboard', async () => {
  appJs = await pageScript();
  idx = await fetch('/').then((r) => r.text());
  css = await fetch('/style.css').then((r) => r.text());
  st0 = await (await fetch('/api/state')).json();
  checkinId = ((st0.bitcoin.txs || []).find((t) => t.label === 'Dom Check-in') || {}).id;

  check('load completed (no load error)', !loadError(), loadError() || '');
  check('no global threshold: the Settings page has no threshold input (static HTML)',
    idx.indexOf('id="set-threshold"') === -1 && idx.indexOf('Broadcast Threshold') === -1, '');
  check('no global threshold: no Save-settings button for it (static HTML)',
    idx.indexOf('id="btn-save-settings"') === -1, '');
  const cards0 = txCards();
  check('each seeded transaction rendered as its own card (7 txs)', cards0.length === 7, 'cards found: ' + cards0.length);
  // Static HTML: the check-in card's heading. (The "Liveness
  // trigger" muted line was removed — it must not appear.)
  const ccIdx = idx.indexOf('id="checkin-card"');
  const ccBlock = ccIdx === -1 ? '' : idx.slice(ccIdx, ccIdx + 600);
  check('check-in card static: h2 reads Check-in', ccBlock.indexOf('<h2>Check-in</h2>') !== -1, ccBlock.slice(0, 200));
  check('check-in card static: the "Liveness trigger" line is gone', ccBlock.indexOf('Liveness trigger') === -1, ccBlock.slice(0, 300));
  check('check-in card static: the "until check-in triggered transactions are broadcast" line is gone',
    idx.indexOf('until check-in triggered transactions are broadcast') === -1, '');
  check('check-in card static: the big countdown is gone (no #checkin-countdown)',
    idx.indexOf('id="checkin-countdown"') === -1, '');
  check('check-in card static: the single progress bar is gone (no #checkin-progress)',
    idx.indexOf('id="checkin-progress"') === -1, '');
  check('check-in card static: no "Next check-in due" row (no #next-due)',
    idx.indexOf('id="next-due"') === -1, '');
  check('check-in card static: the per-tx bars container is present (#checkin-tx-bars)',
    idx.indexOf('id="checkin-tx-bars"') !== -1, '');
  check('check-in card static: no total check-ins count anywhere on the page',
    idx.indexOf('total') === -1, '');

  // --- 1. the trigger line of each of the seven ---
  // The UTXO condition shows the outpoint as 'f4184f…:1'.
  const trigExpect = {
    'Dom Check-in': { k: 'Check-in', cond: 'Fires when you don\u2019t check in for 35 days', now: 'of 35 days since last check-in' },
    'Dom Price': { k: 'Price', cond: 'Fires when BTC price \u2265 $150,000', now: 'BTC price currently $98,200' },
    'Dom UTXO': { k: 'UTXO', cond: 'Fires when UTXO f4184f\u2026:1 is spent', now: 'still unspent' },
    'Dom Manual': { k: 'Manual', cond: 'Never fires \u2014 manual only', now: 'Waiting for manual broadcast' },
    'Dom Blockheight': { k: 'Block', cond: 'Fires when the chain reaches block 950,000', now: 'Chain at block 900,000 of 950,000' },
    'Dom Setdate': { k: 'Date', cond: 'Fires on Dec 31, 2029, 7:00 PM', now: 'fires on Dec 31, 2029, 7:00 PM' },
    'Dom Feemarket': { k: 'Fees', cond: 'Fires when tx fees are <= 0.5 sat/vB', now: 'Economy fee currently 1 sat/vB' },
  };
  for (const label of Object.keys(trigExpect)) {
    const card = cardByTitle(label);
    const parts = card && triggerParts(card);
    const exp = trigExpect[label];
    check('trigger: "' + label + '" has one trigger line and one transaction',
      !!card && triggerBoxes(card).length === 1 && txBlocks(card).length === 1, card ? triggerBoxes(card).length + '/' + txBlocks(card).length : 'no card');
    check('trigger 0.8.0: "' + label + '" has the type label "' + exp.k + '"', !!parts && parts.k === exp.k, parts ? parts.k : 'no subcard');
    check('trigger 0.8.0: "' + label + '" condition reads "' + exp.cond + '"', !!parts && parts.cond === exp.cond, parts ? parts.cond : 'no subcard');
    check('trigger 0.8.0: "' + label + '" state line reads "' + exp.now + '"', !!parts && parts.now.indexOf(exp.now) !== -1, parts ? parts.now : 'no subcard');
  }
  check('trigger: each detail reads head, the two boxes, Fires when, then Transactions',
    cards0.length === 7 && cards0.every((c) => c.kids.slice(0, 4).map((x) => x.className).join(',') === 'txv-dhead,txv-boxes,txv-sec,txv-sec'
      && !!cardSec(c, 'Fires when') && c.kids.indexOf(cardSec(c, 'Fires when')) < c.kids.indexOf(cardSec(c, 'Transactions'))),
    cards0.map((c) => c.kids.map((x) => x.className).join(',')).join(' | '));

  // --- 2. the readiness card: one block per armed tx ---
  const blocks = readinessBlocks();
  check('readiness 0.8.1: seven .readiness-tx blocks (one per armed tx)', !!blocks && blocks.length === 7, blocks ? blocks.length : 'no readiness list');
  // No trigger-type pill on a readiness row; the state line is the
  // condition text.
  check('readiness 0.8.0: no trigger-type mode pill on any row (label + status + optional fee only)',
    !!blocks && blocks.every((b) => b.status !== '' && !['Check-in', 'BTC Price', 'UTXO', 'Manual'].includes(b.status)),
    blocks ? blocks.map((b) => b.label + '=' + b.status).join(', ') : '');
  check('readiness 0.8.0: every state line is the tx card condition summary ("Fires when ...", "Fires on ...", or "Never fires — manual only")',
    !!blocks && blocks.every((b) => b.state.indexOf('Fires when ') === 0 || b.state.indexOf('Fires on ') === 0 || b.state.indexOf('Never fires ') === 0),
    blocks ? blocks.map((b) => b.label + '=' + b.state).join(' | ') : '');
  check('readiness 0.8.0: every row still carries its status pill',
    !!blocks && blocks.every((b) => b.status !== '' && (b.statusCls || '').split(' ')[0] === 'pill'),
    blocks ? blocks.map((b) => b.label + '=' + b.status).join(', ') : '');
  check('readiness 0.8.0: every row has a state line underneath',
    !!blocks && blocks.every((b) => b.state !== ''),
    blocks ? blocks.map((b) => b.label + '=' + b.state).join(', ') : '');
  // The state line is the tx card's condition summary — the same
  // text as the subcard's second row — one row per rule.
  const rbExpect = {
    'Dom Check-in': 'Fires when you don\u2019t check in for 35 days',
    'Dom Price': 'Fires when BTC price \u2265 $150,000',
    'Dom UTXO': 'Fires when UTXO f4184f\u2026:1 is spent',
    'Dom Manual': 'Never fires \u2014 manual only',
    'Dom Blockheight': 'Fires when the chain reaches block 950,000',
    'Dom Setdate': 'Fires on Dec 31, 2029, 7:00 PM',
    'Dom Feemarket': 'Fires when tx fees are <= 0.5 sat/vB',
  };
  for (const label of Object.keys(rbExpect)) {
    const b = readinessBlock(label);
    check('readiness 0.8.0: "' + label + '" state line reads "' + rbExpect[label] + '"', !!b && b.state.indexOf(rbExpect[label]) !== -1, b ? b.state : 'no block');
  }

  // --- 3. Fee and route live inside Details ---
  for (const label of Object.keys(trigExpect)) {
    const card = cardByTitle(label);
    const blk = card && txBlocks(card)[0];
    check('details: "' + label + '" Details starts closed (no Fee or Broadcast via showing)',
      !!blk && !kidWith(blk, 'txv-dl') && !!kidWith(blk, 'txv-more'), blk ? blk.kids.map((x) => x.className).join(',') : 'no card');
    const det = txDetailsOf(label);
    check('details: "' + label + '" Details holds the Fee and Broadcast via once opened',
      !!det && 'Fee' in det && 'Broadcast via' in det, det ? Object.keys(det).join(',') : 'no Details');
  }

  // --- 4. the check-in strip is visible with an armed check-in tx ---
  check('check-in strip 0.8.0: visible with an armed check-in tx', els['checkin-card'] && els['checkin-card'].style.display !== 'none', els['checkin-card'] && els['checkin-card'].style.display);

  // --- 4b. per-tx check-in bars ---
  // The seeded tx reads 0 of 35; a second tx at 10 days proves the bars
  // are per tx.
  const bar0 = checkinBar('Dom Check-in');
  check('per-tx bars: one bar for the armed check-in tx',
    (checkinBars() || []).length === 1, JSON.stringify(checkinBars()));
  check('per-tx bars: the Dom Check-in bar label reads "Dom Check-in"',
    !!bar0 && bar0.label === 'Dom Check-in', bar0 ? bar0.label : 'no bar');
  check('per-tx bars: the Dom Check-in bar reads "0 of 35 days elapsed" (checked in just now)',
    !!bar0 && bar0.caption === '0 of 35 days elapsed', bar0 ? bar0.caption : 'no bar');
  check('per-tx bars: the Dom Check-in bar fill is 0% wide',
    !!bar0 && bar0.width === 0, bar0 ? bar0.width : 'no bar');
  const add10 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200201), label: 'Dom Check-in 10d', trigger: { type: 'checkin', params: { thresholdDays: 10 } } }) });
  check('per-tx bars: a second check-in tx (10-day threshold) adds via the API', add10.status === 201, 'status=' + add10.status);
  const add10Json = add10.status === 201 ? await add10.json() : {};
  checkin10Id = (add10Json.tx || {}).id || null;
  await rerender();
  check('per-tx bars: two bars once two check-in txs are armed',
    (checkinBars() || []).length === 2, JSON.stringify(checkinBars()));
  const bar10 = checkinBar('Dom Check-in 10d');
  check('per-tx bars: the 10d bar label reads "Dom Check-in 10d"',
    !!bar10 && bar10.label === 'Dom Check-in 10d', bar10 ? bar10.label : 'no bar');
  check('per-tx bars: the 10d bar reads "0 of 10 days elapsed" — its OWN window, not the 35d one',
    !!bar10 && bar10.caption === '0 of 10 days elapsed', bar10 ? bar10.caption : 'no bar');
  check('per-tx bars: the 10d bar fill is 0% wide',
    !!bar10 && bar10.width === 0, bar10 ? bar10.width : 'no bar');
  const bar35b = checkinBar('Dom Check-in');
  check('per-tx bars: the 35d bar still reads "0 of 35 days elapsed" alongside it',
    !!bar35b && bar35b.caption === '0 of 35 days elapsed', bar35b ? bar35b.caption : 'no bar');
  // Removed elements are proven gone by the app never touching them.
  check('per-tx bars: the app never touches the removed elements (no #next-due / #checkin-countdown / #checkin-progress / #set-threshold in the DOM)',
    !('next-due' in els) && !('checkin-countdown' in els) && !('checkin-countdown-sub' in els)
    && !('checkin-progress' in els) && !('checkin-progress-fill' in els) && !('checkin-progress-label' in els)
    && !('set-threshold' in els) && !('btn-save-settings' in els),
    Object.keys(els).filter((k) => k.indexOf('checkin-') === 0 || k.indexOf('set-') === 0).join(', '));
  check('per-tx bars: the card still shows the Last check-in date',
    els['last-checkin'] && els['last-checkin'].textContent !== '' && els['last-checkin'].textContent !== '—',
    els['last-checkin'] && els['last-checkin'].textContent);
});
