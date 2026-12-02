"""API suite: the grace period. Its settings and validation, when a gap
starts one, how it holds every trigger type and what would fire now,
resume and expiry, the on/off toggle, the check-in hold, restore, and the
add gate against the evaluator under grace and vacation."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def run():
    # --- 18. grace period for all triggers ---
    # Back online after more than graceOfflineDays (default 7), every
    # trigger type is paused for graceDurationDays (default 7, null =
    # until resumed), even one that becomes true during the grace.
    # Afterwards triggers evaluate normally. A check-in does not clear
    # it.
    s, st = req('GET', '/api/state')
    check('18 grace settings default to graceOfflineDays 7 and graceDurationDays 7',
          st.get('settings', {}).get('graceOfflineDays') == 7
          and st.get('settings', {}).get('graceDurationDays') == 7,
          st.get('settings'))
    check('18 no grace active on a fresh state (grace is null on /api/state)',
          st.get('grace') is None, st.get('grace'))
    s, stat = req('GET', '/api/status')
    check('18 /api/status does NOT carry a grace field (the grace lives on /api/state only)',
          'grace' not in stat, [k for k in stat.keys() if 'grace' in k.lower()])
    # Settings validation: only the dropdown values are
    # accepted; anything else is a 400.
    for bad_off in (5, 0, 31, '7'):
        s, r = req('PUT', '/api/settings', {'graceOfflineDays': bad_off})
        check('18 graceOfflineDays %r is a 400' % (bad_off,),
              s == 400 and 'graceOfflineDays' in (r.get('error') or ''), (s, r))
    for bad_dur in (5, 31, '7'):
        s, r = req('PUT', '/api/settings', {'graceDurationDays': bad_dur})
        check('18 graceDurationDays %r is a 400' % (bad_dur,),
              s == 400 and 'graceDurationDays' in (r.get('error') or ''), (s, r))
    s, r = req('PUT', '/api/settings', {'graceOfflineDays': 3, 'graceDurationDays': 14})
    check('18 graceOfflineDays 3 + graceDurationDays 14 save (200)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 saved grace settings read back (3 / 14)',
          st['settings']['graceOfflineDays'] == 3 and st['settings']['graceDurationDays'] == 14,
          st['settings'])
    s, r = req('PUT', '/api/settings', {'graceOfflineDays': 7, 'graceDurationDays': 7})
    check('18 grace settings restored to 7 / 7', s == 200, (s, r))
    s, r = req('PUT', '/api/settings', {'graceDurationDays': None})
    check('18 graceDurationDays null (indefinite) is valid', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 graceDurationDays reads back as null',
          st['settings'].get('graceDurationDays') is None, st['settings'])
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 7})
    check('18 graceDurationDays restored to 7', s == 200, (s, r))
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 0})
    check('18 graceDurationDays 0 (off, back-compat) is valid (0.8.8)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 graceDurationDays reads back as 0',
          st['settings'].get('graceDurationDays') == 0, st['settings'])
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 7})
    check('18 graceDurationDays restored to 7 after the 0 check', s == 200, (s, r))

    # A holding price rule, an unspent UTXO rule and a check-in rule,
    # all armed.
    restart()
    delete_all_txs()
    set_price(98200)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200001), 'label': 'Grace Price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}},
                                            'triggerConfirmed': True})
    check('18 the holding price tx adds (triggerConfirmed)', s == 201, (s, r))
    txg_price = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200002), 'label': 'Grace UTXO',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': SECOND + ':0'}}})
    check('18 the UTXO tx adds (outpoint unspent)', s == 201, (s, r))
    txg_utxo = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200003), 'label': 'Grace Check-in',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    check('18 the check-in tx adds', s == 201, (s, r))
    txg_ck = r['tx']['id'] if s == 201 else None
    # 6 days offline is within the 7-day threshold: no grace.
    set_clock(0, 6)
    s, st = req('GET', '/api/state')
    check('18 no grace when the offline gap (6d) is within the threshold (7d)',
          st.get('grace') is None, st.get('grace'))
    s, stat = req('GET', '/api/status')
    check('18 /api/status agrees — no grace field at a 6-day gap',
          'grace' not in stat, [k for k in stat.keys() if 'grace' in k.lower()])
    # 8 days offline sets the grace on the next read; the check-in
    # rule is on track but still held.
    set_clock(0, 8)
    s, st = req('GET', '/api/state')
    g = st.get('grace') or {}
    check('18 a grace sets when the offline gap (8d) exceeds the threshold (7d)',
          g.get('active') is True and g.get('indefinite') is False and g.get('offlineGapDays') == 8, g)
    gu = g.get('graceUntil')
    check('18 graceUntil is ~7 days out (the default duration)',
          bool(gu) and abs((datetime.fromisoformat(gu.replace('Z', '+00:00'))
                            - datetime.now(timezone.utc)).total_seconds() - 7 * 86400) < 180,
          gu)
    s, stat = req('GET', '/api/status')
    check('18 /api/status stays grace-free even while a grace is active',
          'grace' not in stat, [k for k in stat.keys() if 'grace' in k.lower()])
    # The UTXO (SECOND:0, since the txs themselves spend FINNEY:1) is
    # now spent and the price holds: both held by the grace.
    set_outspend(SECOND, 0, 899999)
    s, rc, res = release_results()
    check('18 the holding price tx does NOT fire during the grace (skipped, status grace)',
          res.get(txg_price, {}).get('action') == 'skipped'
          and res.get(txg_price, {}).get('triggerStatus') == 'grace',
          res.get(txg_price))
    check('18 the spent UTXO tx does NOT fire during the grace (skipped, status grace)',
          res.get(txg_utxo, {}).get('action') == 'skipped'
          and res.get(txg_utxo, {}).get('triggerStatus') == 'grace',
          res.get(txg_utxo))
    check('18 the check-in tx IS held by the grace too (skipped, status grace)',
          res.get(txg_ck, {}).get('action') == 'skipped'
          and res.get(txg_ck, {}).get('triggerStatus') == 'grace',
          res.get(txg_ck))
    check('18 neither tx broadcasted during the grace',
          (state_tx(txg_price) or {}).get('broadcasted') is None
          and (state_tx(txg_utxo) or {}).get('broadcasted') is None,
          ((state_tx(txg_price) or {}).get('broadcasted'), (state_tx(txg_utxo) or {}).get('broadcasted')))
    # Grace card: of three held txs only the price tx would fire now
    # (warm price cache). The UTXO tx would not (its rule reads its
    # stored slice), nor the check-in tx (fresh clock). 1 of 3.
    s, st = req('GET', '/api/state')
    wf1 = {t.get('id'): (t.get('triggerStatus') or {}).get('wouldFire') for t in st.get('bitcoin', {}).get('txs', [])}
    check('18 wouldFire: the holding price tx would fire (warm price cache, 98200 >= 90000)',
          wf1.get(txg_price) is True, wf1.get(txg_price))
    check('18 wouldFire: the spent UTXO tx would NOT fire (no stored slice — the spend landed after its last evaluation)',
          wf1.get(txg_utxo) is False, wf1.get(txg_utxo))
    # Saving new grace settings does NOT change an active
    # grace (it keeps the duration it was created with).
    gu_before = (req('GET', '/api/state')[1].get('grace') or {}).get('graceUntil')
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 30})
    check('18 saving a new grace duration (30d) is a 200', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 the active grace keeps its original graceUntil after the settings change',
          (st.get('grace') or {}).get('graceUntil') == gu_before, st.get('grace'))
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 7})
    check('18 grace duration restored to 7', s == 200, (s, r))
    # Checking in does NOT clear the grace.
    s, r = req('POST', '/api/checkin', {})
    check('18 a check-in lands (200)', s == 200 and r.get('ok') is True, (s, r))
    s, st = req('GET', '/api/state')
    check('18 the grace is still active after a check-in',
          (st.get('grace') or {}).get('active') is True, st.get('grace'))
    check('18 the grace keeps its original graceUntil after a check-in',
          (st.get('grace') or {}).get('graceUntil') == gu_before, st.get('grace'))
    # Resume clears the grace; a second resume is a no-op 200.
    s, r = req('POST', '/api/grace/resume', {})
    check('18 POST /api/grace/resume clears the grace (200, grace null)',
          s == 200 and r.get('ok') is True and r.get('grace') is None, (s, r))
    s, st = req('GET', '/api/state')
    check('18 the grace is gone after resume', st.get('grace') is None, st.get('grace'))
    s, r = req('POST', '/api/grace/resume', {})
    check('18 a second resume is a no-op 200 (grace still null)',
          s == 200 and r.get('ok') is True and r.get('grace') is None, (s, r))
    # An indefinite grace (duration null) stays active until resumed.
    s, r = req('PUT', '/api/settings', {'graceDurationDays': None})
    check('18 grace duration set to null (indefinite)', s == 200, (s, r))
    set_clock(0, 8)
    s, st = req('GET', '/api/state')
    g = st.get('grace') or {}
    check('18 an indefinite grace sets (graceUntil null, indefinite true, 8 days offline)',
          g.get('active') is True and g.get('indefinite') is True
          and g.get('graceUntil') is None and g.get('offlineGapDays') == 8, g)
    s, r = req('POST', '/api/grace/resume', {})
    check('18 resume clears the indefinite grace',
          s == 200 and r.get('ok') is True and r.get('grace') is None, (s, r))
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 7})
    check('18 grace duration restored to 7', s == 200, (s, r))
    # After the grace expires (seeded an hour ago, fresh
    # lastOnlineAt), triggers fire normally.
    restart()
    set_price(98200)
    stj = load_state_file()
    stj['grace'] = {'graceUntil': iso_ago(hours=1), 'triggeredAt': iso_ago(days=8), 'offlineGapDays': 8}
    stj['checkin']['lastOnlineAt'] = iso_now()
    stj['checkin']['lastCheckinAt'] = iso_now()
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    check('18 an expired grace reads as no grace (grace null)',
          st.get('grace') is None, st.get('grace'))
    # The startup tick already fired both; the release check finds
    # them broadcast.
    pg = state_tx(txg_price)
    ug = state_tx(txg_utxo)
    check('18 after expiry the startup tick fired the holding price tx',
          ((pg or {}).get('release') or {}).get('status') == 'broadcast', (pg or {}).get('release'))
    check('18 after expiry the startup tick fired the spent UTXO tx',
          ((ug or {}).get('release') or {}).get('status') == 'broadcast', (ug or {}).get('release'))
    s, rc, res = release_results()
    check('18 after expiry the release check finds the price tx already broadcast',
          res.get(txg_price, {}).get('action') == 'skipped' and res.get(txg_price, {}).get('reason') == 'already broadcast', res.get(txg_price))
    check('18 after expiry the release check finds the UTXO tx already broadcast',
          res.get(txg_utxo, {}).get('action') == 'skipped' and res.get(txg_utxo, {}).get('reason') == 'already broadcast', res.get(txg_utxo))
    check('18 the check-in tx does NOT broadcast (clock fresh, not due)',
          res.get(txg_ck, {}).get('action') == 'skipped', res.get(txg_ck))
    # Clear the SECOND:0 override so the next UTXO tx is unspent when
    # added.
    set_outspend(SECOND, 0, None)
    # A due check-in tx is held by the grace like the others, then
    # broadcasts once resumed.
    restart()
    delete_all_txs()
    set_price(98200)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200011), 'label': 'Grace Price 2',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}},
                                            'triggerConfirmed': True})
    check('18 the second holding price tx adds', s == 201, (s, r))
    txg_price2 = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200012), 'label': 'Grace UTXO 2',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': SECOND + ':0'}}})
    check('18 the second UTXO tx adds (outpoint unspent)', s == 201, (s, r))
    txg_utxo2 = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 200013), 'label': 'Grace Check-in 2',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    check('18 the second check-in tx adds', s == 201, (s, r))
    txg_ck2 = r['tx']['id'] if s == 201 else None
    set_outspend(SECOND, 0, 899999)
    set_clock(36, 8)
    s, st = req('GET', '/api/state')
    check('18 the grace sets again on the 8-day gap',
          (st.get('grace') or {}).get('active') is True, st.get('grace'))
    s, rc, res = release_results()
    check('18 the due check-in tx is held by the grace too (skipped, status grace)',
          res.get(txg_ck2, {}).get('action') == 'skipped'
          and res.get(txg_ck2, {}).get('triggerStatus') == 'grace',
          res.get(txg_ck2))
    check('18 the second price tx is held by the grace (skipped, status grace)',
          res.get(txg_price2, {}).get('action') == 'skipped'
          and res.get(txg_price2, {}).get('triggerStatus') == 'grace',
          res.get(txg_price2))
    check('18 the second UTXO tx is held by the grace (skipped, status grace)',
          res.get(txg_utxo2, {}).get('action') == 'skipped'
          and res.get(txg_utxo2, {}).get('triggerStatus') == 'grace',
          res.get(txg_utxo2))
    check('18 the due check-in tx did NOT broadcast during the grace',
          (state_tx(txg_ck2) or {}).get('broadcasted') is None, (state_tx(txg_ck2) or {}).get('broadcasted'))
    # Grace card: 2 of 3 would fire (the holding price and the past-
    # due check-in); the UTXO tx's slice was never written.
    s, st = req('GET', '/api/state')
    wf2 = {t.get('id'): (t.get('triggerStatus') or {}).get('wouldFire') for t in st.get('bitcoin', {}).get('txs', [])}
    check('18 wouldFire: the second holding price tx would fire (warm price cache)',
          wf2.get(txg_price2) is True, wf2.get(txg_price2))
    check('18 wouldFire: the second spent UTXO tx would NOT fire (no stored slice)',
          wf2.get(txg_utxo2) is False, wf2.get(txg_utxo2))
    # Resume: the check-in tx broadcasts. Clear the outspend cache
    # first (it still says unspent).
    s, r = req('POST', '/api/grace/resume', {})
    check('18 resumed after the held check-in leg', s == 200, (s, r))
    s, r = req('POST', '/api/__test__/clear-caches', {'only': ['outspend']})
    check('18 outspend cache cleared after the resume', s == 200 and r.get('ok') is True, (s, r))
    s, rc, res = release_results()
    check('18 the due check-in tx broadcasts once the grace is resumed',
          s == 200 and res.get(txg_ck2, {}).get('action') == 'broadcast', res.get(txg_ck2))
    check('18 the second price tx broadcasts once the grace is resumed',
          s == 200 and res.get(txg_price2, {}).get('action') == 'broadcast', res.get(txg_price2))
    check('18 the second UTXO tx broadcasts once the grace is resumed',
          s == 200 and res.get(txg_utxo2, {}).get('action') == 'broadcast', res.get(txg_utxo2))
    # Re-seed an active grace for the restore section (the restore
    # must drop it).
    stj = load_state_file()
    stj['grace'] = {'graceUntil': (datetime.now(timezone.utc) + timedelta(days=6)).isoformat().replace('+00:00', 'Z'),
                    'triggeredAt': iso_ago(days=1), 'offlineGapDays': 8}
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    check('18 an active grace is seeded again for the restore leg',
          (st.get('grace') or {}).get('active') is True, st.get('grace'))
    # Restore carries the grace settings and price sources (older
    # backups get the defaults); an active grace does not ride along,
    # since a restore counts as a check-in.
    s, r = req('PUT', '/api/settings', {'graceOfflineDays': 14, 'graceDurationDays': 30,
                                        'priceSources': {'source1': 'kraken', 'source2': 'bitstamp'}})
    check('18 restore: non-default grace + price-source settings save', s == 200, (s, r))
    s, bak = req('POST', '/api/backup', {})
    check('18 restore: the backup carries the grace settings (14 / 30)',
          bak.get('state', {}).get('settings', {}).get('graceOfflineDays') == 14
          and bak.get('state', {}).get('settings', {}).get('graceDurationDays') == 30,
          bak.get('state', {}).get('settings'))
    check('18 restore: the backup carries the price sources (kraken / bitstamp)',
          bak.get('state', {}).get('settings', {}).get('priceSources') == {'source1': 'kraken', 'source2': 'bitstamp'},
          bak.get('state', {}).get('settings', {}).get('priceSources'))
    check('18 restore: the backup carries the ACTIVE grace (it is set now)',
          (bak.get('state', {}).get('grace') or {}).get('graceUntil') is not None,
          bak.get('state', {}).get('grace'))
    s, r = req('POST', '/api/restore', bak)
    check('18 restore: the restore lands', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 restore: the grace settings ride along (14 / 30)',
          st['settings']['graceOfflineDays'] == 14 and st['settings']['graceDurationDays'] == 30,
          st['settings'])
    check('18 restore: the price sources ride along (kraken / bitstamp)',
          st['settings'].get('priceSources') == {'source1': 'kraken', 'source2': 'bitstamp'},
          st['settings'].get('priceSources'))
    check('18 restore: the ACTIVE grace does NOT ride along (grace null — the restore counts as a check-in)',
          st.get('grace') is None, st.get('grace'))
    # A backup with an invalid grace setting rejects the
    # whole restore (400), like a bad node URL.
    bad = json.loads(json.dumps(bak))
    bad['state']['settings']['graceOfflineDays'] = 5
    s, r = req('POST', '/api/restore', bad)
    check('18 restore: a backup with graceOfflineDays 5 is a 400',
          s == 400 and 'graceOfflineDays' in (r.get('error') or ''), (s, r))
    bad = json.loads(json.dumps(bak))
    bad['state']['settings']['graceDurationDays'] = 5
    s, r = req('POST', '/api/restore', bad)
    check('18 restore: a backup with graceDurationDays 5 is a 400',
          s == 400 and 'graceDurationDays' in (r.get('error') or ''), (s, r))
    bad = json.loads(json.dumps(bak))
    bad['state']['settings']['priceSources'] = {'source1': 'kraken', 'source2': 'kraken'}
    s, r = req('POST', '/api/restore', bad)
    check('18 restore: a backup with identical price sources is a 400',
          s == 400 and 'price sources must be different' in (r.get('error') or ''), (s, r))
    # A backup from before 0.8.0 (no grace settings, no
    # priceSources) restores as the defaults.
    old = json.loads(json.dumps(bak))
    del old['state']['settings']['graceOfflineDays']
    del old['state']['settings']['graceDurationDays']
    del old['state']['settings']['priceSources']
    s, r = req('POST', '/api/restore', old)
    check('18 restore: a pre-0.8.0 backup (no grace/price-source settings) lands', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 restore: a pre-0.8.0 backup restores the grace defaults (7 / 7)',
          st['settings']['graceOfflineDays'] == 7 and st['settings']['graceDurationDays'] == 7,
          st['settings'])
    check('18 restore: a pre-0.8.0 backup restores the price-source defaults (coingecko / coinbase)',
          st['settings'].get('priceSources') == {'source1': 'coingecko', 'source2': 'coinbase'},
          st['settings'].get('priceSources'))
    # Cleanup: resume, clear overrides, reset price and grace
    # settings, fresh clock, no txs.
    s, r = req('POST', '/api/grace/resume', {})
    check('18 cleanup: resume is a 200', s == 200, (s, r))
    set_outspend(SECOND, 0, None)
    set_price(98200)
    setting({'graceOfflineDays': 7, 'graceDurationDays': 7})
    set_clock(0, 0)
    delete_all_txs()

    # --- 6. grace holds the new types too ---
    # With an active grace, already-satisfied block-height, set-date
    # and fee-market txs are held, then fire once resumed. A check-in
    # tx is held too, and stays on track after (its clock is fresh).
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6 grace: check-in lands so the clock is fresh for the add', s == 200 and r.get('ok') is True, r)
    check('6 grace: app restarted with an active grace', restart_after_gap(10))
    s, st = req('GET', '/api/state')
    check('6 grace: the grace is active', st.get('grace', {}).get('active') is True, st.get('grace'))
    s, r = add_tx('G blockheight', {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 1000}}, 110700, trigger_confirmed=True)
    g_bh = r['tx']['id'] if s == 201 else None
    s, r = add_tx('G setdate', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 110702, trigger_confirmed=True)
    g_sd = r['tx']['id'] if s == 201 else None
    s, r = add_tx('G feemarket', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}, 110704, trigger_confirmed=True)
    g_fm = r['tx']['id'] if s == 201 else None
    s, r = add_tx('G checkin', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 110706)
    g_ck = r['tx']['id'] if s == 201 else None
    check('6 grace: four txs added (block-height, set-date, fee-market, check-in)', g_bh and g_sd and g_fm and g_ck, (g_bh, g_sd, g_fm, g_ck))
    s, r, res = release_results()
    for gid, name in ((g_bh, 'block-height'), (g_sd, 'set-date'), (g_fm, 'fee-market'), (g_ck, 'check-in')):
        check('6 grace: %s tx is held during the grace (skipped, status grace)' % name,
              s == 200 and res.get(gid, {}).get('action') == 'skipped' and res.get(gid, {}).get('triggerStatus') == 'grace', res.get(gid))
    # Resumed: the satisfied txs fire on the next check; the check-in
    # tx stays staged (fresh clock).
    s, r = req('POST', '/api/grace/resume', {})
    check('6 grace: resumed', s == 200, (s, r))
    s, r, res = release_results()
    for gid, name in ((g_bh, 'block-height'), (g_sd, 'set-date'), (g_fm, 'fee-market')):
        check('6 grace: %s tx broadcasts once the grace is resumed' % name,
              s == 200 and res.get(gid, {}).get('action') == 'broadcast', res.get(gid))
    check('6 grace: the check-in tx stays staged after resume (clock fresh, on-track)',
          s == 200 and res.get(g_ck, {}).get('action') == 'skipped' and res.get(g_ck, {}).get('triggerStatus') == 'on-track', res.get(g_ck))
    delete_all_txs()

    # --- 6b. grace on/off toggle ---
    # graceEnabled false means no grace at all. A stored duration of 0
    # still means off (old state loads as graceEnabled false); 2 is
    # not an offered duration, and a non-boolean flag is a 400.
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 2})
    check('6b grace off: duration 2 rejected (400)', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 0})
    check('6b grace off: duration 0 saved', s == 200, (s, r))
    check('6b grace off: app restarted after a 10-day gap', restart_after_gap(10))
    s, st = req('GET', '/api/state')
    check('6b grace off: no grace is set despite the gap (duration 0)', st.get('grace') is None, st.get('grace'))
    s, r = add_tx('G0 setdate', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 110706, trigger_confirmed=True)
    g0_sd = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    check('6b grace off: set-date tx broadcasts with the grace disabled',
          s == 200 and res.get(g0_sd, {}).get('action') == 'broadcast', res.get(g0_sd))
    delete_all_txs()
    # The toggle itself: a non-boolean is a 400; false means no
    # grace even with a normal duration, and due txs fire.
    s, r = req('PUT', '/api/settings', {'graceEnabled': 'yes'})
    check('6b grace toggle: non-boolean graceEnabled rejected (400)', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'graceEnabled': False})
    check('6b grace toggle: graceEnabled false saved', s == 200, (s, r))
    check('6b grace toggle: app restarted after a 10-day gap', restart_after_gap(10))
    s, st = req('GET', '/api/state')
    check('6b grace toggle: no grace is set despite the gap (toggle off)', st.get('grace') is None, st.get('grace'))
    s, r = add_tx('G1 setdate', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 110708, trigger_confirmed=True)
    g1_sd = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    check('6b grace toggle: set-date tx broadcasts with the toggle off',
          s == 200 and res.get(g1_sd, {}).get('action') == 'broadcast', res.get(g1_sd))
    delete_all_txs()
    # Toggle back on: a 10-day gap sets a grace again. Then restore
    # the defaults.
    s, r = req('PUT', '/api/settings', {'graceDurationDays': 7, 'graceEnabled': True})
    check('6b grace toggle: duration 7 + toggle on saved', s == 200, (s, r))
    check('6b grace toggle: app restarted after a 10-day gap', restart_after_gap(10))
    s, st = req('GET', '/api/state')
    check('6b grace toggle: grace is set again with the toggle on', st.get('grace', {}).get('active') is True, st.get('grace'))
    # Resume to clear it for the remaining sections (resume also
    # refreshes lastOnlineAt, so no grace re-sets on the next read).
    s, r = req('POST', '/api/grace/resume', {})
    check('6b grace toggle: resumed to clear the grace', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('6b grace toggle: grace cleared after resume', st.get('grace') is None, st.get('grace'))
    delete_all_txs()

    # --- 6c. the check-in hold is the grace ---
    # A past-due check-in rule is held by the grace like any rule and
    # fires when it ends; with the toggle off it fires on schedule. A
    # stored heldUntil is refused (pre-0.8.20), and a backup carrying one
    # still restores.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6c unify: check-in lands so the clock is fresh for the add', s == 200 and r.get('ok') is True, r)
    s, r = add_tx('U checkin', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 110710)
    u_ck = r['tx']['id'] if s == 201 else None
    check('6c unify: the past-due check-in tx adds', s == 201, (s, r))
    check('6c unify: app restarted with a 10-day gap and a 40-day-old clock', restart_after_gap(10, lastCheckinAt=iso_ago(days=40)))
    s, st = req('GET', '/api/state')
    check('6c unify: the grace is active', st.get('grace', {}).get('active') is True, st.get('grace'))
    check('6c unify: no heldUntil anywhere in the served check-in state',
          'heldUntil' not in st.get('checkin', {}), st.get('checkin'))
    s, r, res = release_results()
    check('6c unify: the past-due check-in tx is held during the grace (skipped, status grace)',
          s == 200 and res.get(u_ck, {}).get('action') == 'skipped' and res.get(u_ck, {}).get('triggerStatus') == 'grace', res.get(u_ck))
    check('6c unify: nothing broadcasted during the grace',
          (state_tx(u_ck) or {}).get('broadcasted') is None, (state_tx(u_ck) or {}).get('broadcasted'))
    # Resume: the past-due check-in fires on the next check.
    s, r = req('POST', '/api/grace/resume', {})
    check('6c unify: resumed', s == 200, (s, r))
    s, r, res = release_results()
    check('6c unify: the past-due check-in tx broadcasts once the grace is resumed',
          s == 200 and res.get(u_ck, {}).get('action') == 'broadcast', res.get(u_ck))
    delete_all_txs()
    # Expiry: a seeded expired grace reads as no grace, and a
    # past-due check-in fires on the startup tick.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6c unify: check-in lands so the clock is fresh for the expired-grace add', s == 200 and r.get('ok') is True, r)
    s, r = add_tx('U checkin expired', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 110712)
    ux_ck = r['tx']['id'] if s == 201 else None
    check('6c unify: the expired-grace check-in tx adds', s == 201, (s, r))
    stj = load_state_file()
    stj['grace'] = {'graceUntil': iso_ago(hours=1), 'triggeredAt': iso_ago(days=8), 'offlineGapDays': 8}
    stj['checkin']['lastOnlineAt'] = iso_ago()
    stj['checkin']['lastCheckinAt'] = iso_ago(days=40)
    save_state_file(stj)
    check('6c unify: app restarted with an expired grace and a 40-day-old clock', restart())
    s, st = req('GET', '/api/state')
    check('6c unify: an expired grace reads as no grace (grace null)',
          st.get('grace') is None, st.get('grace'))
    check('6c unify: the startup tick fired the past-due check-in tx after expiry',
          ((state_tx(ux_ck) or {}).get('release') or {}).get('status') == 'broadcast', (state_tx(ux_ck) or {}).get('release'))
    delete_all_txs()
    # Toggle off: no grace at all — a past-due check-in fires
    # on schedule (the startup tick broadcasts it).
    s, r = req('PUT', '/api/settings', {'graceEnabled': False})
    check('6c unify: toggle off saved', s == 200, (s, r))
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6c unify: check-in lands so the clock is fresh for the toggle-off add', s == 200 and r.get('ok') is True, r)
    s, r = add_tx('U checkin off', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 110714)
    uo_ck = r['tx']['id'] if s == 201 else None
    check('6c unify: the toggle-off check-in tx adds', s == 201, (s, r))
    check('6c unify: app restarted with the toggle off, a 10-day gap, a 40-day-old clock', restart_after_gap(10, lastCheckinAt=iso_ago(days=40)))
    s, st = req('GET', '/api/state')
    check('6c unify: no grace is set with the toggle off', st.get('grace') is None, st.get('grace'))
    check('6c unify: the startup tick fired the past-due check-in tx with the toggle off',
          ((state_tx(uo_ck) or {}).get('release') or {}).get('status') == 'broadcast', (state_tx(uo_ck) or {}).get('release'))
    delete_all_txs()
    s, r = req('PUT', '/api/settings', {'graceEnabled': True})
    check('6c unify: toggle restored to on', s == 200, (s, r))
    # A stored heldUntil is from before 0.8.20: refused with the upgrade
    # message, then put back.
    stj = load_state_file()
    stj['checkin']['heldUntil'] = iso_in(days=12)
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    check('6c unify: a stored heldUntil is refused as pre-0.8.20 data',
          s == 500 and 'older than 0.8.20' in (st.get('error') or ''), (s, st))
    del stj['checkin']['heldUntil']
    save_state_file(stj)
    # A backup carrying a heldUntil (even garbage) restores, without
    # it.
    s, bak = req('POST', '/api/backup', {})
    check('6c unify: backup fetched', s == 200 and 'state' in bak, (s, list(bak.keys()) if isinstance(bak, dict) else bak))
    bak['state']['checkin']['heldUntil'] = 'not-a-date'
    s, r = req('POST', '/api/restore', bak)
    check('6c unify: a backup with a garbage heldUntil restores (200, accept-and-drop)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('6c unify: the restored state carries no heldUntil',
          'heldUntil' not in st.get('checkin', {}), st.get('checkin'))
    # Restore a fresh clock for the remaining sections.
    stj = load_state_file()
    stj['checkin']['lastOnlineAt'] = iso_ago()
    stj['checkin']['lastCheckinAt'] = iso_ago()
    save_state_file(stj)
    check('6c unify: check-in clock restored (restart)', restart())

    # --- 6e. one grace rule for every trigger type ---
    # Only an offline gap over the grace threshold (7 days) starts a grace;
    # a short check-in period does not start one sooner. A 30h outage with
    # a 1-day check-in leaves no grace, and the past-due tx fires.
    def delete_all_sets_e():
        s2, st2 = req('GET', '/api/state')
        for x in st2.get('bitcoin', {}).get('sets', []):
            req('DELETE', '/api/bitcoin/sets/' + x['id'], base=BASE)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6e short: check-in lands so the clock is fresh for the add', s == 200 and r.get('ok') is True, r)
    s, r = add_tx('E checkin 1d', {'type': 'checkin', 'params': {'thresholdDays': 1}}, 111200)
    e1 = r['tx']['id'] if s == 201 else None
    check('6e short: the 1-day check-in tx adds', s == 201, (s, r))
    def seed_e1():
        stj = load_state_file()
        stj['checkin']['lastOnlineAt'] = iso_ago(hours=30)
        stj['checkin']['lastCheckinAt'] = iso_ago(hours=30)
        save_state_file(stj)
    check('6e short: app restarted with a 30h gap and a 30h-old clock (1-day threshold)', restart(before_start=seed_e1))
    s, st = req('GET', '/api/state')
    check('6e short: NO grace — 30h is under the 7-day offline threshold, whatever the check-in period',
          st.get('grace') is None, st.get('grace'))
    s, r, res = release_results()
    check('6e short: the past-due 1-day check-in tx fires (not held)',
          ((state_tx(e1) or {}).get('release') or {}).get('status') == 'broadcast'
          or res.get(e1, {}).get('action') == 'broadcast', (res.get(e1), (state_tx(e1) or {}).get('release')))
    delete_all_txs()
    # (Legs 5 and 6, a stored heldUntil, are pre-0.8.20 data: refused.)
    delete_all_sets_e()
    # Restore a fresh clock for the remaining sections.
    stj = load_state_file()
    stj['checkin']['lastOnlineAt'] = iso_ago()
    stj['checkin']['lastCheckinAt'] = iso_ago()
    save_state_file(stj)
    check('6e short: check-in clock restored (restart)', restart())

    # --- 6d. grace card: would fire now ---
    # triggerStatus.wouldFire is each rule's raw condition without any
    # network call: check-in and set-date from the clock,
    # price/fee/height from warm caches or the stored slice, UTXO from
    # the stored slice only; manual and unknown never fire. Price and
    # fee are pinned first.
    delete_all_txs()
    check('6d wouldFire: caches cleared cold for a deterministic start', clear_caches())
    s, r = req('POST', '/__test__/price', {'usd': 98200}, base=STUB_BASE_P)
    check('6d wouldFire: stub price pinned to 98200', s == 200, (s, r))
    s, r = req('POST', '/__test__/fees', {'economyFee': 1}, base=STUB_BASE_P)
    check('6d wouldFire: stub fee pinned to 1 sat/vB', s == 200, (s, r))
    s, r = req('POST', '/__test__/outspend', {'txid': SECOND, 'vout': 0, 'blockHeight': 899999}, base=STUB_BASE_P)
    check('6d wouldFire: SECOND:0 driven to spent (2 confs)', s == 200, (s, r))
    # The spent UTXO tx first, alone and disarmed: an evaluation
    # writes 'due' without broadcasting. It stays disarmed (armed, it
    # would broadcast before a grace could hold it).
    s, r = add_tx('WF UTXO spent', {'type': 'utxo', 'params': {'outpoint': SECOND + ':0'}}, 111000, trigger_confirmed=True)
    check('6d wouldFire: the spent UTXO tx adds (triggerConfirmed)', s == 201, (s, r))
    wf_utxo_spent = r['tx']['id'] if s == 201 else None
    s, r = put_set(set_of(wf_utxo_spent), {'enabled': False})
    check('6d wouldFire: the spent UTXO tx is disarmed', s == 200, (s, r))
    s, r, res = release_results()
    check('6d wouldFire: the disarmed spent UTXO tx is skipped, not broadcast',
          res.get(wf_utxo_spent, {}).get('action') == 'skipped', res.get(wf_utxo_spent))
    check('6d wouldFire: the evaluation wrote its slice due',
          rule_slice(state_tx(wf_utxo_spent)).get('status') == 'due', rule_slice(state_tx(wf_utxo_spent)))
    # The rest, added with a fresh clock and no grace yet.
    s, r = add_tx('WF check-in due', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 111001)
    check('6d wouldFire: the check-in tx adds', s == 201, (s, r))
    wf_ck = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF price holding', {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}, 111002, trigger_confirmed=True)
    check('6d wouldFire: the holding price tx adds (triggerConfirmed)', s == 201, (s, r))
    wf_price = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF price not holding', {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 200000}}, 111003)
    check('6d wouldFire: the not-holding price tx adds', s == 201, (s, r))
    wf_price_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF setdate past', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}, 111004, trigger_confirmed=True)
    check('6d wouldFire: the past set-date tx adds (triggerConfirmed)', s == 201, (s, r))
    wf_sd = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF setdate future', {'type': 'setdate', 'params': {'fireAt': iso_in(days=1)}}, 111005)
    check('6d wouldFire: the future set-date tx adds', s == 201, (s, r))
    wf_sd_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF blockheight reached', {'type': 'blockheight', 'params': {'targetHeight': 899000}}, 111006, trigger_confirmed=True)
    check('6d wouldFire: the reached block-height tx adds (triggerConfirmed)', s == 201, (s, r))
    wf_bh = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF blockheight not reached', {'type': 'blockheight', 'params': {'targetHeight': 950000}}, 111007)
    check('6d wouldFire: the unreached block-height tx adds', s == 201, (s, r))
    wf_bh_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF UTXO unspent', {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}, 111008)
    check('6d wouldFire: the unspent UTXO tx adds', s == 201, (s, r))
    wf_utxo_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF feemarket met', {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'below'}}, 111009, trigger_confirmed=True)
    check('6d wouldFire: the met fee-market tx adds (triggerConfirmed)', s == 201, (s, r))
    wf_fm = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF feemarket unmet', {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'above'}}, 111010)
    check('6d wouldFire: the unmet fee-market tx adds', s == 201, (s, r))
    wf_fm_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF OR', {'op': 'OR', 'rules': [
        {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 200000}},
        {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}]}, 111011, trigger_confirmed=True)
    check('6d wouldFire: the OR set adds (triggerConfirmed)', s == 201, (s, r))
    wf_or = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF AND unmet', {'op': 'AND', 'rules': [
        {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}},
        {'type': 'setdate', 'params': {'fireAt': iso_in(days=1)}}]}, 111012)
    check('6d wouldFire: the unmet AND set adds', s == 201, (s, r))
    wf_and_no = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF AND met', {'op': 'AND', 'rules': [
        {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}},
        {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}]}, 111013, trigger_confirmed=True)
    check('6d wouldFire: the met AND set adds (triggerConfirmed)', s == 201, (s, r))
    wf_and = r['tx']['id'] if s == 201 else None
    s, r = add_tx('WF manual', {'type': 'manual', 'params': {}}, 111014)
    check('6d wouldFire: the manual tx adds', s == 201, (s, r))
    wf_manual = r['tx']['id'] if s == 201 else None
    # Backdate the clock 40 days and liveness 10 days, then restart:
    # the grace sets before any held rule evaluates.
    check('6d wouldFire: app restarted with a 10-day gap and a 40-day-old clock', restart_after_gap(10, lastCheckinAt=iso_ago(days=40)))
    s, st = req('GET', '/api/state')
    check('6d wouldFire: the grace is active', st.get('grace', {}).get('active') is True, st.get('grace'))
    def wf(tx_id):
        t = state_tx(tx_id)
        return (t or {}).get('triggerStatus', {}).get('wouldFire')
    # Cache-independent reads first: clock rules and stored
    # slices are exact whether or not a cache is warm.
    check('6d wouldFire: the past-due check-in tx would fire (live clock)', wf(wf_ck) is True, wf(wf_ck))
    check('6d wouldFire: the unspent UTXO tx would not fire (never evaluated)', wf(wf_utxo_no) is False, wf(wf_utxo_no))
    check('6d wouldFire: the spent UTXO tx would fire (stored slice due)', wf(wf_utxo_spent) is True, wf(wf_utxo_spent))
    check('6d wouldFire: the past set-date tx would fire (live clock)', wf(wf_sd) is True, wf(wf_sd))
    check('6d wouldFire: the future set-date tx would not fire', wf(wf_sd_no) is False, wf(wf_sd_no))
    check('6d wouldFire: the not-holding price tx would not fire', wf(wf_price_no) is False, wf(wf_price_no))
    check('6d wouldFire: the unmet fee-market tx would not fire', wf(wf_fm_no) is False, wf(wf_fm_no))
    check('6d wouldFire: the unreached block-height tx would not fire', wf(wf_bh_no) is False, wf(wf_bh_no))
    check('6d wouldFire: the manual tx would never fire', wf(wf_manual) is False, wf(wf_manual))
    check('6d wouldFire: the unmet AND set would not fire (one rule unmet)', wf(wf_and_no) is False, wf(wf_and_no))
    # Cold caches: price, fee and height read false until warm (no
    # claim without data). The OR set is true via its clock-exact set-
    # date rule; the AND set is false (price unreadable).
    check('6d wouldFire: caches cleared cold', clear_caches())
    s, st = req('GET', '/api/state')
    cold = {t.get('id'): (t.get('triggerStatus') or {}).get('wouldFire') for t in st.get('bitcoin', {}).get('txs', [])}
    check('6d wouldFire: the holding price tx reads false with a cold price cache', cold.get(wf_price) is False, cold.get(wf_price))
    check('6d wouldFire: the met fee-market tx reads false with a cold fee cache', cold.get(wf_fm) is False, cold.get(wf_fm))
    check('6d wouldFire: the reached block-height tx reads false with a cold tip cache', cold.get(wf_bh) is False, cold.get(wf_bh))
    check('6d wouldFire: the OR set reads true cold (its set-date rule is clock-exact)', cold.get(wf_or) is True, cold.get(wf_or))
    check('6d wouldFire: the met AND set reads false cold (its price rule is unreadable)', cold.get(wf_and) is False, cold.get(wf_and))
    # Warm each cache explicitly via the stateless trigger
    # gate (no state change, no evaluation) and re-read.
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}})
    check('6d wouldFire: the price gate warms the price cache', s == 200 and r.get('fire') is True, (s, r))
    check('6d wouldFire: the holding price tx reads true once the price cache is warm', wf(wf_price) is True, wf(wf_price))
    check('6d wouldFire: the met AND set reads true once its price rule is met', wf(wf_and) is True, wf(wf_and))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'feemarket', 'params': {'maxFeeRate': 5, 'direction': 'below'}}})
    check('6d wouldFire: the fee gate warms the fee cache', s == 200 and r.get('fire') is True, (s, r))
    check('6d wouldFire: the met fee-market tx reads true once the fee cache is warm', wf(wf_fm) is True, wf(wf_fm))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'blockheight', 'params': {'targetHeight': 899000}}})
    check('6d wouldFire: the block-height gate warms the tip cache', s == 200 and r.get('fire') is True, (s, r))
    check('6d wouldFire: the reached block-height tx reads true once the tip cache is warm', wf(wf_bh) is True, wf(wf_bh))
    # Checking in clears the check-in rule's wouldFire (the
    # clock is fresh again) but not the grace itself.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('6d wouldFire: a check-in lands', s == 200 and r.get('ok') is True, (s, r))
    check('6d wouldFire: the check-in tx reads false once the clock is fresh', wf(wf_ck) is False, wf(wf_ck))
    s, st = req('GET', '/api/state')
    check('6d wouldFire: the grace is still active after the check-in', st.get('grace', {}).get('active') is True, st.get('grace'))
    # Cold tip cache falls back to the stored slice: seed a 'due'
    # slice before boot; the grace keeps the startup tick from
    # overwriting it.
    def seed_bh_due():
        stj2 = load_state_file()
        for t in stj2.get('bitcoin', {}).get('txs', []):
            if t.get('id') == wf_bh_no:
                t = holder_of(stj2, wf_bh_no)
                t['triggerState'] = {'lastEvalAt': iso_ago(), 'status': 'due', 'reason': 'block 900,000 reached — firing',
                                     'lastPrice': None, 'lastPriceAt': None, 'lastOutspend': None, 'lastError': None,
                                     'lastTipHeight': 900000}
                break
        save_state_file(stj2)
    check('6d wouldFire: app restarted with a seeded due block-height slice', restart(before_start=seed_bh_due))
    s, st = req('GET', '/api/state')
    check('6d wouldFire: the grace is still active after the restart', st.get('grace', {}).get('active') is True, st.get('grace'))
    check('6d wouldFire: the seeded due slice survives the startup tick',
          rule_slice(state_tx(wf_bh_no)).get('status') == 'due', rule_slice(state_tx(wf_bh_no)))
    check('6d wouldFire: the stale due slice counts with a cold tip cache (fallback)', wf(wf_bh_no) is True, wf(wf_bh_no))
    # Cleanup: resume the grace, drop the txs, clear the stub
    # override, restore a fresh clock for the next sections.
    s, r = req('POST', '/api/grace/resume', {})
    check('6d wouldFire: resumed', s == 200, (s, r))
    delete_all_txs()
    s, r = req('POST', '/__test__/outspend', {'txid': SECOND, 'vout': 0, 'clear': True}, base=STUB_BASE_P)
    check('6d wouldFire: SECOND:0 override cleared', s == 200, (s, r))
    stj = load_state_file()
    stj['checkin']['lastOnlineAt'] = iso_ago()
    stj['checkin']['lastCheckinAt'] = iso_ago()
    save_state_file(stj)
    check('6d wouldFire: check-in clock restored (restart)', restart())

    # --- 16. gate vs evaluator under grace and vacation ---
    # The add gate answers the raw condition (it blocks an already-met
    # condition even while held); only the evaluator applies holds.
    # Price under a grace: the gate fires, the release does not
    # broadcast until resumed.
    s, r = add_tx('16 price grace', {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}, 116000, trigger_confirmed=True)
    check('16 grace: price tx accepted (201)', s == 201, (s, r))
    g16 = r['tx']['id'] if s == 201 else None
    check('16 grace: app restarted with an active grace', restart_after_gap(10))
    s, st = req('GET', '/api/state')
    check('16 grace: the grace is active', st.get('grace', {}).get('active') is True, st.get('grace'))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('16 grace: the gate still reports fire during a grace (no grace in the gate)',
          s == 200 and r.get('fire') is True, r)
    s, r, res = release_results()
    check('16 grace: the price tx does NOT broadcast during a grace',
          s == 200 and res.get(g16, {}).get('action') == 'skipped' and res.get(g16, {}).get('triggerStatus') == 'grace', res.get(g16))
    s, r = req('POST', '/api/grace/resume', {})
    check('16 grace: resumed', s == 200, (s, r))
    s, r, res = release_results()
    check('16 grace: the price tx broadcasts once the grace is resumed',
          s == 200 and res.get(g16, {}).get('action') == 'broadcast', res.get(g16))
    delete_all_txs()

    # Vacation: the gate still reports fire for a past-due check-in
    # (with or without txId); the release does not broadcast until
    # vacation ends.
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': None})
    check('16 vacation: vacation mode on', s == 200, (s, r))
    s, r = add_tx('16 checkin vacation', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 116002)
    check('16 vacation: check-in tx accepted (201)', s == 201, (s, r))
    v16 = r['tx']['id'] if s == 201 else None
    stj = load_state_file()
    stj['checkin']['lastCheckinAt'] = iso_ago(days=40)
    stj['checkin']['lastOnlineAt'] = iso_ago(minutes=5)
    save_state_file(stj)
    check('16 vacation: app restarted with the clock 40 days past due', restart())
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    check('16 vacation: the gate reports fire during vacation (no vacation in the gate)',
          s == 200 and r.get('fire') is True, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}, 'txId': v16})
    check('16 vacation: the gate reports fire with the txId too',
          s == 200 and r.get('fire') is True, r)
    s, r, res = release_results()
    check('16 vacation: the check-in tx does NOT broadcast during vacation',
          s == 200 and res.get(v16, {}).get('action') == 'skipped' and res.get(v16, {}).get('triggerStatus') == 'vacation', res.get(v16))
    s, r = req('PUT', '/api/settings', {'vacationMode': False, 'vacationUntil': None})
    check('16 vacation: vacation mode off', s == 200, (s, r))
    s, r, res = release_results()
    check('16 vacation: the check-in tx broadcasts once vacation is off',
          s == 200 and res.get(v16, {}).get('action') == 'broadcast', res.get(v16))
    delete_all_txs()

    # --- C5. a stop before the first tick keeps the outage ------------
    # After a 10-day outage the app is stopped before its first tick has
    # judged the grace: the shutdown must not stamp liveness, so the next
    # start still sees the gap and starts a grace.
    stop_app()
    stj = load_state_file()
    stj['checkin']['lastOnlineAt'] = iso_ago(days=10)
    save_state_file(stj)  # also drops heartbeat.json
    early = start(['node', 'server.js'], env=dict(APP_ENV, STANDBY_TEST_STARTUP_TICK_MS='30000'), cwd=APP, log=LOG)
    check('C5 the app comes up with its first tick 30 s away', wait_up(BASE))
    stop(early)
    hb = os.path.join(DATA, 'heartbeat.json')
    check('C5 stopping before that tick writes no heartbeat', not os.path.exists(hb), read_text(hb) if os.path.exists(hb) else '')
    check('C5 app restarted normally', restart())
    s, st = req('GET', '/api/state')
    check('C5 the 10-day outage still starts a grace', (st.get('grace') or {}).get('active') is True, st.get('grace'))
    s, r = req('POST', '/api/grace/resume', {})
    check('C5 cleanup: resumed', s == 200, (s, r))
