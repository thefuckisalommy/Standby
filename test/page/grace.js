'use strict';
section('grace', async () => {
  // --- 18. grace period for all triggers ---
  // After more than graceOfflineDays offline, every trigger type is paused
  // for graceDurationDays (null = until resumed). The Settings toggle
  // turns it off (hiding, not clearing, the dropdowns); durations are
  // 1/3/7/14/30 days or indefinite. The dashboard card has the approved
  // copy, a countdown bar and Resume now; held armed cards read Grace.
  // Seeded directly in state.json.
  const graceNow = Date.now();
  // A grace 5 days into 7: "Day 5 of 7", "2 days left · until <date>", bar
  // ~71%.
  graceUntil = new Date(graceNow + 2 * 86400000).toISOString();
  graceTriggeredAt = new Date(graceNow - 5 * 86400000).toISOString();
  // Static HTML: the dashboard grace card and the Settings grace card,
  // with the approved copy.
  check('grace card static: the dashboard grace card exists (title, text, held count, countdown bar, Resume button, note)',
    idx.indexOf('id="grace-card"') !== -1 && idx.indexOf('Grace period active') !== -1
    && idx.indexOf('id="grace-text"') !== -1 && idx.indexOf('id="grace-held"') !== -1
    && idx.indexOf('id="grace-bar-day"') !== -1 && idx.indexOf('id="grace-bar-left"') !== -1
    && idx.indexOf('id="grace-bar-fill"') !== -1 && idx.indexOf('id="btn-resume-grace"') !== -1
    && idx.indexOf('Resuming will end the grace period immediately.') !== -1, '');
  check('grace card static: the grace card sits at the top of the dashboard (before the check-in card)',
    idx.indexOf('id="grace-card"') !== -1 && idx.indexOf('id="checkin-card"') !== -1
    && idx.indexOf('id="grace-card"') < idx.indexOf('id="checkin-card"'), '');
  check('grace card static: the Resume button reads "Resume now" and is orange (primary)',
    idx.indexOf('id="btn-resume-grace" class="primary"') !== -1, '');
  check('grace settings static: the Settings grace card exists (title, toggle, two dropdowns, Save; the explainer lives in the "?" pop-out)',
    idx.indexOf('Grace period</h2>') !== -1 && idx.indexOf('id="grace-enabled"') !== -1
    && idx.indexOf('id="set-grace-offline"') !== -1
    && idx.indexOf('id="set-grace-duration"') !== -1 && idx.indexOf('id="btn-save-grace"') !== -1
    && appJs.indexOf('A pause for ALL triggers') !== -1, '');
  check('grace settings static: the toggle is the first option on the grace card (in the heading, before the offline dropdown)',
    idx.indexOf('id="grace-enabled"') !== -1 && idx.indexOf('id="set-grace-offline"') !== -1
    && idx.indexOf('id="grace-enabled"') < idx.indexOf('id="set-grace-offline"'), '');
  check('grace settings static: the toggle is the same switch as the arm/disarm toggle (class "switch green")',
    idx.indexOf('class="switch green" id="grace-enabled-wrap"') !== -1, '');
  check('grace settings static: the toggle sits inline with the Grace period heading (heading, then switch, then the "?" button)',
    idx.indexOf('Grace period</h2>') !== -1 && idx.indexOf('id="grace-enabled"') !== -1 && idx.indexOf('id="help-grace"') !== -1
    && idx.indexOf('Grace period</h2>') < idx.indexOf('id="grace-enabled"')
    && idx.indexOf('id="grace-enabled"') < idx.indexOf('id="help-grace"'), '');
  check('grace settings static: the grace fields wrapper exists in the HTML',
    idx.indexOf('id="grace-fields"') !== -1, '');
  check('grace settings static: the grace card sits in Safety, after Vacation mode',
    idx.indexOf('id="sg-safety"') !== -1 && idx.indexOf('id="card-vacation"') > idx.indexOf('id="sg-safety"')
    && idx.indexOf('id="card-grace"') > idx.indexOf('id="card-vacation"') && idx.indexOf('id="card-grace"') < idx.indexOf('id="sg-connections"'), '');
  check('grace settings static: the offline dropdown offers 1/3/7/14/30 days',
    JSON.stringify(selectValues(idx, 'set-grace-offline')) === JSON.stringify(['1', '3', '7', '14', '30']),
    JSON.stringify(selectValues(idx, 'set-grace-offline')));
  check('grace settings static: the duration dropdown offers 1/3/7/14/30 days + indefinite (no 0 — the toggle is the off switch)',
    JSON.stringify(selectValues(idx, 'set-grace-duration')) === JSON.stringify(['1', '3', '7', '14', '30', 'indefinite']),
    JSON.stringify(selectValues(idx, 'set-grace-duration')));
  check('grace settings static: the Save button reads "Save grace period" and is orange (primary)',
    idx.indexOf('id="btn-save-grace" class="primary"') !== -1, '');
  // §14 left a grace active; reset liveness and clear it for a clean
  // start.
  const stClean = (await readState());
  stClean.checkin.lastOnlineAt = new Date().toISOString();
  stClean.grace = { graceUntil: null, triggeredAt: null, offlineGapDays: null };
  await writeState(stClean);
  await rerender();
  // No grace active: the card is hidden.
  check('grace card: hidden when no grace is active',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // The grace must not change the readiness lines (only the pill says
  // Grace).
  const priceLineBefore = (readinessBlock('Dom Price') || {}).state || '';
  const utxoLineBefore = (readinessBlock('Dom UTXO') || {}).state || '';
  const bhLineBefore = (readinessBlock('Dom Blockheight') || {}).state || '';
  const sdLineBefore = (readinessBlock('Dom Setdate') || {}).state || '';
  const fmLineBefore = (readinessBlock('Dom Feemarket') || {}).state || '';
  const ckLineBefore = (readinessBlock('Dom Check-in') || {}).state || '';
  // Seed a finite grace and check the copy, held count and bar.
  await setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender();
  const graceText = elText(els['grace-text']);
  const graceHeldText = elText(els['grace-held']);
  check('grace card: appears when a grace is active',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace card: reads "Grace period has been activated because the device was offline for 8 days."',
    graceText === 'Grace period has been activated because the device was offline for 8 days.', graceText);
  check('grace card: the offline days are bolded (only that value is bold)',
    (function () {
      const gt = els['grace-text'];
      const bolds = (gt.kids || []).filter((c) => c.tagName === 'B').map((c) => c.textContent);
      return bolds.length === 1 && bolds[0] === '8 days';
    })(), JSON.stringify((els['grace-text'].kids || []).map((c) => c.tagName + ':' + c.textContent)));
  // The held count is 9 here too (same inventory as §14:
  // 7 trigger txs + the 2 FINNEY:0 txs from §8).
  const heldN18 = gracePillCount();
  check('grace card: reads "N transactions are held by grace, M of them would fire now." (N = the Grace pills)',
    graceHeldText === '9 transactions are held by grace, 0 of them would fire now.', graceHeldText);
  check('grace card: the held count is 9 (same inventory as §14)',
    heldN18 === 9, 'grace pills: ' + heldN18);
  // 0 of the 9 would fire now: the check-in clock is fresh after §14's
  // check-in.
  const st18 = await (await fetch('/api/state')).json();
  const heldLabels18 = txCards().filter((c) => { const p = cardStatus(c); return !!p && p.textContent === 'Grace'; }).map(cardTitle);
  const wf18 = (st18.bitcoin.txs || []).filter((t) => heldLabels18.includes(t.label) && (t.triggerStatus || {}).wouldFire).map((t) => t.label);
  check('grace card: 0 of the 9 held would fire now (clock fresh, everything watching)',
    wf18.length === 0, wf18.join(', '));
  check('grace card: the countdown reads "Day 5 of 7" with "2 days left · until <date>"',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 5 of 7'
    && els['grace-bar-left'] && els['grace-bar-left'].textContent === '2 days left · until ' + new Date(graceUntil).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent));
  check('grace card: the countdown bar is ~71% wide (5 of 7 days elapsed)',
    els['grace-bar-fill'] && Math.abs(parseFloat(els['grace-bar-fill'].style.width) - 5 / 7 * 100) < 0.5,
    els['grace-bar-fill'] && els['grace-bar-fill'].style.width);
  // Held armed cards read "Grace" in amber (check-in included); manual
  // cards are untouched.
  for (const label of ['Dom Price', 'Dom UTXO', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket', 'Dom Check-in']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" card pill reads "Grace" on amber during the grace',
      !!pill && pill.textContent === 'Grace' && pill.className === 'pill warn',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
    const rb = readinessBlock(label);
    check('grace pill: "' + label + '" readiness pill reads "Grace" on amber too',
      !!rb && rb.status === 'Grace' && rb.statusCls === 'pill warn',
      rb ? rb.status + ' / ' + rb.statusCls : 'no block');
  }
  check('grace pill: the Dom Check-in readiness line is unchanged (condition + current value)',
    (readinessBlock('Dom Check-in') || {}).state === ckLineBefore,
    (readinessBlock('Dom Check-in') || {}).state + ' (was: ' + ckLineBefore + ')');
  check('grace pill: the Dom Price readiness line is unchanged (condition + current value)',
    (readinessBlock('Dom Price') || {}).state === priceLineBefore,
    (readinessBlock('Dom Price') || {}).state + ' (was: ' + priceLineBefore + ')');
  check('grace pill: the Dom UTXO readiness line is unchanged',
    (readinessBlock('Dom UTXO') || {}).state === utxoLineBefore,
    (readinessBlock('Dom UTXO') || {}).state + ' (was: ' + utxoLineBefore + ')');
  for (const [label, before] of [['Dom Blockheight', bhLineBefore], ['Dom Setdate', sdLineBefore], ['Dom Feemarket', fmLineBefore]]) {
    check('grace pill: the ' + label + ' readiness line is unchanged',
      (readinessBlock(label) || {}).state === before,
      (readinessBlock(label) || {}).state + ' (was: ' + before + ')');
  }
  for (const label of ['Dom Manual', 'Dom Pill healthy']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" keeps its normal pill during the grace (manual, not held)',
      !!pill && pill.textContent === 'armed',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
  }
  // A disarmed price tx still reads "unarmed" during the grace;
  // re-arming brings "Grace" back.
  const domPriceId = ((await (await fetch('/api/state')).json()).bitcoin.txs || []).find((t) => t.label === 'Dom Price') || {};
  const disP = await putSet(await setOf(domPriceId.id), { enabled: false });
  check('grace pill: disarming the Dom Price tx via the API', disP.status === 200, 'status=' + disP.status);
  await rerender();
  const graceDisPill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
  check('grace pill: the disarmed price tx reads "unarmed" during the grace',
    !!graceDisPill && graceDisPill.textContent === 'unarmed',
    graceDisPill ? graceDisPill.textContent + ' / ' + graceDisPill.className : 'no pill');
  const rearmP = await putSet(await setOf(domPriceId.id), { enabled: true });
  check('grace pill: re-arming the Dom Price tx via the API', rearmP.status === 200, 'status=' + rearmP.status);
  await rerender();
  const rearmPill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
  check('grace pill: the re-armed price tx reads "Grace" again',
    !!rearmPill && rearmPill.textContent === 'Grace' && rearmPill.className === 'pill warn',
    rearmPill ? rearmPill.textContent + ' / ' + rearmPill.className : 'no pill');
  // The card shows even with nothing held: disarm every Grace card (count
  // 0), then re-arm.
  const heldBefore = elText(els['grace-held']);
  const graceLabels = txCards().map((c) => ({ label: cardTitle(c), pill: cardStatus(c) }))
    .filter((x) => x.label && x.pill && x.pill.textContent === 'Grace').map((x) => x.label);
  check('grace card: the held set is the 9 Grace pills',
    graceLabels.length === 9, graceLabels.join(', '));
  const allIds = ((await (await fetch('/api/state')).json()).bitcoin.txs || [])
    .filter((t) => graceLabels.includes(t.label))
    .map((t) => t.id);
  for (const id of allIds) {
    await putSet(await setOf(id), { enabled: false });
  }
  await rerender();
  check('grace card: still visible with nothing held (0 held)',
    els['grace-card'] && els['grace-card'].style.display !== 'none'
    && elText(els['grace-held']) === '0 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  for (const id of allIds) {
    await putSet(await setOf(id), { enabled: true });
  }
  await rerender();
  check('grace card: the held count reads "' + heldBefore + '" again after re-arming',
    elText(els['grace-held']) === heldBefore,
    elText(els['grace-held']));
  // The 1-second tick keeps a bar held by grace as drawn (it used to turn
  // red, "Due now", a second after every render).
  // A bar is held by grace once its check-in is past due: the clock goes
  // 40 days back for this check, then is put back.
  const stG = await readState();
  const ckBefore = stG.checkin.lastCheckinAt;
  stG.checkin.lastCheckinAt = new Date(Date.now() - 40 * 86400000).toISOString();
  await writeState(stG);
  await rerender();
  const graceBarLabels = () => (checkinBars() || []).filter((b) => /held by grace/.test(b.caption)).map((b) => b.label);
  const graceBarsBefore = graceBarLabels();
  const tick = liveTickFn();
  if (tick) tick();
  check('grace bar: the 1-second tick keeps bars held by grace as they were',
    graceBarsBefore.length > 0 && JSON.stringify(graceBarLabels()) === JSON.stringify(graceBarsBefore),
    JSON.stringify([graceBarsBefore, graceBarLabels()]));
  const stG2 = await readState();
  stG2.checkin.lastCheckinAt = ckBefore;
  await writeState(stG2);
  await rerender();
  // Under a day left reads "less than a day left". triggeredAt is 6.5 days
  // back so the duration is exactly 7 days (6 days back sits on the
  // rounding boundary).
  await setDomGrace({ graceUntil: new Date(Date.now() + 12 * 3600000).toISOString(), triggeredAt: new Date(Date.now() - 6.5 * 86400000).toISOString(), offlineGapDays: 8 });
  await rerender();
  check('grace card: under a day left reads "less than a day left" (Day 6 of 7)',
    els['grace-bar-day'] && els['grace-bar-day'].textContent === 'Day 6 of 7'
    && els['grace-bar-left'] && (els['grace-bar-left'].textContent || '').indexOf('less than a day left · until ') === 0,
    (els['grace-bar-day'] && els['grace-bar-day'].textContent) + ' / ' + (els['grace-bar-left'] && els['grace-bar-left'].textContent));
  // Resume now: the button clears the grace and the card hides;
  // the pills read "armed" again.
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace card: Resume now hides the card',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  const afterResume = await (await fetch('/api/state')).json();
  check('grace card: the grace is gone from /api/state after Resume',
    afterResume.grace === null, JSON.stringify(afterResume.grace));
  for (const label of ['Dom Price', 'Dom UTXO', 'Dom Blockheight', 'Dom Setdate', 'Dom Feemarket']) {
    const pill = cardByTitle(label) && cardStatus(cardByTitle(label));
    check('grace pill: "' + label + '" reads "armed" again after Resume',
      !!pill && pill.textContent === 'armed',
      pill ? pill.textContent + ' / ' + pill.className : 'no pill');
  }
  // An indefinite grace has no bar — the labels row reads
  // "until you resume" instead of a date.
  await setDomGrace({ graceUntil: null, triggeredAt: graceTriggeredAt, offlineGapDays: 12 });
  await rerender();
  const indText = elText(els['grace-text']);
  check('grace card: an indefinite grace shows (offline 12 days)',
    els['grace-card'] && els['grace-card'].style.display !== 'none' && indText.indexOf('12 days') !== -1, indText);
  check('grace card: an indefinite grace reads "until you resume" in the labels row, with no bar',
    els['grace-bar-left'] && els['grace-bar-left'].textContent === 'until you resume'
    && els['grace-bar'] && els['grace-bar'].style.display === 'none',
    (els['grace-bar-left'] && els['grace-bar-left'].textContent) + ' / bar display=' + (els['grace-bar'] && els['grace-bar'].style.display));
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace card: Resume now hides the indefinite grace card too',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Toggle off hides the card and pills read "armed"; on brings it back.
  await setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender();
  check('grace toggle: the card shows again with a seeded grace (toggle on)',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace toggle: the toggle starts checked (grace on by default)',
    els['grace-enabled'] && els['grace-enabled'].checked === true, '');
  check('grace toggle: the grace fields show while enabled',
    els['grace-fields'] && els['grace-fields'].style.display !== 'none', '');
  els['grace-enabled'].checked = false;
  fireChange(els['grace-enabled']);
  check('grace toggle: unchecking hides the grace fields',
    els['grace-fields'] && els['grace-fields'].style.display === 'none', '');
  check('grace toggle: the toggle itself stays visible while disabled (it lives in the heading, not the fields)',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].style.display !== 'none', '');
  check('grace toggle: the switch title names the off state while disabled',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title === 'Grace period off — triggers fire immediately',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title);
  check('grace toggle: hiding keeps the dropdown values (7 / 7)',
    els['set-grace-offline'] && els['set-grace-offline'].value === '7'
    && els['set-grace-duration'] && els['set-grace-duration'].value === '7',
    'offline=' + (els['set-grace-offline'] && els['set-grace-offline'].value)
    + ' duration=' + (els['set-grace-duration'] && els['set-grace-duration'].value));
  els['btn-save-grace'].click();
  await waitForRender();
  const gOff = await (await fetch('/api/state')).json();
  check('grace toggle: saving off persists graceEnabled false (dropdowns kept at 7 / 7)',
    gOff.settings && gOff.settings.graceEnabled === false
    && gOff.settings.graceOfflineDays === 7 && gOff.settings.graceDurationDays === 7,
    JSON.stringify(gOff.settings && { graceEnabled: gOff.settings.graceEnabled, graceOfflineDays: gOff.settings.graceOfflineDays, graceDurationDays: gOff.settings.graceDurationDays }));
  check('grace toggle: the dashboard card hides while the grace is off, even with a seeded active grace',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('grace toggle: held pills read "armed" again while the grace is off',
    (function () {
      const pill = cardByTitle('Dom Price') && cardStatus(cardByTitle('Dom Price'));
      return !!pill && pill.textContent === 'armed';
    })(), '');
  els['grace-enabled'].checked = true;
  fireChange(els['grace-enabled']);
  check('grace toggle: re-checking shows the grace fields again',
    els['grace-fields'] && els['grace-fields'].style.display !== 'none',
    els['grace-fields'] && els['grace-fields'].style.display);
  check('grace toggle: the switch title names the on state again after re-enabling',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title === 'Grace period on — triggers pause after an offline gap',
    els['grace-enabled-wrap'] && els['grace-enabled-wrap'].title);
  els['btn-save-grace'].click();
  await waitForRender();
  const gOn = await (await fetch('/api/state')).json();
  check('grace toggle: saving on persists graceEnabled true',
    gOn.settings && gOn.settings.graceEnabled === true,
    JSON.stringify(gOn.settings && { graceEnabled: gOn.settings.graceEnabled }));
  check('grace toggle: the dashboard card shows again with the toggle back on (the seeded grace survived)',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Clear the seeded grace so the settings tests below start clean.
  els['btn-resume-grace'].click();
  await waitForRender();
  check('grace toggle: Resume now hides the card after re-enabling',
    els['grace-card'] && els['grace-card'].style.display === 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Settings grace card: dropdowns show 7 / 7; a saved change persists;
  // defaults restored.
  check('grace settings: the offline dropdown defaults to 7 days',
    els['set-grace-offline'] && els['set-grace-offline'].value === '7',
    els['set-grace-offline'] && els['set-grace-offline'].value);
  check('grace settings: the duration dropdown defaults to 7 days',
    els['set-grace-duration'] && els['set-grace-duration'].value === '7',
    els['set-grace-duration'] && els['set-grace-duration'].value);
  els['set-grace-offline'].value = '14';
  els['set-grace-duration'].value = 'indefinite';
  els['btn-save-grace'].click();
  await waitForRender();
  const gAfter = await (await fetch('/api/state')).json();
  check('grace settings: saving 14 days + indefinite persists in /api/state',
    gAfter.settings && gAfter.settings.graceOfflineDays === 14 && gAfter.settings.graceDurationDays === null,
    JSON.stringify(gAfter.settings && { graceOfflineDays: gAfter.settings.graceOfflineDays, graceDurationDays: gAfter.settings.graceDurationDays }));
  check('grace settings: after saving, the dropdowns re-render as 14 / indefinite',
    els['set-grace-offline'] && els['set-grace-offline'].value === '14'
    && els['set-grace-duration'] && els['set-grace-duration'].value === 'indefinite',
    'offline=' + (els['set-grace-offline'] && els['set-grace-offline'].value)
    + ' duration=' + (els['set-grace-duration'] && els['set-grace-duration'].value));
  check('grace settings: the Save confirmation shows',
    els['grace-settings-msg'] && els['grace-settings-msg'].textContent === 'Grace period saved.',
    els['grace-settings-msg'] && els['grace-settings-msg'].textContent);
  // The toggle is the off switch now: saving with it off keeps the
  // dropdown values, and the duration dropdown has no 0 to save.
  check('grace settings: the toggle is on while saving the defaults',
    els['grace-enabled'] && els['grace-enabled'].checked === true, '');
  els['set-grace-offline'].value = '7';
  els['set-grace-duration'].value = '7';
  els['btn-save-grace'].click();
  await waitForRender();
  const gRestored = await (await fetch('/api/state')).json();
  check('grace settings: restoring the defaults (7 / 7, toggle on) persists',
    gRestored.settings && gRestored.settings.graceEnabled === true
    && gRestored.settings.graceOfflineDays === 7 && gRestored.settings.graceDurationDays === 7,
    JSON.stringify(gRestored.settings && { graceEnabled: gRestored.settings.graceEnabled, graceOfflineDays: gRestored.settings.graceOfflineDays, graceDurationDays: gRestored.settings.graceDurationDays }));
  // Leave a finite grace active at the end, so the width check
  // can measure the grace card at 390px.
  await setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender();
  check('grace card: a finite grace is left active for the width check',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  // Grace counts ignore a member's parked trigger: a check-in member of a
  // manual set is not held; a manual member of a check-in set is, through
  // the set. The set card's pill reads the set's trigger.
  const addF3M1 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(1, 210001), label: 'Dom F3 member ck', trigger: { type: 'checkin', params: { thresholdDays: 35 } } }) });
  check('grace counts: the check-in member tx adds', addF3M1.status === 201, 'status=' + addF3M1.status);
  const addF3M1Json = addF3M1.status === 201 ? await addF3M1.json() : {};
  const f3m1Id = (addF3M1Json.tx || {}).id || null;
  // Standalone first: the check-in member counts on its own
  // (held 9 -> 10), so the set step below proves the drop.
  await rerender();
  check('grace counts: the standalone check-in member counts as held (10 held)',
    elText(els['grace-held']) === '10 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const addF3S1 = await putSet(await setOf(f3m1Id), { label: 'Dom F3 manual set', trigger: { type: 'manual', params: {} }, enabled: true });
  check('grace counts: the manual set creates with the check-in member', addF3S1.status === 200, 'status=' + addF3S1.status);
  const addF3S1Json = addF3S1.status === 200 ? await addF3S1.json() : {};
  const f3s1Id = (addF3S1Json.set || {}).id || null;
  await rerender();
  check('grace counts: attaching the member to a manual set drops the held count back to 9 (parked trigger ignored)',
    elText(els['grace-held']) === '9 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const f3s1Card = cardByTitle('Dom F3 manual set');
  const f3s1Pill = f3s1Card && cardStatus(f3s1Card);
  check('grace counts: the manual set card pill reads "armed", not "Grace"',
    !!f3s1Pill && f3s1Pill.textContent === 'armed',
    f3s1Pill ? f3s1Pill.textContent + ' / ' + f3s1Pill.className : 'no pill');
  check('grace counts: no "Grace" anywhere on the manual set card (member subcard reads the set, not its parked trigger)',
    !!f3s1Card && cardFaceText(f3s1Card).indexOf('Grace') === -1,
    f3s1Card ? cardFaceText(f3s1Card) : 'no card');
  check('grace counts: the member has no standalone card while attached',
    !cardByTitle('Dom F3 member ck'), '');
  // Reverse: a manual member in a check-in set IS held, counted
  // through the set (held 9 -> 10), and the set pill reads Grace.
  const addF3M2 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txHex: craftHex(2, 210002), label: 'Dom F3 member manual', trigger: { type: 'manual', params: {} } }) });
  check('grace counts: the manual member tx adds', addF3M2.status === 201, 'status=' + addF3M2.status);
  const addF3M2Json = addF3M2.status === 201 ? await addF3M2.json() : {};
  const f3m2Id = (addF3M2Json.tx || {}).id || null;
  const addF3S2 = await putSet(await setOf(f3m2Id), { label: 'Dom F3 checkin set', trigger: { type: 'checkin', params: { thresholdDays: 35 } }, enabled: true });
  check('grace counts: the check-in set creates with the manual member', addF3S2.status === 200, 'status=' + addF3S2.status);
  const addF3S2Json = addF3S2.status === 200 ? await addF3S2.json() : {};
  const f3s2Id = (addF3S2Json.set || {}).id || null;
  await rerender();
  check('grace counts: the manual member in a check-in set counts through the set (10 held)',
    elText(els['grace-held']) === '10 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));
  const f3s2Card = cardByTitle('Dom F3 checkin set');
  const f3s2Pill = f3s2Card && cardStatus(f3s2Card);
  check('grace counts: the check-in set card pill reads "Grace"',
    !!f3s2Pill && f3s2Pill.textContent === 'Grace' && f3s2Pill.className === 'pill warn',
    f3s2Pill ? f3s2Pill.textContent + ' / ' + f3s2Pill.className : 'no pill');
  // Clean up: delete both sets, and their txs with them (back to 9
  // held). The grace stays.
  const delF3S1 = await fetch('/api/bitcoin/sets/' + f3s1Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('grace counts: the manual set deletes', delF3S1.status === 200, 'status=' + delF3S1.status);
  const delF3S2 = await fetch('/api/bitcoin/sets/' + f3s2Id, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
  check('grace counts: the check-in set deletes', delF3S2.status === 200, 'status=' + delF3S2.status);
  const st3g = await (await fetch('/api/state')).json();
  check('grace counts: the member txs went with their sets',
    !(st3g.bitcoin.txs || []).some((t) => t.id === f3m1Id || t.id === f3m2Id), '');
  await rerender();
  check('grace counts: the held count is back to 9 after cleanup',
    elText(els['grace-held']) === '9 transactions are held by grace, 0 of them would fire now.',
    elText(els['grace-held']));

  // --- 19. Getting Started card ---
  // Shown at the top of the Dashboard while no transaction is staged
  // (archived and pending do not count), with the exact copy and a button
  // that opens the Add popup. Static HTML first.
  check('getting started static: the card exists (title, body verbatim, button)',
    idx.indexOf('id="getting-started-card"') !== -1 && idx.indexOf('<h2>Getting Started</h2>') !== -1
    && idx.indexOf('Standby broadcasts presigned transactions based on the trigger criteria you define. Sign a transaction on your wallet, then add it here.') !== -1
    && idx.indexOf('id="btn-getting-started-add"') !== -1
    && idx.indexOf('+ Add a pre-signed transaction') !== -1, '');
  check('getting started static: the card sits at the top of the dashboard (before the grace card)',
    idx.indexOf('id="getting-started-card"') !== -1 && idx.indexOf('id="grace-card"') !== -1
    && idx.indexOf('id="getting-started-card"') < idx.indexOf('id="grace-card"'), '');
  check('getting started static: the button reads "+ Add a pre-signed transaction" and is orange (primary)',
    idx.indexOf('id="btn-getting-started-add" class="primary"') !== -1, '');
  check('getting started static: the card is a plain card (no grace-card class)',
    idx.indexOf('class="card empty-state"') !== -1, '');
  // Static CSS: the .empty-state rules (centered welcome layout,
  // full-width button) are in the served stylesheet.
  const css19 = await fetch('/style.css').then((r) => r.text());
  check('getting started static: the .empty-state rules are in the served stylesheet',
    css19.indexOf('.empty-state { text-align: center; padding: 28px 20px 24px; }') !== -1
    && css19.indexOf('.empty-state h2 { font-size: 20px;') !== -1
    && css19.indexOf('.empty-state p { color: var(--muted); font-size: 15px;') !== -1
    && css19.indexOf('.empty-state button { width: 100%; padding: 14px 20px; font-size: 17px; font-weight: 600; }') !== -1, '');
  // With the 4 seeded txs the card is hidden.
  check('getting started: hidden while transactions are staged',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Delete all txs via the API: the card shows.
  const st19 = await (await fetch('/api/state')).json();
  for (const t of (st19.bitcoin.txs || [])) {
    // DELETE needs the JSON content type for the CSRF gate.
    const d = await deleteSet(await setOf(t.id));
    check('getting started: deleting "' + t.label + '" via the API', d.status === 200, 'status=' + d.status);
  }
  await rerender();
  check('getting started: shows when no transactions are staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // The button opens #add-modal without switching tabs or scrolling.
  els['btn-getting-started-add'].click();
  check('getting started button: clicking it opens the Add popup',
    els['set-modal'] && els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  check('getting started button: it does NOT switch tabs (dashboard stays active)',
    tabButton('dashboard').classList.contains('active') && !tabButton('bitcoin').classList.contains('active'),
    'dashboard active=' + tabButton('dashboard').classList.contains('active'));
  check('getting started button: the add form title is NOT scrolled into view (no scroll)',
    !els['btc-form-title'] || els['btc-form-title'].__scrolledIntoView !== true,
    els['btc-form-title'] ? '__scrolledIntoView=' + els['btc-form-title'].__scrolledIntoView : 'never touched');
  // Closing the popup (Cancel) hides it again.
  els['btn-set-cancel'].click();
  check('getting started button: Cancel closes the Add popup',
    els['set-modal'] && !els['set-modal'].classList.contains('open'),
    els['set-modal'] ? 'open=' + els['set-modal'].classList.contains('open') : 'no add-modal');
  // Add one tx and the card hides (value 300001, a hex no other section
  // uses).
  const add19 = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ txHex: craftHex(1, 300001), label: 'GS Check-in' }) });
  check('getting started: adding a tx via the API', add19.status === 201, 'status=' + add19.status);
  await rerender();
  check('getting started: hides as soon as the first transaction is added',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // A pending fate is NOT staged: the card shows when the only
  // tx is pending (submitted-slipstream).
  const gsTx = (await (await fetch('/api/state')).json()).bitcoin.txs.find((t) => t.label === 'GS Check-in') || {};
  const gsNow = new Date().toISOString();
  await setDomTxFate('GS Check-in', { status: 'submitted-slipstream', kind: 'release', trigger: 'checkin', txid: gsTx.txid || '', method: 'slipstream', lastAttemptAt: gsNow }, null);
  await rerender();
  check('getting started: shows when the only tx is pending (submitted-slipstream) — pending is not staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // An archived fate (stale) is NOT staged either: the card shows.
  await setDomTxFate('GS Check-in', { status: 'stale', kind: 'release', trigger: 'checkin', txid: gsTx.txid || '', method: 'mempool.space', lastAttemptAt: gsNow, error: 'inputs spent: staged' }, null);
  await rerender();
  check('getting started: shows when the only tx is archived (stale) — archived is not staged',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Delete the tx: the card shows again.
  const del19 = await deleteSet(await setOf(gsTx.id));
  check('getting started: deleting the tx via the API', del19.status === 200, 'status=' + del19.status);
  await rerender();
  check('getting started: shows again after the last tx is deleted',
    els['getting-started-card'] && els['getting-started-card'].style.display !== 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Re-seed the txs the delete removed (the width check needs at least 7
  // readiness rows); the §8 UTXO txs stay out.
  const LONG_LABEL19 = 'A very long transaction label that must be truncated with an ellipsis on the readiness row, never wrapping the status pill';
  for (const [hexs, label, trig] of [
    [craftHex(1, 100001), 'Dom Check-in', null],
    [craftHex(1, 100003), 'Dom Price', { type: 'price', params: { op: '>=', value: 150000 } }],
    [craftHex(1, 100005), 'Dom UTXO', { type: 'utxo', params: { outpoint: 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16:1' } }],
    [craftHex(1, 100007), 'Dom Manual', { type: 'manual', params: {} }],
    [craftHex(1, 200201), 'Dom Check-in 10d', { type: 'checkin', params: { thresholdDays: 10 } }],
    [craftHex(2, 200101), 'Dom Pill healthy', { type: 'manual', params: {} }],
    [craftLocktimeHex(3, 950000, 200103), 'Dom Pill timelocked', { type: 'manual', params: {} }],
    [craftHex(4, 200105), LONG_LABEL19, { type: 'manual', params: {} }],
  ]) {
    const body = { txHex: hexs, label, notes: '' };
    if (trig !== null) body.trigger = trig;
    const rs = await fetch('/api/bitcoin/txs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    check('getting started restore: re-adding "' + label + '"', rs.status === 201, 'status=' + rs.status);
  }
  await rerender();
  const restored19 = (await (await fetch('/api/state')).json()).bitcoin.txs || [];
  check('getting started restore: all 8 txs are back (4 Dom + 10d + 2 pill + long-label)',
    restored19.length === 8, 'txs=' + restored19.length);
  check('getting started restore: hidden again with the txs staged',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // With txs staged and a grace active, the grace card shows and Getting
  // Started stays hidden.
  await setDomGrace({ graceUntil, triggeredAt: graceTriggeredAt, offlineGapDays: 8 });
  await rerender();
  check('getting started + grace: the grace card shows while txs are staged',
    els['grace-card'] && els['grace-card'].style.display !== 'none',
    els['grace-card'] && els['grace-card'].style.display);
  check('getting started + grace: the Getting Started card stays hidden while txs are staged (grace does not summon it)',
    els['getting-started-card'] && els['getting-started-card'].style.display === 'none',
    els['getting-started-card'] && els['getting-started-card'].style.display);
  // Leave the finite grace active for the width check (as §18 did).
});
