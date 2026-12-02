"""API suite: Nodes on Bitcoin Core: bare spends, restore re-check, RPC (sections 43-45)."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)
from api.common import _bind_checkin, _bind_data, _bind_log  # noqa: F401


def run():
    # --- 43. bare spends from a bitcoind-backed mempool ---
    # Outspends answer {spent: true} only. The app checks
    # /api/prevouts (confirmed vs mempool spend), its own txid, and
    # counts confirmations from first sighting. Uses its own stub and
    # app instance.
    _bs_port = 18197
    _bs_base = 'http://127.0.0.1:%d' % _bs_port
    _ab43 = 'http://127.0.0.1:3440'
    _stub43 = start(['node', STUB, str(_bs_port)], env={'SENTINEL_TXID': SENTINEL_TXID}, log=_bind_log)
    check('43 bare: stub comes up', wait_up(_bs_base, path='/api/blocks/tip/height'))
    s, r = req('POST', '/__test__/outspend-style', {'style': 'bitcoind'}, base=_bs_base)
    check('43 bare: stub answers like a bitcoind-backed mempool', s == 200 and r.get('style') == 'bitcoind', r)
    shutil.rmtree(_bind_data, ignore_errors=True)
    shutil.rmtree(_bind_checkin, ignore_errors=True)
    _e43 = dict(APP_ENV)
    _e43.update({'PORT': '3440', 'DATA_DIR': _bind_data, 'CHECKIN_DIR': _bind_checkin,
                 'STANDBY_TEST_STARTUP_TICK_MS': '600000', 'STANDBY_TEST_RESTORE_CHECK_MS': '4000'})
    _e43.pop('STANDBY_PASSWORD', None)
    _app43 = start(['node', 'server.js'], env=_e43, cwd=APP, log=_bind_log)
    check('43 bare: instance comes up', wait_up(_ab43))
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': _bs_base, 'secondaryEnabled': False}, base=_ab43)
    check('43 bare: primary node is the bitcoind-style stub, secondary off', s == 200, (s, r))
    # The raw answer really is bare.
    s, r = req('GET', '/api/tx/' + v.FINNEY + '/outspends', base=_bs_base)
    check('43 bare: the stub batch answer is bare (no txid, no status)',
          s == 200 and r[0] == {'spent': True}, r)
    # Output lookup: bare with confirmation check, then bare only
    # (CAUTION) without /api/prevouts.
    def _lookup43():
        s, r = req('POST', '/api/bitcoin/connection/test', {}, base=_ab43)
        res = {x.get('endpoint'): x for x in r.get('results', [])}
        return s, res.get('primary', {})
    check('43 lookup: caches cleared for the probe', req('POST', '/api/__test__/clear-caches', {'only': ['outspend', 'nodeTip']}, base=_ab43)[0] == 200)
    s, pr = _lookup43()
    ol = (pr.get('checks') or {}).get('outputLookup') or {}
    check('43 lookup: a bitcoind-backed mempool with /api/prevouts reads Bare + confirmation check, node OK',
          s == 200 and ol.get('ok') is True and ol.get('kind') == 'bare-verified'
          and ol.get('value') == 'Bare + confirmation check' and pr.get('status') == 'ok', (s, pr))
    req('POST', '/__test__/prevouts-route', {'enabled': False}, base=_bs_base)
    check('43 lookup: caches cleared again', req('POST', '/api/__test__/clear-caches', {'only': ['outspend', 'nodeTip']}, base=_ab43)[0] == 200)
    s, pr = _lookup43()
    ol = (pr.get('checks') or {}).get('outputLookup') or {}
    check('43 lookup: without /api/prevouts it reads Bare only, a warning (not a failure)',
          ol.get('ok') is False and ol.get('warn') is True and ol.get('kind') == 'bare'
          and ol.get('value') == 'Bare only \u2014 can\u2019t tell confirmed spends', ol)
    check('43 lookup: ... the node is CAUTION and says why',
          pr.get('status') == 'caution' and 'not whether the spend is confirmed' in (pr.get('detail') or ''), pr.get('detail'))
    req('POST', '/__test__/prevouts-route', {'enabled': True}, base=_bs_base)

    def _dry43(tx_id):
        s, r = req('POST', '/api/broadcast/test', {'id': tx_id}, base=_ab43)
        return s, (r.get('results') or [{}])[0]

    def _clear43():
        return req('POST', '/api/__test__/clear-caches', {'only': ['outspend', 'nodeTip']}, base=_ab43)[0] == 200

    # A confirmed foreign spend without /api/prevouts reads
    # unconfirmed (a warning, never stale).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft(0, 114001), 'label': 'Bare confirmed', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('43 bare: tx spending a confirmed-spent input added', s == 201, (s, r))
    _conf43 = r['tx']['id'] if s == 201 else None
    req('POST', '/__test__/prevouts-route', {'enabled': False}, base=_bs_base)
    check('43 bare: caches cleared', _clear43())
    s, one = _dry43(_conf43)
    check('43 bare: without /api/prevouts a bare spend reads unconfirmed, as before (conflict, not stale)',
          s == 200 and one.get('verdict') == 'conflict' and len(one.get('spent', [])) == 0, one)
    check('43 notes: the unverified note says the node cannot tell, not that the spend is unconfirmed',
          'cannot say whether that spend is confirmed' in (one.get('note') or '')
          and 'not confirmed yet' not in (one.get('note') or ''), one.get('note'))
    t = state_tx(_conf43, base=_ab43)
    check('43 bare: ... and the transaction stays active (not stale)',
          t and (t.get('release') or {}).get('status') != 'stale', t and t.get('release'))
    # With the route: proven confirmed, so stale.
    req('POST', '/__test__/prevouts-route', {'enabled': True}, base=_bs_base)
    check('43 bare: caches cleared again', _clear43())
    s, one = _dry43(_conf43)
    check('43 bare: /api/prevouts proves the spend confirmed — the dry run says stale (blocked)',
          s == 200 and one.get('verdict') == 'blocked' and len(one.get('spent', [])) == 1, one)
    check('43 notes: the stale note says the spend is confirmed',
          'spent by another transaction that is confirmed' in (one.get('note') or ''), one.get('note'))
    check('43 bare: the spender is not named (the node cannot say)',
          (one.get('spent') or [{}])[0].get('spentBy') is None, one.get('spent'))
    t = state_tx(_conf43, base=_ab43)
    check('43 bare: the transaction is recorded stale',
          t and (t.get('release') or {}).get('status') == 'stale', t and t.get('release'))
    # Mempool-only foreign spend (CONFLICT, unconfirmed in the stub).
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft_prev('cc' * 32, 0, 114002), 'label': 'Bare mempool', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('43 bare: tx spending a mempool-spent input added', s == 201, (s, r))
    s, one = _dry43(r['tx']['id'] if s == 201 else None)
    check('43 bare: a mempool-only bare spend stays a warning (conflict, not stale)',
          s == 200 and one.get('verdict') == 'conflict' and len(one.get('conflict', [])) == 1, one)
    check('43 notes: a verified mempool-only spend is called not confirmed yet',
          'not confirmed yet' in (one.get('note') or '') and 'cannot say' not in (one.get('note') or ''), one.get('note'))
    # Our own transaction already out: SECOND:0 spent (confirmed),
    # and the node knows our txid.
    req('POST', '/__test__/outspend', {'txid': 'aa' * 32, 'vout': 0, 'blockHeight': STUB_TIP}, base=_bs_base)
    _own_hex = v.craft_prev('aa' * 32, 0, 114003)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _own_hex, 'label': 'Bare own', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('43 bare: own-spend tx added', s == 201, (s, r))
    _own43 = r['tx']['id'] if s == 201 else None
    s, body = raw_req('POST', '/api/tx', _bs_base, host='127.0.0.1:%d' % _bs_port,
                      headers={'Content-Type': 'text/plain'}, body=_own_hex.encode())
    check('43 bare: our transaction is known to the node', s == 200, (s, body))
    check('43 bare: caches cleared for the own check', _clear43())
    s, one = _dry43(_own43)
    check('43 bare: a bare spend by our own txid is recognised as broadcast, not stale',
          s == 200 and one.get('verdict') == 'broadcast'
          and (one.get('own') or [{}])[0].get('spentBy') == v.txid_of(_own_hex), one)
    check('43 notes: the own-spend note says the node knows our txid',
          'the node knows its txid' in (one.get('note') or ''), one.get('note'))
    # UTXO rule, N=1: a confirmed bare spend fires at once.
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': 'aa' * 32 + ':0', 'confirmations': 1}}}, base=_ab43)
    check('43 utxo: N=1 fires on a confirmed bare spend', s == 200 and r.get('fire') is True, r)
    # UTXO rule, N=3: counted from first sighting (tip 900,000),
    # so it waits, then fires once the tip is two blocks higher.
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft(1, 114004), 'label': 'Bare N3',
               'trigger': {'type': 'utxo', 'params': {'outpoint': 'aa' * 32 + ':0', 'confirmations': 3}},
               'triggerConfirmed': True}, base=_ab43)
    check('43 utxo: N=3 tx added', s == 201, (s, r))
    _n3 = r['tx']['id'] if s == 201 else None
    s, r = req('POST', '/api/release/check', {}, base=_ab43)
    t = state_tx(_n3, base=_ab43)
    sl = rule_slice(t) if t else {}
    lo = (sl or {}).get('lastOutspend') or {}
    check('43 utxo: N=3 first sighting stamps the tip height', lo.get('firstSeenConfirmedHeight') == STUB_TIP, lo)
    check('43 utxo: N=3 waits at 1 of 3 confirmations', lo.get('confirmations') == 1 and not t.get('broadcasted'), (lo, t.get('broadcasted')))
    check('43 notes: the count from first sighting reads as a minimum',
          (sl.get('reason') or '').startswith('spent — at least 1 of 3 confirmations'), sl.get('reason'))
    req('POST', '/__test__/tip', {'height': STUB_TIP + 1}, base=_bs_base)
    check('43 utxo: caches cleared after one block', _clear43())
    req('POST', '/api/release/check', {}, base=_ab43)
    t = state_tx(_n3, base=_ab43)
    lo = (rule_slice(t) or {}).get('lastOutspend') or {}
    check('43 utxo: one block later it reads 2 of 3, first sighting unchanged',
          lo.get('confirmations') == 2 and lo.get('firstSeenConfirmedHeight') == STUB_TIP and not t.get('broadcasted'), lo)
    req('POST', '/__test__/tip', {'height': STUB_TIP + 2}, base=_bs_base)
    check('43 utxo: caches cleared after two blocks', _clear43())
    req('POST', '/api/release/check', {}, base=_ab43)
    t = state_tx(_n3, base=_ab43)
    check('43 utxo: at 3 confirmations from first sighting it fires and broadcasts', t and t.get('broadcasted'), t and t.get('release'))

    # --- 44. restore re-checks every card against the node ---
    # Broadcast and stale claims are dropped on restore, then re-
    # derived by the node check, so those cards return to Archived.
    def _by_label44(st, label):
        return next((t for t in (st.get('bitcoin') or {}).get('txs', []) if t.get('label') == label), None)
    s, bak44 = req('POST', '/api/backup', {}, base=_ab43)
    check('44 restore: backup fetched', s == 200 and 'state' in bak44, s)
    check('44 restore: caches cleared before the restore', _clear43())
    s, r = req('POST', '/api/restore', bak44, base=_ab43, timeout=60)
    check('44 restore: restore succeeds', s == 200 and r.get('ok') is True, (s, r))
    rc = r.get('recheck') or {}
    check('44 restore: the response says what the check found',
          rc.get('checked') == r.get('restoredTxs') and rc.get('stale', 0) >= 1 and rc.get('broadcast', 0) >= 1
          and rc.get('conflict', 0) >= 1 and rc.get('unchecked') == 0, rc)
    t = _by_label44(r.get('state') or {}, 'Bare confirmed')
    check('44 restore: the restore response already carries the re-derived status',
          t and (t.get('release') or {}).get('status') == 'stale', t and t.get('release'))
    s, st = req('GET', '/api/state', base=_ab43)
    t = _by_label44(st, 'Bare confirmed')
    check('44 restore: a stale transaction is stale again (Archived), not Active',
          t and (t.get('release') or {}).get('status') == 'stale', t and t.get('release'))
    check('44 restore: ... with a stale line in its history',
          t and any(h.get('type') == 'stale' for h in (t.get('history') or [])), t and t.get('history'))
    t = _by_label44(st, 'Bare own')
    check('44 restore: our own broadcast transaction is broadcast again (Archived)',
          t and t.get('broadcasted') and (t.get('release') or {}).get('status') == 'broadcast',
          t and (t.get('broadcasted'), t.get('release')))
    t = _by_label44(st, 'Bare mempool')
    check('44 restore: an unconfirmed conflict keeps its warning',
          t and (t.get('release') or {}).get('status') == 'conflict', t and t.get('release'))
    # The node cannot answer: nothing is recorded, the restore still
    # succeeds, and the response says how many went unchecked.
    bak44['state']['settings']['primaryApiUrl'] = 'http://127.0.0.1:18199'
    s, r = req('POST', '/api/restore', bak44, base=_ab43, timeout=60)
    rc = r.get('recheck') or {}
    check('44 restore: with the node unreachable the restore still succeeds', s == 200 and r.get('ok') is True, (s, r))
    check('44 restore: ... and says every transaction went unchecked',
          rc.get('unchecked') == r.get('restoredTxs') and rc.get('stale') == 0 and rc.get('broadcast') == 0, rc)
    s, st = req('GET', '/api/state', base=_ab43)
    t = _by_label44(st, 'Bare confirmed')
    check('44 restore: ... and records nothing it could not check',
          t and (t.get('release') or {}).get('status') != 'stale', t and t.get('release'))
    # A node that answers too slowly cannot hold the restore: the
    # check stops at its limit (4 s here) and reports the rest
    # unchecked.
    bak44['state']['settings']['primaryApiUrl'] = _bs_base
    req('POST', '/__test__/outspend-delay', {'ms': 8000}, base=_bs_base)
    check('44 restore: caches cleared before the slow-node restore', _clear43())
    _t0 = time.time()
    s, r = req('POST', '/api/restore', bak44, base=_ab43, timeout=60)
    _took = time.time() - _t0
    rc = r.get('recheck') or {}
    check('44 restore: a hanging node does not hold the restore past its time limit',
          s == 200 and r.get('ok') is True and _took < 8, (s, round(_took, 1)))
    check('44 restore: ... and the transactions it could not check are reported unchecked',
          rc.get('unchecked') == r.get('restoredTxs') and rc.get('stale') == 0, rc)
    req('POST', '/__test__/outspend-delay', {'ms': 0}, base=_bs_base)
    stop(_app43)
    stop(_stub43)
    # An unconfirmed parent: a node like Core answers the confirmed-UTXO
    # lookup with null for every output of a parent still in the mempool,
    # so a mempool spend of it must not read as a confirmed one (a
    # 1-confirmation rule would fire at 0 confirmations).
    _stub43u = start(['node', STUB, str(_bs_port)], env={'SENTINEL_TXID': SENTINEL_TXID, 'STUB_UNCONFIRMED_TXID': CONFLICT}, log=_bind_log)
    check('43 unconfirmed parent: stub comes up', wait_up(_bs_base, path='/api/blocks/tip/height'))
    req('POST', '/__test__/outspend-style', {'style': 'bitcoind'}, base=_bs_base)
    _app43 = start(['node', 'server.js'], env=_e43, cwd=APP, log=_bind_log)
    check('43 unconfirmed parent: instance comes up', wait_up(_ab43))
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': CONFLICT + ':0', 'confirmations': 1}}}, base=_ab43)
    check('43 unconfirmed parent: a mempool spend of its output does not fire a 1-confirmation rule',
          s == 200 and r.get('fire') is False, (s, r))
    stop(_app43)
    stop(_stub43u)

    # --- 45a. RPC addresses on standard ports keep them ---
    # A URL drops a scheme's default port, which made :443 and :80
    # unusable (both became 8332).
    for typed, want in (('https://rpc.example.com:443', 'https://rpc.example.com:443'),
                        ('https://rpc.example.com', 'https://rpc.example.com:443'),
                        ('http://rpc.example.com:80', 'http://rpc.example.com:80'),
                        ('http://192.168.1.5', 'http://192.168.1.5:8332')):
        s, r = req('PUT', '/api/settings', {'primaryRpc': {'enabled': False, 'url': typed, 'user': '', 'password': ''}})
        got = ((req('GET', '/api/state')[1].get('settings') or {}).get('primaryRpc') or {}).get('url')
        check('45a RPC address %s is saved as %s' % (typed, want), s == 200 and got == want, (s, got))
    setting({'primaryRpc': {'enabled': False, 'url': '', 'user': '', 'password': ''}})

    # --- 45b. Response size cap ---
    # A 3 MB reply (the outspends of a parent with ~15,000 outputs) is
    # read; a 9 MB one is refused as a faulty endpoint.
    cap_js = ("const http=require('http');const {requestText}=require('./lib/net');"
              "const srv=http.createServer((q,r)=>{r.end('x'.repeat(Number(q.url.slice(1))));});"
              "srv.listen(0,'127.0.0.1',async()=>{const port=srv.address().port;const out=[];"
              "for(const n of [3e6,9e6]){try{const r=await requestText({protocol:'http:',hostname:'127.0.0.1',port,path:'/'+n,method:'GET'});"
              "out.push(r.body.length);}catch(e){out.push(e.message.includes('exceeded')?'CAPPED':e.message);}}"
              "console.log(JSON.stringify(out));srv.close();});")
    rr = subprocess.run(['node', '-e', cap_js], cwd=APP, capture_output=True, text=True, timeout=30)
    check('45b net: a 3 MB reply is read, a 9 MB one refused',
          rr.stdout.strip() == '[3000000,"CAPPED"]', rr.stdout + rr.stderr)

    # --- 45c. Request and settings checks ---
    # A JSON null body is a 400, not a 500; vacation settings must be real
    # values; the icon is served as an icon.
    s, r = raw_req('PUT', '/api/settings', BASE, host=BASE.split('//', 1)[1], headers={'Content-Type': 'application/json'}, body=b'null')
    check('45c a null body is a 400', s == 400, (s, r))
    for bad in ({'vacationMode': 'false'}, {'vacationUntil': '2026-99-99'}, {'vacationUntil': 'soon'}):
        s, r = req('PUT', '/api/settings', bad)
        check('45c settings %s is a 400' % json.dumps(bad), s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'vacationUntil': '2026-12-24'})
    s2, r2 = req('PUT', '/api/settings', {'vacationUntil': None})
    check('45c a real vacation date and null are accepted', s == 200 and s2 == 200, (s, r, s2, r2))
    # An unsigned transaction (an input with no scriptSig or witness) is
    # refused on Add and in the preview, naming the input.
    unsigned_hex = v.craft(1, 121400).replace('0151ffffffff', '00ffffffff')
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': unsigned_hex, 'label': '45c unsigned', 'notes': '', 'trigger': {'type': 'manual', 'params': {}}})
    check('45c an unsigned transaction is refused on Add', s == 400 and 'not signed' in (r.get('error') or ''), (s, r))
    s, r = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': unsigned_hex})
    check('45c an unsigned transaction is refused in the preview', s == 400 and 'not signed' in (r.get('error') or ''), (s, r))
    with urllib.request.urlopen(BASE + '/standby.ico', timeout=10) as resp:
        ctype = resp.headers.get('Content-Type')
    check('45c the icon is served as image/x-icon', ctype == 'image/x-icon', ctype)

    # --- 45. Bitcoin Core RPC node ---
    # The primary node is the RPC stub (a tiny chain: FINNEY vout 0
    # spent in a block, vout 1 unspent). Own app instance.
    _rpc_port = 18198
    _rpc_base = 'http://127.0.0.1:%d' % _rpc_port
    _stub45 = start(['node', os.path.join(os.path.dirname(v.STUB), 'rpc_stub.js'), str(_rpc_port)], log=_bind_log)
    check('45 rpc: stub comes up', wait_up(_rpc_base, path='/__test__/calls'))
    shutil.rmtree(_bind_data, ignore_errors=True)
    shutil.rmtree(_bind_checkin, ignore_errors=True)
    _app45 = start(['node', 'server.js'], env=_e43, cwd=APP, log=_bind_log)
    check('45 rpc: instance comes up', wait_up(_ab43))
    _rpc_on = {'enabled': True, 'url': '127.0.0.1:%d' % _rpc_port, 'user': 'standby', 'password': 'stubpass'}

    s, r = req('PUT', '/api/settings', {'primaryRpc': dict(_rpc_on, password=''), 'secondaryEnabled': False}, base=_ab43)
    check('45 settings: RPC on without a password is refused (400)', s == 400 and 'password' in r.get('error', ''), (s, r))
    s, r = req('PUT', '/api/settings', {'primaryRpc': dict(_rpc_on, url='ftp://x'), 'secondaryEnabled': False}, base=_ab43)
    check('45 settings: a non-http RPC address is refused (400)', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'primaryRpc': _rpc_on, 'secondaryEnabled': False}, base=_ab43)
    check('45 settings: RPC primary saved (200)', s == 200, (s, r))
    check('45 settings: the reply holds no password, only that one is saved',
          r.get('primaryRpc') == {'enabled': True, 'url': _rpc_base, 'user': 'standby', 'hasPassword': True}, r.get('primaryRpc'))
    s, st = req('GET', '/api/state', base=_ab43)
    check('45 settings: GET /api/state never serves the password',
          'stubpass' not in json.dumps(st) and st['settings']['primaryRpc'].get('hasPassword') is True, st['settings'].get('primaryRpc'))
    check('45 settings: the node base is the RPC address',
          (st.get('bitcoin') or {}).get('nodeBases', {}).get('primary') == 'rpc://127.0.0.1:%d' % _rpc_port, (st.get('bitcoin') or {}).get('nodeBases'))
    with open(os.path.join(_bind_data, 'state.json')) as f:
        check('45 settings: the password is stored on the device', json.load(f)['settings']['primaryRpc']['password'] == 'stubpass')
    s, r = req('PUT', '/api/settings', {'primaryRpc': dict(_rpc_on, password='')}, base=_ab43)
    with open(os.path.join(_bind_data, 'state.json')) as f:
        check('45 settings: saving with a blank password keeps the stored one',
              s == 200 and json.load(f)['settings']['primaryRpc']['password'] == 'stubpass', (s, r))

    def _test45():
        s, r = req('POST', '/api/bitcoin/connection/test', {}, base=_ab43)
        return {x.get('endpoint'): x for x in r.get('results', [])}.get('primary', {})

    def _clear45():
        return req('POST', '/api/__test__/clear-caches', {'only': ['outspend', 'nodeTip']}, base=_ab43)[0] == 200

    pr = _test45()
    ck = pr.get('checks') or {}
    check('45 test: RPC node with txindex is OK on every row',
          pr.get('status') == 'ok' and (ck.get('height') or {}).get('value') == 'Height 900,000'
          and (ck.get('fees') or {}).get('value') == '1 sat/vB' and (ck.get('broadcast') or {}).get('value') == 'Reachable'
          and (ck.get('outputLookup') or {}).get('value') == 'RPC with txindex', pr)
    s, calls = req('GET', '/__test__/calls', base=_rpc_base)
    check('45 test: the broadcast probe sent nothing', calls.get('sendrawtransaction', 0) >= 1, calls)
    s, sent = req('GET', '/__test__/sent', base=_rpc_base)
    check('45 test: ... and nothing was accepted', sent == [], sent)
    check('45 rpc user: a whitelisted login reads Restricted',
          (ck.get('rpcUser') or {}).get('value') == 'Restricted', ck.get('rpcUser'))
    req('POST', '/__test__/restricted', {'enabled': False}, base=_rpc_base)
    pr = _test45()
    ru = (pr.get('checks') or {}).get('rpcUser') or {}
    check('45 rpc user: an unrestricted login reads Unrestricted with advice, and the node stays OK',
          pr.get('status') == 'ok' and ru.get('value') == 'Unrestricted' and ru.get('warn') is True
          and 'restricted user' in (ru.get('note') or ''), pr)
    req('POST', '/__test__/restricted', {'enabled': True}, base=_rpc_base)
    req('POST', '/__test__/txindex', {'enabled': False}, base=_rpc_base)
    _clear45()
    pr = _test45()
    ol = (pr.get('checks') or {}).get('outputLookup') or {}
    check('45 txindex: off reads CAUTION with "txindex off" and how to enable it',
          pr.get('status') == 'caution' and ol.get('value') == 'txindex off' and ol.get('warn') is True
          and 'txindex=1' in (ol.get('note') or ''), pr)
    req('POST', '/__test__/txindex', {'enabled': True, 'synced': False}, base=_rpc_base)
    pr = _test45()
    check('45 txindex: still building reads CAUTION and says so',
          pr.get('status') == 'caution' and ((pr.get('checks') or {}).get('outputLookup') or {}).get('value') == 'txindex still building', pr)
    req('POST', '/__test__/txindex', {'enabled': True}, base=_rpc_base)
    s, r = req('PUT', '/api/settings', {'primaryRpc': dict(_rpc_on, password='wrong')}, base=_ab43)
    pr = _test45()
    check('45 test: a wrong password fails and says so',
          pr.get('status') == 'fail' and 'login failed' in (pr.get('detail') or ''), pr)
    req('PUT', '/api/settings', {'primaryRpc': _rpc_on}, base=_ab43)

    def _dry45(tx_id):
        s, r = req('POST', '/api/broadcast/test', {'id': tx_id}, base=_ab43)
        return s, (r.get('results') or [{}])[0]

    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft(1, 120000), 'label': 'RPC ready', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('45 tx: added over RPC (201)', s == 201, (s, r))
    _ready45 = r['tx']['id'] if s == 201 else None
    check('45 tx: fee from the parent output (150,000 - 120,000)', r.get('tx', {}).get('feeSats') == 30000, r.get('tx', {}).get('feeSats'))
    s, one = _dry45(_ready45)
    check('45 dry run: unspent input reads ready', s == 200 and one.get('verdict') == 'ready', one)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft(0, 120001), 'label': 'RPC stale', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    _stale45 = r['tx']['id'] if s == 201 else None
    s, one = _dry45(_stale45)
    check('45 dry run: an input spent in a block reads stale', s == 200 and one.get('verdict') == 'blocked' and len(one.get('spent', [])) == 1, one)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': v.FINNEY + ':0', 'confirmations': 0}}}, base=_ab43)
    check('45 utxo: a spent outpoint fires', s == 200 and r.get('fire') is True, r)
    # With -txospenderindex Core names a confirmed spender and its
    # block: still stale, now with the spender and height. While the
    # index is behind it errors, and the spend reads as without it.
    req('POST', '/__test__/spender-index', {'mode': 'synced'}, base=_rpc_base)
    _clear45()
    s, one = _dry45(_stale45)
    sp = (one.get('spent') or [{}])[0]
    check('45 spender index: a confirmed spend is stale, naming the spender and block',
          s == 200 and one.get('verdict') == 'blocked' and sp.get('spentBy') == 'bb' * 32 and sp.get('blockHeight') == 899990, one)
    s, r = req('POST', '/api/triggers/check', {'trigger': {'type': 'utxo', 'params': {'outpoint': v.FINNEY + ':0', 'confirmations': 6}}}, base=_ab43)
    check('45 spender index: a UTXO rule counts confirmations from the spend block (11 >= 6, fires)', s == 200 and r.get('fire') is True, r)
    req('POST', '/__test__/spender-index', {'mode': 'behind'}, base=_rpc_base)
    _clear45()
    s, one = _dry45(_stale45)
    check('45 spender index: while the index is behind, the spend still reads stale (via txindex)',
          s == 200 and one.get('verdict') == 'blocked' and len(one.get('spent', [])) == 1, one)
    req('POST', '/__test__/spender-index', {'mode': 'off'}, base=_rpc_base)
    # The same RPC node in both slots is asked once, with the primary's
    # login (the secondary's must not replace it).
    s, r = req('PUT', '/api/settings', {'secondaryEnabled': True, 'secondaryRpc': dict(_rpc_on, user='other', password='otherpass')}, base=_ab43)
    pr = _test45()
    check('45 same node twice: the primary keeps its own login (OK)', s == 200 and pr.get('status') == 'ok', (s, pr.get('detail')))
    req('PUT', '/api/settings', {'secondaryEnabled': False, 'secondaryRpc': dict(_rpc_on, enabled=False)}, base=_ab43)
    # A mempool spend by someone else: a conflict naming the spender.
    req('POST', '/__test__/mempool-spend', {'txid': v.SECOND, 'vout': 0, 'spender': 'cd' * 32}, base=_rpc_base)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft_prev(v.SECOND, 0, 120002), 'label': 'RPC conflict', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    _conf45 = r['tx']['id'] if s == 201 else None
    _clear45()
    s, one = _dry45(_conf45)
    check('45 dry run: a mempool spend is a conflict naming the spender',
          s == 200 and one.get('verdict') == 'conflict' and (one.get('conflict') or [{}])[0].get('spentBy') == 'cd' * 32, one)
    # Without txindex: the fee still comes from the UTXO set, and a
    # spend in a block reads unknown, never stale.
    req('POST', '/__test__/txindex', {'enabled': False}, base=_rpc_base)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': v.craft(1, 120003), 'label': 'RPC no index', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('45 no txindex: the fee still reads (from the UTXO set)', s == 201 and r['tx'].get('feeSats') == 29997, r.get('tx', {}).get('feeSats'))
    _clear45()
    s, one = _dry45(_stale45)
    check('45 no txindex: a spend in a block is unknown, not stale',
          s == 200 and one.get('verdict') != 'blocked' and len(one.get('spent', [])) == 0, one)
    req('POST', '/__test__/txindex', {'enabled': True}, base=_rpc_base)
    # Broadcast by hand: sent once, confirmed, then recognised as ours.
    s, r = broadcast_set(set_of(_ready45, base=_ab43), base=_ab43)
    r = result_for(r, _ready45)
    check('45 broadcast: sent over RPC', s == 200 and r.get('action') == 'broadcast'
          and (state_tx(_ready45, base=_ab43) or {}).get('broadcasted'), (s, r))
    s, sent = req('GET', '/__test__/sent', base=_rpc_base)
    check('45 broadcast: the node received exactly that hex', sent == [v.craft(1, 120000)], len(sent))
    s, r = req('GET', '/api/bitcoin/confirmations', base=_ab43)
    c = next((x for x in r.get('confirmations', []) if x.get('id') == _ready45), {})
    check('45 broadcast: confirmations read from the node (block 899,995)', c.get('blockHeight') == 899995 and c.get('confirmations') == 6, c)
    # Backup and restore carry the RPC login.
    s, bak = req('POST', '/api/backup', {}, base=_ab43)
    check('45 backup: the backup carries the RPC login', bak['state']['settings']['primaryRpc']['password'] == 'stubpass', bak['state']['settings'].get('primaryRpc', {}).keys())
    bak['state']['settings']['primaryRpc']['password'] = 'stubpass'
    s, r = req('POST', '/api/restore', bak, base=_ab43, timeout=60)
    check('45 restore: restores with the RPC node (200)', s == 200 and r.get('ok') is True, (s, r))
    check('45 restore: ... and serves no password', 'stubpass' not in json.dumps(r), (r.get('state') or {}).get('settings', {}).get('primaryRpc'))
    with open(os.path.join(_bind_data, 'state.json')) as f:
        check('45 restore: ... with the RPC login stored', json.load(f)['settings']['primaryRpc'] == dict(_rpc_on, url=_rpc_base))
    # Core before 24 (no gettxspendingprevout): a spend in a block still
    # reads stale, through txindex.
    req('POST', '/__test__/old-core', {'enabled': True}, base=_rpc_base)
    _clear45()
    s, one = _dry45(_stale45)
    check('45 old Core: without gettxspendingprevout a spend in a block still reads stale',
          s == 200 and one.get('verdict') == 'blocked' and len(one.get('spent', [])) == 1, one)
    req('POST', '/__test__/old-core', {'enabled': False}, base=_rpc_base)
    # Core's "already known" answers through the RPC route read as sent:
    # the same transaction sent twice (a fresh stub world, so FINNEY:1 is
    # unspent).
    req('POST', '/__test__/reset', {}, base=_rpc_base)
    known_js = ("const rpc=require('./lib/rpc');const {isAlreadyOut}=require('./lib/bitcoin/broadcast');"
                "const base='rpc://127.0.0.1:%d';rpc.register(base,'standby','stubpass');(async()=>{"
                "const a=await rpc.answer('/api/tx','POST',%s,base,5000);const b=await rpc.answer('/api/tx','POST',%s,base,5000);"
                "console.log(JSON.stringify([a.status,b.status,isAlreadyOut(new Error(b.body))]));})();"
                % (_rpc_port, json.dumps(v.craft(1, 120008)), json.dumps(v.craft(1, 120008))))
    rr = subprocess.run(['node', '-e', known_js], cwd=APP, capture_output=True, text=True, timeout=30)
    check('45 already known: a second send of the same transaction answers 400 and reads as already out',
          rr.stdout.strip() == '[200,400,true]', rr.stdout + rr.stderr)

    # --- 45d. Transaction validity: testmempoolaccept, parent scriptPubKey,
    # fee/vout errors, preview warnings, and consensus rejections ---
    req('POST', '/__test__/reset', {}, base=_rpc_base)
    _clear45()
    _val_hex = v.craft(1, 120010)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _val_hex, 'label': '45d validity', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('45d validity: tx added over RPC (201)', s == 201, (s, r))
    _val45 = r['tx']['id'] if s == 201 else None

    # testmempoolaccept: hard consensus/script rejection vs temporary policy rejection.
    req('POST', '/__test__/mempool-reject', {'reason': 'mandatory-script-verify-flag-failed'}, base=_rpc_base)
    s, one = _dry45(_val45)
    check('45d testmempoolaccept: consensus rejection reports verdict rejected with wouldBroadcast false and exact reason',
          s == 200 and one.get('verdict') == 'rejected' and one.get('wouldBroadcast') is False
          and (one.get('mempoolAccept') or {}).get('allowed') is False
          and (one.get('mempoolAccept') or {}).get('kind') == 'consensus'
          and 'mandatory-script-verify-flag-failed' in (one.get('note') or ''), one)
    t_val = state_tx(_val45, base=_ab43)
    check('45d testmempoolaccept: rejection never marks the transaction stale',
          t_val and (t_val.get('release') or {}).get('status') != 'stale', t_val and t_val.get('release'))
    s, dry_all = req('POST', '/api/broadcast/test', {}, base=_ab43)
    check('45d testmempoolaccept: dry-run all does not report rejected txs as wouldBroadcast',
          s == 200 and dry_all.get('wouldBroadcast') is False and 'rejected' in (dry_all.get('note') or ''), dry_all)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': _val_hex}, base=_ab43)
    check('45d testmempoolaccept: preview surfaces rejection in warnings',
          s == 200 and any('mandatory-script-verify-flag-failed' in w for w in (pv.get('warnings') or [])), pv)
    s, pv_off = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': v.craft(0, 100000), 'offline': True}, base=_ab43)
    check('45d preview offline: skips online node checks when offline=true',
          s == 200 and pv_off.get('fee') is None and pv_off.get('mempoolAccept') is None
          and not any('confirmed spent' in w for w in (pv_off.get('warnings') or [])), pv_off)

    req('POST', '/__test__/mempool-reject', {'reason': 'dust'}, base=_rpc_base)
    s, one = _dry45(_val45)
    check('45d testmempoolaccept: policy rejection reports verdict policy-rejected',
          s == 200 and one.get('verdict') == 'policy-rejected'
          and (one.get('mempoolAccept') or {}).get('kind') == 'policy'
          and 'dust' in (one.get('note') or ''), one)

    # testmempoolaccept: fail-open on METHOD_NOT_FOUND (-32601) and HTTP 403 (not in rpcwhitelist),
    # and never calls testmempoolaccept twice on the same endpoint when unavailable.
    req('POST', '/__test__/mempool-reject', {'mode': 'unsupported'}, base=_rpc_base)
    _, calls_before = req('GET', '/__test__/calls', base=_rpc_base)
    s, one = _dry45(_val45)
    _, calls_after = req('GET', '/__test__/calls', base=_rpc_base)
    check('45d testmempoolaccept: METHOD_NOT_FOUND fails open to ready with only 1 RPC call',
          s == 200 and one.get('verdict') == 'ready' and one.get('mempoolAccept') is None
          and (calls_after.get('testmempoolaccept', 0) - calls_before.get('testmempoolaccept', 0)) == 1, (one, calls_before, calls_after))
    req('POST', '/__test__/mempool-reject', {'mode': 'forbidden'}, base=_rpc_base)
    s, one = _dry45(_val45)
    check('45d testmempoolaccept: HTTP 403 fails open to ready',
          s == 200 and one.get('verdict') == 'ready' and one.get('mempoolAccept') is None, one)
    req('POST', '/__test__/mempool-reject', {}, base=_rpc_base)

    # Parent scriptPubKey mismatch surfaced in dry run and preview.
    req('POST', '/__test__/parent-script', {'txid': v.FINNEY, 'vout': 1, 'scriptPubKey': '0014' + '11' * 20}, base=_rpc_base)
    s, one = _dry45(_val45)
    check('45d scriptPubKey: dry run reports parent P2WPKH mismatch in scriptProblems and note',
          s == 200 and any('P2WPKH' in p for p in (one.get('scriptProblems') or []))
          and 'Script mismatch' in (one.get('note') or ''), one)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': _val_hex}, base=_ab43)
    check('45d scriptPubKey: preview surfaces parent P2WPKH mismatch in warnings',
          s == 200 and any('P2WPKH' in w for w in (pv.get('warnings') or [])), pv)
    req('POST', '/__test__/parent-script', {'txid': v.FINNEY, 'vout': 1}, base=_rpc_base)

    # Negative fee (outputs > inputs) and out-of-range prevVout surfaced in preview and dry run.
    _neg_hex = v.craft(1, 250000)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': _neg_hex}, base=_ab43)
    check('45d negative fee: preview warns that outputs exceed inputs',
          s == 200 and pv.get('fee') is None and any('negative fee' in w for w in (pv.get('warnings') or [])), pv)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _neg_hex, 'label': '45d neg fee', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    _neg45 = r['tx']['id'] if s == 201 else None
    s, one = _dry45(_neg45)
    check('45d negative fee: dry run surfaces feeError and note',
          s == 200 and one.get('fee') is None and 'negative fee' in (one.get('feeError') or '')
          and 'negative fee' in (one.get('note') or ''), one)

    _bad_vout_hex = v.craft(5, 100000)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': _bad_vout_hex}, base=_ab43)
    check('45d invalid prevVout: preview warns about out-of-range output index',
          s == 200 and any('only has 2 output' in w for w in (pv.get('warnings') or [])), pv)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _bad_vout_hex, 'label': '45d bad vout', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    _badv45 = r['tx']['id'] if s == 201 else None
    s, one = _dry45(_badv45)
    check('45d invalid prevVout: dry run surfaces missing-vout warning in note',
          s == 200 and 'only 2 output' in (one.get('note') or ''), one)

    # Preview warnings: confirmed-spent input, unknown 404 parent, and offline dust/signature warnings.
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': v.craft(0, 100000)}, base=_ab43)
    check('45d preview: warns when input is already confirmed spent',
          s == 200 and any('confirmed spent' in w for w in (pv.get('warnings') or [])), pv)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': v.craft_prev('de' * 32, 0, 100000)}, base=_ab43)
    check('45d preview: warns when parent tx is 404 on all configured nodes',
          s == 200 and any('not found' in w for w in (pv.get('warnings') or [])), pv)
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': v.craft(1, 200)}, base=_ab43)
    check('45d preview: warns on sub-dust output and placeholder signature',
          s == 200 and any('dust limit' in w for w in (pv.get('warnings') or []))
          and any('valid ECDSA or Schnorr' in w for w in (pv.get('warnings') or [])), pv)

    # Hard consensus rejections on POST /api/bitcoin/txs (coinbase null outpoint).
    _coinbase_hex = (b'\x01\x00\x00\x00\x01' + b'\x00' * 32 + b'\xff\xff\xff\xff'
                     + b'\x01\x51\xff\xff\xff\xff\x01' + (5000).to_bytes(8, 'little')
                     + b'\x19\x76\xa9\x14' + b'\x00' * 20 + b'\x88\xac\x00\x00\x00\x00').hex()
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _coinbase_hex, 'label': '45d coinbase', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    check('45d consensus: coinbase tx is hard-rejected (400)', s == 400 and 'coinbase' in (r.get('error') or ''), (s, r))

    # BIP 68 relative timelock: version 2 spending FINNEY:1 (confirmed at 899000, tip 900000)
    # with relative height lock of 2000 blocks -> timelocked until block 901000.
    _bip68_hex = (b'\x02\x00\x00\x00\x01' + bytes.fromhex(v.FINNEY)[::-1] + (1).to_bytes(4, 'little')
                  + b'\x01\x51' + (2000).to_bytes(4, 'little') + b'\x01' + (120020).to_bytes(8, 'little')
                  + b'\x19\x76\xa9\x14' + b'\x00' * 20 + b'\x88\xac\x00\x00\x00\x00').hex()
    s, pv = req('POST', '/api/bitcoin/txs/preview', {'format': 'hex', 'data': _bip68_hex}, base=_ab43)
    check('45d BIP 68: preview warns on active relative timelock',
          s == 200 and any('BIP 68 relative timelock until block 901000' in w for w in (pv.get('warnings') or [])), pv)
    s, r = req('POST', '/api/bitcoin/txs', {'txHex': _bip68_hex, 'label': '45d bip68', 'trigger': {'type': 'manual', 'params': {}}}, base=_ab43)
    _bip68_id = r['tx']['id'] if s == 201 else None
    s, one = _dry45(_bip68_id)
    check('45d BIP 68: dry run reports verdict timelocked with unlock height 901000',
          s == 200 and one.get('verdict') == 'timelocked' and one.get('timelockedUntil') == 901000
          and 'BIP 68 relative timelock until block 901000' in (one.get('note') or ''), one)

    # Back to a mempool node.
    s, r = req('PUT', '/api/settings', {'primaryRpc': dict(_rpc_on, enabled=False)}, base=_ab43)
    s, st = req('GET', '/api/state', base=_ab43)
    check('45 settings: RPC off uses the mempool URL again',
          s == 200 and not (st['settings']['primaryRpc'] or {}).get('enabled') and not st['bitcoin']['nodeBases']['primary'].startswith('rpc'), st['bitcoin'].get('nodeBases'))
    with open(os.path.join(_bind_data, 'state.json')) as f:
        _off45 = json.load(f)['settings']['primaryRpc']
        check('45 settings: RPC off forgets the login, keeping the address',
              _off45 == {'enabled': False, 'url': _rpc_base, 'user': '', 'password': ''}, _off45)
    stop(_app45)
    stop(_stub45)
