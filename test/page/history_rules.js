'use strict';
section('history rules', async () => {
  // --- 24. per-tx History ---
  // Nested in Details, collapsed, oldest first: 'added' naming the rule
  // (server wording, straight apostrophe), then §21's 'disarmed' and
  // 'armed'.
  // Its rows, oldest first.
  function histRows(card) {
    const h = cardHistory(card);
    return h && h.list ? h.list.kids.slice().reverse() : null;
  }
  const histCard = cardByTitle('Dom Check-in');
  const hist0 = cardHistory(histCard);
  check('history 0.8.2: the detail has a History toggle', !!hist0 && !!hist0.list, hist0 ? 'has history' : 'no history');
  check('history 0.8.2: History is closed by default',
    !!hist0 && !!hist0.list && hist0.list.style.display === 'none', hist0 && hist0.list ? 'display=' + hist0.list.style.display : 'no history');
  check('history: History is the last section of the detail',
    !!hist0 && histCard.kids[histCard.kids.length - 1] === hist0.sec, '');
  check('history: the detail lists it newest first',
    !!hist0 && !!hist0.list && elText(hist0.list.kids[0].kids[1]).indexOf('Armed') === 0, hist0 && hist0.list && hist0.list.kids[0] ? elText(hist0.list.kids[0].kids[1]) : 'no rows');
  const hRows = histCard ? histRows(histCard) : null;
  const hTypes = hRows ? hRows.map((r) => elText(r.kids[1])) : [];
  check('history 0.8.2: the oldest row is the added event',
    !!hRows && hRows.length >= 1 && elText(hRows[0].kids[1]) === 'Transaction added',
    hRows ? hRows.length + ' rows, first=' + (hRows[0] ? elText(hRows[0].kids[1]) : '') : 'no rows');
  check('history 0.8.2: the arm-all disarm + re-arm from §21 logged too',
    JSON.stringify(hTypes) === JSON.stringify(['Transaction added', 'Disarmed', 'Armed']), JSON.stringify(hTypes));
  check('history 0.8.2: the added row shows the rule as its detail',
    !!hRows && hRows.length >= 1 && hRows[0].kids.length === 3
    && elText(hRows[0].kids[2]) === "Fires when you don't check in for 35 days",
    hRows && hRows[0].kids[2] ? elText(hRows[0].kids[2]) : 'no detail');
  check('history 0.8.2: the added row has a plain grey dot',
    !!hRows && hRows.length >= 1 && hRows[0].kids[0].className === 'dot',
    hRows ? hRows[0].kids[0].className : 'no dot');
  check('history 0.8.2: the added row carries a short time ("Nov 18, 8:52 AM")',
    !!hRows && hRows.length >= 1 && hRows[0].kids[1].kids.length === 1
    && /[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M/.test(hRows[0].kids[1].kids[0].textContent),
    hRows ? elText(hRows[0].kids[1]) : 'no row');
  // Every seeded card carries History — the manual one too.
  const histManual = cardByTitle('Dom Manual');
  const hRowsM = histManual ? histRows(histManual) : null;
  const hTypesM = hRowsM ? hRowsM.map((r) => elText(r.kids[1])) : [];
  check('history 0.8.2: the manual card has History with the manual line first',
    !!hRowsM && hRowsM.length >= 1 && hRowsM[0].kids.length === 3
    && elText(hRowsM[0].kids[2]) === 'Never fires — manual only'
    && JSON.stringify(hTypesM) === JSON.stringify(['Transaction added', 'Disarmed', 'Armed']),
    hRowsM ? JSON.stringify(hTypesM) + ' / ' + elText(hRowsM[0].kids[2]) : 'no manual history');
  // The toggle opens it, and closes it again.
  if (hist0 && hist0.tog) hist0.tog.click();
  check('history 0.8.2: the History toggle opens it',
    !!hist0 && !!hist0.list && hist0.list.style.display === '', hist0 && hist0.list ? 'display=' + hist0.list.style.display : 'no history');
  if (hist0 && hist0.tog) hist0.tog.click();

  // --- 25. rule sets ---
  // An OR set (price >= 150000 or height 1,000,000) and an AND set (check-
  // in 35d and price >= 90000); neither is already satisfied.
  const addOr = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200301), label: 'Dom Rules OR', trigger: { op: 'OR', rules: [{ type: 'price', params: { op: '>=', value: 150000 } }, { type: 'blockheight', params: { targetHeight: 1000000 } }] } }) });
  check('rule sets 0.8.2: the 2-rule OR tx adds via the API', addOr.status === 201, 'status=' + addOr.status);
  const addAnd = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200302), label: 'Dom Rules AND', trigger: { op: 'AND', rules: [{ type: 'checkin', params: { thresholdDays: 35 } }, { type: 'price', params: { op: '>=', value: 90000 } }] } }) });
  check('rule sets 0.8.2: the 2-rule AND tx adds via the API', addAnd.status === 201, 'status=' + addAnd.status);
  // Two more txs for pill states: a UTXO rule on an outpoint the stubs 404
  // (Unknown) and a check-in tx that reads Held under vacation.
  const addUnk = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200303), label: 'Dom Rules Unknown', trigger: { type: 'utxo', params: { outpoint: '0000000000000000000000000000000000000000000000000000000000000000:0', condition: 'spent', confirmations: 1 } } }) });
  check('rule sets 0.8.2 v2: the UTXO-unknown tx adds via the API', addUnk.status === 201, 'status=' + addUnk.status);
  const addHeld = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200304), label: 'Dom Rules Held', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('rule sets 0.8.2 v2: the check-in Held tx adds via the API', addHeld.status === 201, 'status=' + addHeld.status);
  // Resume the grace first (it holds block-height, so the slices would not
  // land), then one release check. The price cache is already warm, so it
  // is not cleared. The grace is re-seeded at the end for the width check.
  const resGrace25 = await fetch('/api/grace/resume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('rule sets 0.8.2: the grace is resumed so the rules evaluate', resGrace25.status === 200, 'status=' + resGrace25.status);
  const rel25 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('rule sets 0.8.2: a release check runs so the rule state lines are fresh', rel25.status === 200, 'status=' + rel25.status);
  await rerender();
  const orCard = cardByTitle('Dom Rules OR');
  const orBoxes = orCard ? triggerBoxes(orCard) : [];
  check('rule sets 0.8.2: the OR card has two subcards', orBoxes.length === 2, 'boxes=' + orBoxes.length);
  check('rule sets: the OR card joins its rules with OR',
    !!orCard && comboLine(orCard) === 'OR', orCard ? comboLine(orCard) : 'no card');
  check('rule sets: the OR card\'s lines read Price / Block',
    orBoxes.length === 2 && boxParts(orBoxes[0]).k === 'Price' && boxParts(orBoxes[1]).k === 'Block',
    orBoxes.map((b) => boxParts(b) && boxParts(b).k).join(' / '));
  check('rule sets 0.8.2: the OR subcard conditions are the two rules',
    orBoxes.length === 2 && boxParts(orBoxes[0]).cond === 'Fires when BTC price \u2265 $150,000' && boxParts(orBoxes[1]).cond === 'Fires when the chain reaches block 1,000,000',
    orBoxes.map((b) => boxParts(b) && boxParts(b).cond).join(' / '));
  check('rule sets 0.8.2: the OR subcard state lines read the live values (price $98,200, tip 900,000)',
    orBoxes.length === 2 && boxParts(orBoxes[0]).now === 'BTC price currently $98,200' && boxParts(orBoxes[1]).now === 'Chain at block 900,000 of 1,000,000',
    orBoxes.map((b) => boxParts(b) && boxParts(b).now).join(' / '));
  const andCard = cardByTitle('Dom Rules AND');
  const andBoxes = andCard ? triggerBoxes(andCard) : [];
  check('rule sets 0.8.2: the AND card has two subcards', andBoxes.length === 2, 'boxes=' + andBoxes.length);
  check('rule sets: the AND card joins its rules with AND',
    !!andCard && comboLine(andCard) === 'AND', andCard ? comboLine(andCard) : 'no card');
  check('rule sets: the AND card\'s lines read Check-in / Price',
    andBoxes.length === 2 && boxParts(andBoxes[0]).k === 'Check-in' && boxParts(andBoxes[1]).k === 'Price',
    andBoxes.map((b) => boxParts(b) && boxParts(b).k).join(' / '));
  check('rule sets 0.8.2: the AND check-in condition keeps the app wording (don\u2019t)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).cond === 'Fires when you don\u2019t check in for 35 days',
    andBoxes.length ? boxParts(andBoxes[0]).cond : 'no box');
  check('rule sets 0.8.2: the AND subcard state lines read the live values (check-in 0 of 35, price $98,200)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).now === '0 of 35 days since last check-in' && boxParts(andBoxes[1]).now === 'BTC price currently $98,200',
    andBoxes.map((b) => boxParts(b) && boxParts(b).now).join(' / '));
  // Per-rule pills: AND shows Not met (check-in) and Met (price); OR shows
  // two Not met. Only Met is green.
  const pillStr = (boxes) => boxes.map((b) => boxParts(b) && (boxParts(b).pill + '/' + boxParts(b).pillCls)).join(' / ');
  check('rule sets 0.8.2 v2: the AND pills read "Not met" (muted) / "Met" (green)',
    andBoxes.length === 2 && boxParts(andBoxes[0]).pill === 'Not met' && boxParts(andBoxes[0]).pillCls === 'pill muted'
    && boxParts(andBoxes[1]).pill === 'Met' && boxParts(andBoxes[1]).pillCls === 'pill ok',
    pillStr(andBoxes));
  check('rule sets 0.8.2 v2: the OR pills both read "Not met" (muted)',
    orBoxes.length === 2 && boxParts(orBoxes[0]).pill === 'Not met' && boxParts(orBoxes[0]).pillCls === 'pill muted'
    && boxParts(orBoxes[1]).pill === 'Not met' && boxParts(orBoxes[1]).pillCls === 'pill muted',
    pillStr(orBoxes));
  const rbOr = readinessBlock('Dom Rules OR');
  check('rule sets 0.8.2: the OR readiness line joins the conditions with OR',
    !!rbOr && rbOr.state === 'Fires when BTC price \u2265 $150,000 OR the chain reaches block 1,000,000', rbOr ? rbOr.state : 'no block');
  const rbAnd = readinessBlock('Dom Rules AND');
  check('rule sets 0.8.2: the AND readiness line joins the conditions with AND',
    !!rbAnd && rbAnd.state === 'Fires when you don\u2019t check in for 35 days AND BTC price \u2265 $90,000', rbAnd ? rbAnd.state : 'no block');
  // A one-rule card is unchanged: one subcard, no combination line.
  const oneCard = cardByTitle('Dom Price');
  check('rule sets 0.8.2: a one-rule card still has exactly one subcard and no combination line',
    !!oneCard && triggerBoxes(oneCard).length === 1 && comboLine(oneCard) === null,
    oneCard ? 'boxes=' + triggerBoxes(oneCard).length + ' combo=' + comboLine(oneCard) : 'no card');
  check('rule sets: the one-rule line reads Price, with no AND / OR',
    !!oneCard && boxParts(triggerBoxes(oneCard)[0]).k === 'Price' && boxParts(triggerBoxes(oneCard)[0]).op === null,
    oneCard ? boxParts(triggerBoxes(oneCard)[0]).k : 'no card');
  // (0.8.2 v2) A one-rule card gets the same pill; a manual rule
  // gets none; the UTXO-unknown tx reads "Unknown" (amber).
  check('rule sets 0.8.2 v2: the one-rule Dom Price subcard has a "Not met" pill',
    !!oneCard && boxParts(triggerBoxes(oneCard)[0]).pill === 'Not met' && boxParts(triggerBoxes(oneCard)[0]).pillCls === 'pill muted',
    oneCard ? pillStr(triggerBoxes(oneCard)) : 'no card');
  const manCard = cardByTitle('Dom Manual');
  check('rule sets 0.8.2 v2: the one-rule Dom Manual subcard has NO pill',
    !!manCard && triggerBoxes(manCard).length === 1 && boxParts(triggerBoxes(manCard)[0]).pill === null,
    manCard ? ('pill=' + boxParts(triggerBoxes(manCard)[0]).pill) : 'no card');
  const unkCard = cardByTitle('Dom Rules Unknown');
  check('rule sets 0.8.2 v2: the UTXO-unknown subcard has an "Unknown" amber pill',
    !!unkCard && triggerBoxes(unkCard).length === 1 && boxParts(triggerBoxes(unkCard)[0]).pill === 'Unknown' && boxParts(triggerBoxes(unkCard)[0]).pillCls === 'pill warn',
    unkCard ? pillStr(triggerBoxes(unkCard)) : 'no card');
  // The AND set's check-in rule gets its own bar; the OR set
  // has no check-in rule and gets none.
  check('rule sets 0.8.2: the AND tx has a check-in bar (its check-in rule)',
    !!checkinBar('Dom Rules AND'), JSON.stringify(checkinBars()));
  check('rule sets 0.8.2: the OR tx has no check-in bar (no check-in rule)',
    !checkinBar('Dom Rules OR'), JSON.stringify(checkinBars()));
  // Rule-list interactions on the Add form.
  check('rule sets 0.8.2: the Add form starts §25 with one panel', rulePanels('set').length === 1, 'panels=' + rulePanels('set').length);
  els['set-add-rule'].click();
  check('rule sets 0.8.2: Add-rule appends a second panel titled "Rule 2"',
    rulePanels('set').length === 2 && rulePanels('set')[1].kids[0].kids[0].textContent === 'Rule 2',
    'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2: with two panels both Remove buttons show',
    !!panelRemoveBtn(rulePanels('set')[0]) && panelRemoveBtn(rulePanels('set')[0]).style.display !== 'none'
    && !!panelRemoveBtn(rulePanels('set')[1]) && panelRemoveBtn(rulePanels('set')[1]).style.display !== 'none', '');
  els['set-op-all'].click();
  check('rule sets 0.8.2 v2: with two panels the one-rule note hides',
    els['set-op-note'] && els['set-op-note'].style.display === 'none',
    els['set-op-note'] && els['set-op-note'].style.display);
  check('rule sets 0.8.2 v2: the All card selects ("op-card selected") and the Any card deselects',
    els['set-op-all'] && els['set-op-all'].className === 'op-card selected' && els['set-op-any'] && els['set-op-any'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  els['set-op-any'].click();
  check('rule sets 0.8.2 v2: the Any card selects back',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected' && els['set-op-all'] && els['set-op-all'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  // The 5-rule cap: three more adds reach 5, the Add button
  // disables and the note shows, and a 6th add does nothing.
  els['set-add-rule'].click();
  els['set-add-rule'].click();
  els['set-add-rule'].click();
  check('rule sets 0.8.2: three more adds reach the 5-rule cap',
    rulePanels('set').length === 5, 'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2: at the cap the Add-rule button disables and the cap note shows',
    els['set-add-rule'] && els['set-add-rule'].disabled === true
    && els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display !== 'none',
    'disabled=' + (els['set-add-rule'] && els['set-add-rule'].disabled) + ' note=' + (els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display));
  els['set-add-rule'].click();
  check('rule sets 0.8.2: a 6th add at the cap adds nothing', rulePanels('set').length === 5, 'panels=' + rulePanels('set').length);
  // Removing a panel renumbers the rest and re-enables Add.
  panelRemoveBtn(rulePanels('set')[4]).click();
  check('rule sets 0.8.2: removing the last panel leaves 4, renumbered "Rule 1".."Rule 4"',
    rulePanels('set').length === 4
    && rulePanels('set').map((p) => p.kids[0].kids[0].textContent).join(',') === 'Rule 1,Rule 2,Rule 3,Rule 4',
    'panels=' + rulePanels('set').length + ' titles=' + rulePanels('set').map((p) => p.kids[0].kids[0].textContent).join(','));
  check('rule sets 0.8.2: below the cap the Add-rule button re-enables and the cap note hides',
    els['set-add-rule'] && els['set-add-rule'].disabled === false
    && els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display === 'none',
    'disabled=' + (els['set-add-rule'] && els['set-add-rule'].disabled) + ' note=' + (els['set-rules-cap-note'] && els['set-rules-cap-note'].style.display));
  // A manual rule shows the manual row in its own panel.
  const mp = rulePanels('set')[1];
  const msel = panelTypeSelect(mp);
  msel.value = 'manual';
  fireChange(msel);
  check('rule sets 0.8.2: a manual rule shows only its manual row ("Never fires \u2014 manual only")',
    panelRowVisible(mp, 'set-rule-1-trigger-manual-row')
    && !panelRowVisible(mp, 'set-rule-1-trigger-checkin-row') && !panelRowVisible(mp, 'set-rule-1-trigger-price-row')
    && findById(mp, 'set-rule-1-trigger-manual-note').textContent === 'Never fires \u2014 manual only',
    'manual=' + panelRowVisible(mp, 'set-rule-1-trigger-manual-row'));
  // No duplicate types: types used elsewhere are disabled "(already
  // used)".
  const dup0 = rulePanels('set')[0];
  check('rule sets 0.8.2 v2: panel 1 (check-in) greys out manual, utxo and blockheight but keeps check-in and price',
    panelOption(dup0, 'manual') && panelOption(dup0, 'manual').disabled === true && panelOption(dup0, 'manual').textContent === 'Manual only — no trigger (already used)'
    && panelOption(dup0, 'utxo').disabled === true && panelOption(dup0, 'blockheight').disabled === true
    && panelOption(dup0, 'checkin').disabled === false && panelOption(dup0, 'price').disabled === false,
    ['manual', 'utxo', 'blockheight', 'checkin', 'price'].map((v) => v + '=' + (panelOption(dup0, v) && panelOption(dup0, v).disabled)).join(' '));
  const dup1 = rulePanels('set')[1];
  check('rule sets 0.8.2 v2: panel 2 (manual) greys out check-in but keeps manual',
    panelOption(dup1, 'checkin').disabled === true && panelOption(dup1, 'manual').disabled === false,
    'checkin=' + panelOption(dup1, 'checkin').disabled + ' manual=' + panelOption(dup1, 'manual').disabled);
  // Changing a type frees the old one and takes the new one.
  const dupSel2 = panelTypeSelect(rulePanels('set')[2]);
  dupSel2.value = 'setdate';
  fireChange(dupSel2);
  check('rule sets 0.8.2 v2: changing panel 3 to set-date frees utxo and takes set-date in the other pickers',
    panelOption(rulePanels('set')[0], 'utxo').disabled === false
    && panelOption(rulePanels('set')[0], 'setdate').disabled === true
    && panelOption(rulePanels('set')[0], 'setdate').textContent === 'Set date (already used)',
    'utxo=' + panelOption(rulePanels('set')[0], 'utxo').disabled + ' setdate=' + panelOption(rulePanels('set')[0], 'setdate').disabled);
  // Removing a panel frees its type.
  panelRemoveBtn(rulePanels('set')[3]).click();
  check('rule sets 0.8.2 v2: removing panel 4 frees blockheight in the other pickers',
    rulePanels('set').length === 3 && panelOption(rulePanels('set')[0], 'blockheight').disabled === false
    && panelOption(rulePanels('set')[0], 'blockheight').textContent === 'Block height',
    'panels=' + rulePanels('set').length + ' blockheight=' + panelOption(rulePanels('set')[0], 'blockheight').disabled);
  // Edit pre-fills the OR set: two panels, OR toggle, both rules.
  const orEdit = orCard && cardButton(orCard, 'Edit');
  check('rule sets 0.8.2: the OR card has an Edit button', !!orEdit, '');
  if (orEdit) orEdit.click();
  check('rule sets 0.8.2: Edit on the OR tx pre-fills two panels',
    rulePanels('set').length === 2, 'panels=' + rulePanels('set').length);
  check('rule sets 0.8.2 v2: Edit on the OR tx shows the OR card selected',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected'
    && els['set-op-all'] && els['set-op-all'].className === 'op-card',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className));
  check('rule sets 0.8.2 v2: Edit pre-fill greys out the other panel\'s type in each picker',
    panelOption(rulePanels('set')[0], 'blockheight').disabled === true
    && panelOption(rulePanels('set')[0], 'price').disabled === false
    && panelOption(rulePanels('set')[1], 'price').disabled === true
    && panelOption(rulePanels('set')[1], 'blockheight').disabled === false,
    'edit0 blockheight=' + panelOption(rulePanels('set')[0], 'blockheight').disabled
    + ' edit1 price=' + panelOption(rulePanels('set')[1], 'price').disabled);
  check('rule sets 0.8.2: Edit on the OR tx pre-fills rule 1 price 150000 and rule 2 blockheight 1000000',
    rulePanels('set').length === 2
    && panelTypeSelect(rulePanels('set')[0]).value === 'price' && findById(rulePanels('set')[0], 'set-rule-0-value').value === '150000'
    && panelTypeSelect(rulePanels('set')[1]).value === 'blockheight' && findById(rulePanels('set')[1], 'set-rule-1-blockheight').value === '1000000',
    'r1=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' r2=' + (rulePanels('set')[1] && panelTypeSelect(rulePanels('set')[1]).value));
  // Vacation turns the check-in slice 'vacation' (amber Held); turned off
  // again at once.
  const vacOn = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacationMode: true, vacationUntil: null }) });
  check('rule sets 0.8.2 v2: vacation mode turns on for the Held check', vacOn.status === 200, 'status=' + vacOn.status);
  await rerender();
  const heldCard = cardByTitle('Dom Rules Held');
  check('rule sets 0.8.2 v2: with vacation on, the check-in subcard has a "Held" amber pill',
    !!heldCard && triggerBoxes(heldCard).length === 1 && boxParts(triggerBoxes(heldCard)[0]).pill === 'Held' && boxParts(triggerBoxes(heldCard)[0]).pillCls === 'pill warn',
    heldCard ? pillStr(triggerBoxes(heldCard)) : 'no card');
  const vacOff = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacationMode: false, vacationUntil: null }) });
  check('rule sets 0.8.2 v2: vacation mode turns back off', vacOff.status === 200, 'status=' + vacOff.status);
  await rerender();
});
