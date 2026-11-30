'use strict';
section('trigger sets', async () => {
  // --- 27. archived tx renders its settled state ---
  // A hand-broadcast tx confirmed at 899,995 shows in Archived with a
  // Broadcasted pill, read from the broadcasted fact.
  const addArch27 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 300010), label: 'Dom Archived', trigger: { type: 'manual', params: {} } }) });
  check('archived row: the tx adds', addArch27.status === 201, 'status=' + addArch27.status);
  const addArch27Json = addArch27.status === 201 ? await addArch27.json() : {};
  const arch27Id = (addArch27Json.tx || {}).id || null;
  const bcArch27 = arch27Id ? await fetch('/api/bitcoin/sets/' + (addArch27Json.set || {}).id + '/broadcast', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }) : null;
  check('archived row: the manual broadcast succeeds', !!bcArch27 && bcArch27.status === 200, bcArch27 ? 'status=' + bcArch27.status : 'no id');
  const conf27 = await fetch('/api/bitcoin/confirmations');
  check('archived row: the confirmations refresh runs', conf27.status === 200, 'status=' + conf27.status);
  await rerender();
  const archCards27 = listCards('archived');
  const archCard27 = archCards27.find((c) => cardTitle(c) === 'Dom Archived');
  check('archived row: the broadcasted tx renders in the Archived Transactions card',
    !!archCard27, archCards27.map((c) => cardTitle(c)).join(','));
  check('archived row: its face reads Broadcasted',
    !!archCard27 && cardFaceText(archCard27).indexOf('Broadcasted') !== -1, archCard27 ? cardFaceText(archCard27) : 'no card');
  const activeCards27 = listCards('active');
  check('archived row: it leaves the staged list',
    !activeCards27.some((c) => cardTitle(c) === 'Dom Archived'), activeCards27.map((c) => cardTitle(c)).join(','));
  if (arch27Id) {
    const delArch27 = await deleteSet(await setOf(arch27Id));
    check('archived row: the tx is removed again (fixture restored)', delArch27.status === 200, 'status=' + delArch27.status);
  }
  await rerender();

  // --- 28. a trigger set renders as one card ---
  // Label and total, one toggle, blue tx subcards (each with Details and
  // note), the trigger subcards, one collapsed shared History, then
  // actions. Members have no card of their own. The set and the solo tx
  // add two readiness rows.
  const rbBefore28 = (readinessBlocks() || []).length;
  const addSetM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 140001), label: 'Dom Set M1', notes: 'M1 note', trigger: { type: 'setdate', params: { fireAt: '2020-01-01T00:00:00.000Z' } }, triggerConfirmed: true }) });
  check('set card: member 1 adds (own past setdate trigger)', addSetM1.status === 201, 'status=' + addSetM1.status);
  const addSetM1Json = addSetM1.status === 201 ? await addSetM1.json() : {};
  const setM1Id = (addSetM1Json.tx || {}).id || null;
  const setM1Txid = (addSetM1Json.tx || {}).txid || '';
  const addSetM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(setM1Id), txHex: craftHex(2, 420002), label: 'Dom Set M2', notes: 'M2 note', trigger: { type: 'setdate', params: { fireAt: '2020-01-01T00:00:00.000Z' } }, triggerConfirmed: true }) });
  check('set card: member 2 adds (own past setdate trigger)', addSetM2.status === 201, 'status=' + addSetM2.status);
  const addSetM2Json = addSetM2.status === 201 ? await addSetM2.json() : {};
  const setM2Id = (addSetM2Json.tx || {}).id || null;
  const setM2Txid = (addSetM2Json.tx || {}).txid || '';
  const addSolo28 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(3, 430003), label: 'Dom Solo', trigger: { type: 'manual', params: {} } }) });
  check('set card: the standalone tx adds', addSolo28.status === 201, 'status=' + addSolo28.status);
  const addSolo28Json = addSolo28.status === 201 ? await addSolo28.json() : {};
  const solo28Id = (addSolo28Json.tx || {}).id || null;
  const addSet28 = await putSet(await setOf(setM1Id), { label: 'Dom Set', trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } }, enabled: true });
  check('set card: the set creates', addSet28.status === 200, 'status=' + addSet28.status);
  const addSet28Json = addSet28.status === 200 ? await addSet28.json() : {};
  const set28Id = (addSet28Json.set || {}).id || null;
  const rel28 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('set card: the release check runs (evaluates the set trigger)', rel28.status === 200, 'status=' + rel28.status);
  await rerender();
  // Readiness: one card per set, with the set's label and pill.
  const rbDomSet = readinessBlock('Dom Set');
  check('readiness set: exactly ONE row headed by the set label', !!rbDomSet, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness set: the set row pill matches the set card (armed)',
    !!rbDomSet && rbDomSet.status === 'armed', rbDomSet ? rbDomSet.status : 'no block');
  check('readiness set: the set row pill class is ok',
    !!rbDomSet && rbDomSet.statusCls === 'pill ok', rbDomSet ? rbDomSet.statusCls : 'no block');
  check('readiness set: the set row state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbDomSet && rbDomSet.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbDomSet ? rbDomSet.state : 'no block');
  check('readiness set: the set heading carries NO fee pill (the fee is per tx, on its line)',
    !!rbDomSet && rbDomSet.headFee === '', rbDomSet ? 'fee=' + rbDomSet.headFee : 'no block');
  check('readiness set: no readiness row for either member',
    !readinessBlock('Dom Set M1') && !readinessBlock('Dom Set M2'), '');
  check('readiness set: the standalone tx still has its own row',
    !!readinessBlock('Dom Solo'), '');
  check('readiness set: two new rows for three new txs (the set counts once, not per member)',
    (readinessBlocks() || []).length === rbBefore28 + 2,
    'before=' + rbBefore28 + ' after=' + (readinessBlocks() || []).length);
  const setCard28 = listCards('active').find((c) => cardTitle(c) === 'Dom Set');
  check('set card: the set is listed under Active', !!setCard28,
    listCards('active').map((c) => cardTitle(c)).join(','));
  const boxes28 = setCard28 ? kidWith(setCard28, 'txv-boxes') : null;
  check('set card: Sends shows the summed total (0.00560003 BTC)',
    !!boxes28 && elText(boxes28.kids[0]).indexOf('0.00560003 BTC') !== -1, boxes28 ? elText(boxes28.kids[0]) : 'no card');
  check('set card: its pill reads armed',
    !!setCard28 && !!cardStatus(setCard28) && cardStatus(setCard28).textContent === 'armed', setCard28 && cardStatus(setCard28) ? cardStatus(setCard28).textContent : 'no card');
  check('set card: Made of names 2 transactions and 1 trigger',
    !!boxes28 && elText(boxes28.kids[1]).indexOf('2 transactions') !== -1 && elText(boxes28.kids[1]).indexOf('1 trigger') !== -1, boxes28 ? elText(boxes28.kids[1]) : 'no card');
  check('set card: members have no standalone card',
    !cardByTitle('Dom Set M1') && !cardByTitle('Dom Set M2'), '');
  check('set card: the standalone tx still renders alongside',
    !!cardByTitle('Dom Solo'), '');
  const items28 = setCard28 ? txBlocks(setCard28) : [];
  check('set card: one block per transaction', items28.length === 2, 'got ' + items28.length);
  check('set card: Fires when sits above Transactions',
    !!setCard28 && setCard28.kids.indexOf(cardSec(setCard28, 'Fires when')) < setCard28.kids.indexOf(cardSec(setCard28, 'Transactions')), '');
  const itemHead28 = items28.length ? elText(kidWith(items28[0], 'txv-txb1')) : '';
  check('set card: member 1 names its txid',
    itemHead28.indexOf(setM1Txid.slice(0, 16)) !== -1, itemHead28);
  const itemHead28b = items28.length > 1 ? elText(kidWith(items28[1], 'txv-txb1')) : '';
  check('set card: member 2 names its txid',
    itemHead28b.indexOf(setM2Txid.slice(0, 16)) !== -1, itemHead28b);
  check('set card: member 1 carries its BTC amount (0.00140001 BTC)',
    !!items28.length && kidsWith(items28[0].kids[0], 'txv-v').some((x) => elText(x) === '0.00140001 BTC'),
    items28.length ? itemHead28 : 'no items');
  check('set card: member 1 has its own Details toggle', !!items28.length && !!kidWith(items28[0], 'txv-more'), '');
  const itemDet28 = txDetailsOf('Dom Set', 0);
  check('set card: the member Details carries the per-tx note',
    !!itemDet28 && itemDet28.Notes === 'M1 note', itemDet28 ? JSON.stringify(itemDet28) : 'no details');
  check('set card: member 1 shows no Fee until Details open',
    !!items28.length && !kidWith(items28[0], 'txv-dl'), '');
  check('set card: member 1 Details holds the Fee row',
    !!itemDet28 && 'Fee' in itemDet28, itemDet28 ? Object.keys(itemDet28).join(',') : 'no details');
  const trig28 = setCard28 ? triggerBoxes(setCard28) : [];
  check('set card: exactly one trigger line', trig28.length === 1, 'got ' + trig28.length);
  const trigParts28 = trig28.length ? boxParts(trig28[0]) : null;
  check('set card: the trigger line reads Date',
    !!trigParts28 && trigParts28.k === 'Date', trigParts28 ? trigParts28.k : 'no box');
  check('set card: the trigger pill reads Not met (future date)',
    !!trigParts28 && trigParts28.pill === 'Not met', trigParts28 ? trigParts28.pill : 'no box');
  // The set's shared History is the only one: members' trails are
  // backfilled into it, tagged with the member.
  const hist28 = cardHistory(setCard28);
  check('set card: ONE shared History', !!hist28 && kidsWith(setCard28, 'txv-sec').filter((x) => !!kidWith(x, 'txv-more') && elText(kidWith(x, 'txv-more')).indexOf('History') !== -1).length === 1, '');
  check('set card: the shared History is closed by default',
    !!hist28 && hist28.list.style.display === 'none', hist28 ? 'display=' + hist28.list.style.display : 'no history');
  check('set card: the History names the second transaction joining',
    !!hist28 && elText(hist28.list).indexOf('Members changed (+1)') !== -1, hist28 ? elText(hist28.list) : 'no history');
  check('set card: the shared History shows the backfilled member trails, tagged',
    !!hist28 && elText(hist28.list).indexOf('"Dom Set" - Tx 1') !== -1 && elText(hist28.list).indexOf('"Dom Set" - Tx 2') !== -1, hist28 ? elText(hist28.list) : 'no history');
  check('set card: the standalone tx keeps its own History',
    !!cardHistory(cardByTitle('Dom Solo')), '');
  check('set card: the buttons are Dry run / Edit / Broadcast / Delete',
    !!setCard28 && ['Dry-run', 'Edit', 'Delete', 'Broadcast Now'].every((b) => !!cardButton(setCard28, b))
    && !cardButton(setCard28, 'Broadcast publicly'), '');
  check('set card: one arm/disarm switch in the header', !!cardSwitch(setCard28), '');
  if (set28Id) {
    const delSet28 = await fetch('/api/bitcoin/sets/' + set28Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('set card: the set deletes', delSet28.status === 200, 'status=' + delSet28.status);
  }
  await rerender();
  check('set card: the set card is gone after the delete', !cardByTitle('Dom Set'), '');
  check('set card: the members went with the set',
    !cardByTitle('Dom Set M1') && !cardByTitle('Dom Set M2'), '');
  for (const id of [solo28Id]) {
    if (!id) continue;
    const del28 = await deleteSet(await setOf(id));
    check('set card: fixture tx removed', del28.status === 200, 'status=' + del28.status);
  }
  await rerender();

  // --- 28b. a stale member ---
  // A dry run marks the spent member stale (its own pill); the set stays
  // live.
  const addStaleM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(0, 440004), label: 'Dom Stale M1', trigger: { type: 'manual', params: {} } }) });
  check('set stale pill: the spent member adds (FINNEY:0)', addStaleM1.status === 201, 'status=' + addStaleM1.status);
  const addStaleM1Json = addStaleM1.status === 201 ? await addStaleM1.json() : {};
  const staleM1Id = (addStaleM1Json.tx || {}).id || null;
  const addStaleM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(staleM1Id), txHex: craftHex(2, 440005), label: 'Dom Stale M2' }) });
  check('set stale pill: the live member adds (FINNEY:2)', addStaleM2.status === 201, 'status=' + addStaleM2.status);
  const addStaleM2Json = addStaleM2.status === 201 ? await addStaleM2.json() : {};
  const staleM2Id = (addStaleM2Json.tx || {}).id || null;
  const addStaleSet = await putSet(await setOf(staleM1Id), { label: 'Dom Stale Set', trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } }, enabled: true });
  check('set stale pill: the set creates', addStaleSet.status === 200, 'status=' + addStaleSet.status);
  const addStaleSetJson = addStaleSet.status === 200 ? await addStaleSet.json() : {};
  const staleSet28Id = (addStaleSetJson.set || {}).id || null;
  const dryStale = await fetch('/api/broadcast/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId: staleSet28Id }) });
  check('set stale pill: the set dry-run runs', dryStale.status === 200, 'status=' + dryStale.status);
  await rerender();
  const staleCard28 = listCards('active').find((c) => cardTitle(c) === 'Dom Stale Set');
  check('set stale pill: the set stays under Active (not archived)',
    !!staleCard28, listCards('active').map((c) => cardTitle(c)).join(','));
  check('set stale pill: the set is NOT under Archived',
    !listCards('archived').some((c) => cardTitle(c) === 'Dom Stale Set'), '');
  check('set stale pill: the set still reads armed',
    !!staleCard28 && !!cardStatus(staleCard28) && cardStatus(staleCard28).textContent === 'armed', staleCard28 && cardStatus(staleCard28) ? cardStatus(staleCard28).textContent : 'no card');
  const staleItems28 = staleCard28 ? txBlocks(staleCard28) : [];
  check('set stale pill: two transaction blocks', staleItems28.length === 2, 'got ' + staleItems28.length);
  const memberPill28 = (b) => kidWith(kidWith(b, 'txv-txs-state'), 'pill');
  const staleHead28 = staleItems28.length ? memberPill28(staleItems28[0]) : null;
  check('set stale pill: the spent member carries a pill saying Stale',
    !!staleHead28 && staleHead28.textContent === 'Stale', staleHead28 ? staleHead28.textContent : 'no pill');
  check('set stale pill: the stale pill is red',
    !!staleHead28 && staleHead28.className === 'pill bad', staleHead28 ? staleHead28.className : 'no pill');
  check('set stale pill: the live member carries no pill',
    staleItems28.length > 1 && !memberPill28(staleItems28[1]), '');
  if (staleSet28Id) {
    const delStaleSet = await fetch('/api/bitcoin/sets/' + staleSet28Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('set stale pill: the set deletes', delStaleSet.status === 200, 'status=' + delStaleSet.status);
  }
  await rerender();

  // --- 28c. "+ Add Tx" creates one trigger set ---
  // One label over repeatable entries and shared triggers; saving renders
  // a set card. A standalone card is the same shape with one tx. The label
  // element is reached via getElementById (els[...] is undefined until the
  // app touches it).
  const setLabelEl28c = () => doc().getElementById('set-label');
  check('add trigger set: the popup has ONE label above the tx inputs (static HTML)',
    idx.indexOf('id="set-label"') !== -1 && idx.indexOf('id="set-new-txs-list"') !== -1
    && idx.indexOf('id="set-label"') < idx.indexOf('id="set-new-txs-list"'), '');
  check('add trigger set: the Add modal has NO set picker any more (static HTML)',
    idx.indexOf('id="btc-set"') === -1, '');
  check('add trigger set: the Add modal has NO per-entry label any more (static HTML)',
    idx.indexOf('add-tx-label') === -1, '');
  check('add trigger set: the popup has a repeatable entry list (static HTML)',
    idx.indexOf('id="set-new-txs-list"') !== -1 && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('add trigger set: the set modal has no transaction checklist any more (grouping removed Nov 21 — membership is fixed at creation)',
    idx.indexOf('set-txs-section') === -1 && idx.indexOf('set-txs-list') === -1, '');
  check('add trigger set: the set modal keeps its orange Triggers section (static HTML)',
    idx.indexOf('id="set-triggers-section" class="tx-trigger"') !== -1, '');
  check('add trigger set: the set modal has a Transactions section with an Add button (round 5 — Edit can add a transaction)',
    idx.indexOf('id="set-new-txs-section"') !== -1 && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('add trigger set: the import button lives inside a transaction entry, not as a global button (round 5)',
    idx.indexOf('btn-btc-import-file') === -1, '');
  check('add trigger set: the edit modal is set-shaped — Transactions blue, Triggers orange (static HTML)',
    idx.indexOf('id="set-new-txs-section" class="tx-trigger tx-item"') !== -1
    && idx.indexOf('id="set-triggers-section" class="tx-trigger"') !== -1, '');
  check('add trigger set: no standalone accent class left in the CSS (blue belongs to the tx subcard)',
    css.indexOf('.tx-card.tx-single') === -1 && css.indexOf('.tx-trigger.tx-item { border-left-color: #60a5fa; }') !== -1, '');
  // Narrow the Add form to one default check-in rule (0 days elapsed, so
  // no confirm).
  while (rulePanels('set').length > 1) panelRemoveBtn(rulePanels('set')[rulePanels('set').length - 1]).click();
  selectAddTrigger('checkin');
  check('add trigger set: the Add form is back to one check-in rule', rulePanels('set').length === 1
    && panelTypeSelect(rulePanels('set')[0]).value === 'checkin', 'panels=' + rulePanels('set').length);
  els['btn-btc-add-open'].click();
  check('add trigger set: the Add popup opens', els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the one label starts blank', setLabelEl28c().value === '', 'value=' + setLabelEl28c().value);
  // Add opens with one entry; append twice, remove one.
  const entryField28c = (entry, cls) => {
    let found = null;
    const walk = (el) => { (el.kids || []).forEach((c) => { if ((c.className || '').split(' ').indexOf(cls) !== -1) found = c; walk(c); }); };
    walk(entry);
    return found;
  };
  const entryTitle28c = (entry) => entry.kids[0] && entry.kids[0].kids[0] && entry.kids[0].kids[0].textContent;
  const entryRemove28c = (entry) => entry.kids[0] && entry.kids[0].kids[1];
  els['btn-set-add-tx'].click();
  els['btn-set-add-tx'].click();
  check('add trigger set: "+ Add transaction" appends entries (three in all)',
    els['set-new-txs-list'].kids.length === 3, 'children=' + els['set-new-txs-list'].kids.length);
  check('add trigger set: the entries are titled Transaction 1, 2 and 3',
    entryTitle28c(els['set-new-txs-list'].kids[0]) === 'Transaction 1'
    && entryTitle28c(els['set-new-txs-list'].kids[1]) === 'Transaction 2'
    && entryTitle28c(els['set-new-txs-list'].kids[2]) === 'Transaction 3', '');
  entryRemove28c(els['set-new-txs-list'].kids[2]).click();
  check('add trigger set: removing an entry drops it and renumbers',
    els['set-new-txs-list'].kids.length === 2
    && entryTitle28c(els['set-new-txs-list'].kids[1]) === 'Transaction 2', 'children=' + els['set-new-txs-list'].kids.length);
  check('add trigger set: each entry has its own import button (round 5)',
    !!entryField28c(els['set-new-txs-list'].kids[1], 'set-new-tx-import'), '');
  setLabelEl28c().value = 'Dom Add Set';
  addNotes().value = 'M1 note';
  addHex().value = craftHex(1, 450001);
  const entry228c = els['set-new-txs-list'].kids[1];
  entryField28c(entry228c, 'set-new-tx-notes').value = 'M2 note';
  entryField28c(entry228c, 'set-new-tx-hex').value = craftHex(2, 450002);
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('add trigger set: the popup closes on save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the confirmation names the new set and both transactions',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Trigger set "Dom Add Set" created with 2 transactions and armed') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  check('add trigger set: the form resets (no entries, a blank label)',
    els['set-new-txs-list'].kids.length === 0 && setLabelEl28c().value === '',
    'children=' + els['set-new-txs-list'].kids.length + ' label=' + setLabelEl28c().value);
  await rerender();
  const addCard28c = listCards('active').find((c) => cardTitle(c) === 'Dom Add Set');
  check('add trigger set: the set is listed under Active', !!addCard28c,
    listCards('active').map((c) => cardTitle(c)).join(','));
  check('add trigger set: its face shows the summed total (0.00900003 BTC)',
    !!addCard28c && cardFaceText(addCard28c).indexOf('0.00900003 BTC') !== -1,
    addCard28c ? cardFaceText(addCard28c) : 'no card');
  const addItems28c = addCard28c ? txBlocks(addCard28c) : [];
  check('add trigger set: one block per transaction', addItems28c.length === 2, 'got ' + addItems28c.length);
  check('add trigger set: each transaction has its own Details toggle',
    addItems28c.length === 2 && addItems28c.every((it) => !!kidWith(it, 'txv-more')), '');
  check('add trigger set: one shared trigger line',
    !!addCard28c && triggerBoxes(addCard28c).length === 1,
    addCard28c ? 'boxes=' + triggerBoxes(addCard28c).length : 'no card');
  const editBtn28c = addCard28c ? cardButton(addCard28c, 'Edit') : null;
  if (editBtn28c) editBtn28c.click();
  check('add trigger set: Edit opens the set modal',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('add trigger set: the set modal lists the two members',
    els['set-members-list'] && els['set-members-list'].kids.length === 2,
    els['set-members-list'] ? 'children=' + els['set-members-list'].kids.length : 'no list');
  els['btn-set-add-tx'].click();
  check('add trigger set: "+ Add transaction" appends a blank entry in the set modal',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1,
    els['set-new-txs-list'] ? 'children=' + els['set-new-txs-list'].kids.length : 'no list');
  check('add trigger set: the set-modal entry is numbered Transaction 3 (after the two members)',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1
    && entryTitle28c(els['set-new-txs-list'].kids[0]) === 'Transaction 3', '');
  check('add trigger set: the set-modal entry has its own import button',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1
    && !!entryField28c(els['set-new-txs-list'].kids[0], 'set-new-tx-import'), '');
  els['btn-set-cancel'].click();
  check('add trigger set: cancelling the set edit closes the modal',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  const st28c = await (await fetch('/api/state')).json();
  const set28c = (st28c.bitcoin.sets || []).find((x) => x.label === 'Dom Add Set');
  const mem28c = set28c ? (st28c.bitcoin.txs || []).filter((t) => set28c.txIds.indexOf(t.id) !== -1) : [];
  check('add trigger set: the set serves both members',
    !!set28c && set28c.txIds.length === 2 && mem28c.length === 2, set28c ? set28c.txIds.join(',') : 'no set');
  check('add trigger set: the new txs carry the shared 35-day check-in trigger',
    mem28c.length === 2 && mem28c.every((t) => t.trigger
      && t.trigger.type === 'checkin' && t.trigger.params && t.trigger.params.thresholdDays === 35),
    JSON.stringify(mem28c.map((t) => t.trigger)));
  // The members carry no label of their own — the set's label
  // is the card's label.
  check('add trigger set: the members carry no per-tx label',
    mem28c.length === 2 && mem28c.every((t) => !t.label), JSON.stringify(mem28c.map((t) => t.label)));
  // The set goes, and its transactions with it.
  if (set28c) {
    const delAddSet = await fetch('/api/bitcoin/sets/' + set28c.id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('add trigger set: the set deletes', delAddSet.status === 200, 'status=' + delAddSet.status);
  }
  const st28cDel = await (await fetch('/api/state')).json();
  check('add trigger set: deleting the set deletes its transactions',
    !(st28cDel.bitcoin.txs || []).some((t) => (t.notes || '') === 'M1 note' || (t.notes || '') === 'M2 note')
    && !(st28cDel.bitcoin.sets || []).some((x) => x.label === 'Dom Add Set'), '');
  await rerender();

  // --- 28d. one construct ---
  // A transaction added on its own is a set of one: it reads as one
  // transaction, and its Edit is the set popup. Adding a transaction there
  // keeps the same set; deleting a member (on save, after a confirm)
  // deletes it; the last one cannot be deleted there.
  check('one construct: the edit modal is titled "Edit trigger set" (static HTML)',
    idx.indexOf('id="set-form-title">Edit trigger set<') !== -1, '');
  check('one construct: there is one edit popup (no separate transaction editor)',
    idx.indexOf('Edit transaction') === -1 && idx.indexOf('id="edit-modal"') === -1, '');
  check('one construct: the edit modal has a member list, a new-entry list and an Add button (static HTML)',
    idx.indexOf('id="set-members-list"') !== -1 && idx.indexOf('id="set-new-txs-list"') !== -1
    && idx.indexOf('id="btn-set-add-tx"') !== -1, '');
  check('one construct: the edit modal\'s rules cap note says "per trigger set" (static HTML)',
    idx.indexOf('id="set-rules-cap-note" class="muted" style="display:none">Maximum 5 rules per trigger set.') !== -1, '');
  check('one construct: the set modal\'s save button says "Save changes" (static HTML)',
    idx.indexOf('id="btn-set-save" class="primary">Save changes<') !== -1, '');
  const add28d = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(6, 450002), notes: 'M2 note', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('one construct: a transaction added on its own adds (201)', add28d.status === 201, 'status=' + add28d.status);
  const add28dJson = add28d.status === 201 ? await add28d.json() : {};
  const m2id28d = (add28dJson.tx || {}).id || null;
  const set28dId = (add28dJson.set || {}).id || null;
  const m2prefix28d = ((add28dJson.tx || {}).txid || '').slice(0, 16);
  check('one construct: it comes in a set of its own',
    !!set28dId && (add28dJson.tx || {}).setId === set28dId && JSON.stringify((add28dJson.set || {}).txIds) === JSON.stringify([m2id28d]), JSON.stringify(add28dJson.set));
  await rerender();
  const solo28d = listCards('active').find((c) => cardTitle(c) === m2prefix28d + '…');
  check('one construct: the set of one reads as its transaction (titled with its short txid)', !!solo28d,
    listCards('active').map((c) => cardTitle(c)).join(','));
  check('one construct: it shows one transaction and one trigger line',
    !!solo28d && txBlocks(solo28d).length === 1 && triggerBoxes(solo28d).length === 1, '');
  const soloEdit28d = solo28d && cardButton(solo28d, 'Edit');
  if (soloEdit28d) soloEdit28d.click();
  check('one construct: Edit opens the set popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  const memberBox28d = (i) => els['set-members-list'] && els['set-members-list'].kids[i];
  const memberRemove28d = (box) => {
    let found = null;
    (((box || {}).kids || [])[0] || { kids: [] }).kids.forEach((c) => { if ((c.className || '').split(' ').indexOf('set-member-remove') !== -1) found = c; });
    return found;
  };
  const memberNotes28d = (box) => ((box || {}).kids || []).find((c) => (c.className || '') === 'set-member-notes') || null;
  check('one construct: the popup lists its transaction with its notes',
    els['set-members-list'].kids.length === 1 && !!memberNotes28d(memberBox28d(0)) && memberNotes28d(memberBox28d(0)).value === 'M2 note',
    memberNotes28d(memberBox28d(0)) ? memberNotes28d(memberBox28d(0)).value : 'no notes box');
  check('one construct: the popup shows its check-in rule (35 days)',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'checkin'
    && !!findById(rulePanels('set')[0], 'set-rule-0-threshold') && findById(rulePanels('set')[0], 'set-rule-0-threshold').value === '35',
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value));
  check('one construct: its delete is disabled while it is the only transaction',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).disabled === true, '');
  els['btn-set-add-tx'].click();
  check('one construct: "+ Add transaction" appends a blank entry',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1,
    els['set-new-txs-list'] ? 'children=' + els['set-new-txs-list'].kids.length : 'no list');
  check('one construct: the new entry is numbered Transaction 2 (after the first)',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1
    && entryTitle28c(els['set-new-txs-list'].kids[0]) === 'Transaction 2', '');
  check('one construct: the new entry has its own import button',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 1
    && !!entryField28c(els['set-new-txs-list'].kids[0], 'set-new-tx-import'), '');
  entryRemove28c(els['set-new-txs-list'].kids[0]).click();
  check('one construct: removing a blank entry drops it',
    els['set-new-txs-list'] && els['set-new-txs-list'].kids.length === 0, '');
  els['btn-set-add-tx'].click();
  const entry28d = els['set-new-txs-list'].kids[0];
  entryField28c(entry28d, 'set-new-tx-notes').value = 'M3 note';
  entryField28c(entry28d, 'set-new-tx-hex').value = craftHex(5, 140001);
  entryField28c(entry28d, 'set-new-tx-hex').fire('input');
  check('one construct: once a second transaction exists, the first can be deleted',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).disabled === false, '');
  els['btn-set-save'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('one construct: the popup closes on save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('one construct: the confirmation says one transaction was added',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Added 1 transaction') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  const st28d = await (await fetch('/api/state')).json();
  const m3tx28d = (st28d.bitcoin.txs || []).find((t) => (t.notes || '') === 'M3 note');
  const set28d = (st28d.bitcoin.sets || []).find((x) => x.id === set28dId);
  check('one construct: the new transaction joined the same set (no new set)',
    !!set28d && !!m3tx28d && JSON.stringify(set28d.txIds) === JSON.stringify([m2id28d, m3tx28d.id])
    && (st28d.bitcoin.sets || []).filter((x) => (x.txIds || []).indexOf(m3tx28d.id) !== -1).length === 1,
    set28d ? set28d.txIds.join(',') : 'no set');
  check('one construct: the new transaction carries the set\'s 35-day check-in trigger',
    !!m3tx28d && m3tx28d.trigger && m3tx28d.trigger.type === 'checkin'
    && m3tx28d.trigger.params && m3tx28d.trigger.params.thresholdDays === 35,
    m3tx28d ? JSON.stringify(m3tx28d.trigger) : 'no tx');
  await rerender();
  const promo28d = listCards('active').find((c) => cardTitle(c) === 'Untitled set');
  check('one construct: with two transactions it reads as a set', !!promo28d, '');
  check('one construct: the set shows the summed total (0.00590003 BTC)',
    !!promo28d && cardFaceText(promo28d).indexOf('0.00590003 BTC') !== -1,
    promo28d ? cardFaceText(promo28d) : 'no card');
  check('one construct: the set says "2 transactions" and "1 trigger"',
    !!promo28d && txBlocks(promo28d).length === 2 && cardFaceText(promo28d).indexOf('2 transactions') !== -1 && cardFaceText(promo28d).indexOf('1 trigger') !== -1,
    promo28d ? cardFaceText(promo28d) : 'no card');
  // Deleting a member from the set: asked first, then it is deleted.
  const promoEdit28d = promo28d && cardButton(promo28d, 'Edit');
  if (promoEdit28d) promoEdit28d.click();
  check('one construct: the set popup lists the two transactions',
    els['set-members-list'] && els['set-members-list'].kids.length === 2,
    els['set-members-list'] ? 'children=' + els['set-members-list'].kids.length : 'no list');
  check('one construct: each one\'s delete says Delete',
    !!memberRemove28d(memberBox28d(0)) && memberRemove28d(memberBox28d(0)).textContent === '× Delete', '');
  if (memberRemove28d(memberBox28d(0))) memberRemove28d(memberBox28d(0)).click();
  check('one construct: deleting a member drops its line and renumbers',
    els['set-members-list'] && els['set-members-list'].kids.length === 1, '');
  els['btn-set-save'].click();
  check('one construct: saving with a deletion asks first',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
    && els['confirm-title'] && els['confirm-title'].textContent === 'Delete a transaction?',
    els['confirm-title'] && els['confirm-title'].textContent);
  els['confirm-proceed'].click();
  await waitForRender();
  await acceptSharedCoins();
  check('one construct: the popup closes after the confirmed save',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  check('one construct: the confirmation names the deleted transaction',
    els['btc-all-msg'] && els['btc-all-msg'].textContent.indexOf('Deleted 1 transaction') !== -1,
    els['btc-all-msg'] && els['btc-all-msg'].textContent);
  const st28d2 = await (await fetch('/api/state')).json();
  const set28d2 = (st28d2.bitcoin.sets || []).find((x) => x.id === set28dId);
  check('one construct: the set keeps the other transaction',
    !!set28d2 && JSON.stringify(set28d2.txIds) === JSON.stringify([m3tx28d && m3tx28d.id]), set28d2 ? set28d2.txIds.join(',') : 'no set');
  check('one construct: the deleted transaction is gone from Standby',
    !(st28d2.bitcoin.txs || []).some((t) => t.id === m2id28d), '');
  await rerender();
  // With one left, its delete is disabled; a click does nothing.
  const one28d = m3tx28d ? listCards('active').find((c) => cardTitle(c) === m3tx28d.txid.slice(0, 16) + '…') : null;
  check('one construct: with one transaction left it reads as that transaction again', !!one28d,
    listCards('active').map((c) => cardTitle(c)).join(','));
  const oneEdit28d = one28d && cardButton(one28d, 'Edit');
  if (oneEdit28d) oneEdit28d.click();
  check('one construct: the popup lists one transaction',
    els['set-members-list'] && els['set-members-list'].kids.length === 1, '');
  const lastRm28d = memberRemove28d(memberBox28d(0));
  check('one construct: the last transaction\'s delete is disabled', !!lastRm28d && lastRm28d.disabled === true, '');
  if (lastRm28d) lastRm28d.click();
  check('one construct: clicking it anyway changes nothing',
    els['set-members-list'].kids.length === 1, els['set-members-list'].kids.length);
  els['btn-set-cancel'].click();
  check('one construct: cancelling closes the popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'), '');
  const delSet28d = await fetch('/api/bitcoin/sets/' + set28dId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('one construct: fixture set removed', delSet28d.status === 200, 'status=' + delSet28d.status);
  await rerender();

  // --- 28e. readiness: one row per trigger set ---
  // Label-less members must not show as "Untitled transaction"; the set
  // gets its row. Cadence is 10 s here, so an 11 s sleep opens the refresh
  // gate.
  check('readiness set: no "Untitled transaction" row before the fixtures',
    !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  const addRdyM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(4, 440006), trigger: { type: 'manual', params: {} } }) });
  check('readiness set: label-less member 1 adds', addRdyM1.status === 201, 'status=' + addRdyM1.status);
  const addRdyM1Json = addRdyM1.status === 201 ? await addRdyM1.json() : {};
  const rdyM1Id = (addRdyM1Json.tx || {}).id || null;
  const addRdyM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(rdyM1Id), txHex: craftHex(5, 440007) }) });
  check('readiness set: label-less member 2 adds', addRdyM2.status === 201, 'status=' + addRdyM2.status);
  const addRdyM2Json = addRdyM2.status === 201 ? await addRdyM2.json() : {};
  const rdyM2Id = (addRdyM2Json.tx || {}).id || null;
  const addRdySet = await putSet(await setOf(rdyM1Id), { label: 'Dom Ready Set', trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } }, enabled: true });
  check('readiness set: the set creates', addRdySet.status === 200, 'status=' + addRdySet.status);
  const addRdySetJson = addRdySet.status === 200 ? await addRdySet.json() : {};
  const rdySetId = (addRdySetJson.set || {}).id || null;
  await rerender();
  const rbReady = readinessBlock('Dom Ready Set');
  check('readiness set: ONE row headed by the set label', !!rbReady, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness set: the row pill reads armed (the set card pill)',
    !!rbReady && rbReady.status === 'armed', rbReady ? rbReady.status : 'no block');
  check('readiness set: the row state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbReady && rbReady.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbReady ? rbReady.state : 'no block');
  check('readiness set: the row carries NO fee pill',
    !!rbReady && rbReady.headFee === '', rbReady ? 'fee=' + rbReady.headFee : 'no block');
  check('readiness set: NO "Untitled transaction" row for the label-less members',
    !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  // Disarm behind an open modal so the tick patches the set row in place.
  const rdyRowEl = (els['readiness-txs'].kids || []).find((c) => c.dataset && c.dataset.setId === rdySetId);
  check('readiness set: the set row element exists', !!rdyRowEl, '');
  els['btn-btc-add-open'].click();
  check('readiness set: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disRdy = await fetch('/api/bitcoin/sets/' + rdySetId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('readiness set: the set disarms', disRdy.status === 200, 'status=' + disRdy.status);
  await sleep26(11000);
  const tickRdy = liveTickFn();
  check('readiness set: the app registers a 1-second live timer', !!tickRdy, '');
  if (tickRdy) await tickRdy();
  check('readiness set: the tick patches the set row in place (same element, no rebuild)',
    !!rdyRowEl && (els['readiness-txs'].kids || []).indexOf(rdyRowEl) !== -1, '');
  const rbReadyAfter = readinessBlock('Dom Ready Set');
  check('readiness set: after the tick the set row pill reads unarmed',
    !!rbReadyAfter && rbReadyAfter.status === 'unarmed', rbReadyAfter ? rbReadyAfter.status : 'no block');
  check('readiness set: still exactly ONE row for the set after the tick (no member row resurrected)',
    (readinessBlocks() || []).filter((b) => b.label === 'Dom Ready Set').length === 1
    && !(readinessBlocks() || []).some((b) => b.label === 'Untitled transaction'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  els['set-modal-x'].click();
  check('readiness set: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  if (rdySetId) {
    const delRdySet = await fetch('/api/bitcoin/sets/' + rdySetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness set: the set deletes', delRdySet.status === 200, 'status=' + delRdySet.status);
  }
  await rerender();
  check('readiness set: the set row is gone after the delete', !readinessBlock('Dom Ready Set'), '');

  // --- 28f. member lines under the set ---
  // "Tx N — <txid prefix>… <amount> BTC", pill on the set header only; a
  // standalone keeps its row. 11 s sleep as in §28e.
  const addRdyM1f = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(6, 100000), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: label-less member 1 adds', addRdyM1f.status === 201, 'status=' + addRdyM1f.status);
  const addRdyM1fJson = addRdyM1f.status === 201 ? await addRdyM1f.json() : {};
  const rdyM1fId = (addRdyM1fJson.tx || {}).id || null;
  const addRdyM2f = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(rdyM1fId), txHex: craftHex(7, 250000) }) });
  check('readiness members: label-less member 2 adds', addRdyM2f.status === 201, 'status=' + addRdyM2f.status);
  const addRdyM2fJson = addRdyM2f.status === 201 ? await addRdyM2f.json() : {};
  const rdyM2fId = (addRdyM2fJson.tx || {}).id || null;
  // The members' txids, from the state — the expected member
  // lines are built from these, not from a re-derived hash.
  const stRdyF = await (await fetch('/api/state')).json();
  const rdyTx1f = (stRdyF.bitcoin.txs || []).find((t) => t.id === rdyM1fId) || {};
  const rdyTx2f = (stRdyF.bitcoin.txs || []).find((t) => t.id === rdyM2fId) || {};
  const rdyShort1 = (rdyTx1f.txid || '').slice(0, 16);
  const rdyShort2 = (rdyTx2f.txid || '').slice(0, 16);
  check('readiness members: member 1 has a txid to shorten', rdyShort1.length === 16, rdyShort1);
  check('readiness members: member 2 has a txid to shorten', rdyShort2.length === 16, rdyShort2);
  const addRdySolo = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(8, 50000), label: 'Dom Ready Solo', trigger: { type: 'manual', params: {} } }) });
  check('readiness members: the standalone tx adds', addRdySolo.status === 201, 'status=' + addRdySolo.status);
  const addRdySoloJson = addRdySolo.status === 201 ? await addRdySolo.json() : {};
  const rdySoloId = (addRdySoloJson.tx || {}).id || null;
  const addRdySetF = await putSet(await setOf(rdyM1fId), { label: 'Dom Ready Members', trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } }, enabled: true });
  check('readiness members: the set creates', addRdySetF.status === 200, 'status=' + addRdySetF.status);
  const addRdySetFJson = addRdySetF.status === 200 ? await addRdySetF.json() : {};
  const rdySetFId = (addRdySetFJson.set || {}).id || null;
  await rerender();
  const rbMembers = readinessBlock('Dom Ready Members');
  check('readiness members: ONE header headed by the set label', !!rbMembers, (readinessBlocks() || []).map((b) => b.label).join(','));
  check('readiness members: the header pill reads armed',
    !!rbMembers && rbMembers.status === 'armed', rbMembers ? rbMembers.status : 'no block');
  check('readiness members: the header state line is the set condition ("Fires on Dec 31, 2998, 7:00 PM")',
    !!rbMembers && rbMembers.state.indexOf('Fires on Dec 31, 2998, 7:00 PM') !== -1, rbMembers ? rbMembers.state : 'no block');
  check('readiness members: the header carries NO fee pill',
    !!rbMembers && rbMembers.headFee === '', rbMembers ? 'fee=' + rbMembers.headFee : 'no block');
  const rdyLines = readinessMembers('Dom Ready Members');
  check('readiness members: exactly 2 member lines under the header',
    !!rdyLines && rdyLines.length === 2, rdyLines ? 'got ' + rdyLines.length : 'no lines');
  check('readiness members: member 1 line reads "Tx 1 — <first 16 of txid>…"',
    !!rdyLines && rdyLines[0].left === 'Tx 1 \u2014 ' + rdyShort1 + '\u2026', rdyLines ? rdyLines[0].left : 'no lines');
  check('readiness members: member 1 line reads its amount (0.001 BTC)',
    !!rdyLines && rdyLines[0].amt === '0.001 BTC', rdyLines ? rdyLines[0].amt : 'no lines');
  check('readiness members: member 2 line reads "Tx 2 — <first 16 of txid>…"',
    !!rdyLines && rdyLines[1].left === 'Tx 2 \u2014 ' + rdyShort2 + '\u2026', rdyLines ? rdyLines[1].left : 'no lines');
  check('readiness members: member 2 line reads its amount (0.0025 BTC)',
    !!rdyLines && rdyLines[1].amt === '0.0025 BTC', rdyLines ? rdyLines[1].amt : 'no lines');
  // The short txid opens the full one in the TXID pop-out.
  check('readiness members: each short txid is a link', !!rdyLines && rdyLines.every((l) => l.link), '');
  if (rdyLines && rdyLines[0].link) {
    rdyLines[0].link.click();
    check('readiness members: tapping it opens the TXID pop-out with the full txid',
      els['confirm-modal'].classList.contains('open') && els['confirm-title'].textContent === 'Transaction ID'
      && (els['modal-details'].innerHTML || '').indexOf(rdyShort1) !== -1,
      els['confirm-title'].textContent);
    els['confirm-cancel'].click();
  }
  check('readiness members: member lines are label span + amount span (plus a fee pill when known)',
    !!rdyLines && rdyLines.every((l) => l.kids === 2), rdyLines ? rdyLines.map((l) => l.kids).join(',') : 'no lines');
  check('readiness members: member lines carry no status pill (a fee pill only)',
    !!rdyLines && rdyLines.every((l) => !l.hasPill), rdyLines ? rdyLines.map((l) => l.hasPill).join(',') : 'no lines');
  check('readiness members: the left span is the label class, the right span the amount class',
    !!rdyLines && rdyLines.every((l) => l.leftCls === 'readiness-tx-member-label' && l.amtCls === 'readiness-tx-member-amt'),
    rdyLines ? rdyLines.map((l) => l.leftCls + '/' + l.amtCls).join(',') : 'no lines');
  // Right alignment is CSS (flex-shrink: 0 after a flexible label).
  const cssRdyF = await fetch('/style.css').then((r) => r.text());
  check('readiness members: the amount span is pinned right (flex-shrink: 0 in its CSS rule)',
    /\.readiness-tx-member-amt\s*\{[^}]*flex-shrink:\s*0/.test(cssRdyF), '');
  check('readiness members: the label span takes the free space (flex: 1 1 auto in its CSS rule)',
    /\.readiness-tx-member-label\s*\{[^}]*flex:\s*1 1 auto/.test(cssRdyF), '');
  check('readiness members: NO "Untitled" text anywhere in the readiness list',
    !((readinessBlocks() || []).map((b) => b.label + ' ' + b.state).join(' ')
      + ' ' + ((rdyLines || []).map((l) => l.left + ' ' + l.amt).join(' '))).includes('Untitled'),
    (readinessBlocks() || []).map((b) => b.label).join(','));
  const rbSolo = readinessBlock('Dom Ready Solo');
  check('readiness members: the standalone tx keeps its own single row',
    !!rbSolo && rbSolo.status === 'armed', rbSolo ? rbSolo.status : 'no block');
  // Disarm behind an open modal: the tick patches the header and member
  // lines in place.
  const rdyFRowEl = (els['readiness-txs'].kids || []).find((c) => c.dataset && c.dataset.setId === rdySetFId);
  check('readiness members: the set row element exists', !!rdyFRowEl, '');
  const rdyFLineEls = (rdyFRowEl ? rdyFRowEl.kids : []).filter((c) => (c.className || '').split(' ').includes('readiness-tx-member'));
  check('readiness members: the two member line elements exist',
    rdyFLineEls.length === 2, 'got ' + rdyFLineEls.length);
  els['btn-btc-add-open'].click();
  check('readiness members: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disRdyF = await fetch('/api/bitcoin/sets/' + rdySetFId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('readiness members: the set disarms', disRdyF.status === 200, 'status=' + disRdyF.status);
  await sleep26(11000);
  const tickRdyF = liveTickFn();
  check('readiness members: the app registers a 1-second live timer', !!tickRdyF, '');
  if (tickRdyF) await tickRdyF();
  check('readiness members: the tick patches the set row in place (same element, no rebuild)',
    !!rdyFRowEl && (els['readiness-txs'].kids || []).indexOf(rdyFRowEl) !== -1, '');
  const rbMembersAfter = readinessBlock('Dom Ready Members');
  check('readiness members: after the tick the header pill reads unarmed',
    !!rbMembersAfter && rbMembersAfter.status === 'unarmed', rbMembersAfter ? rbMembersAfter.status : 'no block');
  const rdyLinesAfter = readinessMembers('Dom Ready Members');
  check('readiness members: after the tick the member lines are the SAME elements (patched, not rebuilt)',
    !!rdyLinesAfter && rdyLinesAfter.length === 2
    && (rdyFRowEl.kids || []).filter((c) => (c.className || '').split(' ').includes('readiness-tx-member')).every((c, i) => c === rdyFLineEls[i]),
    rdyLinesAfter ? 'got ' + rdyLinesAfter.length : 'no lines');
  check('readiness members: after the tick member 1 line text is unchanged',
    !!rdyLinesAfter && rdyLinesAfter[0].left === 'Tx 1 \u2014 ' + rdyShort1 + '\u2026' && rdyLinesAfter[0].amt === '0.001 BTC',
    rdyLinesAfter ? rdyLinesAfter[0].left + ' / ' + rdyLinesAfter[0].amt : 'no lines');
  check('readiness members: after the tick member 2 line text is unchanged',
    !!rdyLinesAfter && rdyLinesAfter[1].left === 'Tx 2 \u2014 ' + rdyShort2 + '\u2026' && rdyLinesAfter[1].amt === '0.0025 BTC',
    rdyLinesAfter ? rdyLinesAfter[1].left + ' / ' + rdyLinesAfter[1].amt : 'no lines');
  check('readiness members: after the tick member lines still carry no status pill',
    !!rdyLinesAfter && rdyLinesAfter.every((l) => !l.hasPill), rdyLinesAfter ? rdyLinesAfter.map((l) => l.hasPill).join(',') : 'no lines');
  check('readiness members: after the tick still exactly 2 member lines (none duplicated, none resurrected)',
    !!rdyLinesAfter && rdyLinesAfter.length === 2, rdyLinesAfter ? 'got ' + rdyLinesAfter.length : 'no lines');
  els['set-modal-x'].click();
  check('readiness members: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  if (rdySetFId) {
    const delRdySetF = await fetch('/api/bitcoin/sets/' + rdySetFId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness members: the set deletes', delRdySetF.status === 200, 'status=' + delRdySetF.status);
  }
  for (const id of [rdySoloId]) {
    if (!id) continue;
    const delRdyF = await deleteSet(await setOf(id));
    check('readiness members: fixture tx removed', delRdyF.status === 200, 'status=' + delRdyF.status);
  }
  await rerender();
  check('readiness members: the set row is gone after the delete', !readinessBlock('Dom Ready Members'), '');
  // A set with every member stale gets no readiness card.
  const addStaleR1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(0, 440008), trigger: { type: 'manual', params: {} } }) });
  check('readiness members: all-stale member 1 adds (FINNEY:0)', addStaleR1.status === 201, 'status=' + addStaleR1.status);
  const addStaleR1Json = addStaleR1.status === 201 ? await addStaleR1.json() : {};
  const staleR1Id = (addStaleR1Json.tx || {}).id || null;
  const addStaleR2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(staleR1Id), txHex: craftHex(0, 440009) }) });
  check('readiness members: all-stale member 2 adds (FINNEY:0)', addStaleR2.status === 201, 'status=' + addStaleR2.status);
  const addStaleR2Json = addStaleR2.status === 201 ? await addStaleR2.json() : {};
  const staleR2Id = (addStaleR2Json.tx || {}).id || null;
  const addStaleRSet = await putSet(await setOf(staleR1Id), { label: 'Dom Ready Stale Set', trigger: { type: 'setdate', params: { fireAt: '2999-01-01T00:00:00.000Z' } }, enabled: true });
  check('readiness members: the all-stale set creates', addStaleRSet.status === 200, 'status=' + addStaleRSet.status);
  const addStaleRSetJson = addStaleRSet.status === 200 ? await addStaleRSet.json() : {};
  const staleRSetId = (addStaleRSetJson.set || {}).id || null;
  const dryStaleR = await fetch('/api/broadcast/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId: staleRSetId }) });
  check('readiness members: the all-stale set dry-run runs', dryStaleR.status === 200, 'status=' + dryStaleR.status);
  await rerender();
  check('readiness members: NO readiness card for the all-stale set',
    !readinessBlock('Dom Ready Stale Set'), (readinessBlocks() || []).map((b) => b.label).join(','));
  if (staleRSetId) {
    const delStaleRSet = await fetch('/api/bitcoin/sets/' + staleRSetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('readiness members: the all-stale set deletes', delStaleRSet.status === 200, 'status=' + delStaleRSet.status);
  }
  await rerender();

  // --- 28g. warnings name a member as '"<set label>" - Tx #' ---
  // Two members and a labelled standalone sharing FINNEY:9. 11 s sleep as
  // in §28e.
  const addWarnM1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(9, 100000), trigger: { type: 'manual', params: {} } }) });
  check('warnings name members: label-less member 1 adds', addWarnM1.status === 201, 'status=' + addWarnM1.status);
  const addWarnM1Json = addWarnM1.status === 201 ? await addWarnM1.json() : {};
  const warnM1Id = (addWarnM1Json.tx || {}).id || null;
  const addWarnM2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: await setOf(warnM1Id), txHex: craftHex(9, 250000) }) });
  check('warnings name members: label-less member 2 adds', addWarnM2.status === 201, 'status=' + addWarnM2.status);
  const addWarnM2Json = addWarnM2.status === 201 ? await addWarnM2.json() : {};
  const warnM2Id = (addWarnM2Json.tx || {}).id || null;
  const addWarnSolo = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(9, 50000), label: 'Dom Warn Solo', trigger: { type: 'manual', params: {} } }) });
  check('warnings name members: the standalone sharing the input adds', addWarnSolo.status === 201, 'status=' + addWarnSolo.status);
  const addWarnSoloJson = addWarnSolo.status === 201 ? await addWarnSolo.json() : {};
  const warnSoloId = (addWarnSoloJson.tx || {}).id || null;
  const addWarnSet = await putSet(await setOf(warnM1Id), { label: 'Dom Warn Set', trigger: { type: 'manual', params: {} }, enabled: true });
  check('warnings name members: the set creates', addWarnSet.status === 200, 'status=' + addWarnSet.status);
  const addWarnSetJson = addWarnSet.status === 200 ? await addWarnSet.json() : {};
  const warnSetId = (addWarnSetJson.set || {}).id || null;
  await rerender();
  const warnSetCard = cardByTitle('Dom Warn Set');
  const warnSetLines = warnLines(warnSetCard);
  check('warnings name members: the set carries 2 warning lines (one per member)',
    !!warnSetLines && warnSetLines.length === 2, warnSetLines ? 'got ' + warnSetLines.length : 'no lines');
  check('warnings name members: member 1 names the other member as "Dom Warn Set" - Tx 2',
    !!warnSetLines && warnSetLines[0].text === 'Shares an input with "Dom Warn Set" - Tx 2, "Dom Warn Solo": only one of them can confirm.',
    warnSetLines ? warnSetLines[0].text : 'no lines');
  check('warnings name members: member 2 names the other member as "Dom Warn Set" - Tx 1',
    !!warnSetLines && warnSetLines[1].text === 'Shares an input with "Dom Warn Set" - Tx 1, "Dom Warn Solo": only one of them can confirm.',
    warnSetLines ? warnSetLines[1].text : 'no lines');
  const warnSoloCard = cardByTitle('Dom Warn Solo');
  const warnSoloLines = warnLines(warnSoloCard);
  check('warnings name members: the standalone names both members by set + number',
    !!warnSoloLines && warnSoloLines.length === 1
    && warnSoloLines[0].text === 'Shares an input with "Dom Warn Set" - Tx 1, "Dom Warn Set" - Tx 2: only one of them can confirm.',
    warnSoloLines ? warnSoloLines.map((l) => l.text).join(' | ') : 'no lines');
  check('warnings name members: NO "Untitled" or "Unknown" in any warning line',
    !!warnSetLines && !!warnSoloLines
    && warnSetLines.concat(warnSoloLines).every((l) => l.text.indexOf('Untitled') === -1 && l.text.indexOf('Unknown') === -1),
    warnSetLines ? warnSetLines.map((l) => l.text).join(' | ') : 'no lines');
  // The tick leaves the warnings as they were.
  const warnElsBefore = warnLines(cardByTitle('Dom Warn Set'));
  els['btn-btc-add-open'].click();
  check('warnings name members: the Add modal opens (structural changes defer to the patch)',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  const disWarn = await fetch('/api/bitcoin/sets/' + warnSetId, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('warnings name members: the set disarms', disWarn.status === 200, 'status=' + disWarn.status);
  await sleep26(11000);
  const tickWarn = liveTickFn();
  check('warnings name members: the app registers a 1-second live timer', !!tickWarn, '');
  if (tickWarn) await tickWarn();
  const warnLinesAfter = warnLines(cardByTitle('Dom Warn Set'));
  check('warnings name members: after the tick the warning lines read the same',
    !!warnLinesAfter && warnLinesAfter.length === 2
    && warnLinesAfter.every((l, i) => l.text === warnElsBefore[i].text),
    warnLinesAfter ? warnLinesAfter.map((l) => l.text).join(' | ') : 'no lines');
  check('warnings name members: after the tick still no "Untitled" or "Unknown" in the warnings',
    !!warnLinesAfter && warnLinesAfter.every((l) => l.text.indexOf('Untitled') === -1 && l.text.indexOf('Unknown') === -1),
    warnLinesAfter ? warnLinesAfter.map((l) => l.text).join(' | ') : 'no lines');
  els['set-modal-x'].click();
  check('warnings name members: the Add modal closes',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // A label-less standalone shows its short txid everywhere.
  const addWarnPlain = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(10, 60000), trigger: { type: 'manual', params: {} } }) });
  check('warnings sweep: label-less standalone adds', addWarnPlain.status === 201, 'status=' + addWarnPlain.status);
  const addWarnPlainJson = addWarnPlain.status === 201 ? await addWarnPlain.json() : {};
  const warnPlainId = (addWarnPlainJson.tx || {}).id || null;
  const addWarnBar = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(11, 60001), trigger: { type: 'checkin', params: { thresholdDays: 10 } } }) });
  check('warnings sweep: label-less check-in tx adds', addWarnBar.status === 201, 'status=' + addWarnBar.status);
  const addWarnBarJson = addWarnBar.status === 201 ? await addWarnBar.json() : {};
  const warnBarId = (addWarnBarJson.tx || {}).id || null;
  await rerender();
  const stWarn = await (await fetch('/api/state')).json();
  const plainTx = (stWarn.bitcoin.txs || []).find((t) => t.id === warnPlainId);
  const barTx = (stWarn.bitcoin.txs || []).find((t) => t.id === warnBarId);
  const plainShort = plainTx ? (plainTx.txid || '').slice(0, 16) + '…' : '';
  const barShort = barTx ? (barTx.txid || '').slice(0, 16) + '…' : '';
  check('warnings sweep: the label-less card title is its short txid',
    !!plainShort && !!cardByTitle(plainShort), plainShort || 'no txid');
  check('warnings sweep: the label-less tx keeps its own readiness row under its short txid',
    !!plainShort && !!readinessBlock(plainShort) && readinessBlock(plainShort).status === 'armed',
    plainShort ? JSON.stringify(readinessBlock(plainShort)) : 'no txid');
  check('warnings sweep: the label-less check-in tx gets a bar under its short txid',
    !!barShort && (checkinBars() || []).some((b) => b.label === barShort),
    JSON.stringify(checkinBars()));
  check('warnings sweep: no card title or bar reads "Untitled transaction"',
    !txCards().some((c) => cardTitle(c) === 'Untitled transaction')
    && !(checkinBars() || []).some((b) => b.label === 'Untitled transaction'),
    txCards().map((c) => cardTitle(c)).join(', '));
  if (warnSetId) {
    const delWarnSet = await fetch('/api/bitcoin/sets/' + warnSetId, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    check('warnings name members: the set deletes', delWarnSet.status === 200, 'status=' + delWarnSet.status);
  }
  for (const id of [warnSoloId, warnPlainId, warnBarId]) {
    if (!id) continue;
    const delWarn = await deleteSet(await setOf(id));
    check('warnings name members: fixture tx removed', delWarn.status === 200, 'status=' + delWarn.status);
  }
  await rerender();
  check('warnings name members: the set card is gone after the delete', !cardByTitle('Dom Warn Set'), '');

  // --- 28h. the broadcast line follows the verdict ---
  // Four txs seeded broadcast: stale, dropped, unconfirmed, confirmed (3).
  // Green only for confirmed, amber for unconfirmed, red otherwise; the
  // stale line names the spender.
  function sentLineOf28h(card) {
    if (!card) return null;
    const stack = [card];
    while (stack.length) {
      const el = stack.pop();
      const cls = (el.className || '').split(' ');
      if ((cls.includes('tx-sent') || cls.includes('tx-warn') || cls.includes('tx-bad'))
        && (el.textContent || '').indexOf('Broadcast ') === 0) {
        return { el, cls: el.className, text: el.textContent || '' };
      }
      for (const c of (el.kids || [])) stack.push(c);
    }
    return null;
  }
  const line28h = {};
  for (const [vout, value, label] of [[20, 113000, 'Dom Line Stale'], [21, 113001, 'Dom Line Dropped'],
      [22, 113002, 'Dom Line Unconf'], [23, 113003, 'Dom Line Conf']]) {
    const addL = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txHex: craftHex(vout, value), label, trigger: { type: 'manual', params: {} } }) });
    check('broadcast line: ' + label + ' adds', addL.status === 201, 'status=' + addL.status);
    if (addL.status === 201) line28h[label] = (await addL.json()).tx.id;
  }
  const lineNow28h = new Date().toISOString();
  const lineSt28h = await (await fetch('/api/state')).json();
  const lineTxid28h = {};
  for (const t of (lineSt28h.bitcoin.txs || [])) lineTxid28h[t.label] = t.txid || '';
  await setDomTxFate('Dom Line Stale',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Stale'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Stale'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: false, checkedAt: lineNow28h,
      staleInput: { spentBy: 'aabbccdd', blockHeight: 899990 } });
  await setDomTxFate('Dom Line Dropped',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Dropped'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Dropped'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: false, checkedAt: lineNow28h });
  await setDomTxFate('Dom Line Unconf',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Unconf'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Unconf'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 0, blockHeight: null, found: true, checkedAt: lineNow28h });
  await setDomTxFate('Dom Line Conf',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: lineTxid28h['Dom Line Conf'], method: 'mempool.space', broadcastedAt: lineNow28h },
    { txid: lineTxid28h['Dom Line Conf'], broadcastedAt: lineNow28h, method: 'mempool.space', confirmations: 3, blockHeight: 899997, found: true, checkedAt: lineNow28h });
  await rerender();
  const staleLine28h = sentLineOf28h(cardByTitle('Dom Line Stale'));
  check('broadcast line: the stale tx renders a sent line', !!staleLine28h, staleLine28h ? staleLine28h.text : 'no line');
  check('broadcast line: the stale line is red (tx-bad), not green',
    !!staleLine28h && staleLine28h.cls.split(' ').includes('tx-bad'), staleLine28h ? staleLine28h.cls : 'no line');
  check('broadcast line: the stale line names the spending transaction and its block, never "dropped"',
    !!staleLine28h && staleLine28h.text.indexOf('stale — input spent by aabbccdd (block 899,990)') !== -1
    && staleLine28h.text.indexOf('may have been dropped') === -1, staleLine28h ? staleLine28h.text : 'no line');
  check('broadcast line: the stale card pill still reads Failed (pill logic untouched)',
    !!cardByTitle('Dom Line Stale') && cardFaceText(cardByTitle('Dom Line Stale')).indexOf('Failed') !== -1,
    cardByTitle('Dom Line Stale') ? cardFaceText(cardByTitle('Dom Line Stale')) : 'no card');
  const droppedLine28h = sentLineOf28h(cardByTitle('Dom Line Dropped'));
  check('broadcast line: the plain not-found tx renders a sent line', !!droppedLine28h, droppedLine28h ? droppedLine28h.text : 'no line');
  check('broadcast line: the not-found line is red (tx-bad) and keeps the "dropped" wording',
    !!droppedLine28h && droppedLine28h.cls.split(' ').includes('tx-bad')
    && droppedLine28h.text.indexOf('may have been dropped from the mempool or replaced') !== -1,
    droppedLine28h ? droppedLine28h.cls + ' | ' + droppedLine28h.text : 'no line');
  const unconfLine28h = sentLineOf28h(cardByTitle('Dom Line Unconf'));
  check('broadcast line: the unconfirmed tx renders a sent line', !!unconfLine28h, unconfLine28h ? unconfLine28h.text : 'no line');
  check('broadcast line: the unconfirmed line is amber (tx-warn) with 0 confirmations',
    !!unconfLine28h && unconfLine28h.cls.split(' ').includes('tx-warn')
    && unconfLine28h.text.indexOf('0 confirmations — in the mempool, unconfirmed') !== -1,
    unconfLine28h ? unconfLine28h.cls + ' | ' + unconfLine28h.text : 'no line');
  const confLine28h = sentLineOf28h(cardByTitle('Dom Line Conf'));
  check('broadcast line: the confirmed tx renders a sent line', !!confLine28h, confLine28h ? confLine28h.text : 'no line');
  check('broadcast line: the confirmed line is green (tx-sent) with 3 confirmations',
    !!confLine28h && confLine28h.cls.split(' ').includes('tx-sent')
    && confLine28h.text.indexOf('3 confirmations') !== -1,
    confLine28h ? confLine28h.cls + ' | ' + confLine28h.text : 'no line');
  for (const label of ['Dom Line Stale', 'Dom Line Dropped', 'Dom Line Unconf', 'Dom Line Conf']) {
    if (!line28h[label]) continue;
    const delL = await deleteSet(await setOf(line28h[label]));
    check('broadcast line: ' + label + ' removed', delL.status === 200, 'status=' + delL.status);
  }
  await rerender();

  // --- 28h2. a Slipstream submission: MARA's queue position on its line ---
  // Before MARA is first asked the line says it is waiting; once asked,
  // the position and how long ago (checked hourly).
  const addM28 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(25, 113005), label: 'Dom Line MARA', broadcastVia: 'slipstream', trigger: { type: 'manual', params: {} } }) });
  check('mara line: Dom Line MARA adds', addM28.status === 201, 'status=' + addM28.status);
  const addM28Json = addM28.status === 201 ? await addM28.json() : {};
  const m28 = addM28Json.tx || {};
  const sub28 = new Date(Date.now() - 2 * 3600000).toISOString();
  await setDomTxFate('Dom Line MARA', { status: 'submitted-slipstream', kind: 'release', trigger: 'manual', txid: m28.txid, method: 'slipstream', submittedAt: sub28 }, null);
  await rerender();
  const maraLine0 = statusLineOf(cardByTitle('Dom Line MARA'));
  check('mara line: before MARA is asked, the line says it is waiting',
    /^Submitted to Slipstream \(MARA\) .+ — waiting for MARA to mine it\.$/.test(maraLine0), maraLine0 || 'no line');
  await setDomTxFate('Dom Line MARA', { status: 'submitted-slipstream', kind: 'release', trigger: 'manual', txid: m28.txid, method: 'slipstream', submittedAt: sub28,
    mara: { position: 4, isNextBlock: false, last24hOdds: 0.3, last7dOdds: 0.9, checkedAt: new Date(Date.now() - 40 * 60000).toISOString() } }, null);
  await rerender();
  const maraLine1 = statusLineOf(cardByTitle('Dom Line MARA'));
  check('mara line: once asked, the line gives the queue position and when it was checked',
    /— #4 in MARA\u2019s queue, checked 40 min ago\.$/.test(maraLine1), maraLine1 || 'no line');
  check('mara line: no mined-odds percentage on the line', maraLine1.indexOf('%') === -1, maraLine1);
  if (m28.id) {
    const delM28 = await deleteSet(await setOf(m28.id));
    check('mara line: Dom Line MARA removed', delM28.status === 200, 'status=' + delM28.status);
  }
  await rerender();

  // --- 28i. archived line shows the derived count ---
  // Past 6 confirmations the count is derived (900,000 - 899,993 + 1 = 8)
  // while the stored snapshot stays 7; wait for the poll to correct it.
  const addD28i = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(24, 113004), label: 'Dom Line Derived', trigger: { type: 'manual', params: {} } }) });
  check('broadcast line: Dom Line Derived adds', addD28i.status === 201, 'status=' + addD28i.status);
  const derivedId28i = addD28i.status === 201 ? (await addD28i.json()).tx.id : null;
  const derivedNow28i = new Date().toISOString();
  const derivedSt28i = await (await fetch('/api/state')).json();
  const derivedTxid28i = (derivedSt28i.bitcoin.txs || []).find((t) => t.label === 'Dom Line Derived');
  await setDomTxFate('Dom Line Derived',
    { status: 'broadcast', kind: 'release', trigger: 'manual', txid: derivedTxid28i ? derivedTxid28i.txid : '', method: 'mempool.space', broadcastedAt: derivedNow28i },
    { txid: derivedTxid28i ? derivedTxid28i.txid : '', broadcastedAt: derivedNow28i, method: 'mempool.space', confirmations: 7, blockHeight: 899993, found: true, checkedAt: derivedNow28i });
  await rerender();
  let derivedLine28i = null;
  for (let i = 0; i < 20; i++) {
    derivedLine28i = sentLineOf28h(cardByTitle('Dom Line Derived'));
    if (derivedLine28i && derivedLine28i.text.indexOf('8 confirmations') !== -1) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  check('broadcast line: the archived tx renders a sent line', !!derivedLine28i, derivedLine28i ? derivedLine28i.text : 'no line');
  check('broadcast line: the archived line shows the derived count (8), not the stored 7',
    !!derivedLine28i && derivedLine28i.text.indexOf('8 confirmations') !== -1
    && derivedLine28i.text.indexOf('7 confirmations') === -1,
    derivedLine28i ? derivedLine28i.text : 'no line');
  check('broadcast line: the derived line is still green (tx-sent)',
    !!derivedLine28i && derivedLine28i.cls.split(' ').includes('tx-sent'), derivedLine28i ? derivedLine28i.cls : 'no line');
  const derivedStored28i = (await readState()).bitcoin.txs.find((t) => t.label === 'Dom Line Derived');
  check('broadcast line: the stored snapshot is untouched (still 7, checkedAt still the seeded value)',
    !!derivedStored28i && (derivedStored28i.broadcasted || {}).confirmations === 7
    && (derivedStored28i.broadcasted || {}).checkedAt === derivedNow28i,
    derivedStored28i ? JSON.stringify(derivedStored28i.broadcasted) : 'no tx');
  if (derivedId28i) {
    const delD = await deleteSet(await setOf(derivedId28i));
    check('broadcast line: Dom Line Derived removed', delD.status === 200, 'status=' + delD.status);
  }
  await rerender();
});
