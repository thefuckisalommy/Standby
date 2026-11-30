"""API suite: UTXO rule, confirmation modes, catch-up and the full-tick cadence."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def run():
    # --- 7. utxo trigger -------------------------------------------
    # (a) confirmed-only — unconfirmed stub: watching; confirmed stub: broadcast
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100701), 'label': 'U7a conflict unconfirmed',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0'}}})
    txu7a = r['tx']['id']
    check('7a adding a utxo tx on an unconfirmed spend -> 201 WITH triggerWarning (not a 400)',
          s == 201 and isinstance(r.get('triggerWarning'), str) and 'unconfirmed' in r.get('triggerWarning'), r.get('triggerWarning'))
    s, r, res = release_results()
    u7a_res = res.get(txu7a, {})
    check('7a primary unconfirmed: a utxo tx on an unconfirmed spend -> watching, no fire',
          u7a_res.get('action') == 'skipped' and u7a_res.get('triggerStatus') == 'watching'
          and 'unconfirmed' in (u7a_res.get('reason') or ''), u7a_res)
    check('7a primary unconfirmed: the tx is not broadcast', not (state_tx(txu7a) or {}).get('broadcasted'), state_tx(txu7a))
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_S})
    check('7a primary switched to the confirmed stub', s == 200 and r.get('primaryApiUrl') == STUB_BASE_S, r)
    s, r, res = release_results()
    check('7a primary confirmed: the next release check broadcasts it',
          res.get(txu7a, {}).get('action') == 'broadcast' and res.get(txu7a, {}).get('method') == 'primary', res.get(txu7a))
    u7a = state_tx(txu7a)
    check("7a the broadcast's release record carries trigger 'utxo'",
          ((u7a or {}).get('release') or {}).get('trigger') == 'utxo', (u7a or {}).get('release'))
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P})
    check('7a primary restored to the unconfirmed stub', s == 200 and r.get('primaryApiUrl') == STUB_BASE_P, r)
    # (b) already-spent — /api/triggers/check fires; add gates on triggerConfirmed
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0'}}})
    check('7b /api/triggers/check on Finney:0 (confirmed spent) -> fire true + warning',
          s == 200 and r.get('valid') is True and r.get('fire') is True and isinstance(r.get('warning'), str), r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100703), 'label': 'U7b spent no confirm',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0'}}})
    check('7b adding an already-spent utxo tx WITHOUT triggerConfirmed -> 400',
          s == 400 and 'already spent' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100703), 'label': 'U7b spent confirmed',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0'}},
                                            'triggerConfirmed': True})
    txu7b = r['tx']['id'] if s == 201 else None
    check('7b adding the same tx WITH triggerConfirmed -> 201, with the already-spent warning',
          s == 201 and isinstance(r.get('triggerWarning'), str) and 'already spent' in r.get('triggerWarning'), r.get('triggerWarning'))
    if txu7b:
        delete_set(set_of(txu7b))
    # (c) fail-safe — both endpoints dead -> unknown, no fire
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': 'http://127.0.0.1:19000',
                                        'secondaryApiUrl': 'http://127.0.0.1:19001'})
    check('7c endpoints pointed at closed ports', s == 200, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100705), 'label': 'U7c dead endpoints',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': SECOND + ':0'}}})
    txu7c = r['tx']['id']
    check('7c adding a utxo tx with dead endpoints -> 201, no warning (unknown is not a block)',
          s == 201 and 'triggerWarning' not in r, r)
    s, r, res = release_results()
    u7c_res = res.get(txu7c, {})
    check('7c dead endpoints -> release check gives status unknown, no fire',
          u7c_res.get('action') == 'skipped' and u7c_res.get('triggerStatus') == 'unknown'
          and 'could not check' in (u7c_res.get('reason') or ''), u7c_res)
    u7c = state_tx(txu7c)
    check('7c dead endpoints -> triggerState.lastError is set',
          bool((u7c or {}).get('triggerState', {}).get('lastError')), (u7c or {}).get('triggerState'))
    check('7c dead endpoints -> the tx is not broadcast', not (u7c or {}).get('broadcasted'), (u7c or {}).get('broadcasted'))
    delete_set(set_of(txu7c))
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
    check('7c endpoints restored to the stubs', s == 200 and r.get('primaryApiUrl') == STUB_BASE_P, r)
    # (d) unconfirmed spend at add time is a warning only
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100707), 'label': 'U7d unconfirmed add',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0'}}})
    txu7d = r['tx']['id'] if s == 201 else None
    check('7d unconfirmed spend at add time -> 201 WITH triggerWarning (not a 400)',
          s == 201 and isinstance(r.get('triggerWarning'), str) and 'unconfirmed' in r.get('triggerWarning'), r.get('triggerWarning'))
    if txu7d:
        delete_set(set_of(txu7d))

    # --- 11. UTXO confirmation modes ---
    # FINNEY:0: confirmed spend, 11 confirmations. CONFLICT:0:
    # unconfirmed on the primary, 11 confirmations on the secondary.
    delete_all_txs()
    # (a) unconfirmed mode (0) fires on an unconfirmed spend.
    # The add-time gate sees it as already satisfied (fire).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101101), 'label': 'U11a unconfirmed fires',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0', 'confirmations': 0}}})
    check('11a adding an unconfirmed-mode tx on an unconfirmed spend WITHOUT triggerConfirmed -> 400',
          s == 400 and 'already spent' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101101), 'label': 'U11a unconfirmed fires',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0', 'confirmations': 0}},
                                            'triggerConfirmed': True})
    txu11a = r['tx']['id'] if s == 201 else None
    check('11a the same tx WITH triggerConfirmed -> 201, stored with confirmations 0',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0', 'condition': 'spent', 'confirmations': 0}}, r)
    s, r, res = release_results()
    check('11a one release check: the unconfirmed-mode tx broadcasts on the unconfirmed spend',
          res.get(txu11a, {}).get('action') == 'broadcast', res.get(txu11a))
    check("11a the broadcast's release record carries trigger 'utxo'",
          ((state_tx(txu11a) or {}).get('release') or {}).get('trigger') == 'utxo', (state_tx(txu11a) or {}).get('release'))
    # (b) N confirmations fires at the threshold (11 of 11).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101103), 'label': 'U11b 11 of 11',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 11}},
                                            'triggerConfirmed': True})
    txu11b = r['tx']['id'] if s == 201 else None
    check('11b N=11 tx on FINNEY:0 (11 confirmations) added with triggerConfirmed -> 201', s == 201, r)
    s, r, res = release_results()
    check('11b one release check: the N=11 tx broadcasts (11 of 11, at threshold)',
          res.get(txu11b, {}).get('action') == 'broadcast', res.get(txu11b))
    # (c) N confirmations watches below the threshold (11 of 12).
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 12}}})
    check('11c /api/triggers/check on FINNEY:0 with N=12 -> fire false, 11 of 12',
          s == 200 and r.get('fire') is False and r.get('detail', {}).get('confirmations') == 11
          and '11 of 12' in (r.get('reason') or ''), r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101105), 'label': 'U11c 11 of 12',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 12}}})
    txu11c = r['tx']['id'] if s == 201 else None
    check('11c adding an N=12 tx WITHOUT triggerConfirmed -> 201 (not yet firing, no block)',
          s == 201, r)
    s, r, res = release_results()
    check('11c one release check: the N=12 tx is skipped, watching with progress',
          res.get(txu11c, {}).get('action') == 'skipped' and res.get(txu11c, {}).get('triggerStatus') == 'watching'
          and '11 of 12' in (res.get(txu11c, {}).get('reason') or ''), res.get(txu11c))
    check('11c the N=12 tx is not broadcast', not (state_tx(txu11c) or {}).get('broadcasted'), state_tx(txu11c))
    # (d) the already-spent guard is mode-aware: N=6 fires
    # (11 >= 6), N=12 does not (11 < 12).
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 6}}})
    check('11d /api/triggers/check on FINNEY:0 with N=6 -> fire true (11 >= 6)',
          s == 200 and r.get('fire') is True and r.get('detail', {}).get('confirmations') == 11, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101107), 'label': 'U11d N=6 no confirm',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 6}}})
    check('11d adding an N=6 tx WITHOUT triggerConfirmed -> 400 (already satisfied)',
          s == 400 and 'already spent' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101107), 'label': 'U11d N=6 confirmed',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 6}},
                                            'triggerConfirmed': True})
    check('11d the same N=6 tx WITH triggerConfirmed -> 201', s == 201, r)
    if s == 201:
        delete_set(set_of(r['tx']['id']))
    # (e) validation: confirmations must be an integer 0..100.
    for bad, why in ((-1, 'negative'), (101, 'over 100'), (1.5, 'non-integer'), ('6', 'string'), (None, 'null')):
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101109), 'label': 'U11e bad confs',
                                                'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1', 'confirmations': bad}}})
        check('11e confirmations %s (%s) -> 400 invalid trigger' % (bad, why),
              s == 400 and 'invalid trigger' in (r.get('error') or ''), (s, r))
    # (f) the default is still 1 (confirmed-only) when omitted.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101111), 'label': 'U11f default',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}})
    check('11f a utxo trigger with no confirmations stores confirmations 1',
          s == 201 and r.get('tx', {}).get('trigger', {}).get('params', {}).get('confirmations') == 1, r)
    # (g) the edit path gates the same way (PUT without
    # triggerConfirmed on an already-satisfied utxo rule -> 400).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101113), 'label': 'U11g edit gate',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txu11g = r['tx']['id'] if s == 201 else None
    check('11g a check-in tx added for the edit gate', s == 201, r)
    s, r = put_set(set_of(txu11g), {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 6}}})
    check('11g PUT to an already-satisfied utxo rule WITHOUT triggerConfirmed -> 400',
          s == 400 and 'already spent' in (r.get('error') or ''), (s, r))
    s, r = put_set(set_of(txu11g), {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 6}}, 'triggerConfirmed': True})
    check('11g the same PUT WITH triggerConfirmed -> 200, stored with confirmations 6',
          s == 200 and r.get('set', {}).get('trigger') == {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'condition': 'spent', 'confirmations': 6}}, r)

    # --- 13. UTXO catch-up + full-tick cadence ---
    # FINNEY:0 is a confirmed spend; the override moves it to 2
    # confirmations, so a rule asking for fewer is first seen at a
    # higher count and must still fire (>= N, never == N). Restart
    # first so the manual checks land in one 60 s tick window.
    delete_all_txs()
    check('13 restart before the catch-up evals (fresh full-tick clock)', restart())
    # (a) N=1 noticed at 2 confirmations fires (catch-up).
    s, pr = set_outspend(FINNEY, 0, 899999)
    check('13a outspend override set: FINNEY:0 at block 899999 (2 confirmations)',
          s == 200 and pr.get('overrides', {}).get(FINNEY.lower() + ':0') == 899999, pr)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 1}}})
    check('13a /api/triggers/check N=1 at 2 confirmations -> fire true (catch-up, 2 >= 1)',
          s == 200 and r.get('fire') is True and r.get('detail', {}).get('confirmations') == 2
          and '2 confirmations' in (r.get('reason') or ''), r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 130101), 'label': 'U13a N=1 caught at 2',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 1}},
                                            'triggerConfirmed': True})
    txu13a = r['tx']['id'] if s == 201 else None
    check('13a an N=1 tx on FINNEY:0 at 2 confirmations added with triggerConfirmed -> 201', s == 201, r)
    s, r, res = release_results()
    check('13a one release check: the N=1 tx broadcasts (caught at 2, fires on >=)',
          res.get(txu13a, {}).get('action') == 'broadcast', res.get(txu13a))
    check('13a the N=1 tx is broadcast', bool((state_tx(txu13a) or {}).get('broadcasted')), state_tx(txu13a))
    # (b) N=0 seen at 2 confirmations fires.
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 0}}})
    check('13b /api/triggers/check N=0 at 2 confirmations -> fire true (unconfirmed mode, any spend)',
          s == 200 and r.get('fire') is True and (r.get('reason') or '') == 'spent — firing', r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 130103), 'label': 'U13b N=0 caught at 2',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 0}},
                                            'triggerConfirmed': True})
    txu13b = r['tx']['id'] if s == 201 else None
    check('13b an N=0 tx on FINNEY:0 at 2 confirmations added with triggerConfirmed -> 201', s == 201, r)
    s, r, res = release_results()
    check('13b one release check: the N=0 tx broadcasts (confirmed spend satisfies unconfirmed mode)',
          res.get(txu13b, {}).get('action') == 'broadcast', res.get(txu13b))
    # (c) N=3 seen at 2 does not fire yet, and the add is not blocked.
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 3}}})
    check('13c /api/triggers/check N=3 at 2 confirmations -> fire false, 2 of 3',
          s == 200 and r.get('fire') is False and r.get('detail', {}).get('confirmations') == 2
          and '2 of 3' in (r.get('reason') or ''), r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 130105), 'label': 'U13c N=3 at 2',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 3}}})
    txu13c = r['tx']['id'] if s == 201 else None
    check('13c adding an N=3 tx WITHOUT triggerConfirmed -> 201 (not yet firing, no block)', s == 201, r)
    s, r, res = release_results()
    check('13c one release check: the N=3 tx is skipped, watching with progress',
          res.get(txu13c, {}).get('action') == 'skipped' and res.get(txu13c, {}).get('triggerStatus') == 'watching'
          and '2 of 3' in (res.get(txu13c, {}).get('reason') or ''), res.get(txu13c))
    check('13c the N=3 tx is not broadcast', not (state_tx(txu13c) or {}).get('broadcasted'), state_tx(txu13c))
    # (d) Cadence, static: the full tick runs every check cadence for
    # every rule type, the hourly tick only does housekeeping, and
    # both the tick interval and the price cache TTL follow the
    # configured cadence (re-armed on startup, settings save and
    # restore). Checked in the modules that hold them.
    _release = open(os.path.join(APP, 'lib', 'release.js')).read()
    _prices = open(os.path.join(APP, 'lib', 'prices.js')).read()
    _all = open(os.path.join(APP, 'server.js')).read()
    for _f in sorted(os.listdir(os.path.join(APP, 'lib'))):
        if _f.endswith('.js'):
            _all += open(os.path.join(APP, 'lib', _f)).read()
    # rearmFullTick falls back to 60 s if state cannot load, instead
    # of crashing at startup.
    check('13d the full tick interval tracks the saved check cadence (rearmFullTick, not a hard-coded 60s)',
          'function rearmFullTick()' in _release
          and 'checkCadenceSecondsOf(store.loadState(DATA_DIR).settings)' in _release
          and 'setInterval(runFullTick, seconds * 1000)' in _release
          and 'could not read check cadence' in _release, '')
    check('13d the price cache TTL tracks the check cadence (fetchPriceCached takes the cadence, no fixed 60s constant)',
          'async function fetchPriceCached(sources, cadenceSeconds)' in _prices
          and 'PRICE_CACHE_MAX_AGE_MS' not in _prices, '')
    check('13d the full tick evaluates every type together (no onlyTypes filter anywhere)',
          'evaluateRelease({ automatic: true })' in _release and 'onlyTypes' not in _all, '')
    # The hourly tick never evaluates, but still refreshes nodes and
    # confirmations.
    _start = _release.find('async function runHourlyTick() {')
    _end = _release.find('\n}\n', _start) if _start != -1 else -1
    _hourly = _release[_start:_end] if _start != -1 and _end != -1 else ''
    check('13d the hourly tick does housekeeping only (no release evaluation)',
          _hourly != '' and 'evaluateRelease' not in _hourly
          and 'testNodes()' in _hourly and 'refreshConfirmations(' in _hourly, _hourly[:200])
    # (e) Cadence, behavioural: an armed UTXO tx (already spent) and a
    # due check-in tx both broadcast on the next 60 s full tick.
    delete_all_txs()
    check('13e restart before the full-tick eval (fresh tick clock)', restart())
    # Cadence 10 s for this section only, so the full tick fires
    # quickly (60 s is covered in §20). Restored after.
    s, r = req('PUT', '/api/settings', {'checkCadenceSeconds': 10})
    check('13e cadence set to 10 s for this section', s == 200, (s, r))
    set_clock(0)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 130201), 'label': 'U13e full tick utxo',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0', 'confirmations': 1}},
                                            'triggerConfirmed': True})
    txu13e = r['tx']['id'] if s == 201 else None
    check('13e an armed N=1 UTXO tx added (already spent at 2 confs)', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 130203), 'label': 'U13e full tick checkin',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txc13e = r['tx']['id'] if s == 201 else None
    check('13e a check-in tx added on a fresh clock', s == 201, r)
    set_clock(36)
    # Poll until both broadcast.
    txu13e_broadcast = False
    txc13e_broadcast = False
    for _ in range(15):
        if (state_tx(txu13e) or {}).get('broadcasted'):
            txu13e_broadcast = True
        if (state_tx(txc13e) or {}).get('broadcasted'):
            txc13e_broadcast = True
        if txu13e_broadcast and txc13e_broadcast:
            break
        time.sleep(2)
    check('13e the full tick broadcast the UTXO tx (all types evaluated every minute)',
          txu13e_broadcast, state_tx(txu13e))
    check('13e the full tick broadcast the due check-in tx too (no more hourly-only check-in)',
          txc13e_broadcast, state_tx(txc13e))
    s, r, res = release_results()
    check('13e a manual release check afterwards finds both already broadcast',
          res.get(txc13e, {}).get('action') == 'skipped' and res.get(txu13e, {}).get('action') == 'skipped', res)
    # (Optimization O4) Restore the 60 s cadence before the
    # next section.
    s, r = req('PUT', '/api/settings', {'checkCadenceSeconds': 60})
    check('13e cadence restored to 60 s', s == 200, (s, r))
    # Clear the outspend override so the suite ends clean.
    s, pr = set_outspend(FINNEY, 0, None)
    check('13e outspend override cleared',
          s == 200 and (FINNEY.lower() + ':0') not in (pr.get('overrides') or {}), pr)
