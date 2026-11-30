"""API suite: Block height, set date and fee market, vacation, the full tick, date triggers on a verified clock (grace is in grace.py)."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)
from api.common import _bind_checkin, _bind_data, _bind_log  # noqa: F401


def run():

    # --- 2-4. block-height, set-date and fee-market triggers ---------
    # The same steps for each: bad values rejected at add; an unmet rule
    # adds and watches; a met one fires and warns on the check endpoint,
    # is blocked at add without triggerConfirmed and accepted with it;
    # the release check broadcasts the met one only. The stub's tip is
    # 900000 and its economy fee 1 sat/vB.
    future_date, past_date = iso_in(days=30), iso_ago(days=1)
    kinds = [
        ('2', 'blockheight', 'BH', 110000, [
            ({}, 'missing targetHeight'), ({'targetHeight': 0}, 'zero'), ({'targetHeight': -5}, 'negative'),
            ({'targetHeight': 1.5}, 'non-integer'), ({'targetHeight': '900000'}, 'string'),
            ({'targetHeight': 10000001}, 'over max')],
         ('future height', {'targetHeight': STUB_TIP + 50000}), ('past height', {'targetHeight': STUB_TIP - 100000}),
         ('lastTipHeight', STUB_TIP)),
        ('3', 'setdate', 'SD', 110200, [
            ({}, 'missing fireAt'), ({'fireAt': 'not a date'}, 'invalid date'), ({'fireAt': 12345}, 'non-string')],
         ('future date', {'fireAt': future_date}), ('past date', {'fireAt': past_date}),
         None),
        ('4', 'feemarket', 'FM', 110400, [
            ({}, 'missing maxFeeRate'), ({'maxFeeRate': 0}, 'zero'), ({'maxFeeRate': -1}, 'negative'),
            ({'maxFeeRate': '5'}, 'string'), ({'maxFeeRate': 10001}, 'over max')],
         ('threshold below the economy fee', {'maxFeeRate': 0.5}), ('threshold at/above the fee', {'maxFeeRate': 5}),
         ('lastEconomyFee', STUB_ECONOMY_FEE)),
    ]
    for sec, kind, short, base, bad, (unmet_name, unmet), (met_name, met), status_field in kinds:
        for i, (params, label) in enumerate(bad):
            s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, base + i * 2), 'label': 'bad %s %s' % (short, label),
                                                    'trigger': {'type': kind, 'params': params}})
            check('%s %s validation rejects %s (400)' % (sec, kind, label), s == 400, (s, r))
        s, r = add_tx(short + ' unmet', {'type': kind, 'params': unmet}, base + 100)
        check('%s %s add: %s accepted (201)' % (sec, kind, unmet_name), s == 201, (s, r))
        tx_unmet = r['tx']['id'] if s == 201 else None
        s, r = req('POST', '/api/triggers/check', {'trigger': {'type': kind, 'params': unmet}})
        check('%s %s check: %s watches (fire=false)' % (sec, kind, unmet_name),
              s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
        s, r = req('POST', '/api/triggers/check', {'trigger': {'type': kind, 'params': met}})
        check('%s %s check: %s fires + warns' % (sec, kind, met_name), s == 200 and r.get('fire') is True and r.get('warning'), r)
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, base + 102), 'label': short + ' met no confirm',
                                                'trigger': {'type': kind, 'params': met}})
        check('%s %s add: %s blocked without triggerConfirmed (400)' % (sec, kind, met_name), s == 400 and 'would fire' in str(r), (s, r))
        s, r = add_tx(short + ' met', {'type': kind, 'params': met}, base + 104, trigger_confirmed=True)
        check('%s %s add: %s accepted with triggerConfirmed (201)' % (sec, kind, met_name), s == 201, (s, r))
        tx_met = r['tx']['id'] if s == 201 else None
        s, r, res = release_results()
        check('%s %s release: %s broadcasts' % (sec, kind, met_name), s == 200 and res.get(tx_met, {}).get('action') == 'broadcast', res.get(tx_met))
        check('%s %s release: %s does not broadcast' % (sec, kind, unmet_name), res.get(tx_unmet, {}).get('action') != 'broadcast', res.get(tx_unmet))
        ts = (state_tx(tx_unmet) or {}).get('triggerStatus') or {}
        check('%s %s status: the %s tx is watching%s' % (sec, kind, unmet_name, ' with %s' % status_field[0] if status_field else ''),
              ts.get('status') == 'watching' and (not status_field or ts.get(status_field[0]) == status_field[1]), ts)
        delete_all_txs()

    # --- 2c. block-height: no latch ---
    # Judged fresh every evaluation: a reorg below the target un-fires
    # it.
    setting({'checkCadenceSeconds': 10})
    # (a) The check endpoint judges the current tip (through the per-
    # tick tip cache).
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100000}}})
    check('2c no-latch check: tip above target fires', s == 200 and r.get('fire') is True and r.get('status') == 'due', r)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP - 200000}, base=STUB_BASE_P)
    # Clear the tip cache so the check reads the new stub tip at once.
    check('2c tip cache cleared so the check reads the new tip', clear_caches())
    check('2c primary stub tip dropped to 700000', s == 200 and r.get('height') == STUB_TIP - 200000, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100000}}})
    check('2c no-latch check: reorged tip no longer fires', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP}, base=STUB_BASE_P)
    # Clear the tip cache so the next tick fetches the restored
    # tip instead of writing the stale cached one.
    check('2c tip cache cleared so the next tick fetches the restored tip', clear_caches())
    check('2c primary stub tip restored to 900000', s == 200 and r.get('height') == STUB_TIP, r)
    # (b) The tick writes fresh slices for a disarmed tx: due
    # while the tip is past the target, watching after the reorg.
    s, r = add_tx('BH nolatch', {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100000}}, 110108, trigger_confirmed=True)
    check('2c no-latch add: past height accepted with triggerConfirmed (201)', s == 201, (s, r))
    bh_nl = r['tx']['id'] if s == 201 else None
    s, r = put_set(set_of(bh_nl), {'enabled': False})
    check('2c no-latch: disarmed at once (200)', s == 200, (s, r))
    wait_slice(bh_nl, {'status': 'due', 'lastTipHeight': STUB_TIP})  # one full tick at the 10 s cadence
    t = state_tx(bh_nl)
    sl = rule_slice(t)
    check('2c no-latch slice: disarmed tx is due with the tip past the target',
          sl.get('status') == 'due' and sl.get('lastTipHeight') == STUB_TIP, sl)
    check('2c no-latch status: live status is due (no latch needed)',
          t and t.get('triggerStatus', {}).get('status') == 'due', t.get('triggerStatus') if t else None)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP - 200000}, base=STUB_BASE_P)
    check('2c primary stub tip dropped to 700000 (again)', s == 200 and r.get('height') == STUB_TIP - 200000, r)
    # Clear the tip cache so the next tick fetches the dropped
    # tip instead of the cached one.
    check('2c tip cache cleared so the next tick fetches the dropped tip', clear_caches())
    wait_slice(bh_nl, {'status': 'watching', 'lastTipHeight': STUB_TIP - 200000})  # one full tick at the 10 s cadence
    t = state_tx(bh_nl)
    sl = rule_slice(t)
    check('2c no-latch slice: the reorg un-fires it (watching, tip 700000)',
          sl.get('status') == 'watching' and sl.get('lastTipHeight') == STUB_TIP - 200000, sl)
    check('2c no-latch status: live status is watching after the reorg',
          t and t.get('triggerStatus', {}).get('status') == 'watching', t.get('triggerStatus') if t else None)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP}, base=STUB_BASE_P)
    # The check endpoint reads the per-tick tip cache — clear
    # it so the check below reads the new stub tip at once.
    check('2c tip cache cleared so the check reads the new tip (again)', clear_caches())
    check('2c primary stub tip restored to 900000 (again)', s == 200 and r.get('height') == STUB_TIP, r)
    # (c) An AND set [blockheight, price] stops firing when the tip
    # drops.
    and_bh = {'op': 'AND', 'rules': [{'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100000}},
                                   {'type': 'price', 'params': {'op': '>=', 'value': 90000}}]}
    s, r = req('POST', '/api/triggers/check', {'trigger': and_bh})
    check('2c no-latch AND check: height reached + price holding fires', s == 200 and r.get('fire') is True and r.get('status') == 'due', r)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP - 200000}, base=STUB_BASE_P)
    # The check endpoint reads the per-tick tip cache — clear
    # it so the check below reads the new stub tip at once.
    check('2c tip cache cleared so the check reads the new tip (AND)', clear_caches())
    check('2c primary stub tip dropped to 700000 (AND)', s == 200 and r.get('height') == STUB_TIP - 200000, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': and_bh})
    check('2c no-latch AND check: reorged height un-fires the set', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP}, base=STUB_BASE_P)
    # Clear the tip cache so the next tick fetches the restored
    # tip instead of writing the stale cached one.
    check('2c tip cache cleared so the next tick fetches the restored tip (AND)', clear_caches())
    check('2c primary stub tip restored to 900000 (AND)', s == 200 and r.get('height') == STUB_TIP, r)
    # (d) Editing the target starts fresh: the edited rule is
    # judged against the NEW target, with no memory of the old one.
    s, r = put_set(set_of(bh_nl), {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 50000}}})
    check('2c no-latch edit: retarget above the tip saves (200)', s == 200, (s, r))
    wait_slice(bh_nl, {'status': 'watching', 'lastTipHeight': STUB_TIP})  # one full tick at the 10 s cadence
    t = state_tx(bh_nl)
    sl = rule_slice(t)
    check('2c no-latch edit: retargeted rule is watching (tip 900000 of 950000)',
          sl.get('status') == 'watching' and sl.get('lastTipHeight') == STUB_TIP, sl)
    s, r = put_set(set_of(bh_nl), {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100000}}, 'triggerConfirmed': True})
    check('2c no-latch edit: retarget back below the tip saves with confirmation (200)', s == 200, (s, r))
    wait_slice(bh_nl, {'status': 'due', 'lastTipHeight': STUB_TIP})  # one full tick at the 10 s cadence
    t = state_tx(bh_nl)
    sl = rule_slice(t)
    check('2c no-latch edit: retargeted rule is due again (tip 900000 of 800000)',
          sl.get('status') == 'due' and sl.get('lastTipHeight') == STUB_TIP, sl)
    # (e) A disarmed tx past its target does not broadcast; re-armed,
    # it does on the next check.
    s, r, res = release_results()
    check('2c no-latch safety: manual check lists the disarmed due tx as skipped',
          res.get(bh_nl, {}).get('action') == 'skipped', res.get(bh_nl))
    t = state_tx(bh_nl)
    check('2c no-latch safety: the disarmed due tx is still un-broadcast',
          t is not None and not t.get('broadcasted') and not t.get('release'), t)
    s, r = put_set(set_of(bh_nl), {'enabled': True})
    check('2c no-latch rearm: the tx re-arms (200)', s == 200 and r.get('set', {}).get('enabled') is True, r)
    s, r, res = release_results()
    check('2c no-latch rearm: re-armed tx broadcasts with the tip past the target',
          s == 200 and res.get(bh_nl, {}).get('action') == 'broadcast', res.get(bh_nl))
    setting({'checkCadenceSeconds': 60})
    delete_all_txs()

    # --- 2b. block-height: the primary's tip decides ---
    # The secondary runs 1000 blocks ahead; a target between them
    # watches. The add gate agrees.
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP + 1000}, base=STUB_BASE_S)
    check('2b secondary stub tip set to 901000', s == 200 and r.get('height') == STUB_TIP + 1000, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 500}}})
    check('2b check: target between the two tips watches (primary has not reached it)', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 100}}})
    check('2b check: target below the primary tip fires', s == 200 and r.get('fire') is True, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110106), 'label': 'BH primary no confirm', 'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 500}}})
    check('2b add: target above the primary tip accepted without triggerConfirmed (201)', s == 201, (s, r))
    bh_primary = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    check('2b release: target above the primary tip does not broadcast', res.get(bh_primary, {}).get('action') != 'broadcast', res.get(bh_primary))
    # One node down: the other alone still decides. Primary down,
    # secondary alone at 901000: the between target now fires.
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': 'http://127.0.0.1:9'})
    check('2b primary pointed at a closed port', s == 200, (s, r))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 500}}})
    check('2b check: primary down, secondary past target fires', s == 200 and r.get('fire') is True, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 2000}}})
    check('2b check: primary down, target above the secondary watches', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P})
    check('2b primary restored to the stub', s == 200, (s, r))
    s, r = req('POST', '/__test__/tip', {'height': STUB_TIP}, base=STUB_BASE_S)
    check('2b secondary stub tip restored to 900000', s == 200 and r.get('height') == STUB_TIP, r)
    delete_all_txs()

    # --- 4b. fee-market direction ---
    # 'above' 0.5 fires, 5 watches. No direction means 'below'; a bad
    # one is rejected.
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 0.5, 'direction': 'above'}}})
    check('4b feemarket above: threshold below the fee fires (fire=true)', s == 200 and r.get('fire') is True and r.get('warning'), r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'above'}}})
    check('4b feemarket above: threshold above the fee watches (fire=false)', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110506), 'label': 'FM above no confirm', 'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 0.5, 'direction': 'above'}}})
    check('4b feemarket above: already-satisfied add blocked without triggerConfirmed (400)', s == 400 and 'would fire' in str(r) and 'at or above' in str(r), (s, r))
    s, r = add_tx('FM above', {'type': 'feemarket', 'params': {'maxFeeRate': 0.5, 'direction': 'above'}}, 110508, trigger_confirmed=True)
    check('4b feemarket above: already-satisfied add accepted with triggerConfirmed (201)', s == 201, (s, r))
    fm_above = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110510), 'label': 'bad fm dir', 'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'sideways'}}})
    check('4b feemarket validation rejects a bad direction (400)', s == 400, (s, r))
    s, r, res = release_results()
    check('4b feemarket above: threshold below the fee broadcasts', s == 200 and res.get(fm_above, {}).get('action') == 'broadcast', res.get(fm_above))
    t = state_tx(fm_above)
    check('4b feemarket above: stored params carry direction above',
          t and t.get('trigger', {}).get('params', {}).get('direction') == 'above', t.get('trigger') if t else None)
    s, r = add_tx('FM default', {'type': 'feemarket', 'params': {'maxFeeRate': 0.5}}, 110512)
    t = state_tx(r['tx']['id']) if s == 201 else None
    check('4b feemarket default: a rule added without direction reads as below',
          t and t.get('trigger', {}).get('params', {}).get('direction') == 'below', t.get('trigger') if t else None)
    delete_all_txs()

    # --- 4c. fee-market trigger: two-node logic, primary decides ---
    # The stubs' fees are driven apart; each change is followed by a
    # restart to clear the 5-minute fee cache. The primary's fee
    # counts; the secondary is only a fallback.
    setting({'checkCadenceSeconds': 10})
    # Close: primary 5, secondary 4.5; both directions use the
    # primary.
    s, r = req('POST', '/__test__/fees', {'economyFee': 5}, base=STUB_BASE_P)
    check('4c two-node fees: primary stub fee set to 5', s == 200, (s, r))
    s, r = req('POST', '/__test__/fees', {'economyFee': 4.5}, base=STUB_BASE_S)
    check('4c two-node fees: secondary stub fee set to 4.5', s == 200, (s, r))
    check('4c two-node fees: caches cleared for a cold fee cache (fees 5/4.5)', clear_caches())
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 4.7, 'direction': 'below'}}})
    check("4c two-node fees: 'below' 4.7 watches — the primary (5) has not crossed", s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 4.8, 'direction': 'above'}}})
    check("4c two-node fees: 'above' 4.8 fires on the primary reading (5)", s == 200 and r.get('fire') is True, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5.1, 'direction': 'below'}}})
    check("4c two-node fees: 'below' 5.1 fires on the primary reading (5)", s == 200 and r.get('fire') is True, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5.1, 'direction': 'above'}}})
    check("4c two-node fees: 'above' 5.1 watches — the primary (5) has not crossed", s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    # Far apart, no agreement check: primary 10 decides ('below' 5
    # watches, 'above' 9 fires).
    s, r = req('POST', '/__test__/fees', {'economyFee': 10}, base=STUB_BASE_P)
    check('4c two-node fees: caches cleared for a cold fee cache (fee 10)', clear_caches())
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'below'}}})
    check("4c two-node fees: far apart, 'below' 5 watches on the primary (10)", s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 9, 'direction': 'above'}}})
    check("4c two-node fees: far apart, 'above' 9 fires on the primary (10)", s == 200 and r.get('fire') is True, r)
    # Primary first: the secondary is never asked while the primary
    # answers (read from a real tx's slice).
    s, r = add_tx('FM 4c note', {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'below'}}, 110520)
    check("4c two-node fees: far apart, a 'below' 5 fee tx adds (watching on the primary 10)", s == 201, (s, r))
    fm_note = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    t = state_tx(fm_note)
    check("4c two-node fees: far apart, the secondary is not asked — single-primary note",
          t and (t.get('triggerState') or {}).get('feeMode') == 'single'
          and (t.get('triggerState') or {}).get('feeNote') == 'primary only — secondary not needed',
          t.get('triggerState') if t else None)
    delete_all_txs()
    # An implausible primary fee counts as no answer, so the secondary
    # is asked.
    s, r = req('POST', '/__test__/fees', {'economyFee': 20000}, base=STUB_BASE_P)
    check('4c two-node fees: primary stub fee set implausible (20000)', s == 200, (s, r))
    check('4c two-node fees: caches cleared for a cold fee cache (implausible fee)', clear_caches())
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'below'}}})
    check("4c two-node fees: implausible primary falls back to the secondary (4.5 <= 5 fires)",
          s == 200 and r.get('fire') is True, r)
    s, r = add_tx('FM 4c implausible', {'type': 'feemarket', 'params': {'maxFeeRate': 4, 'direction': 'below'}}, 110522)
    check("4c two-node fees: implausible primary, a 'below' 4 fee tx adds (watching on the secondary 4.5)", s == 201, (s, r))
    fm_impl = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    t = state_tx(fm_impl)
    check('4c two-node fees: implausible-primary fallback note names the secondary',
          t and (t.get('triggerState') or {}).get('feeMode') == 'single'
          and (t.get('triggerState') or {}).get('feeNote') == 'secondary only — primary returned invalid data',
          t.get('triggerState') if t else None)
    delete_all_txs()
    s, r = req('POST', '/__test__/fees', {'economyFee': 10}, base=STUB_BASE_P)
    check('4c two-node fees: primary stub fee back to 10', s == 200, (s, r))
    # Primary down (closed port): the secondary alone decides. The URL
    # change busts the fee cache.
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': 'http://127.0.0.1:9'})
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 4.7, 'direction': 'below'}}})
    check('4c two-node fees: primary down, secondary alone decides (4.5 <= 4.7 fires)', s == 200 and r.get('fire') is True, r)
    s, r = add_tx('FM 4c down', {'type': 'feemarket', 'params': {'maxFeeRate': 4, 'direction': 'below'}}, 110524)
    check("4c two-node fees: primary down, a 'below' 4 fee tx adds (watching on the secondary 4.5)", s == 201, (s, r))
    fm_down = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    t = state_tx(fm_down)
    check('4c two-node fees: primary down, the note names the fallback',
          t and (t.get('triggerState') or {}).get('feeMode') == 'single'
          and (t.get('triggerState') or {}).get('feeNote') == 'secondary only — primary unreachable',
          t.get('triggerState') if t else None)
    delete_all_txs()
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 4.8, 'direction': 'above'}}})
    check('4c two-node fees: primary down, secondary alone decides (4.5 < 4.8 watches)', s == 200 and r.get('fire') is False and r.get('status') == 'watching', r)
    # Restore: primary back to the stub, both fees back to 1,
    # cadence back to 60.
    setting({'primaryApiUrl': STUB_BASE_P, 'checkCadenceSeconds': 60})
    s, r = req('POST', '/__test__/fees', {'economyFee': 1}, base=STUB_BASE_P)
    s, r = req('POST', '/__test__/fees', {'economyFee': 1}, base=STUB_BASE_S)
    check('4c two-node fees: stubs restored to fee 1', s == 200, (s, r))

    # --- 5. the full tick fires the new types ---
    # At a 10 s cadence, one already-satisfied tx of each new type
    # broadcasts on the tick.
    setting({'checkCadenceSeconds': 10})
    check('5 full tick: app restarted', restart())
    s, r = add_tx('FT blockheight', {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 1000}}, 110600, trigger_confirmed=True)
    ft_bh = r['tx']['id'] if s == 201 else None
    s, r = add_tx('FT setdate', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 110602, trigger_confirmed=True)
    ft_sd = r['tx']['id'] if s == 201 else None
    s, r = add_tx('FT feemarket', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}, 110604, trigger_confirmed=True)
    ft_fm = r['tx']['id'] if s == 201 else None
    check('5 full tick: three already-satisfied txs added', ft_bh and ft_sd and ft_fm, (ft_bh, ft_sd, ft_fm))
    # Poll until the tick has broadcast all three.
    wait_until(lambda: all(
        ((state_tx(x) or {}).get('release') or {}).get('status') == 'broadcast'
        for x in (ft_bh, ft_sd, ft_fm)), deadline=16)
    s, st = req('GET', '/api/state')
    by_id = {t['id']: t for t in st.get('bitcoin', {}).get('txs', [])}
    check('5 full tick: block-height tx broadcast by the full tick',
          (by_id.get(ft_bh, {}).get('release') or {}).get('status') == 'broadcast', by_id.get(ft_bh, {}).get('release'))
    check('5 full tick: set-date tx broadcast by the full tick',
          (by_id.get(ft_sd, {}).get('release') or {}).get('status') == 'broadcast', by_id.get(ft_sd, {}).get('release'))
    check('5 full tick: fee-market tx broadcast by the full tick',
          (by_id.get(ft_fm, {}).get('release') or {}).get('status') == 'broadcast', by_id.get(ft_fm, {}).get('release'))
    # Restore the default cadence for the remaining sections.
    setting({'checkCadenceSeconds': 60})
    delete_all_txs()

    # --- 7. vacation does not freeze the new types ---
    # A set-date tx still fires during vacation.
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': None})
    check('7 vacation: vacation mode on', s == 200, (s, r))
    s, r = add_tx('V setdate', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 110800, trigger_confirmed=True)
    v_sd = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    check('7 vacation: set-date tx still broadcasts during vacation',
          s == 200 and res.get(v_sd, {}).get('action') == 'broadcast', res.get(v_sd))
    s, r = req('PUT', '/api/settings', {'vacationMode': False, 'vacationUntil': None})
    check('7 vacation: vacation mode off', s == 200, (s, r))
    delete_all_txs()

    # --- 8. existing triggers still work (smoke) ---------------------
    s, r = add_tx('S checkin', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 110900)
    check('8 smoke: check-in tx accepted', s == 201, (s, r))
    s, r = add_tx('S price', {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 200000}}, 110902)
    check('8 smoke: price tx accepted', s == 201, (s, r))
    s, r = add_tx('S utxo', {'type': 'utxo', 'params': {'outpoint': SECOND + ':1', 'condition': 'spent', 'confirmations': 1}}, 110904)
    check('8 smoke: utxo tx accepted', s == 201, (s, r))
    s, r = add_tx('S manual', {'type': 'manual', 'params': {}}, 110906)
    check('8 smoke: manual tx accepted', s == 201, (s, r))
    s, r, res = release_results()
    check('8 smoke: none of the four broadcasts (nothing due)',
          all(res.get(t, {}).get('action') != 'broadcast' for t in res), res)
    delete_all_txs()

    # --- 48. date triggers fire only on a verified device clock ---
    # The stubs' Date header sets the node time. A due date trigger is held
    # (reason on its card) while this device is off by more than 10 minutes
    # either way, or while no node has answered (unverified, fails closed);
    # once the clocks agree it fires.
    delete_all_txs()
    def skew48(seconds):
        for b in (STUB_BASE_P, STUB_BASE_S):
            req('POST', '/__test__/date-offset', {'seconds': seconds}, base=b)
        req('POST', '/api/__test__/clear-caches', {'only': ['clock', 'nodeTip', 'price']})
    def held48(tx_id):
        t = state_tx(tx_id) or {}
        return t.get('broadcasted') is None and (t.get('triggerStatus') or {}).get('status') == 'held', (t.get('triggerStatus'), t.get('broadcasted'))
    skew48(-7200)
    s, r = add_tx('Clock 48', {'type': 'setdate', 'params': {'fireAt': iso_ago(minutes=5)}}, 111300, trigger_confirmed=True)
    c48 = r['tx']['id'] if s == 201 else None
    check('48 clock: a set-date tx already due adds', s == 201, (s, r))
    s, r, res = release_results()
    ok48, d48 = held48(c48)
    check('48 clock: device 2 hours ahead — the due set-date tx is held, not broadcast', ok48, d48)
    check('48 clock: its card says the device clock is 2 hours ahead',
          "clock is 2 hours ahead" in ((state_tx(c48) or {}).get('triggerStatus') or {}).get('reason', ''), d48)
    skew48(7200)
    s, r, res = release_results()
    ok48, d48 = held48(c48)
    check('48 clock: device 2 hours behind — still held, and the card says behind',
          ok48 and "clock is 2 hours behind" in ((state_tx(c48) or {}).get('triggerStatus') or {}).get('reason', ''), d48)
    # A past-due check-in is held the same way (seeded two days old; the
    # restart starts unverified, asks the node, and finds the skew).
    delete_all_txs()
    s, r = add_tx('Clock 48 checkin', {'type': 'checkin', 'params': {'thresholdDays': 1}}, 111302, trigger_confirmed=True)
    k48 = r['tx']['id'] if s == 201 else None
    def seed48():
        stj = load_state_file()
        stj['checkin']['lastCheckinAt'] = iso_ago(days=2)
        save_state_file(stj)
    skew48(-7200)
    check('48 clock: restarted with a 2-day-old check-in and the device 2 hours ahead', restart(before_start=seed48))
    s, r, res = release_results()
    ok48, d48 = held48(k48)
    check('48 clock: the past-due check-in tx is held too', ok48, d48)
    # No node answers: the time cannot be checked, so a due date trigger is
    # held (fails closed).
    delete_all_txs()
    skew48(0)
    req('PUT', '/api/settings', {'primaryApiUrl': 'http://127.0.0.1:18199', 'secondaryEnabled': False})
    req('POST', '/api/__test__/clear-caches', {'only': ['clock']})
    s, r = add_tx('Clock 48 unverified', {'type': 'setdate', 'params': {'fireAt': iso_ago(minutes=5)}}, 111304, trigger_confirmed=True)
    u48 = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    ok48, d48 = held48(u48)
    check('48 clock: no node reachable — the due set-date tx is held (time unverified)',
          ok48 and 'could not be checked' in ((state_tx(u48) or {}).get('triggerStatus') or {}).get('reason', ''), d48)
    req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P, 'secondaryEnabled': True})
    req('POST', '/api/__test__/clear-caches', {'only': ['clock']})
    s, r, res = release_results()
    check('48 clock: once a node answers with the right time, it fires',
          res.get(u48, {}).get('action') == 'broadcast' or ((state_tx(u48) or {}).get('release') or {}).get('status') == 'broadcast',
          (res.get(u48), (state_tx(u48) or {}).get('release')))
    delete_all_txs()
    # 49 Hide BTC amounts: off by default with the eye button on and
    # Hide again after "never"; bad values are a 400; showing stamps
    # amountsShownAt (the Hide again after clock).
    s, st = req('GET', '/api/state')
    hs = st.get('settings', {})
    check('49 hide amounts: defaults are shown, eye button on, never hide again',
          hs.get('hideAmounts') is False and hs.get('amountsEyeButton') is True and hs.get('hideAgainMinutes') == 0, hs)
    s, r = req('PUT', '/api/settings', {'hideAmounts': 'yes'})
    check('49 hide amounts: a non-boolean hideAmounts is a 400', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'amountsEyeButton': 1})
    check('49 hide amounts: a non-boolean amountsEyeButton is a 400', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'hideAgainMinutes': 7})
    check('49 hide amounts: hideAgainMinutes must be 0, 1, 5, 15 or 60', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'hideAmounts': True})
    s2, st = req('GET', '/api/state')
    check('49 hide amounts: hiding is saved', s == 200 and st.get('settings', {}).get('hideAmounts') is True, (s, r))
    s, r = req('PUT', '/api/settings', {'hideAmounts': False, 'hideAgainMinutes': 5})
    s2, st = req('GET', '/api/state')
    hs = st.get('settings', {})
    check('49 hide amounts: showing again stamps when, for Hide again after',
          s == 200 and hs.get('hideAmounts') is False and hs.get('hideAgainMinutes') == 5 and isinstance(hs.get('amountsShownAt'), str), hs)
    req('PUT', '/api/settings', {'hideAmounts': False, 'amountsEyeButton': True, 'hideAgainMinutes': 0})
