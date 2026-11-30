'use strict';
section('settings', async () => {
  // --- 20. user controls ---
  // Price agreement, check cadence and fee verdict cards: bounded inputs
  // with units and Save. The agreement span tracks the saved setting; the
  // readiness fee pill flips with the multipliers (4.0 sat/vB over a 2.0
  // peak: Low at 2x/1x, Med at 3x/1.5x).
  check('user controls static: the Price agreement card exists (title, input, unit, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Price agreement</h2>') !== -1 && idx.indexOf('id="set-price-agreement"') !== -1
    && idx.indexOf('id="btn-save-price-agreement"') !== -1 && idx.indexOf('id="price-agreement-msg"') !== -1
    && appJs.indexOf('How closely the two price sources must agree') !== -1, '');
  check('user controls static: the Price agreement input is a number input with bounds 1-20 and a % unit',
    idx.indexOf('id="set-price-agreement" type="number" min="1" max="20"') !== -1
    && idx.indexOf('<span>%</span>') !== -1, '');
  check('user controls static: the Check cadence card exists (title, input, unit, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Check cadence</h2>') !== -1 && idx.indexOf('id="set-check-cadence"') !== -1
    && idx.indexOf('id="btn-save-check-cadence"') !== -1 && idx.indexOf('id="check-cadence-msg"') !== -1
    && appJs.indexOf('How often every trigger is checked') !== -1, '');
  // The cadence card says it applies to every trigger, including check-in.
  check('user controls static: the Check cadence card says on the card that it applies to every trigger, including check-in',
    idx.indexOf('Applies to every trigger, including check-in.') > idx.indexOf('<h2>Check cadence</h2>')
    && idx.indexOf('Applies to every trigger, including check-in.') < idx.indexOf('id="btn-save-check-cadence"'), '');
  check('user controls static: the Check cadence input is a number input with bounds 10-3600 and a seconds unit',
    idx.indexOf('id="set-check-cadence" type="number" min="10" max="3600"') !== -1
    && idx.indexOf('<span>seconds</span>') !== -1, '');
  check('user controls static: the Broadcast Fee Risk card exists (title, two inputs, units, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('<h2>Broadcast Fee Risk</h2>') !== -1 && idx.indexOf('id="set-fee-low"') !== -1
    && idx.indexOf('id="set-fee-medium"') !== -1 && idx.indexOf('id="btn-save-fee-verdict"') !== -1
    && idx.indexOf('id="fee-verdict-msg"') !== -1
    && appJs.indexOf('Where the Low / Medium / High fee pill flips') !== -1, '');
  check('user controls static: the Broadcast Fee Risk inputs are number inputs with bounds 1-10 and 0.5-5 and a x peak tx fee unit',
    idx.indexOf('id="set-fee-low" type="number" min="1" max="10"') !== -1
    && idx.indexOf('id="set-fee-medium" type="number" min="0.5" max="5"') !== -1
    && idx.indexOf('<span>× peak tx fee</span>') !== -1, '');
  check('user controls static: the three cards sit after the Grace period card, in order (agreement, cadence, fee)',
    idx.indexOf('id="btn-save-grace"') !== -1 && idx.indexOf('id="btn-save-price-agreement"') !== -1
    && idx.indexOf('id="btn-save-check-cadence"') !== -1 && idx.indexOf('id="btn-save-fee-verdict"') !== -1
    && idx.indexOf('id="btn-save-grace"') < idx.indexOf('id="btn-save-price-agreement"')
    && idx.indexOf('id="btn-save-price-agreement"') < idx.indexOf('id="btn-save-check-cadence"')
    && idx.indexOf('id="btn-save-check-cadence"') < idx.indexOf('id="btn-save-fee-verdict"'), '');
  check('user controls static: each Save button is orange (primary)',
    idx.indexOf('id="btn-save-price-agreement" class="primary"') !== -1
    && idx.indexOf('id="btn-save-check-cadence" class="primary"') !== -1
    && idx.indexOf('id="btn-save-fee-verdict" class="primary"') !== -1, '');
  // Inputs show the saved values (5, 60, 2 / 1); the note shows 5%.
  check('user controls: the inputs reflect the saved defaults on load (5 / 60 / 2 / 1)',
    els['set-price-agreement'] && els['set-price-agreement'].value === '5'
    && els['set-check-cadence'] && els['set-check-cadence'].value === '60'
    && els['set-fee-low'] && els['set-fee-low'].value === '2'
    && els['set-fee-medium'] && els['set-fee-medium'].value === '1',
    'agreement=' + (els['set-price-agreement'] && els['set-price-agreement'].value)
    + ' cadence=' + (els['set-check-cadence'] && els['set-check-cadence'].value)
    + ' low=' + (els['set-fee-low'] && els['set-fee-low'].value)
    + ' medium=' + (els['set-fee-medium'] && els['set-fee-medium'].value));
  check('user controls: the price-sources note shows the agreement as 5% by default',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '5%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent);
  // Fee zone bar: always shown, moves as you type.
  check('fee zone bar static: the second input reads "High Risk at or below" and both units read "× peak tx fee"',
    idx.indexOf('<label for="set-fee-medium">High Risk at or below</label>') !== -1
    && idx.indexOf('<span>× peak tx fee</span>') !== -1, '');
  check('fee zone bar static: the zone bar exists with three segments and their ranges',
    idx.indexOf('id="zone-bar"') !== -1 && idx.indexOf('id="seg-high"') !== -1
    && idx.indexOf('id="seg-med"') !== -1 && idx.indexOf('id="seg-low"') !== -1
    && idx.indexOf('id="range-high"') !== -1 && idx.indexOf('id="range-med"') !== -1
    && idx.indexOf('id="range-low"') !== -1
    && idx.indexOf('>High Risk<') !== -1 && idx.indexOf('>Medium Risk<') !== -1
    && idx.indexOf('>Low Risk<') !== -1, '');
  check('fee zone bar static: the served CSS styles the zone bar and its three segments',
    (await fetch('/style.css').then((r) => r.text())).indexOf('.zone-bar .seg-high') !== -1, '');
  check('fee zone bar static: the bar is always visible (no open class and no hidden-by-default rule in the CSS)',
    (await fetch('/style.css').then((r) => r.text())).indexOf('.zone-bar.open') === -1, '');
  // The ranges are populated on load, with no focus needed — the
  // bar is visible by default and reflects the saved values.
  check('fee zone bar: the ranges read 1× and below / 1× – 2× / 2× and up at the defaults',
    els['range-high'] && els['range-high'].textContent === '1× and below'
    && els['range-med'] && els['range-med'].textContent === '1× – 2×'
    && els['range-low'] && els['range-low'].textContent === '2× and up',
    (els['range-high'] && els['range-high'].textContent) + ' / '
    + (els['range-med'] && els['range-med'].textContent) + ' / '
    + (els['range-low'] && els['range-low'].textContent));
  // Typing Low 5 moves the zones live (no focus needed).
  els['set-fee-low'].value = '5';
  els['set-fee-low'].fire('input');
  check('fee zone bar: typing Low 5 moves the ranges live (Medium 1× – 5×, Low 5× and up)',
    els['range-med'] && els['range-med'].textContent === '1× – 5×'
    && els['range-low'] && els['range-low'].textContent === '5× and up',
    (els['range-med'] && els['range-med'].textContent) + ' / '
    + (els['range-low'] && els['range-low'].textContent));
  check('fee zone bar: typing Low 5 widens the Medium segment and narrows High and Low',
    els['seg-high'] && els['seg-med'] && els['seg-low']
    && parseFloat(els['seg-high'].style.flexBasis) < parseFloat(els['seg-med'].style.flexBasis)
    && parseFloat(els['seg-low'].style.flexBasis) < parseFloat(els['seg-med'].style.flexBasis),
    'high=' + (els['seg-high'] && els['seg-high'].style.flexBasis)
    + ' med=' + (els['seg-med'] && els['seg-med'].style.flexBasis)
    + ' low=' + (els['seg-low'] && els['seg-low'].style.flexBasis));
  // Restore the defaults so the fee-pill checks that follow see 2/1.
  els['set-fee-low'].value = '2';
  els['set-fee-medium'].value = '1';
  els['set-fee-low'].fire('input');
  // A 4.0 sat/vB tx (340 sats over 85 bytes) against the launcher's seeded
  // 2.0 peak: Low at the defaults.
  const feeTx = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txHex: craftHex(1, 149660), label: 'Dom Fee 4', trigger: { type: 'manual', params: {} } }) });
  check('user controls fee pill: adding the 4.0 sat/vB tx (201)', feeTx.status === 201, 'status=' + feeTx.status);
  const stFee = await (await fetch('/api/state')).json();
  const feeTxState = (stFee.bitcoin.txs || []).find((t) => t.label === 'Dom Fee 4') || {};
  check('user controls fee pill: the tx fee rate is 4.0 sat/vB (peak 2.0)',
    feeTxState.feeRateSatVb === 4 && stFee.bitcoin.feePeak === 2,
    'feeRate=' + feeTxState.feeRateSatVb + ' peak=' + stFee.bitcoin.feePeak);
  await rerender();
  check('user controls fee pill: at the defaults (Low 2 / Medium 1) the readiness fee pill reads Low Fee Risk',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Low Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // Save 3 / 1.5 from the UI: persists, confirms, and the pill flips to
  // Medium.
  els['set-fee-low'].value = '3';
  els['set-fee-medium'].value = '1.5';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  const stFeeSaved = await (await fetch('/api/state')).json();
  check('user controls fee save: saving Low 3 / Medium 1.5 from the UI persists in /api/state',
    stFeeSaved.settings && stFeeSaved.settings.feeLowMultiplier === 3 && stFeeSaved.settings.feeMediumMultiplier === 1.5,
    JSON.stringify(stFeeSaved.settings && { low: stFeeSaved.settings.feeLowMultiplier, med: stFeeSaved.settings.feeMediumMultiplier }));
  check('user controls fee save: the msg line confirms the save',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent === 'Broadcast fee risk saved.',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent);
  await rerender();
  check('user controls fee pill: at Low 3 / Medium 1.5 the same 4.0 sat/vB fee reads Med Fee Risk',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Med Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // Restore the fee defaults from the UI: the pill flips back.
  els['set-fee-low'].value = '2';
  els['set-fee-medium'].value = '1';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  const stFeeRestored = await (await fetch('/api/state')).json();
  check('user controls fee save: restoring Low 2 / Medium 1 from the UI persists',
    stFeeRestored.settings && stFeeRestored.settings.feeLowMultiplier === 2 && stFeeRestored.settings.feeMediumMultiplier === 1,
    JSON.stringify(stFeeRestored.settings && { low: stFeeRestored.settings.feeLowMultiplier, med: stFeeRestored.settings.feeMediumMultiplier }));
  await rerender();
  check('user controls fee pill: back at the defaults the fee pill reads Low Fee Risk again',
    (readinessBlock('Dom Fee 4') || {}).fee === 'Low Fee Risk',
    'fee pill=' + ((readinessBlock('Dom Fee 4') || {}).fee || '(none)'));
  // A fee pair with Low <= Medium is rejected from the UI: the
  // msg line shows the error and the settings do not change.
  els['set-fee-low'].value = '1';
  els['set-fee-medium'].value = '1';
  els['btn-save-fee-verdict'].click();
  await waitForRender();
  check('user controls fee save: Low 1 + Medium 1 shows an error in the msg line',
    els['fee-verdict-msg'] && els['fee-verdict-msg'].style.color === 'rgb(248, 113, 113)'
    && (els['fee-verdict-msg'].textContent || '').indexOf('greater than') !== -1,
    els['fee-verdict-msg'] && els['fee-verdict-msg'].textContent + ' / color=' + els['fee-verdict-msg'].style.color);
  const stFeeBad = await (await fetch('/api/state')).json();
  check('user controls fee save: the rejected save changed nothing (still Low 2 / Medium 1)',
    stFeeBad.settings && stFeeBad.settings.feeLowMultiplier === 2 && stFeeBad.settings.feeMediumMultiplier === 1,
    JSON.stringify(stFeeBad.settings && { low: stFeeBad.settings.feeLowMultiplier, med: stFeeBad.settings.feeMediumMultiplier }));
  // Delete the fee-pill tx so the width check's row count is
  // unaffected (it expects the 8 restored txs).
  const delFee = await deleteSet(await setOf(feeTxState.id));
  check('user controls fee pill: deleting the 4.0 sat/vB tx', delFee.status === 200, 'status=' + delFee.status);
  await rerender();
  // Save the price agreement from the UI: the setting persists,
  // the msg line confirms, and the price-sources note tracks it.
  els['set-price-agreement'].value = '2';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  const stAgree = await (await fetch('/api/state')).json();
  check('user controls agreement save: saving 2% from the UI persists in /api/state',
    stAgree.settings && stAgree.settings.priceAgreementPct === 2,
    JSON.stringify(stAgree.settings && stAgree.settings.priceAgreementPct));
  check('user controls agreement save: the msg line confirms the save',
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent === 'Price agreement saved.',
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent);
  check('user controls agreement save: the price-sources note now shows 2%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '2%',
    els['price-sources-agreement'] && els['price-sources-agreement'].textContent);
  // An out-of-range agreement is rejected from the UI: the msg
  // line shows the error and the setting does not change.
  els['set-price-agreement'].value = '0';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  check('user controls agreement save: 0% shows an error in the msg line',
    els['price-agreement-msg'] && els['price-agreement-msg'].style.color === 'rgb(248, 113, 113)'
    && (els['price-agreement-msg'].textContent || '').indexOf('priceAgreementPct') !== -1,
    els['price-agreement-msg'] && els['price-agreement-msg'].textContent + ' / color=' + els['price-agreement-msg'].style.color);
  const stAgreeBad = await (await fetch('/api/state')).json();
  check('user controls agreement save: the rejected save changed nothing (still 2%)',
    stAgreeBad.settings && stAgreeBad.settings.priceAgreementPct === 2,
    JSON.stringify(stAgreeBad.settings && stAgreeBad.settings.priceAgreementPct));
  // Restore the agreement default from the UI.
  els['set-price-agreement'].value = '5';
  els['btn-save-price-agreement'].click();
  await waitForRender();
  const stAgreeRestored = await (await fetch('/api/state')).json();
  check('user controls agreement save: restoring 5% from the UI persists (and the note shows 5% again)',
    stAgreeRestored.settings && stAgreeRestored.settings.priceAgreementPct === 5
    && els['price-sources-agreement'] && els['price-sources-agreement'].textContent === '5%',
    JSON.stringify(stAgreeRestored.settings && stAgreeRestored.settings.priceAgreementPct) + ' note=' + (els['price-sources-agreement'] && els['price-sources-agreement'].textContent));
  // Save the check cadence from the UI, then restore it.
  els['set-check-cadence'].value = '10';
  els['btn-save-check-cadence'].click();
  await waitForRender();
  const stCad = await (await fetch('/api/state')).json();
  check('user controls cadence save: saving 10 seconds from the UI persists in /api/state',
    stCad.settings && stCad.settings.checkCadenceSeconds === 10,
    JSON.stringify(stCad.settings && stCad.settings.checkCadenceSeconds));
  check('user controls cadence save: the msg line confirms the save',
    els['check-cadence-msg'] && els['check-cadence-msg'].textContent === 'Check cadence saved.',
    els['check-cadence-msg'] && els['check-cadence-msg'].textContent);
  els['set-check-cadence'].value = '60';
  els['btn-save-check-cadence'].click();
  await waitForRender();
  const stCadRestored = await (await fetch('/api/state')).json();
  check('user controls cadence save: restoring 60 seconds from the UI persists',
    stCadRestored.settings && stCadRestored.settings.checkCadenceSeconds === 60,
    JSON.stringify(stCadRestored.settings && stCadRestored.settings.checkCadenceSeconds));

  // --- 21. vacation / disarm redesign ---
  // No Pause card; the vacation card is check-in-only with an indefinite
  // option; Global Arm/Disarm acts on every tx. Absence is checked on the
  // served HTML.
  check('redesign static: the old Pause / resume card is gone (no heading, buttons, state pill, or msg line)',
    idx.indexOf('Pause / resume') === -1 && idx.indexOf('id="btn-pause"') === -1
    && idx.indexOf('id="btn-resume"') === -1 && idx.indexOf('id="pause-state"') === -1
    && idx.indexOf('id="pause-msg"') === -1, '');
  check('redesign static: no "Releases are paused" text anywhere in the served page or script',
    idx.indexOf('Releases are paused') === -1 && appJs.indexOf('Releases are paused') === -1, '');
  check('redesign static: no /api/pause or /api/resume call in the served script',
    appJs.indexOf('/api/pause') === -1 && appJs.indexOf('/api/resume') === -1, '');
  const vacIdx = idx.indexOf('<h2>Vacation mode</h2>');
  const vacBlock = vacIdx === -1 ? '' : idx.slice(vacIdx, vacIdx + 900);
  // The "Applies to" label is built at runtime, so this checks the pop-out
  // body text (§22 checks the label). ASCII substrings only (the source
  // has \u2019 escapes).
  check('redesign static: the vacation "?" pop-out says the countdown freezes and the five fast triggers keep firing (check-in-only)',
    appJs.indexOf('Freezes the check-in countdown') !== -1
    && appJs.indexOf('price, UTXO, block-height, set-date, and fee-market triggers keep firing') !== -1,
    '');
  check('redesign static: the vacation card has the indefinite option ("Until I say I\'m back")',
    idx.indexOf('id="set-vacation-indefinite"') !== -1 && idx.indexOf("Until I say I'm back") !== -1, '');
  const armIdx = idx.indexOf('<h2>All transactions</h2>');
  const armBlock = armIdx === -1 ? '' : idx.slice(armIdx, armIdx + 900);
  check('redesign static: the Global Arm/Disarm card exists with Arm all / Disarm all buttons',
    armIdx !== -1 && idx.indexOf('id="btn-arm-all"') !== -1 && idx.indexOf('id="btn-disarm-all"') !== -1,
    armBlock.slice(0, 300));
  check('redesign static: the Global Arm/Disarm "?" pop-out says it applies to General and manual broadcasts still work',
    appJs.indexOf('General — not tied to a specific trigger') !== -1 && appJs.indexOf('A manual broadcast still works while disarmed') !== -1,
    '');
  check('redesign static: the frozen-bar CSS is in the served stylesheet',
    (await fetch('/style.css').then((r) => r.text())).indexOf('.ck-tx.frozen') !== -1, '');
  // Indefinite vacation from the UI: null vacationUntil, pill Vacation
  // mode, frozen countdown.
  els['set-vacation'].checked = true;
  els['set-vacation-indefinite'].checked = true;
  fireChange(els['set-vacation-indefinite']);
  check('redesign vacation UI: checking indefinite disables the date input',
    els['set-vacation-until'] && els['set-vacation-until'].disabled === true, '');
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacInd = await (await fetch('/api/state')).json();
  check('redesign vacation UI: saving indefinite vacation persists (mode on, until null)',
    stVacInd.settings && stVacInd.settings.vacationMode === true && stVacInd.settings.vacationUntil === null,
    JSON.stringify(stVacInd.settings && { mode: stVacInd.settings.vacationMode, until: stVacInd.settings.vacationUntil }));
  await rerender();
  check('redesign vacation UI: the status pill reads "Vacation mode" while on vacation',
    els['status-pill'] && els['status-pill'].textContent === 'Vacation mode',
    els['status-pill'] && els['status-pill'].textContent);
  check('redesign vacation UI: the status line says the countdown is frozen',
    els['status-line'] && els['status-line'].textContent.indexOf('frozen') !== -1,
    els['status-line'] && els['status-line'].textContent);
  check('redesign vacation UI: after re-render the indefinite checkbox stays checked and the date stays disabled',
    els['set-vacation-indefinite'] && els['set-vacation-indefinite'].checked === true
    && els['set-vacation-until'] && els['set-vacation-until'].disabled === true, '');
  check('redesign vacation UI: no "Paused" state anywhere while on vacation',
    els['status-pill'] && els['status-pill'].textContent !== 'Paused', '');
  // Vacation from the UI, dated: uncheck indefinite, pick a
  // date, save — the date persists.
  els['set-vacation-indefinite'].checked = false;
  fireChange(els['set-vacation-indefinite']);
  check('redesign vacation UI: unchecking indefinite re-enables the date input',
    els['set-vacation-until'] && els['set-vacation-until'].disabled === false, '');
  els['set-vacation-until'].value = '2026-12-31';
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacDated = await (await fetch('/api/state')).json();
  check('redesign vacation UI: saving a dated vacation persists the date',
    stVacDated.settings && stVacDated.settings.vacationMode === true && stVacDated.settings.vacationUntil === '2026-12-31',
    JSON.stringify(stVacDated.settings && { mode: stVacDated.settings.vacationMode, until: stVacDated.settings.vacationUntil }));
  await rerender();
  check('redesign vacation UI: the dated status line names the date and the freeze',
    els['status-line'] && els['status-line'].textContent.indexOf('2026-12-31') !== -1
    && els['status-line'].textContent.indexOf('frozen') !== -1,
    els['status-line'] && els['status-line'].textContent);
  // Vacation off from the UI.
  els['set-vacation'].checked = false;
  els['btn-save-vacation'].click();
  await waitForRender();
  const stVacOff = await (await fetch('/api/state')).json();
  check('redesign vacation UI: turning vacation off from the UI persists',
    stVacOff.settings && stVacOff.settings.vacationMode === false, JSON.stringify(stVacOff.settings && stVacOff.settings.vacationMode));
  await rerender();
  check('redesign vacation UI: the pill is back to "On track" after vacation off',
    els['status-pill'] && els['status-pill'].textContent === 'On track',
    els['status-pill'] && els['status-pill'].textContent);
  // Disarm all and Arm all act on every tx; the message confirms each.
  els['btn-disarm-all'].click();
  await waitForRender();
  const stDisAll = await (await fetch('/api/state')).json();
  check('redesign arm-all UI: Disarm all disarms every staged tx',
    stDisAll.bitcoin && (stDisAll.bitcoin.txs || []).length > 0
    && (stDisAll.bitcoin.txs || []).every((t) => t.enabled === false),
    (stDisAll.bitcoin.txs || []).map((t) => t.label + '=' + t.enabled).join(', '));
  check('redesign arm-all UI: the msg line confirms the disarm',
    els['arm-all-msg'] && els['arm-all-msg'].textContent === 'Active sets disarmed.',
    els['arm-all-msg'] && els['arm-all-msg'].textContent);
  await rerender();
  check('redesign arm-all UI: while globally disarmed the check-in bars are frozen, not gone',
    (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => b.cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBars()));
  els['btn-arm-all'].click();
  await waitForRender();
  const stArmAll = await (await fetch('/api/state')).json();
  check('redesign arm-all UI: Arm all re-arms every staged tx',
    stArmAll.bitcoin && (stArmAll.bitcoin.txs || []).length > 0
    && (stArmAll.bitcoin.txs || []).every((t) => t.enabled === true),
    (stArmAll.bitcoin.txs || []).map((t) => t.label + '=' + t.enabled).join(', '));
  check('redesign arm-all UI: the msg line confirms the arm',
    els['arm-all-msg'] && els['arm-all-msg'].textContent === 'Active sets armed.',
    els['arm-all-msg'] && els['arm-all-msg'].textContent);
  await rerender();
  check('redesign arm-all UI: after Arm all the check-in bars are live again (no frozen class)',
    (checkinBars() || []).length === 2
    && (checkinBars() || []).every((b) => !b.cls.split(' ').includes('frozen')),
    JSON.stringify(checkinBars()));

  // --- 22. Settings help ---
  // Every card's "?" opens a pop-out with title, description and "Applies
  // to"; it closes via Close and X.
  const HELP_KEYS = [
    { key: 'vacation', title: 'Vacation mode', bodyPhrase: 'Freezes the check-in countdown', appliesPhrase: 'Check-in triggers only' },
    { key: 'arm', title: 'All transactions', bodyPhrase: 'Arms or disarms sets in the Active category', appliesPhrase: 'General' },
    { key: 'nodes', title: 'Bitcoin nodes', bodyPhrase: 'The Bitcoin nodes Standby talks to', appliesPhrase: 'General' },
    { key: 'price-sources', title: 'Bitcoin price source', bodyPhrase: 'The two price sources Standby reads', appliesPhrase: 'BTC price triggers only' },
    { key: 'grace', title: 'Grace period', bodyPhrase: 'A pause for ALL triggers', appliesPhrase: 'Check-in, BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'agreement', title: 'Price agreement', bodyPhrase: 'How closely the two price sources must agree', appliesPhrase: 'BTC price triggers only' },
    { key: 'cadence', title: 'Check cadence', bodyPhrase: 'How often every trigger is checked', bodyPhrase2: 'refreshes once every 5 minutes regardless of this setting', bodyPhrase3: 'Public nodes rate-limit heavy use', appliesPhrase: 'BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'fee', title: 'Broadcast Fee Risk', bodyPhrase: 'Where the Low / Medium / High fee pill flips', appliesPhrase: 'General' },
    { key: 'keys', title: 'Check-in API keys', bodyPhrase: 'The keys that can check in through the API', appliesPhrase: 'Check-in triggers only' },
    { key: 'backup', title: 'Data backup', bodyPhrase: 'Back up or restore everything Standby knows', appliesPhrase: 'General' },
  ];
  // The App version card has no "?".
  for (const h of HELP_KEYS) {
    check('help static: the ' + h.title + ' card has a "?" button in the served HTML',
      idx.indexOf('id="help-' + h.key + '"') !== -1, h.key);
    check('help static: the ' + h.title + ' button sits after its heading in the card header row',
      idx.indexOf('id="help-' + h.key + '"') > idx.indexOf('<h2>' + h.title + '</h2>'), h.key);
  }
  check('help static: all ten "?" buttons carry the accessible label',
    (idx.match(/aria-label="About this setting"/g) || []).length === 10,
    'count=' + ((idx.match(/aria-label="About this setting"/g) || []).length));
  check('help static: the served CSS styles the "?" button',
    (await fetch('/style.css').then((r) => r.text())).indexOf('.help-btn') !== -1, '');
  for (const h of HELP_KEYS) {
    els['help-' + h.key].click();
    check('help ' + h.key + ': clicking "?" opens the pop-out',
      els['confirm-modal'] && els['confirm-modal'].classList.contains('open'), h.key);
    check('help ' + h.key + ': the pop-out title is "' + h.title + '"',
      els['confirm-title'] && els['confirm-title'].textContent === h.title,
      els['confirm-title'] && els['confirm-title'].textContent);
    check('help ' + h.key + ': the pop-out body says what the setting does',
      els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase) !== -1,
      els['confirm-body'] && els['confirm-body'].textContent.slice(0, 80));
    if (h.bodyPhrase2) {
      check('help ' + h.key + ': the pop-out body also says the fee cache refreshes on its own 5-minute interval',
        els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase2) !== -1,
        els['confirm-body'] && els['confirm-body'].textContent.slice(0, 160));
    }
    if (h.bodyPhrase3) {
      check('help ' + h.key + ': the pop-out body also warns that public nodes rate-limit heavy use',
        els['confirm-body'] && els['confirm-body'].textContent.indexOf(h.bodyPhrase3) !== -1,
        els['confirm-body'] && els['confirm-body'].textContent.slice(0, 320));
    }
    check('help ' + h.key + ': the pop-out names the trigger types under "Applies to:"',
      els['modal-details'] && els['modal-details'].innerHTML.indexOf('Applies to:') !== -1
      && els['modal-details'].innerHTML.indexOf(h.appliesPhrase) !== -1,
      els['modal-details'] && els['modal-details'].innerHTML);
    els['confirm-cancel'].click();
    check('help ' + h.key + ': the Close button closes the pop-out',
      !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open')), h.key);
  }
  // The X closes it too.
  els['help-vacation'].click();
  check('help X: the pop-out opens for the X check',
    els['confirm-modal'] && els['confirm-modal'].classList.contains('open'), '');
  els['modal-x'].click();
  check('help X: the X closes the pop-out',
    !(els['confirm-modal'] && els['confirm-modal'].classList.contains('open')), '');
  // The cadence help no longer says the fee cache follows the cadence (it
  // is fixed at 5 minutes).
  check('help cadence: the served app.js no longer says the price and fee caches match the interval',
    appJs.indexOf('The price and fee caches match this interval') === -1, '');

  // --- 23. Settings card text and the "?" pop-outs ---
  // Each card keeps at most one short hint; the "?" pop-out names the
  // trigger types a setting applies to (SETTINGS_HELP).
  const CARD_KEYS = ['vacation', 'arm', 'amounts', 'nodes', 'price-sources', 'grace', 'agreement', 'cadence', 'fee', 'keys', 'backup', 'version'];
  for (const k of CARD_KEYS) {
    check('settings static: the ' + k + ' card has its id',
      idx.indexOf('id="card-' + k + '"') !== -1, k);
  }
  check('settings static: the old "Show:" filter is gone (the list\u2019s search replaced it)',
    idx.indexOf('id="filter-select"') === -1 && idx.indexOf('id="settings-filter"') === -1, '');
  // Long descriptions are gone from the page; each card keeps at most one
  // hint.
  const TRIMMED_GONE = [
    'Vacation applies to check-in rules only',
    'Disarming a check-in transaction freezes its countdown',
    'Where the app checks your transactions and broadcasts them',
    'Leave the secondary blank',
    'it never fires on a disagreement',
    'When Standby comes back after being offline',
    'Tighter is safer',
    'Faster catches an unconfirmed spend',
    'Where the fee pill flips',
    'The Low threshold must stay above the Medium one',
    'A key lets a service or app check in for you',
    'To add it as a custom integration',
    'Download a backup of everything needed',
  ];
  for (const phrase of TRIMMED_GONE) {
    check('trim static: the long paragraph is gone from the page — "' + phrase.slice(0, 40) + '"',
      idx.indexOf(phrase) === -1, phrase);
  }
  check('trim static: the kept short hints are still in the page',
    idx.indexOf('A mempool API endpoint, or Bitcoin Core over RPC.') !== -1
    && idx.indexOf('Download an encrypted backup (recommended) or an unencrypted one.') !== -1
    && idx.indexOf('POST /checkin to check in, GET /health to test') !== -1
    && idx.indexOf('A reading is only trusted when the two agree within <span id="price-sources-agreement">5%</span>.') !== -1, '');
  // The trimmed text lives in the "?" pop-outs (ASCII substrings: the
  // source has \u2019 escapes).
  check('trim static: the moved facts still live in the "?" pop-outs',
    appJs.indexOf('price, UTXO, block-height, set-date, and fee-market triggers keep firing') !== -1
    && appJs.indexOf('which reveal the destination addresses and amounts') !== -1
    && appJs.indexOf('A key can only check in') !== -1
    && appJs.indexOf('The Low multiplier must stay above the Medium one') !== -1
    && appJs.indexOf('or your own mempool on the LAN') !== -1
    && appJs.indexOf('Toggle the secondary off to use the primary alone') !== -1
    && appJs.indexOf('price decides') !== -1
    && appJs.indexOf('Standby evaluates all triggers together every X seconds') !== -1, '');
  function helpLabel(key) {
    els['help-' + key].click();
    const details = els['modal-details'] && els['modal-details'].innerHTML;
    const m = (details || '').match(/Applies to:<\/strong> ([^<]*)/);
    els['confirm-cancel'].click();
    return m ? m[1] : '';
  }
  const TRUTH = [
    { key: 'vacation', label: 'Check-in triggers only' },
    { key: 'grace', label: 'Check-in, BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'cadence', label: 'BTC price, UTXO, Block height, Set date, and Fee market triggers' },
    { key: 'fee', label: 'General — not tied to a specific trigger' },
    { key: 'keys', label: 'Check-in triggers only' },
    { key: 'nodes', label: 'General — not tied to a specific trigger' },
  ];
  for (const t of TRUTH) {
    const label = helpLabel(t.key);
    check('help: the ' + t.key + ' "?" pop-out says it applies to "' + t.label + '"',
      label === t.label, label);
  }
  // App version card: last in General settings, from /api/health.
  check('app version static: the card exists after the backup card, with the version line',
    idx.indexOf('id="card-version"') !== -1 && idx.indexOf('id="card-version"') > idx.indexOf('id="card-backup"')
    && idx.indexOf('<h2>App version</h2>') !== -1
    && idx.indexOf('Installed version:') !== -1 && idx.indexOf('id="app-version"') !== -1, '');
  check('app version static: the card has no "?" button and no details (just the version line)',
    idx.indexOf('id="help-version"') === -1, '');
  check('app version: the installed version reads ' + APP_VERSION + ' (from /api/health)',
    els['app-version'] && els['app-version'].textContent === APP_VERSION,
    els['app-version'] && els['app-version'].textContent);
});
