"""API suite: Check-in rule, guards, per-set bars, grace for every trigger, the freeze."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def run():
    # --- 4. check-in trigger unchanged ------------------------------
    delete_all_txs()
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100011), 'label': 'C4a checkin 35',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txc4a = r['tx']['id']
    set_clock(100)
    s, r, res = release_results()
    check('4 check-in tx (threshold 35), clock 100 days back -> one release check broadcasts it',
          r.get('action') == 'broadcast' and res.get(txc4a, {}).get('action') == 'broadcast'
          and res.get(txc4a, {}).get('method') == 'primary', res.get(txc4a))
    c4a = state_tx(txc4a)
    check("4 the broadcast's release record carries trigger 'checkin'",
          ((c4a or {}).get('release') or {}).get('trigger') == 'checkin' and ((c4a or {}).get('release') or {}).get('kind') == 'release', (c4a or {}).get('release'))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100013), 'label': 'C4b threshold 5',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 5}}})
    txc4b5 = r['tx']['id']
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100015), 'label': 'C4b threshold 35',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txc4b35 = r['tx']['id']
    set_clock(6)
    s, r, res = release_results()
    check('4 same clock 6 days back: threshold-5 tx fires',
          res.get(txc4b5, {}).get('action') == 'broadcast', res.get(txc4b5))
    check('4 same clock 6 days back: threshold-35 tx does NOT fire (on-track)',
          res.get(txc4b35, {}).get('action') == 'skipped' and res.get(txc4b35, {}).get('triggerStatus') == 'on-track',
          res.get(txc4b35))
    check('4 same clock 6 days back: the threshold-35 tx is still un-broadcast',
          not (state_tx(txc4b35) or {}).get('broadcasted'), state_tx(txc4b35))
    # An already-broadcast tx is skipped before its rules are
    # evaluated, so its result carries no trigger status, however old
    # the clock.
    check('4 already-broadcast check-in tx is skipped (already broadcast, no trigger status)',
          res.get(txc4a, {}).get('action') == 'skipped' and res.get(txc4a, {}).get('reason') == 'already broadcast'
          and 'triggerStatus' not in (res.get(txc4a) or {}), res.get(txc4a))
    set_clock(100)
    s, r, res = release_results()
    check('4 backdated again: a firing trigger on an already-broadcast tx is skipped as already broadcast',
          res.get(txc4a, {}).get('action') == 'skipped' and res.get(txc4a, {}).get('reason') == 'already broadcast', res.get(txc4a))
    check('4 backdated again: the threshold-5 tx (also broadcasted) is skipped as already broadcast',
          res.get(txc4b5, {}).get('action') == 'skipped' and res.get(txc4b5, {}).get('reason') == 'already broadcast', res.get(txc4b5))
    check('4 backdated again: the threshold-35 tx now fires and broadcasts',
          res.get(txc4b35, {}).get('action') == 'broadcast', res.get(txc4b35))

    # --- 5. guards stay check-in-only ------------------------------
    delete_all_txs()
    set_clock(30)  # 5 days left of 35 — inside the 25% danger zone
    before = checkin_last()
    check('5 setup: clock is 30 days back (danger zone, 5 days left)',
          before is not None and abs((datetime.now(timezone.utc) - datetime.fromisoformat(before.replace('Z', '+00:00'))).total_seconds() - 30 * 86400) < 300, before)
    # (a) Adding price and UTXO txs must not reset the clock; a global
    # threshold PUT is a 400.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100501), 'label': 'P5 price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txp5 = r['tx']['id']
    check('5a adding a price tx in the danger zone: 201, no checkinReset',
          s == 201 and 'checkinReset' not in r, r)
    check('5a adding a price tx in the danger zone: the check-in clock is unchanged',
          checkin_last() == before, (checkin_last(), before))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100503), 'label': 'U5 utxo',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}})
    txu5 = r['tx']['id']
    check('5a adding a utxo tx in the danger zone: 201, no checkinReset',
          s == 201 and 'checkinReset' not in r, r)
    check('5a adding a utxo tx in the danger zone: the check-in clock is unchanged',
          checkin_last() == before, (checkin_last(), before))
    s, r = req('PUT', '/api/settings', {'thresholdDays': 7})
    check('5a a global threshold PUT is a 400 (the setting is gone)',
          s == 400 and 'no longer a setting' in (r.get('error') or ''), (s, r))
    check('5a the rejected threshold PUT left the check-in clock unchanged',
          checkin_last() == before, (checkin_last(), before))
    s, st = req('GET', '/api/state')
    check('5a the settings carry no thresholdDays after the rejected PUT',
          'thresholdDays' not in st.get('settings', {}), st.get('settings'))
    # (b) arming a price tx in the danger zone must NOT reset
    s, r = put_set(set_of(txp5), {'enabled': False})
    check('5b disarming the price tx (setup)', s == 200 and r.get('set', {}).get('enabled') is False, r)
    s, r = put_set(set_of(txp5), {'enabled': True})
    check('5b arming a price tx in the danger zone: no checkinReset',
          s == 200 and 'checkinReset' not in r, r)
    check('5b arming a price tx in the danger zone: the check-in clock is unchanged',
          checkin_last() == before, (checkin_last(), before))
    # (c) a price tx's broadcast record survives a check-in; a check-in tx's does not
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100505), 'label': 'C5 checkin',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txc5 = r['tx']['id']
    check('5c control: adding a CHECK-IN tx in the danger zone DOES reset (add-reset)',
          s == 201 and r.get('checkinReset') is True, r)
    s, r = broadcast_set(set_of(txp5))
    r = result_for(r, txp5)
    check('5c manual broadcast of the price tx', s == 200 and r.get('action') == 'broadcast', r)
    s, r = broadcast_set(set_of(txc5))
    r = result_for(r, txc5)
    check('5c manual broadcast of the check-in tx', s == 200 and r.get('action') == 'broadcast', r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('5c check-in lands', s == 200 and r.get('ok') is True, r)
    p5 = state_tx(txp5)
    c5 = state_tx(txc5)
    check("5c a check-in does NOT clear a price tx's 'broadcast' release record",
          ((p5 or {}).get('release') or {}).get('status') == 'broadcast' and ((p5 or {}).get('release') or {}).get('trigger') == 'price', (p5 or {}).get('release'))
    check("5c the same check-in DOES clear a check-in tx's 'broadcast' release record",
          (c5 or {}).get('release') is None, (c5 or {}).get('release'))
    check('5c the price tx broadcasted fact survives the check-in',
          bool((p5 or {}).get('broadcasted')), (p5 or {}).get('broadcasted'))
    s, st = req('GET', '/api/status')
    check('5c after the check-in the status is On track', st.get('state') == 'on-track', st.get('state'))
    # (d) A price broadcast must not flip the check-in card. Added
    # after the restart so the release check, not the startup tick,
    # broadcasts it.
    check('5d restart before the release check (fresh price-tick clock, empty price cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100507), 'label': 'P5d price release',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txp5d = r['tx']['id']
    check('5d price tx added (clock on-track)', s == 201, r)
    s, r, res = release_results()
    check('5d a price tx broadcasts at once via the release check (clock on-track)',
          res.get(txp5d, {}).get('action') == 'broadcast' and res.get(txp5d, {}).get('method') == 'primary', res.get(txp5d))
    p5d = state_tx(txp5d)
    check("5d the release record carries trigger 'price'",
          ((p5d or {}).get('release') or {}).get('trigger') == 'price' and ((p5d or {}).get('release') or {}).get('kind') == 'release', (p5d or {}).get('release'))
    s, st = req('GET', '/api/status')
    check("5d after a price broadcast the check-in card is still 'on-track', not 'broadcasted'",
          st.get('state') == 'on-track' and st.get('label') == 'On track', st)

    # --- 16. per-tx check-in bars + no global threshold ---
    # One bar per armed check-in tx (GET /api/status checkinTxs), each
    # against its own threshold. There is no global threshold: setting
    # one is a 400, fresh state has none, and old state and backups
    # drop it.
    delete_all_txs()
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 160101), 'label': 'B16a 35d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txb16a = r['tx']['id'] if s == 201 else None
    check('16 two check-in txs added (35d + 10d)', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 160103), 'label': 'B16b 10d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 10}}})
    txb16b = r['tx']['id'] if s == 201 else None
    check('16 the 10d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('16 check-in lands', s == 200 and r.get('ok') is True, r)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16 /api/status serves one bar per armed check-in tx (2)',
          len(bars) == 2 and set(bars) == {txb16a, txb16b}, st.get('checkinTxs'))
    check('16 the 35d bar reads 0 of 35 days elapsed after the check-in',
          bars.get(txb16a, {}).get('daysSince') == 0 and bars.get(txb16a, {}).get('windowDays') == 35
          and bars.get(txb16a, {}).get('thresholdDays') == 35 and bars.get(txb16a, {}).get('label') == 'B16a 35d',
          bars.get(txb16a))
    check('16 the 10d bar reads 0 of 10 days elapsed after the check-in',
          bars.get(txb16b, {}).get('daysSince') == 0 and bars.get(txb16b, {}).get('windowDays') == 10
          and bars.get(txb16b, {}).get('thresholdDays') == 10 and bars.get(txb16b, {}).get('label') == 'B16b 10d',
          bars.get(txb16b))
    check('16 the top-level due is the soonest (the 10d tx)',
          st.get('nextDue') == bars.get(txb16b, {}).get('nextDue') and st.get('windowDays') == 10,
          (st.get('nextDue'), st.get('windowDays')))
    # 3 days on: each bar counts its own window.
    set_clock(3)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16 clock 3 days back: the 35d bar reads 3 of 35',
          bars.get(txb16a, {}).get('daysSince') == 3 and bars.get(txb16a, {}).get('windowDays') == 35, bars.get(txb16a))
    check('16 clock 3 days back: the 10d bar reads 3 of 10',
          bars.get(txb16b, {}).get('daysSince') == 3 and bars.get(txb16b, {}).get('windowDays') == 10, bars.get(txb16b))
    check('16 clock 3 days back: the top-level state is still on-track',
          st.get('state') == 'on-track' and st.get('label') == 'On track', st.get('state'))
    # A disarmed check-in tx keeps a frozen bar (enabled false, not
    # advancing); the top-level due comes from the armed tx.
    s, r = put_set(set_of(txb16b), {'enabled': False})
    check('16 disarming the 10d tx', s == 200 and r.get('set', {}).get('enabled') is False, r)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16 a disarmed check-in tx keeps a frozen bar (both bars listed, the 10d one enabled=false at 3 of 10)',
          len(bars) == 2 and bars.get(txb16b, {}).get('enabled') is False
          and bars.get(txb16b, {}).get('daysSince') == 3 and bars.get(txb16b, {}).get('windowDays') == 10
          and bars.get(txb16a, {}).get('enabled') is True, st.get('checkinTxs'))
    check('16 the top-level due still comes from the armed tx only (the 35d bar)',
          st.get('nextDue') == bars.get(txb16a, {}).get('nextDue') and st.get('windowDays') == 35,
          (st.get('nextDue'), st.get('windowDays')))
    s, r = put_set(set_of(txb16b), {'enabled': True})
    check('16 re-arming the 10d tx', s == 200 and r.get('set', {}).get('enabled') is True, r)
    # Held by the grace: each bar reads 40 of its own threshold, and
    # past due reads 'grace', never 'release-due' (the grace does not
    # push the due date). The top-level state is 'grace'. The grace
    # sets on this read (lastOnlineAt 40 days back).
    stj = load_state_file()
    stj['checkin']['lastCheckinAt'] = iso_ago(days=40, seconds=30)
    stj['checkin']['lastOnlineAt'] = iso_ago(days=40)
    save_state_file(stj)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16 grace: the 35d bar reads 40 of 35, state grace (past due, held by the grace)',
          bars.get(txb16a, {}).get('daysSince') == 40 and bars.get(txb16a, {}).get('windowDays') == 35
          and bars.get(txb16a, {}).get('state') == 'grace', bars.get(txb16a))
    check('16 grace: the 10d bar reads 40 of 10, state grace too',
          bars.get(txb16b, {}).get('daysSince') == 40 and bars.get(txb16b, {}).get('windowDays') == 10
          and bars.get(txb16b, {}).get('state') == 'grace', bars.get(txb16b))
    check('16 grace: the top-level state is grace ("Grace period"), not release-due',
          st.get('state') == 'grace' and st.get('label') == 'Grace period', (st.get('state'), st.get('label')))
    check('16 grace: no heldUntil anywhere in the status',
          'heldUntil' not in json.dumps(st), json.dumps(st)[:400])
    # A check-in resets both bars but not the grace.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('16 check-in lands during the grace', s == 200 and r.get('ok') is True, r)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16 checking in resets both bars to 0 days elapsed (35d + 10d windows back, on-track)',
          bars.get(txb16a, {}).get('daysSince') == 0 and bars.get(txb16a, {}).get('windowDays') == 35
          and bars.get(txb16a, {}).get('state') == 'on-track'
          and bars.get(txb16b, {}).get('daysSince') == 0 and bars.get(txb16b, {}).get('windowDays') == 10
          and bars.get(txb16b, {}).get('state') == 'on-track',
          st.get('checkinTxs'))
    check('16 the top-level state is on-track after the check-in (clock fresh, nothing past due)',
          st.get('state') == 'on-track' and st.get('label') == 'On track', (st.get('state'), st.get('label')))
    s, st2 = req('GET', '/api/state')
    check('16 the grace is still active after the check-in',
          (st2.get('grace') or {}).get('active') is True, st2.get('grace'))
    stj = load_state_file()
    check('16 no heldUntil in the stored check-in state',
          'heldUntil' not in stj.get('checkin', {}), stj.get('checkin'))
    # Resume clears the grace for the sections below (resume
    # also refreshes lastOnlineAt, so no grace re-sets).
    s, r = req('POST', '/api/grace/resume', {})
    check('16 resume clears the grace', s == 200 and r.get('ok') is True and r.get('grace') is None, (s, r))
    # PUT /api/settings with thresholdDays is a 400 for any
    # value — and the clock is untouched by the rejection.
    before = checkin_last()
    s, r = req('PUT', '/api/settings', {'thresholdDays': 35})
    check('16 PUT /api/settings with thresholdDays 35 -> 400',
          s == 400 and 'no longer a setting' in (r.get('error') or ''), (s, r))
    check('16 the rejected PUT left the check-in clock unchanged',
          checkin_last() == before, (checkin_last(), before))
    # A state file carrying settings.thresholdDays is from before
    # 0.8.20: it is refused with the upgrade message, untouched.
    stj = load_state_file()
    stj['settings']['thresholdDays'] = 90
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    check('16 a pre-0.8.20 state file is refused with the upgrade message',
          s == 500 and 'older than 0.8.20' in (st.get('error') or ''), (s, st))
    check('16 the refused file is untouched', load_state_file().get('settings', {}).get('thresholdDays') == 90)
    del stj['settings']['thresholdDays']
    save_state_file(stj)
    # A pre-0.8.0 backup carrying settings.thresholdDays
    # restores without it.
    s, bak = req('POST', '/api/backup', {})
    bak['state']['settings']['thresholdDays'] = 90
    s, r = req('POST', '/api/restore', bak)
    check('16 restore of a backup carrying thresholdDays lands', s == 200, r)
    s, st = req('GET', '/api/state')
    check('16 the restored settings carry no thresholdDays',
          'thresholdDays' not in st.get('settings', {}), st.get('settings'))
    check('16 the restored txs keep their per-tx triggers',
          {t.get('id'): t.get('trigger') for t in st.get('bitcoin', {}).get('txs', [])}.get(txb16a)
          == {'type': 'checkin', 'params': {'thresholdDays': 35}}, st.get('bitcoin', {}).get('txs'))

    # --- 16b. settled / pending check-in txs get no bar ---
    # Stale, broadcast, pending and Slipstream-pending txs lose their
    # bar; failed and conflict keep theirs. With none left, due and
    # window go null.
    txid16a = (state_tx(txb16a) or {}).get('txid')
    now16 = iso_now()
    set_tx_fate(txb16a, release={'status': 'stale', 'kind': 'release', 'trigger': 'checkin',
                                 'txid': txid16a, 'method': 'mempool.space',
                                 'lastAttemptAt': now16, 'error': 'inputs spent: staged'},
                broadcasted=None)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a stale check-in tx gets no bar (only the 10d bar remains)',
          list(bars) == [txb16b], st.get('checkinTxs'))
    check('16b with only the 10d tx active the top-level due is its due (window 10)',
          st.get('nextDue') == bars.get(txb16b, {}).get('nextDue') and st.get('windowDays') == 10,
          (st.get('nextDue'), st.get('windowDays')))
    set_tx_fate(txb16a,
                release={'status': 'broadcast', 'kind': 'release', 'trigger': 'checkin',
                         'txid': txid16a, 'method': 'mempool.space', 'broadcastedAt': now16},
                broadcasted={'txid': txid16a, 'broadcastedAt': now16, 'method': 'mempool.space',
                             'confirmations': 5, 'blockHeight': 899995, 'found': True, 'checkedAt': now16})
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a broadcasted (confirmed) check-in tx gets no bar',
          list(bars) == [txb16b], st.get('checkinTxs'))
    set_tx_fate(txb16a,
                release={'status': 'broadcast', 'kind': 'release', 'trigger': 'checkin',
                         'txid': txid16a, 'method': 'mempool.space', 'broadcastedAt': now16},
                broadcasted={'txid': txid16a, 'broadcastedAt': now16, 'method': 'mempool.space',
                             'confirmations': 0, 'blockHeight': None, 'found': True, 'checkedAt': now16})
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a pending (broadcast, 0 confirmations) check-in tx gets no bar',
          list(bars) == [txb16b], st.get('checkinTxs'))
    check('16b one check-in set broadcast while another still counts down: the card follows the live one, not "Broadcasted"',
          st.get('state') in ('on-track', 'release-due', 'grace'), st.get('state'))
    s, r = put_set(set_of(txb16b), {'enabled': False})
    s, st = req('GET', '/api/status')
    check('16b with no armed check-in set left counting down, the card reads "Broadcasted"',
          st.get('state') == 'broadcasted', st.get('state'))
    s, r = put_set(set_of(txb16b), {'enabled': True})
    check('16b the 10-day set re-arms', s == 200, (s, r))
    set_tx_fate(txb16a,
                release={'status': 'submitted-slipstream', 'kind': 'release', 'trigger': 'checkin',
                         'txid': txid16a, 'method': 'slipstream', 'lastAttemptAt': now16},
                broadcasted=None)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a slipstream-pending check-in tx gets no bar',
          list(bars) == [txb16b], st.get('checkinTxs'))
    set_tx_fate(txb16a,
                release={'status': 'failed', 'kind': 'release', 'trigger': 'checkin',
                         'txid': txid16a, 'method': 'mempool.space',
                         'lastAttemptAt': now16, 'error': 'simulated failure'},
                broadcasted=None)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a failed check-in tx KEEPS its bar (still owed a broadcast)',
          set(bars) == {txb16a, txb16b}, st.get('checkinTxs'))
    set_tx_fate(txb16a,
                release={'status': 'conflict', 'kind': 'release', 'trigger': 'checkin',
                         'txid': txid16a, 'method': 'mempool.space',
                         'lastAttemptAt': now16, 'error': 'inputs spent by an unconfirmed transaction'},
                broadcasted=None)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b a conflict check-in tx KEEPS its bar (active with a warning)',
          set(bars) == {txb16a, txb16b}, st.get('checkinTxs'))
    # Both archived: no bars, and the top-level due / window
    # go null (nothing left to count down to).
    set_tx_fate(txb16a, release={'status': 'stale', 'kind': 'release', 'trigger': 'checkin',
                                 'txid': txid16a, 'method': 'mempool.space',
                                 'lastAttemptAt': now16, 'error': 'inputs spent: staged'},
                broadcasted=None)
    txid16b = (state_tx(txb16b) or {}).get('txid')
    set_tx_fate(txb16b, release={'status': 'stale', 'kind': 'release', 'trigger': 'checkin',
                                 'txid': txid16b, 'method': 'mempool.space',
                                 'lastAttemptAt': now16, 'error': 'inputs spent: staged'},
                broadcasted=None)
    s, st = req('GET', '/api/status')
    check('16b with every armed check-in tx archived the bar list is empty',
          st.get('checkinTxs') == [], st.get('checkinTxs'))
    check('16b with no active check-in tx the top-level due and window are null',
          st.get('nextDue') is None and st.get('windowDays') is None,
          (st.get('nextDue'), st.get('windowDays')))
    # Restore both to active so the section ends clean.
    set_tx_fate(txb16a, release=None, broadcasted=None)
    set_tx_fate(txb16b, release=None, broadcasted=None)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('16b clearing the fates restores both bars',
          set(bars) == {txb16a, txb16b}, st.get('checkinTxs'))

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
    # The toggle: a non-boolean is a 400; false reads back. Turned
    # back on at once.
    s, r = req('PUT', '/api/settings', {'graceEnabled': 'yes'})
    check('18 graceEnabled non-boolean is rejected (400)', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'graceEnabled': False})
    check('18 graceEnabled false is valid', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('18 graceEnabled reads back as false',
          st['settings'].get('graceEnabled') is False, st['settings'])
    s, r = req('PUT', '/api/settings', {'graceEnabled': True})
    check('18 graceEnabled restored to true', s == 200, (s, r))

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
    check('18 no heldUntil anywhere in the served check-in state',
          'heldUntil' not in st.get('checkin', {}), st.get('checkin'))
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
    check('18 wouldFire: the on-track check-in tx would NOT fire (clock fresh)',
          wf1.get(txg_ck) is False, wf1.get(txg_ck))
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
    check('18 wouldFire: the past-due check-in tx would fire (live clock, 36d past 35d)',
          wf2.get(txg_ck2) is True, wf2.get(txg_ck2))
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
    s, r = req('PUT', '/api/settings', {'graceOfflineDays': 7, 'graceDurationDays': 7})
    check('18 cleanup: grace settings back to 7 / 7', s == 200, (s, r))
    set_clock(0, 0)
    delete_all_txs()

    # --- 21. the freeze ---
    # Inactive time (vacation, global disarm, per-tx disarm) does not
    # count toward the check-in countdown; one per-tx offset covers
    # all three, so overlapping causes count once. Simulated by
    # backdating the clock and the open inactive period;
    # set_clock_margin adds 30 s so day counts land exactly.
    # (a) Vacation: 13/25, +14 days on vacation, still 13/25; resumes
    # from 13.
    delete_all_txs()
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210101), 'label': 'V21a ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21a = r['tx']['id'] if s == 201 else None
    check('21a setup: the 25d check-in tx added', s == 201, r)
    check('21a setup: the new tx carries the freeze fields (0 / null)',
          r.get('set', {}).get('checkinOffsetMs') == 0 and r.get('set', {}).get('checkinInactiveSince') is None, r.get('set'))
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21a check-in lands', s == 200 and r.get('ok') is True, r)
    check('21a the check-in response carries no autoResumed (pause auto-resume is gone)',
          'autoResumed' not in r, r)
    set_clock(13)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21a at 13 days back the bar reads 13 of 25',
          bars.get(txv21a, {}).get('daysSince') == 13 and bars.get(txv21a, {}).get('windowDays') == 25, bars.get(txv21a))
    fut = (datetime.now() + timedelta(days=30)).strftime('%Y-%m-%d')
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': fut})
    check('21a vacation on (dated, +30d)', s == 200 and r.get('vacationMode') is True and r.get('vacationUntil') == fut, r)
    s, st = req('GET', '/api/status')
    check('21a on vacation the card state is vacation',
          st.get('state') == 'vacation' and st.get('label') == 'Vacation mode', st.get('state'))
    # Simulate 14 days passing on vacation: the clock is 27
    # days back, the inactive period started 14 days ago.
    set_clock(27)
    set_freeze(txv21a, inactive_since=iso_ago(days=14))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21a vacation +14d simulated: the bar is STILL 13 of 25 (frozen)',
          bars.get(txv21a, {}).get('daysSince') == 13 and bars.get(txv21a, {}).get('windowDays') == 25, bars.get(txv21a))
    check('21a vacation +14d simulated: the top-level daysSince is the frozen 13 too',
          st.get('daysSince') == 13, st.get('daysSince'))
    s, r = req('PUT', '/api/settings', {'vacationMode': False})
    check('21a vacation off', s == 200 and r.get('vacationMode') is False, r)
    off_ms, inact = freeze_of(txv21a)
    check('21a turning vacation off banks the 14-day offset (and closes the period)',
          inact is None and isinstance(off_ms, (int, float)) and abs(off_ms - 14 * 86400000) < 60000, (off_ms, inact))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21a right after vacation off the bar still reads 13 of 25 (resumes from the frozen count)',
          bars.get(txv21a, {}).get('daysSince') == 13, bars.get(txv21a))
    set_clock(28)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21a one more day later the bar advances from the frozen count: 14 of 25',
          bars.get(txv21a, {}).get('daysSince') == 14 and bars.get(txv21a, {}).get('windowDays') == 25, bars.get(txv21a))
    # (b) Vacation is check-in-only: price and UTXO txs fire, a past-
    # due check-in tx does not. Restart first.
    delete_all_txs()
    check('21b restart before the vacation check-in-only evals', restart())
    s, pr = set_outspend(FINNEY, 0, 899999)
    check('21b outspend override set: FINNEY:0 at block 899999 (2 confirmations)',
          s == 200 and pr.get('overrides', {}).get(FINNEY.lower() + ':0') == 899999, pr)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210201), 'label': 'V21b ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21b_ck = r['tx']['id'] if s == 201 else None
    check('21b the check-in tx added', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210203), 'label': 'V21b price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txv21b_pr = r['tx']['id'] if s == 201 else None
    check('21b the price tx added (holding at $98,200, triggerConfirmed)', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210205), 'label': 'V21b utxo',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 1}}, 'triggerConfirmed': True})
    txv21b_ux = r['tx']['id'] if s == 201 else None
    check('21b the UTXO tx added (spent, triggerConfirmed)', s == 201, r)
    set_clock(30)  # the check-in tx is 5 days past its 25d due
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': fut})
    check('21b vacation on', s == 200 and r.get('vacationMode') is True, r)
    s, r, res = release_results()
    check('21b on vacation: the price tx FIRES (vacation is check-in-only)',
          res.get(txv21b_pr, {}).get('action') == 'broadcast', res.get(txv21b_pr))
    check('21b on vacation: the UTXO tx FIRES (vacation is check-in-only)',
          res.get(txv21b_ux, {}).get('action') == 'broadcast', res.get(txv21b_ux))
    check('21b on vacation: the check-in tx does NOT fire (skipped, status vacation)',
          res.get(txv21b_ck, {}).get('action') == 'skipped' and res.get(txv21b_ck, {}).get('triggerStatus') == 'vacation',
          res.get(txv21b_ck))
    check('21b on vacation: the check-in tx is still un-broadcast',
          not (state_tx(txv21b_ck) or {}).get('broadcasted'), state_tx(txv21b_ck))
    s, st = req('GET', '/api/status')
    check('21b on vacation: the card state is vacation, not release-due',
          st.get('state') == 'vacation', st.get('state'))
    s, pr = set_outspend(FINNEY, 0, None)
    check('21b outspend override cleared', s == 200, pr)
    s, r = req('PUT', '/api/settings', {'vacationMode': False})
    check('21b vacation off (cleanup)', s == 200 and r.get('vacationMode') is False, r)
    delete_all_txs()
    # (c) Disarm freeze: disarm at 13/25, advance time, the
    # bar shows the frozen 13/25; re-arm, it resumes from 13.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210301), 'label': 'V21c ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21c = r['tx']['id'] if s == 201 else None
    check('21c setup: the 25d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21c check-in lands', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    s, r = put_set(set_of(txv21c), {'enabled': False})
    check('21c disarming the tx at 13/25', s == 200 and r.get('set', {}).get('enabled') is False, r)
    set_clock(27)
    set_freeze(txv21c, inactive_since=iso_ago(days=14))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21c disarmed +14d simulated: the bar shows the frozen 13 of 25 (enabled=false)',
          bars.get(txv21c, {}).get('daysSince') == 13 and bars.get(txv21c, {}).get('windowDays') == 25
          and bars.get(txv21c, {}).get('enabled') is False, bars.get(txv21c))
    check('21c disarmed +14d simulated: the card stays on-track (a disarmed tx cannot make it release-due)',
          st.get('state') == 'on-track', st.get('state'))
    check('21c disarmed +14d simulated: the top-level due is null (no armed tx drives it)',
          st.get('nextDue') is None and st.get('windowDays') is None, (st.get('nextDue'), st.get('windowDays')))
    s, r = put_set(set_of(txv21c), {'enabled': True})
    check('21c re-arming the tx', s == 200 and r.get('set', {}).get('enabled') is True, r)
    off_ms, inact = freeze_of(txv21c)
    check('21c re-arming banks the 14-day offset (and closes the period)',
          inact is None and isinstance(off_ms, (int, float)) and abs(off_ms - 14 * 86400000) < 60000, (off_ms, inact))
    set_clock(28)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21c one more day later the bar advances from the frozen count: 14 of 25',
          bars.get(txv21c, {}).get('daysSince') == 14, bars.get(txv21c))
    delete_all_txs()
    # (d) Global Arm/Disarm: disarm freezes check-in counts, re-arm
    # resumes them; a check-in re-arms nothing.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210401), 'label': 'V21d ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21d_ck25 = r['tx']['id'] if s == 201 else None
    check('21d setup: the 25d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210403), 'label': 'V21d ck 35d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txv21d_ck35 = r['tx']['id'] if s == 201 else None
    check('21d setup: the 35d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210405), 'label': 'V21d price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txv21d_pr = r['tx']['id'] if s == 201 else None
    check('21d setup: the price tx added', s == 201, r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21d check-in lands', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    s, r = req('POST', '/api/bitcoin/txs/arm-all', {'enabled': False})
    check('21d Disarm all: 200, count 3, every tx disarmed',
          s == 200 and r.get('enabled') is False and r.get('count') == 3
          and all((t.get('enabled') is False) for t in r.get('txs', [])), r)
    set_clock(20)
    for txid in (txv21d_ck25, txv21d_ck35):
        set_freeze(txid, inactive_since=iso_ago(days=7))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21d globally disarmed +7d simulated: both bars frozen at 13 (25d and 35d)',
          bars.get(txv21d_ck25, {}).get('daysSince') == 13
          and bars.get(txv21d_ck35, {}).get('daysSince') == 13, st.get('checkinTxs'))
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21d check-in lands while globally disarmed', s == 200 and r.get('ok') is True, r)
    s, st = req('GET', '/api/state')
    check('21d checking in does NOT re-arm anything (all three txs still disarmed)',
          all((t.get('enabled') is False) for t in st.get('bitcoin', {}).get('txs', [])), st.get('bitcoin', {}).get('txs'))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21d the check-in resets the frozen bars to 0 of their windows',
          bars.get(txv21d_ck25, {}).get('daysSince') == 0 and bars.get(txv21d_ck35, {}).get('daysSince') == 0, st.get('checkinTxs'))
    s, r = req('POST', '/api/bitcoin/txs/arm-all', {'enabled': True})
    check('21d Arm all: 200, every tx armed again',
          s == 200 and r.get('enabled') is True
          and all((t.get('enabled') is True) for t in r.get('txs', [])), r)
    set_clock(1)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21d one day after re-arming the bars read 1 of their windows (resumed from 0)',
          bars.get(txv21d_ck25, {}).get('daysSince') == 1 and bars.get(txv21d_ck35, {}).get('daysSince') == 1, st.get('checkinTxs'))
    s, r = req('POST', '/api/bitcoin/txs/arm-all', {})
    check('21d arm-all without enabled is a 400', s == 400 and 'enabled' in (r.get('error') or ''), (s, r))
    delete_all_txs()
    # (e) While disarmed: Broadcast Now succeeds; an automatic release
    # only lists it as skipped; Broadcast Armed leaves it out;
    # Broadcast All sends it, by design.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210501), 'label': 'V21e ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21e = r['tx']['id'] if s == 201 else None
    check('21e setup: the 25d check-in tx added', s == 201, r)
    set_clock(30)  # 5 days past due
    s, r = put_set(set_of(txv21e), {'enabled': False})
    check('21e disarming the past-due tx', s == 200 and r.get('set', {}).get('enabled') is False, r)
    s, r, res = release_results()
    check('21e an automatic release does NOT fire a disarmed tx (evaluated, listed as skipped — 0.8.4)',
          res.get(txv21e, {}).get('action') == 'skipped'
          and (res.get(txv21e, {}).get('reason') or '').startswith('disarmed'), res.get(txv21e))
    check('21e the disarmed tx is still un-broadcast after the release check',
          not (state_tx(txv21e) or {}).get('broadcasted'), state_tx(txv21e))
    s, st = req('GET', '/api/status')
    check('21e the card is on-track, not release-due, with the tx disarmed past due',
          st.get('state') == 'on-track', st.get('state'))
    s, r = broadcast_set(set_of(txv21e))
    r = result_for(r, txv21e)
    check('21e Broadcast Now on the disarmed tx SUCCEEDS (manual bypasses disarm)',
          s == 200 and r.get('action') == 'broadcast', r)
    check('21e the disarmed tx is broadcast after the manual broadcast',
          bool((state_tx(txv21e) or {}).get('broadcasted')), state_tx(txv21e))
    delete_all_txs()
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210511), 'label': 'V21e armed',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21e_armed = r['tx']['id'] if s == 201 else None
    check('21e setup: the armed tx added', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210513), 'label': 'V21e disarmed',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21e_dis = r['tx']['id'] if s == 201 else None
    check('21e setup: the to-be-disarmed tx added', s == 201, r)
    s, r = put_set(set_of(txv21e_dis), {'enabled': False})
    check('21e disarming the second tx', s == 200 and r.get('set', {}).get('enabled') is False, r)
    s, r = req('POST', '/api/broadcast/all', {'armedOnly': True, 'ids': [txv21e_armed, txv21e_dis]})
    check('21e Broadcast Armed sends the armed tx only (the disarmed one is skipped)',
          s == 200 and [x.get('id') for x in r.get('results', [])] == [txv21e_armed], r)
    check('21e the disarmed tx is still un-broadcast after Broadcast Armed',
          not (state_tx(txv21e_dis) or {}).get('broadcasted'), state_tx(txv21e_dis))
    s, r = req('POST', '/api/broadcast/all', {'ids': [txv21e_dis]})
    check('21e Broadcast All (not armed-only) DOES send the disarmed tx, by design',
          s == 200 and r.get('action') == 'broadcast', r)
    check('21e the disarmed tx is broadcast after Broadcast All',
          bool((state_tx(txv21e_dis) or {}).get('broadcasted')), state_tx(txv21e_dis))
    delete_all_txs()
    # (f) An indefinite vacation never expires (clock frozen; off
    # resumes it). A dated one ends after its last day.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210601), 'label': 'V21f ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21f = r['tx']['id'] if s == 201 else None
    check('21f setup: the 25d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21f check-in lands', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': None})
    check('21f indefinite vacation on (vacationUntil null)',
          s == 200 and r.get('vacationMode') is True and r.get('vacationUntil') is None, r)
    set_clock(27)
    set_freeze(txv21f, inactive_since=iso_ago(days=14))
    s, r, res = release_results()
    check('21f a release evaluation does NOT end an indefinite vacation',
          s == 200, r)
    s, st = req('GET', '/api/state')
    check('21f the indefinite vacation is still on after the release check',
          st.get('settings', {}).get('vacationMode') is True and st.get('settings', {}).get('vacationUntil') is None,
          st.get('settings'))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21f the indefinite vacation keeps the bar frozen at 13 of 25',
          bars.get(txv21f, {}).get('daysSince') == 13, bars.get(txv21f))
    s, r = req('PUT', '/api/settings', {'vacationMode': False})
    check('21f indefinite vacation off', s == 200 and r.get('vacationMode') is False, r)
    set_clock(28)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21f after turning it off the bar advances from the frozen count: 14 of 25',
          bars.get(txv21f, {}).get('daysSince') == 14, bars.get(txv21f))
    # Dated: vacationUntil 2 days ago (safely past end-of-day
    # in any timezone) — the next release evaluation ends it.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21f check-in lands before the dated-vacation leg', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    past = (datetime.now() - timedelta(days=2)).strftime('%Y-%m-%d')
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': past})
    check('21f dated vacation on (until 2 days ago)', s == 200 and r.get('vacationMode') is True and r.get('vacationUntil') == past, r)
    set_clock(27)
    set_freeze(txv21f, inactive_since=iso_ago(days=14))
    s, r, res = release_results()
    check('21f the release evaluation runs with the lapsed vacation', s == 200, r)
    s, st = req('GET', '/api/state')
    check('21f the dated vacation EXPIRED on the evaluation (mode off, until null)',
          st.get('settings', {}).get('vacationMode') is False and st.get('settings', {}).get('vacationUntil') is None,
          st.get('settings'))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21f the expired vacation resumes from the frozen count: still 13 of 25',
          bars.get(txv21f, {}).get('daysSince') == 13, bars.get(txv21f))
    set_clock(28)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21f one more day later the bar advances from the frozen count: 14 of 25',
          bars.get(txv21f, {}).get('daysSince') == 14, bars.get(txv21f))
    # A vacation ending TODAY does not expire yet (the owner
    # is away through today).
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21f check-in lands before the ends-today leg', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    today = datetime.now().strftime('%Y-%m-%d')
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': today})
    check('21f vacation until today on', s == 200 and r.get('vacationMode') is True, r)
    s, r, res = release_results()
    s, st = req('GET', '/api/state')
    check('21f a vacation ending today does NOT expire yet (away through today)',
          st.get('settings', {}).get('vacationMode') is True and st.get('settings', {}).get('vacationUntil') == today,
          st.get('settings'))
    s, r = req('PUT', '/api/settings', {'vacationMode': False})
    check('21f vacation off (cleanup)', s == 200, r)
    delete_all_txs()
    # (g) No double-counting: disarm, vacation on, off, re-arm; the
    # banked offset is the single 14-day span.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210701), 'label': 'V21g ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21g = r['tx']['id'] if s == 201 else None
    check('21g setup: the 25d check-in tx added', s == 201, r)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('21g check-in lands', s == 200 and r.get('ok') is True, r)
    set_clock(13)
    s, r = put_set(set_of(txv21g), {'enabled': False})
    check('21g disarming the tx at 13/25', s == 200 and r.get('set', {}).get('enabled') is False, r)
    # 5 days pass disarmed only.
    set_clock(18)
    set_freeze(txv21g, inactive_since=iso_ago(days=5))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21g 5 days disarmed: still 13 of 25',
          bars.get(txv21g, {}).get('daysSince') == 13, bars.get(txv21g))
    off_before, inact_before = freeze_of(txv21g)
    s, r = req('PUT', '/api/settings', {'vacationMode': True, 'vacationUntil': None})
    check('21g vacation on while already disarmed', s == 200 and r.get('vacationMode') is True, r)
    off_after, inact_after = freeze_of(txv21g)
    check('21g the second cause does NOT restart the inactive period (inactiveSince unchanged)',
          inact_after == inact_before and off_after == off_before, (inact_before, inact_after))
    # 9 more days pass, disarmed AND on vacation.
    set_clock(27)
    set_freeze(txv21g, inactive_since=iso_ago(days=14))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21g 9 more days, disarmed + on vacation: still 13 of 25 (counted once)',
          bars.get(txv21g, {}).get('daysSince') == 13, bars.get(txv21g))
    s, r = req('PUT', '/api/settings', {'vacationMode': False})
    check('21g vacation off', s == 200 and r.get('vacationMode') is False, r)
    off_ms, inact = freeze_of(txv21g)
    check('21g vacation off does NOT bank yet — the tx is still disarmed, so it stays inactive (offset 0, period open)',
          off_ms == 0 and inact is not None, (off_ms, inact))
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21g still disarmed after vacation off: the bar stays frozen at 13 of 25',
          bars.get(txv21g, {}).get('daysSince') == 13, bars.get(txv21g))
    s, r = put_set(set_of(txv21g), {'enabled': True})
    check('21g re-arming the tx', s == 200 and r.get('set', {}).get('enabled') is True, r)
    off_ms, inact = freeze_of(txv21g)
    check('21g re-arming banks ONE 14-day offset (not 5 + 9 + 9, not 9)',
          inact is None and isinstance(off_ms, (int, float)) and abs(off_ms - 14 * 86400000) < 60000, (off_ms, inact))
    set_clock(28)
    s, st = req('GET', '/api/status')
    bars = {k: c for c in st.get('checkinTxs', []) for k in (c.get('txIds') or [c.get('id')])}
    check('21g one more day later the bar advances from the frozen count: 14 of 25',
          bars.get(txv21g, {}).get('daysSince') == 14, bars.get(txv21g))
    delete_all_txs()
    # (h) paused is gone: PUT with it is a 400, the pause/resume
    # routes 404, and a backup carrying it restores without it. Offset
    # fields in a backup are validated and restored (defaults
    # otherwise), then reset to the new clock, since a restore counts
    # as a check-in.
    s, r = req('PUT', '/api/settings', {'paused': True})
    check('21h PUT /api/settings with paused is a 400',
          s == 400 and 'no longer a setting' in (r.get('error') or '') and 'Global Arm/Disarm' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/pause', {})
    check('21h POST /api/pause is a 404', s == 404, (s, r))
    s, r = req('POST', '/api/resume', {})
    check('21h POST /api/resume is a 404', s == 404, (s, r))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 210801), 'label': 'V21h ck 25d',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 25}}})
    txv21h = r['tx']['id'] if s == 201 else None
    check('21h setup: the 25d check-in tx added', s == 201, r)
    s, r = put_set(set_of(txv21h), {'enabled': False})
    check('21h disarming the tx (so it carries an open inactive period)', s == 200, r)
    s, bak = req('POST', '/api/backup', {})
    bak_tx = [holder_of(bak.get('state', {}), txv21h)]
    check('21h the backup carries the freeze fields on the set',
          s == 200 and len(bak_tx) == 1 and bak_tx[0].get('checkinOffsetMs') == 0
          and bak_tx[0].get('checkinInactiveSince') is not None, bak_tx)
    check('21h the backup carries no paused setting',
          'paused' not in bak.get('state', {}).get('settings', {}), bak.get('state', {}).get('settings'))
    bak_paused = copy.deepcopy(bak)
    bak_paused['state']['settings']['paused'] = True
    s, r = req('POST', '/api/restore', bak_paused)
    check('21h a backup carrying paused restores without error (200)', s == 200, r)
    s, st = req('GET', '/api/state')
    check('21h the restored settings carry no paused key',
          'paused' not in st.get('settings', {}), st.get('settings'))
    rt = [holder_of(st, txv21h)]
    check('21h the restored tx keeps the freeze fields (offset reset to the new clock, still inactive)',
          len(rt) == 1 and rt[0].get('checkinOffsetMs') == 0 and rt[0].get('checkinInactiveSince') is not None
          and rt[0].get('enabled') is False, rt)
    bak_old = copy.deepcopy(bak)
    for t in bak_old['state']['bitcoin']['sets']:
        t.pop('checkinOffsetMs', None)
        t.pop('checkinInactiveSince', None)
        # Arm the tx in this copy: a disarmed tx is re-marked inactive
        # on restore, so the 0 / null defaults only show on an armed
        # one.
        t['enabled'] = True
    bak_old['state']['settings']['paused'] = True
    s, r = req('POST', '/api/restore', bak_old)
    check('21h a pre-redesign backup (no freeze fields, paused set) restores (200)', s == 200, r)
    s, st = req('GET', '/api/state')
    rt = [holder_of(st, txv21h)]
    check('21h the pre-redesign backup gets the freeze defaults (0 / null) and no paused key',
          len(rt) == 1 and rt[0].get('checkinOffsetMs') == 0 and rt[0].get('checkinInactiveSince') is None
          and rt[0].get('enabled') is True and 'paused' not in st.get('settings', {}), (rt, st.get('settings')))
    # Cleanup: no txs, vacation off, clock fresh.
    s, r = req('PUT', '/api/settings', {'vacationMode': False, 'vacationUntil': None})
    check('21 cleanup: vacation off', s == 200, (s, r))
    delete_all_txs()
    set_clock(0, 0)
