"""API suite: broadcast safety. Every case counts what actually reached the
nodes (the stubs' broadcast counters), not only what the API answers:
nothing goes out while disarmed, unmet or held by a grace; a released
transaction goes out exactly once; dry runs, previews and blocked adds send
nothing. Each case covers every trigger type."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def check_no_sends(name, before):
    now = broadcast_counts()
    check(name, now == before, 'before=%s after=%s' % (before, now))


def run():
    setting({'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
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
    base = broadcast_counts()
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
    check('S3 app restarted after a 10-day gap (a grace starts)', restart_after_gap(10))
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
    now = broadcast_counts()
    check('S3 the primary took exactly one send per transaction, the secondary none',
          now == (base[0] + len(met), base[1]), 'before=%s after=%s' % (base, now))

    # --- S4. sent once, never again -----------------------------------
    sent = broadcast_counts()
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
    sent = broadcast_counts()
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
    # --- S6. the public fallback, by design --------------------------
    # A set that fired and failed to reach Slipstream two days ago, with a
    # 1-day public fallback. A check-in since then does not cancel it: the
    # send was decided when the set fired, and the fallback only changes
    # the route. Disarming before the deadline does stop it.
    def slipstream_failed_two_days_ago(label, value, enabled):
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, value), 'label': label, 'enabled': enabled,
                                                'trigger': {'type': 'manual', 'params': {}},
                                                'broadcastVia': 'slipstream', 'publicFallbackDays': 1})
        tid = r['tx']['id'] if s == 201 else None
        if tid:
            stj = load_state_file()
            for tx in stj['bitcoin']['txs']:
                if tx['id'] == tid:
                    tx['slipstreamFirstAttemptAt'] = iso_ago(days=2)
                    tx['release'] = {'status': 'failed', 'kind': 'release', 'trigger': 'checkin', 'txid': tx['txid'],
                                     'method': 'slipstream', 'lastAttemptAt': iso_ago(days=2), 'error': 'MARA unreachable'}
            save_state_file(stj)
        check('%s: a Slipstream tx that failed to submit two days ago (1-day fallback)' % label, bool(tid), (s, r))
        return tid
    armed6 = slipstream_failed_two_days_ago('S6 armed', 120300, True)
    disarmed6 = slipstream_failed_two_days_ago('S6 disarmed', 120302, False)
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('S6 a check-in lands after the failed attempt', s == 200 and r.get('ok') is True, (s, r))
    sent = broadcast_counts()
    s, r = req('POST', '/api/release/check', {})
    fb = {x.get('id'): x for x in r.get('fallbacks') or []}
    check('S6 the armed set falls back to a public broadcast despite the check-in',
          fb.get(armed6, {}).get('action') == 'broadcast', r.get('fallbacks'))
    check('S6 the disarmed set does not fall back', disarmed6 not in fb, r.get('fallbacks'))
    now = broadcast_counts()
    check('S6 exactly one public send reached the primary node',
          now == (sent[0] + 1, sent[1]), 'before=%s after=%s' % (sent, now))
    t6 = state_tx(armed6) or {}
    check('S6 the armed tx is recorded as broadcast, its route now public',
          bool(t6.get('broadcasted')) and t6.get('broadcastVia') == 'public', (t6.get('broadcasted'), t6.get('broadcastVia')))
    delete_all_txs()
    # S6b: vacation does not hold the fallback of a check-in set either:
    # the send was decided when it fired.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120304), 'label': 'S6b vacation', 'enabled': True,
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}},
                                            'broadcastVia': 'slipstream', 'publicFallbackDays': 1})
    vac6 = r['tx']['id'] if s == 201 else None
    if vac6:
        stj = load_state_file()
        for tx in stj['bitcoin']['txs']:
            if tx['id'] == vac6:
                tx['slipstreamFirstAttemptAt'] = iso_ago(days=2)
                tx['release'] = {'status': 'failed', 'kind': 'release', 'trigger': 'checkin', 'txid': tx['txid'],
                                 'method': 'slipstream', 'lastAttemptAt': iso_ago(days=2), 'error': 'MARA unreachable'}
        save_state_file(stj)
    check('S6b a check-in set whose Slipstream submit failed two days ago (1-day fallback)', bool(vac6), (s, r))
    setting({'vacationMode': True})
    s, r = req('POST', '/api/release/check', {})
    fb = {x.get('id'): x for x in r.get('fallbacks') or []}
    check('S6b vacation mode does not hold the public fallback', fb.get(vac6, {}).get('action') == 'broadcast', r.get('fallbacks'))
    setting({'vacationMode': False})
    delete_all_txs()
    # --- S7. an unreadable trigger never fires ------------------------
    # A set armed on a rule type this version cannot read (as after a
    # downgrade), with the check-in clock 40 days old: it must not become a
    # 35-day check-in that fires. It loads as Manual and disarmed.
    s, r = add_tx('S7 unreadable', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 120400)
    s7 = set_of(r['tx']['id']) if s == 201 else None
    check('S7 an armed check-in set adds', bool(s7), (s, r))

    def unreadable_rule_and_old_clock():
        stj = load_state_file()
        for x in stj['bitcoin']['sets']:
            if x['id'] == s7:
                x['trigger'] = {'op': 'OR', 'rules': [{'type': 'futurerule', 'params': {}}]}
        stj['checkin']['lastCheckinAt'] = iso_ago(days=40)
        save_state_file(stj)
    sent = broadcast_counts()
    check('S7 app restarted with an unreadable rule and a 40-day-old clock', restart(unreadable_rule_and_old_clock))
    st7 = next((x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if x.get('id') == s7), {})
    check('S7 the set loads as Manual and disarmed',
          st7.get('enabled') is False and (st7.get('trigger') or {}).get('type') == 'manual', (st7.get('enabled'), st7.get('trigger')))
    check('S7 its history says why', any('could not be read' in (e.get('detail') or '') for e in st7.get('history') or []), st7.get('history'))
    s, r, res = release_results()
    check_no_sends('S7 nothing reached either node (startup tick and release check)', sent)
    delete_all_txs()
    # Data written by a newer version is refused, untouched.
    def newer_version():
        stj = load_state_file()
        stj['version'] = 99
        save_state_file(stj)
    check('S7 data from a newer version: the app does not come up healthy', not restart(newer_version))
    check('S7 the newer data is left as it was', load_state_file().get('version') == 99, load_state_file().get('version'))

    def back_to_current():
        stj = load_state_file()
        stj['version'] = 7
        save_state_file(stj)
    check('S7 the app comes back with the data version restored', restart(back_to_current))

    # --- S8. set edits cannot route around the lock or the clock -----
    # (a) A set with one member already sent: a txIds list naming the
    # other member twice is refused, and the sent member stays.
    s, sset, (a8, b8) = add_set('S8 locked', [craft(1, 120500), craft(1, 120502)], trigger={'type': 'manual', 'params': {}})
    check('S8 a two-transaction set adds', s == 201 and a8 and b8, sset)
    set_tx_fate(b8, release={'status': 'broadcast', 'kind': 'release', 'trigger': 'manual', 'txid': state_tx(b8)['txid'],
                             'method': 'primary', 'broadcastedAt': iso_now()})
    s, r = put_set(sset['id'], {'txIds': [a8, a8]})
    check('S8 a txIds list naming a member twice is refused (400)', s == 400 and 'more than once' in (r.get('error') or ''), (s, r))
    members8 = next((x.get('txIds') for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if x.get('id') == sset['id']), [])
    check('S8 the sent member is still in the set', b8 in members8, members8)
    delete_all_txs()
    # (b) Shortening an armed check-in rule past due resets the check-in
    # instead of firing: 20 days in, 35 days becomes 10.
    s, r = add_tx('S8 shorten', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 120504)
    s8 = set_of(r['tx']['id']) if s == 201 else None
    check('S8 an armed 35-day check-in set adds', bool(s8), (s, r))
    set_clock(20)
    sent = broadcast_counts()
    s, r = put_set(s8, {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 10}}})
    check('S8 shortening it to 10 days (20 have passed) saves and resets the check-in',
          s == 200 and r.get('checkinReset') is True, (s, r))
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(checkin_last().replace('Z', '+00:00'))).total_seconds()
    check('S8 the check-in clock is now fresh', age < 300, checkin_last())
    s, r, res = release_results()
    check_no_sends('S8 nothing reached either node', sent)
    delete_all_txs()

    # --- S9. a trigger changed mid-evaluation does not fire ----------
    # A met fee-market set; the fee answers are slowed, and while a release
    # check waits on them the trigger is changed to Manual. The check must
    # not send on the old trigger, nor store its state on the new one.
    s, r = add_tx('S9 edited', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}, 120600, trigger_confirmed=True)
    s9 = set_of(r['tx']['id']) if s == 201 else None
    check('S9 an armed, met fee-market set adds', bool(s9), (s, r))
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 4000}, base=b)
    clear_caches()
    sent = broadcast_counts()
    out = {}
    worker = threading.Thread(target=lambda: out.update(r=req('POST', '/api/release/check', {}, timeout=60)))
    worker.start()
    time.sleep(1.5)
    s, r = put_set(s9, {'trigger': {'type': 'manual', 'params': {}}})
    check('S9 the trigger changes to Manual while the check waits on the fee', s == 200, (s, r))
    worker.join(60)
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 0}, base=b)
    check_no_sends('S9 the check sent nothing on the old trigger', sent)
    st9 = next((x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if x.get('id') == s9), {})
    check('S9 the set keeps its new trigger', (st9.get('trigger') or {}).get('type') == 'manual', st9.get('trigger'))
    delete_all_txs()

    # --- S10. the last check before a send reads fresh spend data -----
    # With an hour's cadence, a dry run caches FINNEY:1 as unspent; it is
    # then spent elsewhere. A Broadcast must see the spend (stale), not
    # send on the cached answer.
    setting({'checkCadenceSeconds': 3600})
    s, r = add_tx('S10 fresh', {'type': 'manual', 'params': {}}, 120700)
    s10 = r['tx']['id'] if s == 201 else None
    check('S10 a manual transaction on FINNEY:1 adds', bool(s10), (s, r))
    s, r = add_tx('S11 kept', {'type': 'manual', 'params': {}}, 120702)
    s11 = r['tx']['id'] if s == 201 else None
    check('S11 a second transaction on FINNEY:1 adds', bool(s11), (s, r))
    s, r = req('POST', '/api/broadcast/test', {'id': s10})
    check('S10 a dry run reads FINNEY:1 as unspent', s == 200, (s, r))
    set_outspend(FINNEY, 1, STUB_TIP - 1)
    sent = broadcast_counts()
    s, r = broadcast_set(set_of(s10))
    check('S10 Broadcast finds the input spent (stale)', s == 200 and result_for(r, s10).get('action') == 'stale', (s, r))
    check_no_sends('S10 nothing was sent on the cached answer', sent)

    # --- S11. a node being down does not overwrite a record ------------
    # A dry run on cold caches marks the second transaction stale. With
    # both nodes unreachable, Broadcast skips it and keeps the stale record
    # (not 'failed').
    clear_caches()
    s, r = req('POST', '/api/broadcast/test', {'id': s11})
    rel = (state_tx(s11) or {}).get('release') or {}
    check('S11 a dry run marks the second transaction stale', s == 200 and rel.get('status') == 'stale', (s, rel))
    setting({'primaryApiUrl': 'http://127.0.0.1:9', 'secondaryApiUrl': 'http://127.0.0.1:9'})
    s, r = broadcast_set(set_of(s11))
    check('S11 Broadcast with the nodes down skips the stale transaction',
          s == 200 and result_for(r, s11).get('action') == 'skipped', (s, r))
    rel = (state_tx(s11) or {}).get('release') or {}
    check('S11 the stale record stands', rel.get('status') == 'stale', rel)
    setting({'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S, 'checkCadenceSeconds': 60})
    set_outspend(FINNEY, 1, None)
    delete_all_txs()

    # --- S12. a set that fired keeps sending -------------------------
    # Two price sets fire while both nodes refuse every broadcast. The price
    # then falls back below the rule. The first set still sends on the
    # next check (fired once is the point of no return); the second was
    # disarmed and re-armed by the owner, which clears the mark, so it
    # waits for its rule again.
    # Each spends its own unspent parent (earlier sections spent FINNEY:1).
    price_rule = {'type': 'price', 'params': {'op': '>=', 'value': 90000}}
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft_prev('a1' * 32, 0, 120800), 'label': 'S12 keeps going',
                                            'notes': '', 'trigger': price_rule, 'triggerConfirmed': True})
    keep12 = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft_prev('a2' * 32, 0, 120802), 'label': 'S12 owner stopped',
                                            'notes': '', 'trigger': price_rule, 'triggerConfirmed': True})
    stop12 = r['tx']['id'] if s == 201 else None
    check('S12 two armed, met price sets add', bool(keep12 and stop12))
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/broadcast-fail', {'fail': True}, base=b)
    s, r = req('POST', '/api/release/check', {})
    sets12 = {x.get('id'): x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', [])}
    check('S12 both fire, both sends fail, both sets are marked fired',
          all(((state_tx(t) or {}).get('release') or {}).get('status') == 'failed' and sets12.get(set_of(t), {}).get('firedAt')
              for t in (keep12, stop12)), [((state_tx(t) or {}).get('release'), sets12.get(set_of(t), {}).get('firedAt')) for t in (keep12, stop12)])
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/broadcast-fail', {'fail': False}, base=b)
    set_price(usd=80000)
    clear_caches()
    s, r = put_set(set_of(stop12), {'enabled': False})
    s2, r2 = put_set(set_of(stop12), {'enabled': True})
    check('S12 the owner disarms and re-arms the second set', s == 200 and s2 == 200, (s, r, s2, r2))
    sent = broadcast_counts()
    s, r = req('POST', '/api/release/check', {})
    check('S12 with the price back below, the first set still sends its transaction',
          bool((state_tx(keep12) or {}).get('broadcasted')), (state_tx(keep12) or {}).get('release'))
    check('S12 the re-armed set waits for its rule again', not (state_tx(stop12) or {}).get('broadcasted'), (state_tx(stop12) or {}).get('release'))
    now = broadcast_counts()
    check('S12 exactly one send', now == (sent[0] + 1, sent[1]), 'before=%s after=%s' % (sent, now))
    set_price(usd=98200)
    clear_caches()
    delete_all_txs()

    # --- S13. "Arm all" leaves a set that has partly gone out alone ----
    # One member is out (confirmed), the other failed: the set's arm is
    # locked, as on its own edit.
    s, r, ids13 = add_set('S13 partly out', [craft(1, 120900), craft(1, 120902)], {'type': 'manual', 'params': {}})
    check('S13 a two-transaction set adds', s == 201 and all(ids13), (s, r))
    stj = load_state_file()
    for tx in stj['bitcoin']['txs']:
        if tx['id'] == ids13[0]:
            tx['broadcasted'] = {'txid': tx['txid'], 'broadcastedAt': iso_ago(hours=2), 'method': 'primary',
                                 'confirmations': 1, 'blockHeight': STUB_TIP, 'found': True, 'checkedAt': iso_ago(hours=1)}
            tx['release'] = {'status': 'broadcast', 'kind': 'broadcast', 'trigger': 'manual', 'txid': tx['txid'], 'method': 'primary', 'broadcastedAt': iso_ago(hours=2)}
        if tx['id'] == ids13[1]:
            tx['release'] = {'status': 'failed', 'kind': 'broadcast', 'trigger': 'manual', 'txid': tx['txid'], 'method': 'primary',
                             'lastAttemptAt': iso_ago(hours=2), 'error': 'test'}
    save_state_file(stj)
    s, r = req('POST', '/api/bitcoin/txs/arm-all', {'enabled': False})
    st13 = next((x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if x.get('id') == set_of(ids13[1])), {})
    check('S13 Disarm all leaves the partly sent set armed', s == 200 and st13.get('enabled') is True, (s, r, st13.get('enabled')))
    delete_all_txs()

    # --- S14. a failed transaction still counts for the shared-input warning
    s, r = add_tx('S14 a', {'type': 'manual', 'params': {}}, 121000)
    a14 = r['tx']['id'] if s == 201 else None
    s, r = add_tx('S14 b', {'type': 'manual', 'params': {}}, 121002)
    b14 = r['tx']['id'] if s == 201 else None
    setting({'primaryApiUrl': 'http://127.0.0.1:9', 'secondaryApiUrl': 'http://127.0.0.1:9'})
    broadcast_set(set_of(a14))
    setting({'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
    check('S14 one of two transactions on FINNEY:1 failed to send', ((state_tx(a14) or {}).get('release') or {}).get('status') == 'failed',
          (state_tx(a14) or {}).get('release'))
    overlaps = (req('GET', '/api/state')[1].get('bitcoin') or {}).get('overlaps') or []
    check('S14 the shared-input warning still names both', any(a14 in json.dumps(o) and b14 in json.dumps(o) for o in overlaps), overlaps)
    delete_all_txs()

    def add_on(parent, label, trigger, value, set_id=None):
        body = {'txHex': v.craft_prev(parent * 32, 0, value), 'label': label, 'notes': '', 'triggerConfirmed': True}
        if set_id:
            body['setId'] = set_id
        else:
            body['trigger'] = trigger
        s, r = req('POST', '/api/bitcoin/txs', body)
        return r['tx']['id'] if s == 201 else None
    def nodes_refuse(fail):
        for b in (STUB_BASE_P, STUB_BASE_S):
            req('POST', '/__test__/broadcast-fail', {'fail': fail}, base=b)
    def fired_at(tx_id):
        return next((x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if tx_id in (x.get('txIds') or [])), {}).get('firedAt')

    # --- S15. a new member does not ride an old firing ----------------
    # A price set fires and fails; the price falls back. Adding a
    # transaction to the set (an owner edit) clears the fired mark: nothing
    # is sent until the rule is met again.
    first15 = add_on('a4', 'S15 fired', price_rule, 121100)
    nodes_refuse(True)
    req('POST', '/api/release/check', {})
    check('S15 the set fires and its send fails', bool(fired_at(first15)), fired_at(first15))
    nodes_refuse(False)
    set_price(usd=80000)
    clear_caches()
    joined15 = add_on('a5', 'S15 joined', None, 121102, set_id=set_of(first15))
    check('S15 a transaction joins the fired set', bool(joined15))
    sent = broadcast_counts()
    req('POST', '/api/release/check', {})
    check('S15 joining clears the fired mark', not fired_at(first15), fired_at(first15))
    check_no_sends('S15 nothing is sent while the rule is not met', sent)
    set_price(usd=98200)
    clear_caches()
    delete_all_txs()

    # --- S16. a check-in does not hide a fired check-in set -----------
    # A check-in set fires while both nodes refuse. A check-in afterwards
    # keeps the failed record (and its retry wait) and the status says the
    # release is due, not on track; the send still goes out.
    ck16 = add_on('a6', 'S16 fired check-in', {'type': 'checkin', 'params': {'thresholdDays': 35}}, 121200)
    nodes_refuse(True)
    check('S16 app restarted with the check-in clock 40 days old', restart(lambda: set_clock(40)))
    req('POST', '/api/release/check', {})
    check('S16 the check-in set fires and its send fails',
          ((state_tx(ck16) or {}).get('release') or {}).get('status') == 'failed' and bool(fired_at(ck16)),
          ((state_tx(ck16) or {}).get('release'), fired_at(ck16)))
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('S16 after a check-in the failed record stays', ((state_tx(ck16) or {}).get('release') or {}).get('status') == 'failed',
          (state_tx(ck16) or {}).get('release'))
    check('S16 after a check-in the status is release due, not on track',
          s == 200 and (r.get('status') or {}).get('state') == 'release-due', (s, (r.get('status') or {}).get('state')))
    nodes_refuse(False)
    req('POST', '/api/release/check', {})
    check('S16 the fired set still sends after the check-in', bool((state_tx(ck16) or {}).get('broadcasted')), (state_tx(ck16) or {}).get('release'))
    delete_all_txs()

    # --- S17. no 'fired' history for a set disarmed during the check ---
    s, r = add_tx('S17 disarmed mid-check', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}, 121300, trigger_confirmed=True)
    s17 = set_of(r['tx']['id']) if s == 201 else None
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 4000}, base=b)
    clear_caches()
    out = {}
    worker = threading.Thread(target=lambda: out.update(r=req('POST', '/api/release/check', {}, timeout=60)))
    worker.start()
    time.sleep(1.5)
    s, r = put_set(s17, {'enabled': False})
    worker.join(60)
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 0}, base=b)
    st17 = next((x for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', []) if x.get('id') == s17), {})
    check('S17 the set disarmed during the check has no fired entry or mark',
          s == 200 and not any(e.get('type') == 'fired' for e in st17.get('history') or []) and not st17.get('firedAt'),
          [e.get('type') for e in st17.get('history') or []])
    delete_all_txs()

    # --- S18. a set deleted during the check sends nothing ------------
    s, r = add_tx('S18 deleted mid-check', {'type': 'feemarket', 'params': {'maxFeeRate': 5}}, 121500, trigger_confirmed=True)
    s18 = set_of(r['tx']['id']) if s == 201 else None
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 4000}, base=b)
    clear_caches()
    sent = broadcast_counts()
    out = {}
    worker = threading.Thread(target=lambda: out.update(r=req('POST', '/api/release/check', {}, timeout=60)))
    worker.start()
    time.sleep(1.5)
    delete_set(s18)
    worker.join(60)
    for b in (STUB_BASE_P, STUB_BASE_S):
        req('POST', '/__test__/fee-delay', {'ms': 0}, base=b)
    check('S18 the check finishes normally', (out.get('r') or (0,))[0] == 200, out.get('r'))
    check_no_sends('S18 a set deleted while the check waited sends nothing', sent)
    check('S18 the set stays deleted', not any(x.get('id') == s18 for x in (req('GET', '/api/state')[1].get('bitcoin') or {}).get('sets', [])))

    s, r = set_outspend(FINNEY, 0, None)
    check('S cleanup: FINNEY:0 override cleared', s == 200, (s, r))
