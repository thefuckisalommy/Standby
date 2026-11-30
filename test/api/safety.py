"""API suite: broadcast safety. Every case counts what actually reached the
nodes (the stubs' broadcast counters), not only what the API answers:
nothing goes out while disarmed, unmet or held by a grace; a released
transaction goes out exactly once; dry runs, previews and blocked adds send
nothing. Each case covers every trigger type."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def sends():
    """Broadcast attempts the primary and secondary stubs have seen."""
    return tuple(req('GET', '/__test__/broadcast-count', base=b)[1].get('count') for b in (STUB_BASE_P, STUB_BASE_S))


def check_no_sends(name, before):
    now = sends()
    check(name, now == before, 'before=%s after=%s' % (before, now))


def run():
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
    check('S setup: nodes point at the stubs', s == 200, (s, r))
    s, r = set_outspend(FINNEY, 0, STUB_TIP - 1)
    check('S setup: FINNEY:0 spent with 2 confirmations', s == 200, (s, r))
    # One met rule per type; check-in is met once its clock is 40 days old.
    met = [
        ('check-in', {'type': 'checkin', 'params': {'thresholdDays': 35}}),
        ('price', {'type': 'price', 'params': {'op': '>=', 'value': 90000}}),
        ('UTXO', {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0'}}),
        ('block-height', {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP - 1000}}),
        ('set-date', {'type': 'setdate', 'params': {'fireAt': iso_ago(hours=1)}}),
        ('fee-market', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}),
    ]
    unmet = [
        ('check-in', {'type': 'checkin', 'params': {'thresholdDays': 35}}),
        ('price', {'type': 'price', 'params': {'op': '>=', 'value': 150000}}),
        ('UTXO', {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}),
        ('block-height', {'type': 'blockheight', 'params': {'targetHeight': STUB_TIP + 1000}}),
        ('set-date', {'type': 'setdate', 'params': {'fireAt': iso_in(days=30)}}),
        ('fee-market', {'type': 'feemarket', 'params': {'maxFeeRate': 0.5}}),
        ('manual', {'type': 'manual', 'params': {}}),
    ]

    # --- S1. disarmed: a met rule of every type sends nothing ---------
    base = sends()
    ids = {}
    for i, (name, trig) in enumerate(met):
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120000 + i * 2), 'label': 'S disarmed ' + name,
                                                'trigger': trig, 'enabled': False})
        check('S1 a disarmed %s tx adds' % name, s == 201 and r['set']['enabled'] is False, (s, r))
        ids[name] = r['tx']['id'] if s == 201 else None
    check('S1 app restarted with the check-in clock 40 days old (the startup tick runs)', restart(lambda: set_clock(40)))
    s, r, res = release_results()
    for name, _ in met:
        check('S1 the disarmed %s tx is skipped' % name, res.get(ids[name], {}).get('action') == 'skipped', res.get(ids[name]))
    check_no_sends('S1 nothing reached either node (startup tick and release check)', base)

    # --- S2. armed but unmet: nothing sends ---------------------------
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('S2 a check-in lands (fresh clock)', s == 200, (s, r))
    unmet_ids = {}
    for i, (name, trig) in enumerate(unmet):
        s, r = add_tx('S unmet ' + name, trig, 120100 + i * 2)
        check('S2 an armed unmet %s tx adds' % name, s == 201, (s, r))
        unmet_ids[name] = r['tx']['id'] if s == 201 else None
    s, r, res = release_results()
    for name, _ in unmet:
        check('S2 the unmet %s tx is skipped' % name, res.get(unmet_ids[name], {}).get('action') == 'skipped', res.get(unmet_ids[name]))
    check_no_sends('S2 nothing reached either node', base)
    for tid in unmet_ids.values():
        delete_set(set_of(tid))

    # --- S3. a grace holds every met type; resume sends each once -----
    def grace_on():
        stj = load_state_file()
        stj['checkin']['lastOnlineAt'] = iso_ago(days=10)
        stj['grace'] = {'offlineDays': 10, 'startedAt': iso_ago(hours=1), 'durationDays': 7, 'resumedAt': None}
        save_state_file(stj)
    check('S3 app restarted with an active grace', restart(grace_on))
    s, st = req('GET', '/api/state')
    check('S3 the grace is active', (st.get('grace') or {}).get('active') is True, st.get('grace'))
    for name, _ in met:
        s, r = put_set(set_of(ids[name]), {'enabled': True})
        check('S3 the %s set arms during the grace' % name, s == 200, (s, r))

    def backdate_clock():
        stj = load_state_file()
        stj['checkin']['lastCheckinAt'] = iso_ago(days=40)
        save_state_file(stj)
    # Arming a check-in set resets its clock; age it again (the grace
    # stays on file).
    check('S3 app restarted with the check-in clock 40 days old again', restart(backdate_clock))
    s, r, res = release_results()
    for name, _ in met:
        check('S3 the armed met %s tx is held (skipped, status grace)' % name,
              res.get(ids[name], {}).get('action') == 'skipped' and res.get(ids[name], {}).get('triggerStatus') == 'grace',
              res.get(ids[name]))
    check_no_sends('S3 nothing reached either node during the grace', base)
    s, r = req('POST', '/api/grace/resume', {})
    check('S3 resumed', s == 200, (s, r))
    s, r, res = release_results()
    for name, _ in met:
        check('S3 the %s tx broadcasts once resumed' % name, res.get(ids[name], {}).get('action') == 'broadcast', res.get(ids[name]))
    now = sends()
    check('S3 the primary took exactly one send per transaction, the secondary none',
          now == (base[0] + len(met), base[1]), 'before=%s after=%s' % (base, now))

    # --- S4. sent once, never again -----------------------------------
    sent = sends()
    for _ in range(2):
        s, r, res = release_results()
    check('S4 later release checks do not broadcast them again',
          all(res.get(ids[name], {}).get('action') != 'broadcast' for name, _ in met), {n: res.get(ids[n], {}).get('action') for n, _ in met})
    for name, _ in met:
        s, r = broadcast_set(set_of(ids[name]))
        check('S4 a manual broadcast of the sent %s set is skipped (already broadcast)' % name,
              s == 200 and result_for(r, ids[name]).get('reason') == 'already broadcast', r)
    check_no_sends('S4 nothing more reached either node', sent)
    delete_all_txs()

    # --- S5. dry runs, previews and blocked adds send nothing ---------
    sent = sends()
    for i, (name, trig) in enumerate(met[1:]):
        hexs = craft(1, 120200 + i * 2)
        s, r = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': hexs})
        check('S5 a preview of the %s tx answers' % name, s == 200 and r.get('txid'), (s, r))
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': hexs, 'label': 'S blocked ' + name, 'trigger': trig})
        check('S5 an armed met %s add without triggerConfirmed is blocked (400)' % name, s == 400, (s, r))
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': hexs, 'label': 'S dry ' + name, 'trigger': trig, 'enabled': False})
        tid = r['tx']['id'] if s == 201 else None
        s, r = req('POST', '/api/broadcast/test', {'id': tid})
        check('S5 a dry run of the disarmed met %s tx answers' % name, s == 200, (s, r))
    check_no_sends('S5 nothing reached either node', sent)
    delete_all_txs()
    s, r = set_outspend(FINNEY, 0, None)
    check('S cleanup: FINNEY:0 override cleared', s == 200, (s, r))
