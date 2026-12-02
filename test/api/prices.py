"""API suite: Price rule, two price sources, the source test button, the confirm guard, user price/fee/cadence controls."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)


def run():
    # A check-in is on record, so check-in rules read on track.
    s, r = req('POST', '/api/checkin', {'method': 'app'})
    check('prices setup: a check-in lands', s == 200 and r.get('ok') is True, r)

    # --- 6. price trigger ---
    # (a) A holding price broadcasts on the first evaluation; below
    # threshold does not; no sustained clock.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100601), 'label': 'P6a immediate',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txp6a = r['tx']['id']
    check('6a holding price tx added', s == 201, r)
    s, r, res = release_results()
    p6a_res = res.get(txp6a, {})
    check('6a first eval: holding fires at once (broadcast, primary)',
          p6a_res.get('action') == 'broadcast' and p6a_res.get('method') == 'primary', p6a_res)
    p6a = state_tx(txp6a)
    check('6a the firing triggerState status is due',
          (p6a or {}).get('triggerState', {}).get('status') == 'due', (p6a or {}).get('triggerState'))
    check('6a the firing triggerState carries no sustained clock (no since field)',
          'since' not in ((p6a or {}).get('triggerState') or {}), (p6a or {}).get('triggerState'))
    check("6a the broadcast's release record carries trigger 'price'",
          ((p6a or {}).get('release') or {}).get('trigger') == 'price', (p6a or {}).get('release'))
    check('6a /api/state carries the cached price ($98,200) after the eval',
          (lambda st2: st2.get('bitcoin', {}).get('currentPrice') == 98200)(req('GET', '/api/state')[1]),
          req('GET', '/api/state')[1].get('bitcoin'))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100603), 'label': 'P6b below threshold',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 99000}}})
    txp6b = r['tx']['id']
    check('6a below-threshold price tx added (no triggerWarning — not holding)',
          s == 201 and 'triggerWarning' not in r, r)
    s, r, res = release_results()
    p6b_res = res.get(txp6b, {})
    check('6a below threshold -> no fire (skipped, watching, currently $98,200)',
          p6b_res.get('action') == 'skipped' and p6b_res.get('triggerStatus') == 'watching'
          and 'currently $98,200' in (p6b_res.get('reason') or ''), p6b_res)
    check('6a below threshold -> triggerState carries no sustained clock (no since field)',
          'since' not in ((state_tx(txp6b) or {}).get('triggerState') or {}), (state_tx(txp6b) or {}).get('triggerState'))
    # (b) fail-safe — feed down -> unknown, no fire, lastError set
    s, pr = set_price(fail=True)
    check('6b stub price feed set to fail', s == 200 and pr.get('coingecko', {}).get('fail') is True and pr.get('coinbase', {}).get('fail') is True, pr)
    check('6b caches cleared so the eval actually hits the failing feed (empty cache)', clear_caches())
    s, r, res = release_results()
    p6b_res = res.get(txp6b, {})
    check('6b feed down -> release check gives status unknown, no fire',
          p6b_res.get('action') == 'skipped' and p6b_res.get('triggerStatus') == 'unknown'
          and 'unavailable' in (p6b_res.get('reason') or ''), p6b_res)
    p6b = state_tx(txp6b)
    check('6b feed down -> triggerState.lastError is set (and the last good price is kept)',
          bool((p6b or {}).get('triggerState', {}).get('lastError'))
          and (p6b or {}).get('triggerState', {}).get('lastPrice') == 98200, (p6b or {}).get('triggerState'))
    check('6b feed down -> the tx is not broadcast', not (p6b or {}).get('broadcasted'), (p6b or {}).get('broadcasted'))
    s, pr = set_price(fail=False)
    check('6b stub price feed restored', s == 200 and pr.get('coingecko', {}).get('fail') is False and pr.get('coinbase', {}).get('fail') is False, pr)
    # (c) Zero or empty readings are unknown, no fire. A huge reading
    # both sources agree on fires (no range check).
    for bad in ('zero', 'empty'):
        s, pr = set_price(bad=bad)
        check('6c stub price set to bad=%s' % bad, s == 200 and pr.get('coingecko', {}).get('bad') == bad and pr.get('coinbase', {}).get('bad') == bad, pr)
        check('6c caches cleared before the bad=%s eval (empty cache)' % bad, clear_caches())
        s, r, res = release_results()
        p6b_res = res.get(txp6b, {})
        ok = p6b_res.get('action') == 'skipped' and p6b_res.get('triggerStatus') == 'unknown'
        check('6c malformed reading %s -> unknown, no fire' % bad, ok, p6b_res)
        p6b = state_tx(txp6b)
        check('6c malformed reading %s -> triggerState.lastError is set' % bad,
              bool((p6b or {}).get('triggerState', {}).get('lastError')), (p6b or {}).get('triggerState'))
        check('6c malformed reading %s -> the tx is not broadcast' % bad,
              not (p6b or {}).get('broadcasted'), (p6b or {}).get('broadcasted'))
        s, pr = set_price(bad=None)
        check('6c bad reading cleared after %s' % bad, s == 200 and pr.get('coingecko', {}).get('bad') is None and pr.get('coinbase', {}).get('bad') is None, pr)
    check('6c caches cleared after clearing the bad readings (cache back to $98,200)', clear_caches())
    # A huge reading ($1,000,000,000,000) both sources agree on
    # is trusted — it fires at once, like any holding price.
    s, pr = set_price(bad='huge')
    check('6c stub price set to bad=huge', s == 200 and pr.get('coingecko', {}).get('bad') == 'huge' and pr.get('coinbase', {}).get('bad') == 'huge', pr)
    check('6c caches cleared before the huge eval (empty cache)', clear_caches())
    s, r, res = release_results()
    p6b_res = res.get(txp6b, {})
    check('6c huge reading both sources agree on -> fires at once (broadcast, primary)',
          p6b_res.get('action') == 'broadcast' and p6b_res.get('method') == 'primary', p6b_res)
    p6b = state_tx(txp6b)
    check('6c huge reading -> the firing triggerState status is due',
          (p6b or {}).get('triggerState', {}).get('status') == 'due', (p6b or {}).get('triggerState'))
    check('6c huge reading -> the accepted reading becomes the last good reading ($1,000,000,000,000, no error)',
          (p6b or {}).get('triggerState', {}).get('lastPrice') == 1000000000000
          and (p6b or {}).get('triggerState', {}).get('lastError') is None, (p6b or {}).get('triggerState'))
    s, pr = set_price(bad=None)
    check('6c bad reading cleared after huge', s == 200 and pr.get('coingecko', {}).get('bad') is None and pr.get('coinbase', {}).get('bad') is None, pr)
    check('6c caches cleared after clearing the huge reading (cache back to $98,200)', clear_caches())
    # (d) already-true — holding price -> status due, fire true
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('6d /api/triggers/check on a holding price trigger -> status due, fire true',
          s == 200 and r.get('valid') is True and r.get('fire') is True and r.get('status') == 'due', r)
    check('6d /api/triggers/check holding -> a warning that it would fire on the next evaluation',
          isinstance(r.get('warning'), str) and 'would fire on the next evaluation' in r.get('warning'), r.get('warning'))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    check('6d /api/triggers/check on an on-track check-in trigger -> on-track, no warning',
          s == 200 and r.get('fire') is False and r.get('status') == 'on-track' and r.get('warning') is None, r)
    # (d2) /api/triggers/check with a txId counts the tx's frozen
    # time: 40 days back minus 20 disarmed is on track; without txId
    # it reads release-due.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100607), 'label': 'P6d freeze check',
                                            'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    txp6d2 = r['tx']['id']
    check('6d freeze setup: check-in tx added', s == 201 and txp6d2, r)
    set_clock(40)
    set_freeze(txp6d2, offset_ms=20 * 86400000)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}, 'txId': txp6d2})
    check('6d /api/triggers/check with txId counts the frozen time -> on-track, no fire (40 - 20 = 20 of 35 days)',
          s == 200 and r.get('fire') is False and r.get('status') == 'on-track' and r.get('warning') is None, r)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'checkin', 'params': {'thresholdDays': 35}}})
    check('6d /api/triggers/check without txId ignores the freeze -> release-due, fire true (40 of 35 days)',
          s == 200 and r.get('fire') is True and r.get('status') == 'release-due' and r.get('warning') is not None, r)
    # Restore the clock so the rest of section 6 is not
    # evaluated against a 40-day-back clock.
    set_clock(0)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100605), 'label': 'P6d holding add',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('6d adding a holding price tx returns triggerWarning that it would fire on the next evaluation',
          s == 201 and isinstance(r.get('triggerWarning'), str) and 'would fire on the next evaluation' in r.get('triggerWarning'), r.get('triggerWarning'))
    # (e) A large jump both sources agree on fires ($1,000,000); a
    # fresh tx is used.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100609), 'label': 'P6e jump',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 99000}}})
    txp6e = r['tx']['id']
    check('6e below-threshold price tx added (no triggerWarning — not holding)',
          s == 201 and 'triggerWarning' not in r, r)
    s, r, res = release_results()
    p6e_res = res.get(txp6e, {})
    check('6e below threshold -> no fire (skipped, watching, currently $98,200)',
          p6e_res.get('action') == 'skipped' and p6e_res.get('triggerStatus') == 'watching'
          and 'currently $98,200' in (p6e_res.get('reason') or ''), p6e_res)
    p6e = state_tx(txp6e)
    check('6e setup: the last good reading is $98,200 and recent (within 1 hour)',
          (p6e or {}).get('triggerState', {}).get('lastPrice') == 98200
          and abs((datetime.now(timezone.utc) - datetime.fromisoformat(((p6e or {}).get('triggerState', {}).get('lastPriceAt') or iso_now()).replace('Z', '+00:00'))).total_seconds()) < 3600,
          (p6e or {}).get('triggerState'))
    s, pr = set_price(usd=1000000)
    check('6e stub price set to $1,000,000', s == 200 and pr.get('coingecko', {}).get('usd') == 1000000 and pr.get('coinbase', {}).get('usd') == 1000000, pr)
    check('6e caches cleared so the eval reads $1,000,000 (empty cache)', clear_caches())
    s, r, res = release_results()
    p6e_res = res.get(txp6e, {})
    check('6e $1,000,000 vs a recent $98,200 last reading -> evaluated on its merits and fires at once (broadcast)',
          p6e_res.get('action') == 'broadcast' and p6e_res.get('method') == 'primary', p6e_res)
    p6e = state_tx(txp6e)
    check('6e the firing triggerState status is due',
          (p6e or {}).get('triggerState', {}).get('status') == 'due', (p6e or {}).get('triggerState'))
    check('6e the accepted reading becomes the last good reading ($1,000,000, no error)',
          (p6e or {}).get('triggerState', {}).get('lastPrice') == 1000000
          and (p6e or {}).get('triggerState', {}).get('lastError') is None, (p6e or {}).get('triggerState'))
    s, pr = set_price(usd=98200)
    check('6e stub price restored to $98,200', s == 200 and pr.get('coingecko', {}).get('usd') == 98200 and pr.get('coinbase', {}).get('usd') == 98200, pr)

    # --- 8. trigger validation at edit ------------------------------
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 100801), 'label': 'E8 edit test',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txe8 = r['tx']['id']
    check('8 edit test tx added', s == 201, r)
    s, r = put_set(set_of(txe8), {'trigger': {'type': 'price', 'params': {'op': '>', 'value': 90000}}})
    check('8 PUT with a bad trigger -> 400', s == 400 and 'invalid trigger' in (r.get('error') or ''), (s, r))
    patch_trigger_state(txe8, lastPrice=98200, lastPriceAt=iso_now(), status='watching')
    check('8 triggerState seeded on the tx', bool((state_tx(txe8) or {}).get('triggerState', {}).get('lastPrice')), state_tx(txe8))
    s, r = put_set(set_of(txe8), {'trigger': {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1'}}})
    check('8 a valid trigger change clears triggerState',
          s == 200 and r.get('set', {}).get('triggerState') is None
          and r.get('set', {}).get('trigger') == {'type': 'utxo', 'params': {'outpoint': FINNEY + ':1', 'condition': 'spent', 'confirmations': 1}}, r)
    s, r = put_set(set_of(txp6a), {'trigger': {'type': 'manual', 'params': {}}})
    check('8 a trigger change on a locked (broadcasted) tx -> 400',
          s == 400 and 'cannot be changed' in (r.get('error') or ''), (s, r))
    s, st = req('GET', '/api/state')
    p6a = [t for t in st.get('bitcoin', {}).get('txs', []) if t.get('id') == txp6a][0]
    check('8 the rejected trigger change left the broadcasted tx untouched',
          p6a.get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}
          and bool(p6a.get('broadcasted')), p6a)

    # --- 12. two-source BTC price ---
    # From the stub's default price, with cold caches.
    set_price(usd=98200, fail=False, bad=None)
    check('12 setup: caches cleared at the default price', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 101201), 'label': 'P12 watcher',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 150000}}})
    check('12 setup: a watching price rule is stored (so a release check reads the price)', s == 201, (s, r))
    # (a) Defaults, provider list, and both readings in the cache
    # after a release check.
    s, r, res = release_results()
    s, st = req('GET', '/api/state')
    check('12a settings default to CoinGecko + Coinbase',
          st.get('settings', {}).get('priceSources') == {'source1': 'coingecko', 'source2': 'coinbase'}, st.get('settings'))
    check('12a /api/state serves the five price providers plus Custom',
          [p.get('id') for p in st.get('bitcoin', {}).get('priceProviders', [])] == ['coingecko', 'coinbase', 'binance', 'kraken', 'bitstamp', 'custom'],
          st.get('bitcoin', {}).get('priceProviders'))
    check('12a the Binance provider is Binance US (api.binance.com geo-blocks the US with 451)',
          {p.get('id'): p.get('label') for p in st.get('bitcoin', {}).get('priceProviders', [])}.get('binance') == 'Binance US (USDT)',
          st.get('bitcoin', {}).get('priceProviders'))
    check('12a the price cache holds BOTH readings, slot-keyed ($98,200 each)',
          (st.get('bitcoin', {}).get('currentPrices') or {}).get('source1', {}).get('price') == 98200
          and (st.get('bitcoin', {}).get('currentPrices') or {}).get('source2', {}).get('price') == 98200,
          st.get('bitcoin', {}).get('currentPrices'))
    check('12a /api/state currentPrice is the primary exchange price ($98,200)',
          st.get('bitcoin', {}).get('currentPrice') == 98200, st.get('bitcoin', {}).get('currentPrice'))
    # (b) both agree within 5% -> valid; the rule fires at
    # once, and the stored state names both readings (dual mode).
    s, pr = set_price(usd=150000)
    check('12b stub price set to $150,000 on both sources',
          s == 200 and pr.get('coingecko', {}).get('usd') == 150000 and pr.get('coinbase', {}).get('usd') == 150000, pr)
    check('12b restart before the agree eval (empty cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120101), 'label': 'P12b agree fires',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 150000}}, 'triggerConfirmed': True})
    txp12b = r['tx']['id'] if s == 201 else None
    check('12b an agree price tx added (holding, triggerWarning that it would fire on the next evaluation)',
          s == 201 and isinstance(r.get('triggerWarning'), str) and 'would fire on the next evaluation' in r.get('triggerWarning'), r.get('triggerWarning'))
    s, r, res = release_results()
    check('12b both agree -> the rule broadcasts at once (immediate fire)',
          res.get(txp12b, {}).get('action') == 'broadcast' and res.get(txp12b, {}).get('method') == 'primary', res.get(txp12b))
    p12b = state_tx(txp12b)
    check('12b the firing state is dual mode and names both readings',
          (p12b or {}).get('triggerState', {}).get('priceMode') == 'dual'
          and 'CoinGecko $150,000' in ((p12b or {}).get('triggerState', {}).get('priceNote') or '')
          and 'Coinbase $150,000' in ((p12b or {}).get('triggerState', {}).get('priceNote') or ''),
          (p12b or {}).get('triggerState'))
    check("12b the release record carries trigger 'price'",
          ((p12b or {}).get('release') or {}).get('trigger') == 'price', (p12b or {}).get('release'))
    # (c) disagree by more than 5% -> unknown, never fires, the
    # reason names the disagreement.
    s, pr = set_price(usd=100000, provider='coingecko')
    check('12c CoinGecko set to $100,000', s == 200 and pr.get('coingecko', {}).get('usd') == 100000, pr)
    s, pr = set_price(usd=106000, provider='coinbase')
    check('12c Coinbase set to $106,000 (6% above CoinGecko)',
          s == 200 and pr.get('coinbase', {}).get('usd') == 106000, pr)
    check('12c caches cleared before the disagree eval (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120103), 'label': 'P12c disagree',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    txp12c = r['tx']['id'] if s == 201 else None
    check('12c a price tx added while the sources disagree', s == 201, r)
    # Seed a prior good reading: the fail-safe must keep it across the
    # disagreement.
    patch_trigger_state(txp12c, lastPrice=98200, lastPriceAt=iso_now(), status='watching')
    s, r, res = release_results()
    p12c_res = res.get(txp12c, {})
    check('12c disagree -> unknown, no fire, the reason names the disagreement',
          p12c_res.get('action') == 'skipped' and p12c_res.get('triggerStatus') == 'unknown'
          and 'disagree' in (p12c_res.get('reason') or '')
          and '$100,000' in (p12c_res.get('reason') or '')
          and '$106,000' in (p12c_res.get('reason') or ''), p12c_res)
    check('12c disagree -> the tx is not broadcast', not (state_tx(txp12c) or {}).get('broadcasted'), state_tx(txp12c))
    p12c = state_tx(txp12c)
    check('12c disagree -> triggerState keeps the last good price (fail-safe, no sustained clock to reset)',
          (p12c or {}).get('triggerState', {}).get('lastPrice') == 98200
          and 'since' not in ((p12c or {}).get('triggerState') or {}), (p12c or {}).get('triggerState'))
    # (d) one source fails -> single-source mode, no 5% check,
    # the rule fires normally on the surviving price.
    s, pr = set_price(fail=True, provider='coingecko')
    check('12d CoinGecko set to fail', s == 200 and pr.get('coingecko', {}).get('fail') is True, pr)
    s, pr = set_price(usd=150000, provider='coinbase')
    check('12d Coinbase set to $150,000', s == 200 and pr.get('coinbase', {}).get('usd') == 150000, pr)
    check('12d restart before the single-source eval (empty cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120105), 'label': 'P12d single source',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 150000}}, 'triggerConfirmed': True})
    txp12d = r['tx']['id'] if s == 201 else None
    check('12d a single-source price tx added', s == 201, r)
    s, r, res = release_results()
    check('12d one source down -> the rule still broadcasts on the survivor',
          res.get(txp12d, {}).get('action') == 'broadcast' and res.get(txp12d, {}).get('method') == 'primary', res.get(txp12d))
    p12d = state_tx(txp12d)
    check('12d the firing state is single mode and names the survivor',
          (p12d or {}).get('triggerState', {}).get('priceMode') == 'single'
          and 'Coinbase only' in ((p12d or {}).get('triggerState', {}).get('priceNote') or '')
          and 'CoinGecko unreachable' in ((p12d or {}).get('triggerState', {}).get('priceNote') or ''),
          (p12d or {}).get('triggerState'))
    s, pr = set_price(fail=False, provider='coingecko')
    check('12d CoinGecko restored', s == 200 and pr.get('coingecko', {}).get('fail') is False, pr)
    # (e) neither source responds -> unknown, never fires.
    s, pr = set_price(fail=True)
    check('12e both price sources set to fail',
          s == 200 and pr.get('coingecko', {}).get('fail') is True and pr.get('coinbase', {}).get('fail') is True, pr)
    check('12e caches cleared before the neither eval (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120107), 'label': 'P12e neither',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    txp12e = r['tx']['id'] if s == 201 else None
    check('12e a price tx added while both sources are down', s == 201, r)
    s, r, res = release_results()
    p12e_res = res.get(txp12e, {})
    check('12e neither responds -> unknown, no fire',
          p12e_res.get('action') == 'skipped' and p12e_res.get('triggerStatus') == 'unknown'
          and 'unavailable' in (p12e_res.get('reason') or ''), p12e_res)
    check('12e neither responds -> the tx is not broadcast', not (state_tx(txp12e) or {}).get('broadcasted'), state_tx(txp12e))
    s, pr = set_price(fail=False)
    check('12e both price sources restored',
          s == 200 and pr.get('coingecko', {}).get('fail') is False and pr.get('coinbase', {}).get('fail') is False, pr)
    # (f) The primary decides: $149,000 vs $151,000 (they agree)
    # around a $150,000 threshold; '>=' does not hold, '<=' does.
    s, pr = set_price(usd=149000, provider='coingecko')
    check('12f CoinGecko set to $149,000', s == 200 and pr.get('coingecko', {}).get('usd') == 149000, pr)
    s, pr = set_price(usd=151000, provider='coinbase')
    check('12f Coinbase set to $151,000 (1.3% above CoinGecko — they agree)',
          s == 200 and pr.get('coinbase', {}).get('usd') == 151000, pr)
    check('12f restart before the straddle eval (empty cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120109), 'label': 'P12f above primary',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 150000}}})
    txp12f_hi = r['tx']['id'] if s == 201 else None
    check('12f the >= $150,000 tx added (not already satisfied on the primary)', s == 201, r)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120111), 'label': 'P12f below primary',
                                            'trigger': {'type': 'price', 'params': {'op': '<=', 'value': 150000}}, 'triggerConfirmed': True})
    txp12f_lo = r['tx']['id'] if s == 201 else None
    check('12f the <= $150,000 tx added (already satisfied on the primary, confirmed)', s == 201, r)
    s, r, res = release_results()
    check('12f >= judged on the PRIMARY ($149,000) -> does not broadcast',
          res.get(txp12f_hi, {}).get('action') != 'broadcast', res.get(txp12f_hi))
    check('12f <= judged on the PRIMARY ($149,000) -> broadcasts',
          res.get(txp12f_lo, {}).get('action') == 'broadcast', res.get(txp12f_lo))
    # Primary price source down: the secondary decides and the >= rule
    # fires on $151,000 on the startup tick; the release check then
    # finds it already broadcast. (The broadcast still goes via the
    # primary node.)
    s, pr = set_price(fail=True, provider='coingecko')
    check('12f CoinGecko set to fail (primary down)', s == 200 and pr.get('coingecko', {}).get('fail') is True, pr)
    check('12f restart before the fallback eval (empty cache)', restart())
    h12f = state_tx(txp12f_hi)
    check('12f primary down -> the startup tick fired >= on the secondary price ($151,000) alone',
          ((h12f or {}).get('release') or {}).get('status') == 'broadcast'
          and ((h12f or {}).get('release') or {}).get('trigger') == 'price', (h12f or {}).get('release'))
    s, r, res = release_results()
    check('12f primary down -> the release check finds >= already broadcast',
          res.get(txp12f_hi, {}).get('action') == 'skipped' and res.get(txp12f_hi, {}).get('reason') == 'already broadcast', res.get(txp12f_hi))
    s, pr = set_price(fail=False, provider='coingecko')
    check('12f CoinGecko restored', s == 200 and pr.get('coingecko', {}).get('fail') is False, pr)
    # (g) settings validation + a source change persists and is
    # actually used (Kraken + Bitstamp are fetched and parsed).
    s, r = req('PUT', '/api/settings', {'priceSources': {'source1': 'nope', 'source2': 'coinbase'}})
    check('12g an unknown provider -> 400',
          s == 400 and 'unknown price provider' in (r.get('error') or ''), (s, r))
    s, r = req('PUT', '/api/settings', {'priceSources': {'source1': 'kraken', 'source2': 'kraken'}})
    check('12g two identical sources -> 400',
          s == 400 and 'must be different' in (r.get('error') or ''), (s, r))
    s, r = req('PUT', '/api/settings', {'priceSources': {'source1': 'kraken', 'source2': 'bitstamp'}})
    check('12g Kraken + Bitstamp saved',
          s == 200 and r.get('priceSources') == {'source1': 'kraken', 'source2': 'bitstamp'}, r)
    s, st = req('GET', '/api/state')
    check('12g the source change persists in /api/state',
          st.get('settings', {}).get('priceSources') == {'source1': 'kraken', 'source2': 'bitstamp'}, st.get('settings'))
    s, pr = set_price(usd=98200)
    check('12g stub price back to $98,200 on all providers',
          s == 200 and pr.get('kraken', {}).get('usd') == 98200 and pr.get('bitstamp', {}).get('usd') == 98200, pr)
    check('12g restart before the Kraken/Bitstamp eval (empty cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120113), 'label': 'P12g kraken bitstamp',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txp12g = r['tx']['id'] if s == 201 else None
    check('12g a price tx added on Kraken + Bitstamp', s == 201, r)
    s, r, res = release_results()
    p12g_res = res.get(txp12g, {})
    check('12g Kraken + Bitstamp are actually fetched and parsed (broadcasts at once)',
          p12g_res.get('action') == 'broadcast' and p12g_res.get('method') == 'primary', p12g_res)
    check('12g the firing triggerState status is due',
          (state_tx(txp12g) or {}).get('triggerState', {}).get('status') == 'due', (state_tx(txp12g) or {}).get('triggerState'))
    # The reason is trigger-only; proof of which sources were read is
    # in the stored priceNote.
    p12g_ts = (state_tx(txp12g) or {}).get('triggerStatus', {})
    check('12g the stored priceNote names both sources (Kraken + Bitstamp fetched and parsed)',
          'Kraken $98,200' in (p12g_ts.get('priceNote') or '')
          and 'Bitstamp $98,200' in (p12g_ts.get('priceNote') or ''), p12g_ts)
    s, r = req('PUT', '/api/settings', {'priceSources': {'source1': 'coingecko', 'source2': 'coinbase'}})
    check('12g sources restored to CoinGecko + Coinbase',
          s == 200 and r.get('priceSources') == {'source1': 'coingecko', 'source2': 'coinbase'}, r)
    # (h) A holding rule still fires on its first evaluation with two
    # sources.
    check('12h restart before the immediate-fire eval (empty cache)', restart())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 120115), 'label': 'P12h immediate',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    txp12h = r['tx']['id'] if s == 201 else None
    check('12h a fresh holding price tx added', s == 201, r)
    s, r, res = release_results()
    p12h_res = res.get(txp12h, {})
    check('12h first eval with two sources: holding fires at once (broadcast, due)',
          p12h_res.get('action') == 'broadcast' and p12h_res.get('method') == 'primary', p12h_res)
    check('12h the firing triggerState status is due',
          (state_tx(txp12h) or {}).get('triggerState', {}).get('status') == 'due', (state_tx(txp12h) or {}).get('triggerState'))
    check('12h the firing triggerState carries no sustained clock (no since field)',
          'since' not in ((state_tx(txp12h) or {}).get('triggerState') or {}), (state_tx(txp12h) or {}).get('triggerState'))
    # Restore the stub price so the suite ends on the default.
    s, pr = set_price(usd=98200)
    check('12h stub price restored to $98,200',
          s == 200 and pr.get('coingecko', {}).get('usd') == 98200 and pr.get('coinbase', {}).get('usd') == 98200, pr)

    # --- 14. price-source test button, User-Agent, Exchange Status
    # ---
    # One armed price tx that never fires drives the cache.
    s, pr = set_price(usd=98200)
    check('14 stub price set to $98,200 on all providers',
          s == 200 and pr.get('coingecko', {}).get('usd') == 98200 and pr.get('coinbase', {}).get('usd') == 98200, pr)
    check('14 caches cleared before the test-endpoint evals (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 140101), 'label': 'P14 exchange',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 150000}}})
    txp14 = r['tx']['id'] if s == 201 else None
    check('14 an armed price tx added (>= $150,000, never fires here)', s == 201, r)
    s, r, res = release_results()
    check('14 a release check populates the price cache',
          (state_tx(txp14) or {}).get('triggerStatus', {}).get('status') == 'watching', state_tx(txp14))
    # (a) the test endpoint: success returns a price.
    s, r = req('POST', '/api/settings/price-sources/test', {'provider': 'coingecko'})
    check('14a test endpoint: CoinGecko returns $98,200',
          s == 200 and r.get('provider') == 'coingecko' and r.get('price') == 98200 and r.get('error') is None, (s, r))
    s, r = req('POST', '/api/settings/price-sources/test', {'provider': 'coinbase'})
    check('14a test endpoint: Coinbase returns $98,200',
          s == 200 and r.get('provider') == 'coinbase' and r.get('price') == 98200 and r.get('error') is None, (s, r))
    # (b) Every price fetch sends a descriptive User-Agent (CoinGecko
    # rejects others).
    s, ua = req('GET', '/__test__/price-ua', base=STUB_BASE_P)
    check('14b CoinGecko was fetched with a descriptive User-Agent (Standby/…)',
          s == 200 and isinstance((ua.get('ua') or {}).get('coingecko'), str)
          and (ua.get('ua') or {}).get('coingecko', '').startswith('Standby/'), ua)
    check('14b Coinbase was fetched with a descriptive User-Agent (Standby/…)',
          s == 200 and isinstance((ua.get('ua') or {}).get('coinbase'), str)
          and (ua.get('ua') or {}).get('coinbase', '').startswith('Standby/'), ua)
    # (c) the test endpoint accepts ANY of the five providers,
    # not only the two configured ones.
    for prov in ('binance', 'kraken', 'bitstamp'):
        s, r = req('POST', '/api/settings/price-sources/test', {'provider': prov})
        check('14c test endpoint: %s (not configured) returns a price' % prov,
              s == 200 and r.get('provider') == prov and r.get('price') == 98200 and r.get('error') is None, (s, r))
    # (d) the test endpoint: an unknown provider is a 400.
    s, r = req('POST', '/api/settings/price-sources/test', {'provider': 'nope'})
    check('14d test endpoint: an unknown provider -> 400',
          s == 400 and 'unknown price provider' in (r.get('error') or ''), (s, r))
    # (e) The test endpoint bypasses the cache and leaves it
    # unchanged.
    s, pr = set_price(usd=100000, provider='coinbase')
    check('14e Coinbase stub moved to $100,000',
          s == 200 and pr.get('coinbase', {}).get('usd') == 100000, pr)
    s, r = req('POST', '/api/settings/price-sources/test', {'provider': 'coinbase'})
    check('14e test endpoint returns the NEW stub price ($100,000) — a fresh fetch, not the cache',
          s == 200 and r.get('price') == 100000, (s, r))
    s, st = req('GET', '/api/state')
    check('14e the test did NOT update the price cache (Coinbase still $98,200 there)',
          (st.get('bitcoin', {}).get('currentPrices') or {}).get('source2', {}).get('price') == 98200,
          st.get('bitcoin', {}).get('currentPrices'))
    check('14e the test did NOT change the configured sources (still CoinGecko + Coinbase)',
          st.get('settings', {}).get('priceSources') == {'source1': 'coingecko', 'source2': 'coinbase'}, st.get('settings'))
    s, pr = set_price(usd=98200, provider='coinbase')
    check('14e Coinbase stub restored to $98,200',
          s == 200 and pr.get('coinbase', {}).get('usd') == 98200, pr)
    # (f) A failing provider is a 200 with price null and the error.
    s, pr = set_price(fail=True, provider='coingecko')
    check('14f CoinGecko set to fail', s == 200 and pr.get('coingecko', {}).get('fail') is True, pr)
    s, r = req('POST', '/api/settings/price-sources/test', {'provider': 'coingecko'})
    check('14f test endpoint: a failing CoinGecko answers 200 with price null and the error',
          s == 200 and r.get('provider') == 'coingecko' and r.get('price') is None
          and isinstance(r.get('error'), str) and 'CoinGecko' in r.get('error'), (s, r))
    s, pr = set_price(fail=False, provider='coingecko')
    check('14f CoinGecko restored', s == 200 and pr.get('coingecko', {}).get('fail') is False, pr)
    # (f2) test-all tests both sources in one call, results in request
    # order.
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['coingecko', 'coinbase']})
    check('14f2 test-all: both configured sources return $98,200 in one call',
          s == 200 and isinstance(r.get('results'), list) and len(r['results']) == 2
          and [x.get('provider') for x in r['results']] == ['coingecko', 'coinbase']
          and all(x.get('price') == 98200 and x.get('error') is None for x in r['results']), (s, r))
    # test-all tests at most 10 sources per request (11 is a 400).
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['coinbase'] * 11})
    check('14f2 test-all: 11 sources in one request is a 400 naming the limit',
          s == 400 and 'at most 10' in (r.get('error') or ''), (s, r))
    # test-all accepts any providers, not only the configured
    # ones — including Binance (now Binance US).
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['binance', 'kraken']})
    check('14f2 test-all: non-configured providers (Binance, Kraken) return a price',
          s == 200 and [x.get('provider') for x in r.get('results', [])] == ['binance', 'kraken']
          and all(x.get('price') == 98200 and x.get('error') is None for x in r['results']), (s, r))
    # A failing provider is a per-result error; the other still has a
    # price.
    s, pr = set_price(fail=True, provider='coingecko')
    check('14f2 CoinGecko set to fail (test-all)', s == 200 and pr.get('coingecko', {}).get('fail') is True, pr)
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['coingecko', 'coinbase']})
    check('14f2 test-all: a failing CoinGecko is a per-result error (price null) while Coinbase still returns $98,200',
          s == 200 and len(r.get('results', [])) == 2
          and r['results'][0].get('provider') == 'coingecko' and r['results'][0].get('price') is None
          and isinstance(r['results'][0].get('error'), str)
          and r['results'][1].get('provider') == 'coinbase' and r['results'][1].get('price') == 98200, (s, r))
    s, pr = set_price(fail=False, provider='coingecko')
    check('14f2 CoinGecko restored (test-all)', s == 200 and pr.get('coingecko', {}).get('fail') is False, pr)
    # test-all: an unknown id inside the list is a per-result
    # error, not a whole-call 400.
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['coingecko', 'nope']})
    check('14f2 test-all: an unknown provider id is a per-result error (not a 400)',
          s == 200 and len(r.get('results', [])) == 2
          and r['results'][0].get('provider') == 'coingecko' and r['results'][0].get('price') == 98200
          and r['results'][1].get('provider') == 'nope' and r['results'][1].get('price') is None
          and 'unknown price provider' in (r['results'][1].get('error') or ''), (s, r))
    # test-all: a missing/empty providers array is a 400.
    s, r = req('POST', '/api/settings/price-sources/test-all', {})
    check('14f2 test-all: a missing providers array -> 400',
          s == 400 and 'providers' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': []})
    check('14f2 test-all: an empty providers array -> 400',
          s == 400 and 'providers' in (r.get('error') or ''), (s, r))
    # test-all does not update the cache or change the
    # configured sources (same as the single test endpoint).
    s, pr = set_price(usd=100000, provider='coinbase')
    check('14f2 Coinbase stub moved to $100,000 (test-all)', s == 200 and pr.get('coinbase', {}).get('usd') == 100000, pr)
    s, r = req('POST', '/api/settings/price-sources/test-all', {'providers': ['coingecko', 'coinbase']})
    check('14f2 test-all returns the NEW stub price ($100,000) — a fresh fetch, not the cache',
          s == 200 and r['results'][1].get('price') == 100000, (s, r))
    s, st = req('GET', '/api/state')
    check('14f2 test-all did NOT update the price cache (Coinbase still $98,200 there)',
          (st.get('bitcoin', {}).get('currentPrices') or {}).get('source2', {}).get('price') == 98200,
          st.get('bitcoin', {}).get('currentPrices'))
    check('14f2 test-all did NOT change the configured sources (still CoinGecko + Coinbase)',
          st.get('settings', {}).get('priceSources') == {'source1': 'coingecko', 'source2': 'coinbase'}, st.get('settings'))
    s, pr = set_price(usd=98200, provider='coinbase')
    check('14f2 Coinbase stub restored to $98,200 (test-all)', s == 200 and pr.get('coinbase', {}).get('usd') == 98200, pr)
    # (g) Exchange Status OK: both agree; the per-tx reason is
    # trigger-only.
    s, st = req('GET', '/api/state')
    check('14g Exchange Status is OK when both sources agree',
          (st.get('bitcoin', {}).get('exchangeStatus') or {}).get('status') == 'ok',
          st.get('bitcoin', {}).get('exchangeStatus'))
    ex14g = (st.get('bitcoin', {}).get('exchangeStatus') or {})
    srcs14g = ex14g.get('sources') or []
    check('14g Exchange Status has one row per configured source (CoinGecko + Coinbase)',
          len(srcs14g) == 2 and [s.get('provider') for s in srcs14g] == ['coingecko', 'coinbase'], srcs14g)
    check('14g Exchange Status row 1: CoinGecko $98,200, status ok',
          len(srcs14g) == 2 and srcs14g[0].get('label') == 'CoinGecko' and srcs14g[0].get('price') == 98200
          and srcs14g[0].get('error') is None and srcs14g[0].get('status') == 'ok', srcs14g)
    check('14g Exchange Status row 2: Coinbase $98,200, status ok',
          len(srcs14g) == 2 and srcs14g[1].get('label') == 'Coinbase' and srcs14g[1].get('price') == 98200
          and srcs14g[1].get('error') is None and srcs14g[1].get('status') == 'ok', srcs14g)
    p14 = state_tx(txp14)
    ts14 = (p14 or {}).get('triggerStatus', {})
    check('14g the price tx reason is trigger-only (no source note)',
          ts14.get('reason') == 'currently $98,200', ts14)
    check('14g readinessReason is gone (the reason alone is trigger-only)',
          'readinessReason' not in ts14, ts14)
    check('14g the price tx carries the effective price (lastPrice $98,200)',
          ts14.get('lastPrice') == 98200, ts14)
    check('14g the price tx condition reads "Fires when BTC price ≥ $150,000"',
          ts14.get('condition') == 'Fires when BTC price ≥ $150,000', ts14)
    # (g2) the dry run surfaces the source detail: both
    # sources and their readings.
    s, r = req('POST', '/api/broadcast/test', {'id': txp14})
    note14g = ((r.get('results') or [{}])[0] or {}).get('note') or ''
    check('14g dry-run of the price tx names both sources and their readings',
          'Price sources: CoinGecko $98,200 · Coinbase $98,200' in note14g, note14g)
    # (h) Exchange Status, degraded: one source down
    # (single-source mode).
    s, pr = set_price(fail=True, provider='coingecko')
    check('14h CoinGecko set to fail', s == 200 and pr.get('coingecko', {}).get('fail') is True, pr)
    check('14h caches cleared before the degraded eval (empty cache)', clear_caches())
    s, r, res = release_results()
    s, st = req('GET', '/api/state')
    check('14h Exchange Status is degraded when one source is down',
          (st.get('bitcoin', {}).get('exchangeStatus') or {}).get('status') == 'degraded',
          st.get('bitcoin', {}).get('exchangeStatus'))
    ex14h = (st.get('bitcoin', {}).get('exchangeStatus') or {})
    srcs14h = ex14h.get('sources') or []
    check('14h Exchange Status row 1: CoinGecko down, status error with the error',
          len(srcs14h) == 2 and srcs14h[0].get('provider') == 'coingecko' and srcs14h[0].get('price') is None
          and srcs14h[0].get('status') == 'error' and isinstance(srcs14h[0].get('error'), str), srcs14h)
    check('14h Exchange Status row 2: Coinbase $98,200, status ok',
          len(srcs14h) == 2 and srcs14h[1].get('provider') == 'coinbase' and srcs14h[1].get('price') == 98200
          and srcs14h[1].get('status') == 'ok', srcs14h)
    p14 = state_tx(txp14)
    ts14 = (p14 or {}).get('triggerStatus', {})
    check('14h the price tx reason is trigger-only in single-source mode',
          ts14.get('reason') == 'currently $98,200', ts14)
    check('14h readinessReason is gone in single-source mode',
          'readinessReason' not in ts14, ts14)
    check('14h the price tx carries the effective price (lastPrice $98,200)',
          ts14.get('lastPrice') == 98200, ts14)
    # (h2) the dry run names the single-source fallback.
    s, r = req('POST', '/api/broadcast/test', {'id': txp14})
    note14h = ((r.get('results') or [{}])[0] or {}).get('note') or ''
    check('14h dry-run of the price tx names the single-source fallback',
          'Price sources: Coinbase only — CoinGecko unreachable' in note14h, note14h)
    s, pr = set_price(fail=False, provider='coingecko')
    check('14h CoinGecko restored', s == 200 and pr.get('coingecko', {}).get('fail') is False, pr)
    # (i) Exchange Status error (sources over 5% apart): the per-tx
    # line just says the feed is unknown.
    s, pr = set_price(usd=100000, provider='coingecko')
    check('14i CoinGecko set to $100,000', s == 200 and pr.get('coingecko', {}).get('usd') == 100000, pr)
    s, pr = set_price(usd=106000, provider='coinbase')
    check('14i Coinbase set to $106,000 (6% apart — they disagree)',
          s == 200 and pr.get('coinbase', {}).get('usd') == 106000, pr)
    check('14i caches cleared before the disagree eval (empty cache)', clear_caches())
    s, r, res = release_results()
    s, st = req('GET', '/api/state')
    check('14i Exchange Status is error when the sources disagree',
          (st.get('bitcoin', {}).get('exchangeStatus') or {}).get('status') == 'error',
          st.get('bitcoin', {}).get('exchangeStatus'))
    ex14i = (st.get('bitcoin', {}).get('exchangeStatus') or {})
    srcs14i = ex14i.get('sources') or []
    check('14i Exchange Status rows carry both prices when the sources disagree',
          len(srcs14i) == 2 and srcs14i[0].get('price') == 100000 and srcs14i[1].get('price') == 106000
          and srcs14i[0].get('status') == 'ok' and srcs14i[1].get('status') == 'ok', srcs14i)
    p14 = state_tx(txp14)
    ts14 = (p14 or {}).get('triggerStatus', {})
    check('14i the price tx reason is generic when the sources disagree (no source names or prices)',
          ts14.get('reason') == 'price feed unknown', ts14)
    check('14i readinessReason is gone when the sources disagree',
          'readinessReason' not in ts14, ts14)
    check('14i the price tx has no effective price when the sources disagree',
          ts14.get('lastPrice') is None, ts14)
    # (i2) the dry run names the disagreement.
    s, r = req('POST', '/api/broadcast/test', {'id': txp14})
    note14i = ((r.get('results') or [{}])[0] or {}).get('note') or ''
    check('14i dry-run of the price tx names the disagreement',
          'Price sources disagree — CoinGecko $100,000 vs Coinbase $106,000 (6.0% apart)' in note14i, note14i)
    # (j) Exchange Status, error: neither source responds.
    s, pr = set_price(fail=True)
    check('14j both price sources set to fail',
          s == 200 and pr.get('coingecko', {}).get('fail') is True and pr.get('coinbase', {}).get('fail') is True, pr)
    check('14j caches cleared before the neither eval (empty cache)', clear_caches())
    s, r, res = release_results()
    s, st = req('GET', '/api/state')
    check('14j Exchange Status is error when neither source responds',
          (st.get('bitcoin', {}).get('exchangeStatus') or {}).get('status') == 'error',
          st.get('bitcoin', {}).get('exchangeStatus'))
    ex14j = (st.get('bitcoin', {}).get('exchangeStatus') or {})
    srcs14j = ex14j.get('sources') or []
    check('14j Exchange Status rows are both error when neither source responds',
          len(srcs14j) == 2 and srcs14j[0].get('status') == 'error' and srcs14j[1].get('status') == 'error'
          and srcs14j[0].get('price') is None and srcs14j[1].get('price') is None, srcs14j)
    p14 = state_tx(txp14)
    ts14 = (p14 or {}).get('triggerStatus', {})
    check('14j the price tx reason is generic when neither source responds',
          ts14.get('reason') == 'price feed unknown', ts14)
    check('14j readinessReason is gone when neither source responds',
          'readinessReason' not in ts14, ts14)
    # (j2) the dry run says the feed is unavailable.
    s, r = req('POST', '/api/broadcast/test', {'id': txp14})
    note14j = ((r.get('results') or [{}])[0] or {}).get('note') or ''
    check('14j dry-run of the price tx says the price feed is unavailable',
          'Price unavailable — will retry' in note14j, note14j)
    # Restore the stub so the suite ends on the default.
    s, pr = set_price(usd=98200, fail=False)
    check('14j stub price restored to $98,200, both sources up',
          s == 200 and pr.get('coingecko', {}).get('usd') == 98200 and pr.get('coingecko', {}).get('fail') is False
          and pr.get('coinbase', {}).get('fail') is False, pr)

    # --- 15. price confirm guard ---
    # A price rule already past its threshold (both sources agree) is
    # blocked at add, import and edit unless triggerConfirmed. An
    # unmet rule or an unknown reading never blocks.
    check('15 caches cleared before the guard evals (empty cache)', clear_caches())
    # (a) add: holding without triggerConfirmed -> 400, nothing stored.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150101), 'label': 'G15a holding add',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('15a adding a holding price rule WITHOUT triggerConfirmed -> 400',
          s == 400 and 'already' in (r.get('error') or '') and 'triggerConfirmed' in (r.get('error') or ''), (s, r))
    s, st = req('GET', '/api/state')
    check('15a the blocked add stored nothing (txid absent)',
          txid_of(craft(1, 150101)) not in [t.get('txid') for t in st.get('bitcoin', {}).get('txs', [])], (s, r))
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150101), 'label': 'G15a holding add',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('15a the same add WITH triggerConfirmed -> 201',
          s == 201 and r.get('tx', {}).get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}, r)
    # (c) edit: changing a trigger TO a holding price -> 400, then 200.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150105), 'label': 'G15c edit base',
                                            'trigger': {'type': 'manual', 'params': {}}})
    txg15c = r['tx']['id'] if s == 201 else None
    check('15c a manual tx added for the edit gate', s == 201, r)
    s, r = put_set(set_of(txg15c), {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('15c editing a trigger TO a holding price WITHOUT triggerConfirmed -> 400',
          s == 400 and 'already' in (r.get('error') or '') and 'Save it with triggerConfirmed' in (r.get('error') or ''), (s, r))
    s, r = put_set(set_of(txg15c), {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('15c the same edit WITH triggerConfirmed -> 200, stored as a price rule',
          s == 200 and r.get('set', {}).get('trigger') == {'type': 'price', 'params': {'asset': 'BTC', 'op': '>=', 'value': 90000}}, r)
    # (d) not past the threshold -> adds normally, no block.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150107), 'label': 'G15d below threshold',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 99000}}})
    check('15d a price rule NOT past the threshold adds normally (201, no block)',
          s == 201, r)
    # (e) disagreeing feeds -> not a fire, no block.
    s, pr = set_price(usd=100000, provider='coingecko')
    check('15e CoinGecko set to $100,000', s == 200 and pr.get('coingecko', {}).get('usd') == 100000, pr)
    s, pr = set_price(usd=106000, provider='coinbase')
    check('15e Coinbase set to $106,000 (6% apart — they disagree)',
          s == 200 and pr.get('coinbase', {}).get('usd') == 106000, pr)
    check('15e caches cleared before the disagree add (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150109), 'label': 'G15e disagree',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('15e disagreeing feeds do not block the add (201)',
          s == 201, r)
    # (f) unavailable feeds -> not a fire, no block.
    s, pr = set_price(fail=True)
    check('15f both price sources set to fail',
          s == 200 and pr.get('coingecko', {}).get('fail') is True and pr.get('coinbase', {}).get('fail') is True, pr)
    check('15f caches cleared before the unavailable add (empty cache)', clear_caches())
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft(1, 150111), 'label': 'G15f unavailable',
                                            'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('15f unavailable feeds do not block the add (201)',
          s == 201, r)
    s, pr = set_price(usd=98200, fail=False)
    check('15f stub price restored to $98,200, both sources up',
          s == 200 and pr.get('coingecko', {}).get('usd') == 98200 and pr.get('coingecko', {}).get('fail') is False
          and pr.get('coinbase', {}).get('fail') is False, pr)

    # --- 20. user controls: price agreement, check cadence, fee
    # verdict ---
    # Each is a bounded number input with its own Save. Out-of-range
    # values are a 400, never clamped; the fee pair is validated
    # together. The cadence drives both the full tick and the price
    # cache TTL.
    # (a) Defaults read back.
    s, st = req('GET', '/api/state')
    check('20 defaults read back (agreement 5% / cadence 60s / fee Low 2 / Medium 1)',
          st.get('settings', {}).get('priceAgreementPct') == 5
          and st.get('settings', {}).get('checkCadenceSeconds') == 60
          and st.get('settings', {}).get('feeLowMultiplier') == 2
          and st.get('settings', {}).get('feeMediumMultiplier') == 1,
          st.get('settings'))
    # (b) PUT validation: each field 400s outside its bounds.
    for bad_pa in (0, 0.5, 21, '5'):
        s, r = req('PUT', '/api/settings', {'priceAgreementPct': bad_pa})
        check('20 priceAgreementPct %r is a 400' % (bad_pa,),
              s == 400 and 'priceAgreementPct' in (r.get('error') or ''), (s, r))
    for bad_cc in (9, 0, 3601, '60'):
        s, r = req('PUT', '/api/settings', {'checkCadenceSeconds': bad_cc})
        check('20 checkCadenceSeconds %r is a 400' % (bad_cc,),
              s == 400 and 'checkCadenceSeconds' in (r.get('error') or ''), (s, r))
    for bad_low in (0.9, 11, '2'):
        s, r = req('PUT', '/api/settings', {'feeLowMultiplier': bad_low})
        check('20 feeLowMultiplier %r is a 400' % (bad_low,),
              s == 400 and 'feeLowMultiplier' in (r.get('error') or ''), (s, r))
    for bad_med in (0.4, 6, '1'):
        s, r = req('PUT', '/api/settings', {'feeMediumMultiplier': bad_med})
        check('20 feeMediumMultiplier %r is a 400' % (bad_med,),
              s == 400 and 'feeMediumMultiplier' in (r.get('error') or ''), (s, r))
    # Low <= Medium is a 400, both together and as a partial
    # update against the saved value.
    s, r = req('PUT', '/api/settings', {'feeLowMultiplier': 1, 'feeMediumMultiplier': 1})
    check('20 fee Low 1 + Medium 1 (Low == Medium) is a 400',
          s == 400 and 'greater than' in (r.get('error') or ''), (s, r))
    s, r = req('PUT', '/api/settings', {'feeLowMultiplier': 1, 'feeMediumMultiplier': 2})
    check('20 fee Low 1 + Medium 2 (Low < Medium) is a 400',
          s == 400 and 'greater than' in (r.get('error') or ''), (s, r))
    s, r = req('PUT', '/api/settings', {'feeMediumMultiplier': 2})
    check('20 fee Medium 2 alone (against saved Low 2) is a 400',
          s == 400 and 'greater than' in (r.get('error') or ''), (s, r))
    # (c) Saving valid values sticks (read back via /api/state).
    s, r = req('PUT', '/api/settings', {'priceAgreementPct': 2, 'checkCadenceSeconds': 10, 'feeLowMultiplier': 3, 'feeMediumMultiplier': 1.5})
    check('20 valid values save (200)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('20 saved values read back (agreement 2% / cadence 10s / fee Low 3 / Medium 1.5)',
          st['settings']['priceAgreementPct'] == 2
          and st['settings']['checkCadenceSeconds'] == 10
          and st['settings']['feeLowMultiplier'] == 3
          and st['settings']['feeMediumMultiplier'] == 1.5,
          st['settings'])
    # (d) Price agreement: readings 2% apart count at 2% but not 1%.
    # Restart for a cold cache; no txs, so no tick can fire.
    delete_all_txs()
    clear_caches()
    set_price(98200, provider='coingecko')
    set_price(100164, provider='coinbase')
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('20 at agreement 2%, a 2%-apart reading counts (fire true)',
          s == 200 and r.get('fire') is True, r)
    s, r = req('PUT', '/api/settings', {'priceAgreementPct': 1})
    check('20 agreement set to 1%', s == 200, (s, r))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}})
    check('20 at agreement 1%, the same 2%-apart reading is unknown (disagree, no fire)',
          s == 200 and r.get('fire') is False and r.get('status') == 'unknown'
          and 'disagree' in (r.get('reason') or ''), r)
    # The consensus price follows the same rule: none at 1%, the
    # primary's $98,200 at 2%.
    s, st = req('GET', '/api/state')
    check('20 at agreement 1%, the consensus price is null (readings disagree)',
          st.get('bitcoin', {}).get('currentPrice') is None, st.get('bitcoin', {}).get('currentPrice'))
    s, r = req('PUT', '/api/settings', {'priceAgreementPct': 2})
    check('20 agreement back to 2%', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('20 at agreement 2%, the consensus price is the primary price ($98,200)',
          st.get('bitcoin', {}).get('currentPrice') == 98200, st.get('bitcoin', {}).get('currentPrice'))
    # Restore the stub prices (both $98,200) and the agreement
    # default for the cadence test below.
    set_price(98200)
    s, r = req('PUT', '/api/settings', {'priceAgreementPct': 5})
    check('20 agreement restored to 5%', s == 200, (s, r))
    # (e) Cadence behaviour: at 10 s a firing price tx broadcasts
    # within ~15 s; at 3600 s an identical one is still unbroadcast
    # after 60 s. The add needs triggerConfirmed (§15).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft_prev(SECOND, 0, 100000), 'label': 'Cadence 10s', 'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('20 cadence 10s: seeding a firing price tx (201)', s == 201, (s, r))
    cad10 = r.get('tx', {}).get('id')
    # Poll until the tick broadcasts it.
    wait_until(lambda: (state_tx(cad10) or {}).get('broadcasted') is not None, deadline=20)
    check('20 cadence 10s: the full tick broadcast it within ~15s',
          state_tx(cad10) is not None and state_tx(cad10).get('broadcasted') is not None,
          state_tx(cad10))
    setting({'checkCadenceSeconds': 3600})
    # A different value (100001) so the hex is not a duplicate.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': craft_prev(SECOND, 0, 100001), 'label': 'Cadence 3600s', 'trigger': {'type': 'price', 'params': {'op': '>=', 'value': 90000}}, 'triggerConfirmed': True})
    check('20 cadence 3600s: seeding an identical firing price tx (201)', s == 201, (s, r))
    cad3600 = r.get('tx', {}).get('id')
    check('20 cadence 3600s: the tx is not broadcast yet at seed time',
          state_tx(cad3600) is not None and state_tx(cad3600).get('broadcasted') is None,
          state_tx(cad3600))
    # At 3600 s the next tick is far away: 12 s with no broadcast (past
    # the 10 s cadence used just before) proves it.
    time.sleep(12)
    check('20 cadence 3600s: no full-tick evaluation fired in the next ~12s (still unbroadcast)',
          state_tx(cad3600) is not None and state_tx(cad3600).get('broadcasted') is None,
          state_tx(cad3600))
    setting({'checkCadenceSeconds': 60})
    delete_all_txs()
    # (f) Fee multipliers, on lib/bitcoin/ directly, peak 2.0: 4.0
    # sat/vB is Low at 2x/1x and Medium at 3x/1.5x; 2.5 is Medium,
    # then High. Critical does not move with them.
    node_js = (
        "const b = require('./lib/bitcoin');"
        "console.log(JSON.stringify({"
        " d4: b.feeVerdict(4.0, 2.0, 1),"
        " c4: b.feeVerdict(4.0, 2.0, 1, 3, 1.5),"
        " d25: b.feeVerdict(2.5, 2.0, 1),"
        " c25: b.feeVerdict(2.5, 2.0, 1, 3, 1.5),"
        " dCrit: b.feeVerdict(0.6, 2.0, 1),"
        " cCrit: b.feeVerdict(0.6, 2.0, 1, 3, 1.5),"
        " dNoMult: b.feeVerdict(4.0, 2.0, 1, undefined, undefined)"
        "}));"
    )
    nr = subprocess.run(['node', '-e', node_js], capture_output=True, text=True, cwd=APP, timeout=30)
    try:
        nv = json.loads(nr.stdout.strip())
    except Exception:
        nv = {}
    check('20 fee verdict: 4.0 sat/vB vs peak 2.0 is Low Risk at the defaults (2x/1x)',
          nv.get('d4') == 'Low Risk', nv)
    check('20 fee verdict: the same 4.0 sat/vB is Medium Risk at Low 3 / Medium 1.5',
          nv.get('c4') == 'Medium Risk', nv)
    check('20 fee verdict: 2.5 sat/vB is Medium Risk at the defaults',
          nv.get('d25') == 'Medium Risk', nv)
    check('20 fee verdict: the same 2.5 sat/vB is High Risk at Low 3 / Medium 1.5',
          nv.get('c25') == 'High Risk', nv)
    check('20 fee verdict: Critical (below the economy fee) does not move with the multipliers',
          nv.get('dCrit') == 'Critical Risk' and nv.get('cCrit') == 'Critical Risk', nv)
    check('20 fee verdict: omitted multipliers fall back to the defaults (2x/1x)',
          nv.get('dNoMult') == 'Low Risk', nv)
    # (g) Restore carries all four with PUT's validation: valid values
    # restore, an invalid one 400s, old backups get the defaults.
    s, r = req('PUT', '/api/settings', {'priceAgreementPct': 2, 'checkCadenceSeconds': 10, 'feeLowMultiplier': 3, 'feeMediumMultiplier': 1.5})
    check('20 restore: non-default values saved for the backup', s == 200, (s, r))
    s, bak = req('POST', '/api/backup', {})
    check('20 restore: the backup carries all four values',
          s == 200
          and bak.get('state', {}).get('settings', {}).get('priceAgreementPct') == 2
          and bak.get('state', {}).get('settings', {}).get('checkCadenceSeconds') == 10
          and bak.get('state', {}).get('settings', {}).get('feeLowMultiplier') == 3
          and bak.get('state', {}).get('settings', {}).get('feeMediumMultiplier') == 1.5,
          bak.get('state', {}).get('settings'))
    s, r = req('POST', '/api/restore', bak)
    check('20 restore: the round-trip lands (200)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('20 restore: the non-default values survive the round-trip',
          st['settings']['priceAgreementPct'] == 2
          and st['settings']['checkCadenceSeconds'] == 10
          and st['settings']['feeLowMultiplier'] == 3
          and st['settings']['feeMediumMultiplier'] == 1.5,
          st['settings'])
    for field, badval, why in (
            ('priceAgreementPct', 0, 'agreement 0'),
            ('checkCadenceSeconds', 5, 'cadence 5s'),
            ('feeLowMultiplier', 11, 'Low 11'),
            ('feeMediumMultiplier', 0.4, 'Medium 0.4')):
        bak_bad = copy.deepcopy(bak)
        bak_bad['state']['settings'][field] = badval
        s, r = req('POST', '/api/restore', bak_bad)
        check('20 restore: a backup with %s is a 400' % why,
              s == 400 and field in (r.get('error') or ''), (s, r))
    bak_bad = copy.deepcopy(bak)
    bak_bad['state']['settings']['feeLowMultiplier'] = 1
    bak_bad['state']['settings']['feeMediumMultiplier'] = 1
    s, r = req('POST', '/api/restore', bak_bad)
    check('20 restore: a backup with Low == Medium is a 400',
          s == 400 and 'greater than' in (r.get('error') or ''), (s, r))
    s, st = req('GET', '/api/state')
    check('20 restore: the failed restores changed nothing (values still 2/10/3/1.5)',
          st['settings']['priceAgreementPct'] == 2
          and st['settings']['checkCadenceSeconds'] == 10
          and st['settings']['feeLowMultiplier'] == 3
          and st['settings']['feeMediumMultiplier'] == 1.5,
          st['settings'])
    bak_old = copy.deepcopy(bak)
    for field in ('priceAgreementPct', 'checkCadenceSeconds', 'feeLowMultiplier', 'feeMediumMultiplier'):
        bak_old['state']['settings'].pop(field, None)
    s, r = req('POST', '/api/restore', bak_old)
    check('20 restore: a pre-0.8.0 backup without the fields lands (200)', s == 200, (s, r))
    s, st = req('GET', '/api/state')
    check('20 restore: the pre-0.8.0 backup gets the defaults (5/60/2/1)',
          st['settings']['priceAgreementPct'] == 5
          and st['settings']['checkCadenceSeconds'] == 60
          and st['settings']['feeLowMultiplier'] == 2
          and st['settings']['feeMediumMultiplier'] == 1,
          st['settings'])
    # Cleanup: default settings, $98,200 everywhere, no txs, fresh
    # clock.
    setting({'priceAgreementPct': 5, 'checkCadenceSeconds': 60, 'feeLowMultiplier': 2, 'feeMediumMultiplier': 1})
    set_price(98200)
    delete_all_txs()
    set_clock(0, 0)
