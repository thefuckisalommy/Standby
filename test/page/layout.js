'use strict';
section('layout', async () => {
  // --- 11. The old full cards are gone ---
  check('tx tab static: the old Active / Pending / Archived cards are gone',
    ['btc-card', 'pending-card', 'archived-card', 'btc-active-list', 'btn-btc-add-pill'].every((id) => idx.indexOf('id="' + id + '"') === -1), '');
  check('tx tab static: the old "Pre-signed Bitcoin transactions" title is gone (static HTML)',
    idx.indexOf('Pre-signed Bitcoin transactions') === -1, '');

  // --- 11b. Add popup ---
  // Add is the one set popup, opened by Getting Started and the list's
  // "+ Add". There is no Broadcast all button.
  check('add popup static: the list has its "+ Add" button',
    idx.indexOf('id="btn-btc-add-open"') !== -1 && idx.indexOf('id="btn-btc-add-open" class="primary add-open-full"') !== -1, '');
  check('add popup static: one popup for Add and Edit (no separate Add modal)',
    idx.indexOf('id="add-modal"') === -1 && idx.indexOf('id="set-modal"') !== -1
    && idx.indexOf('id="set-rules-list"') !== -1 && idx.indexOf('id="btn-set-save"') !== -1, '');
  check('add popup static: "Broadcast all" is gone (no such button)',
    idx.indexOf('btn-btc-broadcast-all') === -1 && idx.indexOf('Broadcast all') === -1, '');
  check('add popup static: "Broadcast armed" stays',
    idx.indexOf('id="btn-btc-broadcast-armed"') !== -1, '');
  check('add popup static: "+ New trigger set" button is gone (removed Nov 21 — "+ Add Tx" is the way to create a set)',
    idx.indexOf('btn-btc-new-set') === -1 && idx.indexOf('New trigger set') === -1, '');
  els['btn-btc-add-open'].click();
  check('add popup: "+ Add" opens the popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // The X closes it.
  els['set-modal-x'].click();
  check('add popup: the X closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  els['btn-btc-add-open'].click();
  check('add popup: it opens again after the X',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  els['btn-set-cancel'].click();
  check('add popup: Cancel closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');

  // --- 11c. Transactions list and detail (js/txview.js) ---
  // One row per active transaction or set (none a set member), the
  // Active count matches, and exactly one is selected and shown (the
  // first row's).
  const txvRows = () => els['txv-rows'].kids.filter((r) => r.classList.contains('txv-row'));
  const st11 = await (await fetch('/api/state')).json();
  // Every transaction is in a set; a set is active until one of its
  // transactions has gone out.
  const txById11 = new Map((st11.bitcoin.txs || []).map((t) => [t.id, t]));
  const activeN = (st11.bitcoin.sets || []).filter((x) => (x.txIds || []).every((id) => {
    const t = txById11.get(id);
    return t && !t.broadcasted && !t.release;
  })).length;
  const shownTitle = () => cardTitle(snapCard());
  const selRows = () => txvRows().filter((r) => r.classList.contains('sel'));
  check('tx list: one row per active transaction or set',
    txvRows().length === activeN && activeN >= 2, 'rows=' + txvRows().length + ' want=' + activeN);
  check('tx list: the Active count matches the rows',
    els['txv-n-active'].textContent === String(txvRows().length), 'count=' + els['txv-n-active'].textContent);
  check('tx list: exactly one card is selected and shown, the first row’s',
    selRows().length === 1 && selRows()[0] === txvRows()[0] && shownTitle() === txvRowName(txvRows()[0]),
    'selected=' + selRows().length + ' shown=' + shownTitle());
  // A list card: name, then its arm switch; one line per trigger; one
  // line per transaction. The detail: two boxes (Sends, Made of).
  const firstRow = txvRows()[0];
  const rowKids = firstRow.kids.map((c) => c.className);
  check('tx list: a card is the name line, the trigger lines and the transaction lines',
    rowKids[0] === 'txv-r1' && rowKids[1] === 'txv-rules' && rowKids[2] === 'txv-txs', JSON.stringify(rowKids));
  check('tx list: an active card carries its arm switch',
    firstRow.kids[0].kids.some((c) => (c.className || '').indexOf('txv-arm') !== -1), '');
  check('tx list: no trigger line says ALL or ANY (AND / OR only)',
    txvRows().every((r) => r.kids[1].kids.every((l) => !/\b(ALL|ANY)\b/.test(elText(l)))), '');
  const boxes = els['txv-panel'].kids.find((c) => c.className === 'txv-boxes');
  check('tx detail: two boxes, Sends and Made of',
    !!boxes && boxes.kids.length === 2 && elText(boxes.kids[0].kids[0]) === 'Sends' && elText(boxes.kids[1].kids[0]) === 'Made of', '');
  // A row opens its card (on a phone, its own screen); back returns.
  const row2 = txvRows()[1];
  const row2Name = elText(row2.kids[0].kids[0]);
  row2.click();
  check('tx list: tapping a row shows that card',
    shownTitle() === row2Name, 'want ' + row2Name + ' got ' + shownTitle());
  check('tx list: tapping a row opens its screen (phone)', els['txv'].classList.contains('detail-open'), '');
  els['txv-back'].click();
  check('tx list: back returns to the list', !els['txv'].classList.contains('detail-open'), '');
  check('tx list: the selection stays after going back',
    shownTitle() === row2Name && selRows().length === 1, '');
  // Search narrows the rows; clearing it brings them back.
  els['txv-search'].value = 'zz-no-such-transaction';
  els['txv-search'].fire('input');
  check('tx list: a search with no match shows no rows and says so',
    txvRows().length === 0 && els['txv-rows'].kids.some((c) => (c.className || '').indexOf('txv-none') !== -1), '');
  els['txv-search'].value = '';
  els['txv-search'].fire('input');
  check('tx list: clearing the search brings the rows back', txvRows().length === activeN, 'rows=' + txvRows().length);
  // The Archived switch lists archived items (none yet, so it says so).
  els['txv-seg-archived'].click();
  check('tx list: the Archived switch is selected and its list is shown',
    els['txv-seg-archived'].classList.contains('on') && !els['txv-seg-active'].classList.contains('on'), '');
  els['txv-seg-active'].click();
  check('tx list: back on Active, its rows return', txvRows().length === activeN, 'rows=' + txvRows().length);

  // --- 11d. Settings groups and the Save bar (js/setview.js) ---
  // An edit in a section that saves shows the bar, naming the section;
  // Save sends each changed section once; Discard redraws.
  const navNames = () => els['setnav-groups'].kids.flatMap((g) => (g.kids[1] || { kids: [] }).kids)
    .map((it) => elText(it.kids.find((c) => c.className === 'setnav-name') || {}));
  check('settings nav: lists the sections by group (Vacation mode, Bitcoin nodes, App login)',
    ['Vacation mode', 'Bitcoin nodes', 'App login'].every((n) => navNames().includes(n)), JSON.stringify(navNames()));
  check('settings nav: the Save bar is hidden with nothing changed', els['savebar'].style.display === 'none', '');
  els['card-cadence'].fire('input');
  check('settings nav: an edit shows the Save bar naming the section',
    els['savebar'].style.display === '' && els['savebar-what'].textContent === 'Check cadence', els['savebar-what'].textContent);
  // The bar sends the section once (its send function, counted here in
  // place of the real request) and, all saved, redraws without the bar.
  const realSendCadence = global.sendCheckCadence;
  let cadSent = 0;
  global.sendCheckCadence = async () => { cadSent += 1; };
  els['savebar-save'].click();
  for (let i = 0; i < 60 && els['savebar'].style.display !== 'none'; i++) await new Promise((r) => setTimeout(r, 50));
  global.sendCheckCadence = realSendCadence;
  check('settings nav: Save sends the section once and hides the bar',
    cadSent === 1 && els['savebar'].style.display === 'none', 'sent=' + cadSent);
  els['card-vacation'].fire('change');
  els['savebar-discard'].click();
  check('settings nav: Discard redraws and hides the bar', els['savebar'].style.display === 'none', '');
  els['set-search'].value = 'cadence';
  els['set-search'].fire('input');
  check('settings nav: search narrows the list', navNames().length >= 1 && navNames().every((n) => n === 'Check cadence'), JSON.stringify(navNames()));
  els['set-search'].value = '';
  els['set-search'].fire('input');

  // --- 11e. Logs: Activity and App log (js/logs.js) ---
  els['logs-seg-app'].click();
  check('logs: App log shows its view and hides Activity',
    els['logs-app'].style.display === '' && els['logs-activity'].style.display === 'none', '');
  els['logs-seg-activity'].click();
  check('logs: Activity comes back', els['logs-activity'].style.display === '' && els['logs-app'].style.display === 'none', '');

  // --- 11f. Hide BTC amounts (js/amounts.js) ---
  // Shown by default with the eye button on and Hide again after Never;
  // hidden, every amount reads as dots and the eye is marked, while fee
  // rates stay; shown again, the numbers return.
  check('hide amounts: the eye button shows by default', els['btn-amounts'].style.display === '', els['btn-amounts'].style.display);
  check('hide amounts: Hide again after defaults to Never', els['set-hide-again'].value === '0', els['set-hide-again'].value);
  const amtTexts = () => txvRows().flatMap((r) => r.kids[2].kids.map((l) => elText(l.kids[3])));
  check('hide amounts: amounts show as numbers by default', amtTexts().length > 0 && amtTexts().every((t) => /^\d/.test(t)), JSON.stringify(amtTexts()));
  await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hideAmounts: true }) });
  await rerender();
  check('hide amounts: hidden, every list amount reads as dots', amtTexts().length > 0 && amtTexts().every((t) => t === '••••••'), JSON.stringify(amtTexts()));
  const sendsBox = els['txv-panel'].kids.find((c) => c.className === 'txv-boxes');
  check('hide amounts: hidden, the Sends box reads as dots', !!sendsBox && elText(sendsBox.kids[0].kids[1]) === '•••••• BTC', sendsBox && elText(sendsBox.kids[0].kids[1]));
  const feeDots = txvRows().flatMap((r) => r.kids[2].kids.map((l) => elText(l.kids[2])));
  check('hide amounts: fee rates stay visible', feeDots.some((t) => /\d sat\/vB/.test(t)), JSON.stringify(feeDots));
  check('hide amounts: the eye button is marked while hidden', els['btn-amounts'].classList.contains('on'), '');
  await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hideAmounts: false }) });
  await rerender();
  check('hide amounts: shown again, the numbers return', amtTexts().length > 0 && amtTexts().every((t) => /^\d/.test(t)), JSON.stringify(amtTexts()));
});
