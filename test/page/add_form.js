'use strict';
section('add form', async () => {
  // --- 5. the Add form rule list (0.8.2) ---
  const addPanel0 = rulePanels('set')[0];
  check('add rule list 0.8.2: the Add form boots with one rule panel (check-in, 35 days)',
    rulePanels('set').length === 1 && !!addPanel0 && panelTypeSelect(addPanel0).value === 'checkin'
    && findById(addPanel0, 'set-rule-0-threshold').value === '35',
    'panels=' + rulePanels('set').length);
  check('add rule list 0.8.2: the panel type select has the seven options (checkin/price/utxo/blockheight/setdate/feemarket/manual)',
    JSON.stringify(panelSelectValues(addPanel0, 'set-rule-0-trigger')) === JSON.stringify(['checkin', 'price', 'utxo', 'blockheight', 'setdate', 'feemarket', 'manual']),
    JSON.stringify(panelSelectValues(addPanel0, 'set-rule-0-trigger')));
  check('add rule list 0.8.2 v2: the static HTML has the combine section (both op cards, the one-rule note), the rules list, the Add-rule button and the cap note',
    idx.indexOf('id="set-op-section"') !== -1 && idx.indexOf('id="set-op-any"') !== -1 && idx.indexOf('id="set-op-all"') !== -1
    && idx.indexOf('id="set-op-note"') !== -1 && idx.indexOf('id="set-rules-list"') !== -1
    && idx.indexOf('id="set-add-rule"') !== -1 && idx.indexOf('id="set-rules-cap-note"') !== -1, '');
  check('add rule list 0.8.2 v2: the combine cards carry the owner\'s exact descriptions',
    idx.indexOf('Broadcasts when any one rule is met') !== -1 && idx.indexOf('Broadcasts when all rules are simultaneously met') !== -1, '');
  check('add rule list 0.8.2 v2: the static HTML has no once-per-type note (the disabled option says it)',
    idx.indexOf('only once per transaction') === -1, '');
  check('add rule list 0.8.2 v2: with one panel the OR card is selected and the one-rule note shows',
    els['set-op-any'] && els['set-op-any'].className === 'op-card selected'
    && els['set-op-all'] && els['set-op-all'].className === 'op-card'
    && els['set-op-note'] && els['set-op-note'].style.display !== 'none',
    'any=' + (els['set-op-any'] && els['set-op-any'].className) + ' all=' + (els['set-op-all'] && els['set-op-all'].className)
    + ' note=' + (els['set-op-note'] && els['set-op-note'].style.display));
  check('add rule list 0.8.2: one panel hides its Remove button (a tx always has a rule)',
    !!panelRemoveBtn(addPanel0) && panelRemoveBtn(addPanel0).style.display === 'none',
    panelRemoveBtn(addPanel0) ? panelRemoveBtn(addPanel0).style.display : 'no button');
  check('add rule list 0.8.2: the checkin threshold input is a number input with bounds 1-3650, default 35',
    !!findById(addPanel0, 'set-rule-0-threshold') && findById(addPanel0, 'set-rule-0-threshold').type === 'number'
    && findById(addPanel0, 'set-rule-0-threshold').min === '1' && findById(addPanel0, 'set-rule-0-threshold').max === '3650'
    && findById(addPanel0, 'set-rule-0-threshold').value === '35',
    findById(addPanel0, 'set-rule-0-threshold') ? JSON.stringify({ type: findById(addPanel0, 'set-rule-0-threshold').type, min: findById(addPanel0, 'set-rule-0-threshold').min, max: findById(addPanel0, 'set-rule-0-threshold').max, value: findById(addPanel0, 'set-rule-0-threshold').value }) : 'no field');
  selectAddTrigger('price');
  check('add picker 0.8.2: price shows only the price row (checkin + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  check('add picker 0.8.2: the price guard note names the primary-decides rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent.indexOf('the primary price source decides') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-price-note').textContent);
  selectAddTrigger('utxo');
  check('add picker 0.8.2: utxo shows only the utxo row (checkin + price hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row'),
    'utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row'));
  check('add picker 0.8.2: the utxo guard note names the confirmed-only rule',
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent.indexOf('only a confirmed spend fires') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note') && findById(rulePanels('set')[0], 'set-rule-0-trigger-utxo-note').textContent);
  selectAddTrigger('manual');
  check('add picker 0.8.2: manual shows only the manual row ("Never fires — manual only")',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-manual-row')
    && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row')
    && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')
    && findById(rulePanels('set')[0], 'set-rule-0-trigger-manual-note').textContent === 'Never fires \u2014 manual only',
    'manual=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-manual-row'));
  selectAddTrigger('checkin');
  check('add picker 0.8.2: checkin shows only the checkin row (price + utxo hidden)',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'),
    'checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') + ' price=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') + ' utxo=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row'));
  // --- 5b. the Add form rule panel: the three new rows (0.8.1) ---
  selectAddTrigger('blockheight');
  check('add picker 0.8.2: blockheight shows only the blockheight row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row'),
    'blockheight=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the blockheight row has a number input (placeholder 1000000)',
    !!findById(rulePanels('set')[0], 'set-rule-0-blockheight') && findById(rulePanels('set')[0], 'set-rule-0-blockheight').type === 'number'
    && findById(rulePanels('set')[0], 'set-rule-0-blockheight').placeholder === '1000000',
    findById(rulePanels('set')[0], 'set-rule-0-blockheight') ? JSON.stringify({ type: findById(rulePanels('set')[0], 'set-rule-0-blockheight').type, placeholder: findById(rulePanels('set')[0], 'set-rule-0-blockheight').placeholder }) : 'no field');
  selectAddTrigger('setdate');
  check('add picker 0.8.2: setdate shows only the setdate row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row'),
    'setdate=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the setdate row is a datetime-local input',
    !!findById(rulePanels('set')[0], 'set-rule-0-setdate') && findById(rulePanels('set')[0], 'set-rule-0-setdate').type === 'datetime-local',
    findById(rulePanels('set')[0], 'set-rule-0-setdate') ? findById(rulePanels('set')[0], 'set-rule-0-setdate').type : 'no field');
  selectAddTrigger('feemarket');
  check('add picker 0.8.2: feemarket shows only the feemarket row',
    panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-price-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-utxo-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-blockheight-row') && !panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-setdate-row'),
    'feemarket=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') + ' checkin=' + panelRowVisible(rulePanels('set')[0], 'set-rule-0-trigger-checkin-row'));
  check('add picker 0.8.2: the feemarket row has a sat/vB unit',
    !!findById(rulePanels('set')[0], 'set-rule-0-feemarket') && elText(findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')).indexOf('sat/vB') !== -1,
    findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row') ? elText(findById(rulePanels('set')[0], 'set-rule-0-trigger-feemarket-row')) : 'no row');
  // --- 5c. fee-market direction ---
  // A Direction select in Add and Edit, 'below' by default; 'above'
  // renders "tx fees are >=".
  check('add picker 0.8.2: the feemarket row has a Direction select with below/above ("Fee falls to or below" / "Fee rises to or above"), below by default',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')) === JSON.stringify(['below', 'above'])
    && findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').value === 'below'
    && JSON.stringify((findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').kids || []).map((o) => o.textContent)) === JSON.stringify(['Fee falls to or below', 'Fee rises to or above']),
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')));
  check('add picker 0.8.2: the Edit feemarket row has the same Direction select, below by default',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')) === JSON.stringify(['below', 'above'])
    && findById(rulePanels('set')[0], 'set-rule-0-feemarket-dir').value === 'below',
    JSON.stringify(panelSelectValues(rulePanels('set')[0], 'set-rule-0-feemarket-dir')));
  const fmId = ((st0.bitcoin.txs || []).find((t) => t.label === 'Dom Feemarket') || {}).id;
  check('feemarket direction: the seeded feemarket tx id is known', !!fmId, 'id=' + fmId);
  const fmFlip = fmId ? await putSet(await setOf(fmId), { trigger: { type: 'feemarket', params: { maxFeeRate: 2, direction: 'above' } }, triggerConfirmed: true }) : null;
  check('feemarket direction: flipping the rule to above via the API succeeds', !!fmFlip && fmFlip.status === 200, fmFlip ? 'status=' + fmFlip.status : 'no id');
  await rerender();
  const fmCard = cardByTitle('Dom Feemarket');
  const fmParts = fmCard && triggerParts(fmCard);
  check('feemarket direction: the subcard condition now reads "tx fees are >= 2 sat/vB"',
    !!fmParts && fmParts.cond === 'Fires when tx fees are >= 2 sat/vB', fmParts ? fmParts.cond : 'no subcard');
  // Flip it back so later sections see the default 'below' rule.
  const fmBack = fmId ? await putSet(await setOf(fmId), { trigger: { type: 'feemarket', params: { maxFeeRate: 0.5, direction: 'below' } }, triggerConfirmed: true }) : null;
  check('feemarket direction: flipping the rule back to below via the API succeeds', !!fmBack && fmBack.status === 200, fmBack ? 'status=' + fmBack.status : 'no id');
  await rerender();
  selectAddTrigger('checkin');
});
