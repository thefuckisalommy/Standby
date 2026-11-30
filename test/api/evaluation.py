"""API suite: Trigger validation, migration of old trigger shapes, one release check over every trigger, restore of trigger state, Getting Started."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def run():
    # --- 1. health + endpoints -------------------------------------
    s, h = req('GET', '/api/health')
    check('1 health reports version ' + v.VERSION, h.get('version') == v.VERSION, h)
    s, st = req('GET', '/api/state')
    check('1 fresh state: no global threshold in settings, no txs',
          'thresholdDays' not in st.get('settings', {}) and st.get('bitcoin', {}).get('txs') == [], st.get('settings'))
    check('1 fresh state: no price cached yet',
          st.get('bitcoin', {}).get('currentPrice') is None and st.get('bitcoin', {}).get('currentPriceAt') is None, st.get('bitcoin'))
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
    check('1 settings PUT points primary+secondary at the stubs',
          s == 200 and r.get('primaryApiUrl') == STUB_BASE_P and r.get('secondaryApiUrl') == STUB_BASE_S, r)

    # --- 2. trigger field + validation at add ----------------------
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100001), 'label': 'N no trigger', 'notes': ''})
    check('2 no-trigger add -> 201 with check-in trigger at threshold 35, triggerState null',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'checkin', 'params': {'thresholdDays': 35}}
          and r.get('tx', {}).get('triggerState') is None, r)
    txn = r['tx']['id']
    s, st = req('GET', '/api/state')
    tn = [t for t in st.get('bitcoin', {}).get('txs', []) if t.get('id') == txn][0]
    check('2 no-trigger add: GET /api/state shows the same normalized trigger + triggerStatus',
          tn.get('trigger') == {'type': 'checkin', 'params': {'thresholdDays': 35}}
          and tn.get('triggerStatus', {}).get('type') == 'checkin', tn.get('triggerStatus'))
    bad_triggers = [
        ('bad type', {'type': 'bogus', 'params': {}}, 'unknown trigger type'),
        ("bad op '>'", {'type': 'price', 'params': {'op': '>', 'value': 90000}}, "op must be"),
        ("bad outpoint 'xyz:0'", {'type': 'utxo', 'params': {'outpoint': 'xyz:0'}}, 'txid:vout'),
        ('non-numeric thresholdDays', {'type': 'checkin', 'params': {'thresholdDays': '35'}}, 'must be a number'),
    ]
    for i, (label, trig, frag) in enumerate(bad_triggers):
        s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110000 + i * 2), 'label': 'bad ' + label, 'trigger': trig})
        check('2 invalid trigger at add -> 400 (%s)' % label,
              s == 400 and frag in (r.get('error') or ''), (s, r))
    # No range check on a price value: 0 and $999,999,999 are both
    # valid (0 with '>=' already holds, so it needs triggerConfirmed).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110100), 'label': 'P value 0',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 0}}, 'triggerConfirmed': True})
    check('2 price trigger value 0 adds (201, stored normalized)',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 0}}, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 110102), 'label': 'P value 999999999',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 999999999}}})
    check('2 price trigger value 999999999 adds (201, stored normalized, no triggerWarning)',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 999999999}}
          and 'triggerWarning' not in r, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100003), 'label': 'P valid price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('2 valid price trigger stored normalized (asset BTC)',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}, r)
    txp = r['tx']['id']
    check('2 valid price add: holding price rides a triggerWarning on the response',
          isinstance(r.get('triggerWarning'), str) and 'would fire on the next evaluation' in r.get('triggerWarning'), r.get('triggerWarning'))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100005), 'label': 'U valid utxo',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}})
    check('2 valid utxo trigger stored normalized (condition spent, confirmations default 1)',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1', 'condition': 'spent', 'confirmations': 1}}, r)
    txu = r['tx']['id']
    check('2 valid utxo add: unspent outpoint rides no triggerWarning',
          'triggerWarning' not in r, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100007), 'label': 'M valid manual',
                                            'trigger': {'type': 'manual', 'params': {}}})
    check('2 valid manual trigger stored normalized',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'manual', 'params': {}}, r)
    txm = r['tx']['id']

    # --- 3. migration ----------------------------------------------
    stj = load_state_file()
    legacy = holder_of(stj, txn)
    legacy.pop('trigger', None)
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    tn = [t for t in st.get('bitcoin', {}).get('txs', []) if t.get('id') == txn][0]
    check('3 migration: a tx with NO trigger field reads as check-in at threshold 35',
          tn.get('trigger') == {'type': 'checkin', 'params': {'thresholdDays': 35}}, tn.get('trigger'))
    stj = load_state_file()
    legacy = holder_of(stj, txn)
    legacy['trigger'] = {'type': 'bogus', 'params': {}}
    save_state_file(stj)
    s, st = req('GET', '/api/state')
    tn = [t for t in st.get('bitcoin', {}).get('txs', []) if t.get('id') == txn][0]
    check('3 migration: a tx with a bogus trigger also defaults to check-in at threshold 35',
          tn.get('trigger') == {'type': 'checkin', 'params': {'thresholdDays': 35}}, tn.get('trigger'))

    # --- 9. one release check evaluates per-tx triggers ------------
    delete_all_txs()
    # Restart to clear the $1,000,000 reading left by 6e (else the
    # price gate would 400 the next add).
    check('9 caches cleared before the adds (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100901), 'label': 'R9c due checkin',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txr9c = r['tx']['id']
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100907), 'label': 'R9low below threshold',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 99000}}})
    txr9low = r['tx']['id']
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100909), 'label': 'R9m manual',
                                            'trigger': {'type': 'manual', 'params': {}}})
    txr9m = r['tx']['id']
    check('9 three txs added (clock on-track)', s == 201, r)
    check('9 restart before the release check (fresh tick clock, empty cache)', restart())
    # The due price tx is added after the restart, so one release
    # check broadcasts everything due.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100903), 'label': 'R9p price',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txr9p = r['tx']['id']
    check('9 due price tx added after the restart (triggerConfirmed)', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100905), 'label': 'R9u confirmed spent',
                                            'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':0'}},
                                            'triggerConfirmed': True})
    txr9u = r['tx']['id']
    check('9 confirmed-spent utxo tx added after the restart (triggerConfirmed)', s == 201, r)
    set_clock(100)
    s, r, res = release_results()
    check('9 one release check: action is broadcast', r.get('action') == 'broadcast', r.get('action'))
    check('9 one release check: the due check-in tx broadcasts',
          res.get(txr9c, {}).get('action') == 'broadcast', res.get(txr9c))
    check('9 one release check: the price tx broadcasts at once (no sustained wait)',
          res.get(txr9p, {}).get('action') == 'broadcast', res.get(txr9p))
    check('9 one release check: the confirmed-spent utxo tx broadcasts',
          res.get(txr9u, {}).get('action') == 'broadcast', res.get(txr9u))
    check('9 one release check: the below-threshold price tx is skipped (watching)',
          res.get(txr9low, {}).get('action') == 'skipped' and res.get(txr9low, {}).get('triggerStatus') == 'watching'
          and res.get(txr9low, {}).get('trigger') == 'price', res.get(txr9low))
    check('9 one release check: the manual tx is skipped (manual, never fires)',
          res.get(txr9m, {}).get('action') == 'skipped' and res.get(txr9m, {}).get('triggerStatus') == 'manual'
          and res.get(txr9m, {}).get('trigger') == 'manual', res.get(txr9m))
    check('9 the manual tx reason states the waiting state, not the condition',
          res.get(txr9m, {}).get('reason') == 'Waiting for manual broadcast', res.get(txr9m))
    s, st = req('GET', '/api/state')
    txs9 = {t.get('id'): t for t in st.get('bitcoin', {}).get('txs', [])}
    check("9 each broadcast's release record carries the right trigger type",
          (txs9[txr9c].get('release') or {}).get('trigger') == 'checkin'
          and (txs9[txr9p].get('release') or {}).get('trigger') == 'price'
          and (txs9[txr9u].get('release') or {}).get('trigger') == 'utxo',
          {k: txs9[k].get('release') for k in (txr9c, txr9p, txr9u)})
    check('9 the skipped txs carry no release record',
          txs9[txr9low].get('release') is None and txs9[txr9m].get('release') is None,
          (txs9[txr9low].get('release'), txs9[txr9m].get('release')))

    # --- 10. restore carries trigger/triggerState, refreshes clock --
    s, bak = req('POST', '/api/backup', {})
    check('10 backup taken (5 txs)', s == 200 and len(bak.get('state', {}).get('bitcoin', {}).get('txs', [])) == 5, len(bak.get('state', {}).get('bitcoin', {}).get('txs', [])))
    bak_triggers = {t['id']: t.get('trigger') for t in bak['state']['bitcoin']['txs']}
    bak_states = {t['id']: t.get('triggerState') for t in bak['state']['bitcoin']['txs']}
    s, r = req('POST', '/api/restore', bak)
    check('10 restore lands', s == 200 and r.get('restoredTxs') == 5, r)
    s, st = req('GET', '/api/state')
    txs10 = {t.get('id'): t for t in st.get('bitcoin', {}).get('txs', [])}
    check('10 restore: the txs keep their triggers',
          all(txs10[k].get('trigger') == bak_triggers[k] for k in bak_triggers), {k: txs10[k].get('trigger') for k in bak_triggers})
    check('10 restore: the price tx keeps its triggerState (same lastPrice, no sustained clock)',
          (txs10[txr9p].get('triggerState') or {}).get('lastPrice') == 98200
          and 'since' not in (txs10[txr9p].get('triggerState') or {}),
          txs10[txr9p].get('triggerState'))
    ck = st.get('checkin', {})
    ck_dt = datetime.fromisoformat((ck.get('lastCheckinAt') or '').replace('Z', '+00:00')) if ck.get('lastCheckinAt') else None
    check('10 restore: lastCheckinAt is the restore moment (within minutes), not the backup\'s 100 days back',
          ck_dt is not None and abs((datetime.now(timezone.utc) - ck_dt).total_seconds()) < 300, ck.get('lastCheckinAt'))
    # A broadcasted fact and 'broadcast' record are not believed from
    # a backup; the tx restores active.
    check('10 restore: broadcasted facts + broadcast release records are dropped (re-derived from the network)',
          txs10[txr9c].get('broadcasted') is None and txs10[txr9c].get('release') is None, txs10[txr9c])
    # The clock is fresh (asserted above), and with the broadcast
    # record dropped the status reads the clock: 'on-track'.
    s, st = req('GET', '/api/status')
    check("10 restore: the status is 'on-track' — the dropped broadcast record no longer overrides the fresh clock",
          st.get('state') == 'on-track', st.get('state'))

    # --- 19. Getting Started card ---
    # The served markup and CSS only (behaviour is in the DOM suite):
    # the card leads the Dashboard with the exact copy, and the
    # .empty-state rules are served.
    import urllib.request as _urlreq
    def _raw(path):
        with _urlreq.urlopen(BASE + path, timeout=20) as resp:
            return resp.status, resp.read().decode()
    s, idx19 = _raw('/')
    check('19 served index.html is a 200', s == 200, s)
    check('19 the Getting Started card exists (id + title + body verbatim + button)',
          'id="getting-started-card"' in idx19
          and '<h2>Getting Started</h2>' in idx19
          and 'Standby broadcasts presigned transactions based on the trigger criteria you define. Sign a transaction on your wallet, then add it here.' in idx19
          and 'id="btn-getting-started-add"' in idx19
          and '+ Add a pre-signed transaction' in idx19, idx19[idx19.find('getting-started-card') - 40:idx19.find('getting-started-card') + 400])
    check('19 the card sits at the top of the dashboard (before the grace card)',
          idx19.index('id="getting-started-card"') < idx19.index('id="grace-card"'), '')
    check('19 the button is orange (primary) and full-width is a CSS rule, not inline',
          'id="btn-getting-started-add" class="primary"' in idx19, '')
    check('19 the card is a plain card (no amber left border — no grace-card class on it)',
          'class="card empty-state"' in idx19 and 'class="card empty-state grace-card"' not in idx19, '')
    s, css19 = _raw('/style.css')
    check('19 served style.css is a 200', s == 200, s)
    check('19 the .empty-state rules are in the served stylesheet (centered, padded, h2 20px, muted 15px body, full-width button)',
          '.empty-state { text-align: center; padding: 28px 20px 24px; }' in css19
          and '.empty-state h2 { font-size: 20px;' in css19
          and '.empty-state p { color: var(--muted); font-size: 15px;' in css19
          and '.empty-state button { width: 100%; padding: 14px 20px; font-size: 17px; font-weight: 600; }' in css19, css19[css19.find('.empty-state'):css19.find('.empty-state') + 400])
