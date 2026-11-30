'use strict';
section('edit form', async () => {
  // --- 7. the Edit popup's trigger picker populates from the tx ---
  const priceCard = cardByTitle('Dom Price');
  const priceEdit = priceCard && cardButton(priceCard, 'Edit');
  check('edit picker 0.8.0: the price card has an Edit button', !!priceEdit, '');
  if (priceEdit) priceEdit.click();
  check('edit picker 0.8.0: opening Edit on the price tx opens the modal',
    els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  // The confirm modal stacks above the Edit modal (higher z-index), so a
  // warning while editing is visible.
  const cssText = await fetch('/style.css').then((r) => r.text());
  const overlayZ = parseInt((cssText.match(/\.modal-overlay\s*\{[^}]*z-index:\s*(\d+)/) || [])[1] || '0', 10);
  const confirmZ = parseInt((cssText.match(/#confirm-modal\s*\{[^}]*z-index:\s*(\d+)/) || [])[1] || '0', 10);
  check('modal stacking: #confirm-modal z-index beats .modal-overlay so a confirm opened while editing is visible',
    confirmZ > overlayZ && overlayZ > 0, 'overlay=' + overlayZ + ' confirm=' + confirmZ);
  // Both can be open at once, the confirm on top.
  els['help-vacation'].click();
  check('modal stacking: opening the confirm while the edit modal is open leaves both open',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open')
    && els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  els['confirm-cancel'].click();
  check('modal stacking: closing the confirm leaves the edit modal open',
    !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open'))
    && els['set-modal'] && els['set-modal'].classList.contains('open'), '');
  check('edit picker 0.8.2: the price tx populates the first rule panel as price with value 150000',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'price' && !!findById(rulePanels('set')[0], 'set-rule-0-value') && findById(rulePanels('set')[0], 'set-rule-0-value').value === '150000',
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' value=' + (findById(rulePanels('set')[0], 'set-rule-0-value') && findById(rulePanels('set')[0], 'set-rule-0-value').value));
  check('edit picker 0.8.2: the price tx shows only the price row (checkin + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  check('edit picker 0.8.2: the edit price guard note names the primary-decides rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent.indexOf('the primary price source decides') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent);
  const checkinCard = cardByTitle('Dom Check-in');
  const checkinEdit = checkinCard && cardButton(checkinCard, 'Edit');
  check('edit picker 0.8.0: the check-in card has an Edit button', !!checkinEdit, '');
  if (checkinEdit) checkinEdit.click();
  check('edit picker 0.8.2: the check-in tx populates the first rule panel as checkin with threshold 35',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'checkin' && !!findById(rulePanels('set')[0], 'set-rule-0-threshold') && (findById(rulePanels('set')[0], 'set-rule-0-threshold').value === '35' || findById(rulePanels('set')[0], 'set-rule-0-threshold').value === 35),
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' threshold=' + (findById(rulePanels('set')[0], 'set-rule-0-threshold') && findById(rulePanels('set')[0], 'set-rule-0-threshold').value));
  check('edit picker 0.8.2: the check-in tx shows only the checkin row (price + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));

  // --- 8. the UTXO confirmation modes (picker + subcard) ---
  // Add form: the Fire-on select, the confirmations row, the guard note.
  selectAddTrigger('utxo');
  check('utxo modes: the Add UTXO row has a Fire-on select with confirmed/unconfirmed',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-utxo-mode')) === JSON.stringify(['confirmed', 'unconfirmed']),
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-utxo-mode')));
  check('utxo modes: the Add mode defaults to confirmed',
    findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'confirmed', '');
  check('utxo modes: the Add confirmations input defaults to 1',
    findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === '1', '');
  check('utxo modes: confirmed shows the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display !== 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the Add guard note names the confirmed-only rule at N=1',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('only a confirmed spend fires') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value = 'unconfirmed';
  fireChange(findById(rulePanels('set')[0], 'set-rule-0-utxo-mode'));
  check('utxo modes: unconfirmed hides the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display === 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the unconfirmed guard note warns the spend can be evicted',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('evicted') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value = 'confirmed';
  fireChange(findById(rulePanels('set')[0], 'set-rule-0-utxo-mode'));
  findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value = '6';
  fireInput(findById(rulePanels('set')[0], 'set-rule-0-utxo-confs'));
  check('utxo modes: confirmed with N=6 shows the confirmations row',
    !!findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display !== 'none',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display);
  check('utxo modes: the N=6 guard note names 6 confirmations',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('6 confirmations') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  // Add one unconfirmed-mode and one 6-confirmation tx (both already
  // spent) and read their subcards.
  const CONFLICT = 'cc'.repeat(32);
  const FINNEY = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';
  const addU = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200001), label: 'Dom UTXO unconfirmed', trigger: { type: 'utxo', params: { outpoint: CONFLICT + ':0', confirmations: 0 } }, triggerConfirmed: true }) });
  check('utxo modes: the unconfirmed-mode tx adds via the API', addU.status === 201, 'status=' + addU.status);
  // The override goes in before the 6-confirmation add: the outspend cache
  // would otherwise serve the stub's default FINNEY:0 answer to the next
  // add's gate too.
  const ovr = await realFetch('http://127.0.0.1:18275/__test__/outspend', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txid: FINNEY, vout: 0, blockHeight: 899999 }) });
  check('utxo modes: the outspend override sets FINNEY:0 to 2 confirmations', ovr.status === 200, 'status=' + ovr.status);
  const add6 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200003), label: 'Dom UTXO 6 conf', trigger: { type: 'utxo', params: { outpoint: FINNEY + ':0', confirmations: 6 } }, triggerConfirmed: true }) });
  check('utxo modes: the 6-confirmation tx adds via the API', add6.status === 201, 'status=' + add6.status);
  await rerender();
  const cardU = cardByTitle('Dom UTXO unconfirmed');
  const partsU = cardU && triggerParts(cardU);
  check('utxo modes: the unconfirmed tx subcard reads "(unconfirmed)"',
    !!partsU && partsU.cond === 'Fires when UTXO cccccc\u2026:0 is spent (unconfirmed)', partsU ? partsU.cond : 'no subcard');
  const card6 = cardByTitle('Dom UTXO 6 conf');
  const parts6 = card6 && triggerParts(card6);
  check('utxo modes: the 6-confirmation tx subcard reads "(6 confirmations)"',
    !!parts6 && parts6.cond === 'Fires when UTXO f4184f\u2026:0 is spent (6 confirmations)', parts6 ? parts6.cond : 'no subcard');
  // Edit popup: the mode and N populate from the rule being edited.
  const edit6 = card6 && cardButton(card6, 'Edit');
  check('utxo modes: the 6-confirmation card has an Edit button', !!edit6, '');
  if (edit6) edit6.click();
  check('utxo modes: Edit on the 6-confirmation tx populates mode confirmed and N 6',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'utxo'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'confirmed'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-confs') && (findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === '6' || findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value === 6),
    'trigger=' + (panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value) + ' mode=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value) + ' confs=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-confs') && findById(rulePanels('set')[0], 'set-rule-0-utxo-confs').value));
  const editU = cardU && cardButton(cardU, 'Edit');
  check('utxo modes: the unconfirmed card has an Edit button', !!editU, '');
  if (editU) editU.click();
  check('utxo modes: Edit on the unconfirmed tx populates mode unconfirmed and hides the confirmations row',
    !!panelTypeSelect(rulePanels('set')[0]) && panelTypeSelect(rulePanels('set')[0]).value === 'utxo'
    && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value === 'unconfirmed'
    && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display === 'none',
    'mode=' + (findById(rulePanels('set')[0], 'set-rule-0-utxo-mode') && findById(rulePanels('set')[0], 'set-rule-0-utxo-mode').value) + ' confsRow=' + (findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-confs-row').style.display));

  // Catch-up waiting state: FINNEY:0 sits at 2 confirmations, so an N=3
  // rule shows "2 of 3" after a release check.
  const add3 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 200005), label: 'Dom UTXO 2 of 3', trigger: { type: 'utxo', params: { outpoint: FINNEY + ':0', confirmations: 3 } } }) });
  check('utxo modes: the 3-confirmation tx adds via the API (below threshold, no confirm needed)', add3.status === 201, 'status=' + add3.status);
  const rel3 = await fetch('/api/release/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  check('utxo modes: a release check runs so the waiting state is recorded', rel3.status === 200, 'status=' + rel3.status);
  await rerender();
  const card3 = cardByTitle('Dom UTXO 2 of 3');
  const parts3 = card3 && triggerParts(card3);
  check('utxo modes: the waiting tx subcard state line reads "2 of 3 confirmations"',
    !!parts3 && parts3.now.indexOf('2 of 3 confirmations') !== -1, parts3 ? parts3.now : 'no subcard');
  check('utxo modes: the waiting tx subcard condition reads "(3 confirmations)"',
    !!parts3 && parts3.cond === 'Fires when UTXO f4184f\u2026:0 is spent (3 confirmations)', parts3 ? parts3.cond : 'no subcard');
  const rb3 = readinessBlock('Dom UTXO 2 of 3');
  check('utxo modes: the readiness block for the waiting tx reads its condition ("Fires when UTXO f4184f…:0 is spent (3 confirmations)")',
    !!rb3 && rb3.state === 'Fires when UTXO f4184f\u2026:0 is spent (3 confirmations)', rb3 ? rb3.state : 'no block');
  // Clear the override so the suite ends clean.
  const ovrClear = await realFetch('http://127.0.0.1:18275/__test__/outspend', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txid: FINNEY, vout: 0, clear: true }) });
  check('utxo modes: the outspend override is cleared', ovrClear.status === 200, 'status=' + ovrClear.status);
});
