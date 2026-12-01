"""Shared helpers, constants and the app/stub harness for the API suite groups."""
import base64  # noqa: F401 (the groups use it through the star import)
import copy  # noqa: F401 (the groups use it through the star import)
import http.client
import json
import os
import platform  # noqa: F401 (the groups use it through the star import)
import re  # noqa: F401 (the groups use it through the star import)
import shutil
import signal  # noqa: F401 (the groups use it through the star import)
import socket
import subprocess  # noqa: F401 (the groups use it through the star import)
import sys
import threading  # noqa: F401 (the groups use it through the star import)
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import helpers as v
from helpers import read_text, read_bytes, read_json, write_text, write_json  # noqa: F401,E402 (the groups use them through the star import)

check = v.check
TMP = v.TMP
VERSION = v.VERSION


def req(method, path, body=None, base=None, timeout=20, headers=None):
    return v.req(method, path, body, base=base or BASE, timeout=timeout, headers=headers)


# The expected security headers, matching the CSP constant in
# standby/lib/http.js exactly (a drift is a regression).
CSP_0810 = ("default-src 'self'; script-src 'self'; style-src 'self' "
            "'unsafe-inline'; img-src 'self'; connect-src 'self'; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'self'")


def raw_get(path, base):
    # Send the request line verbatim, so a malformed target like // [
    # reaches the server as typed. Returns (status, body bytes).
    u = urllib.parse.urlparse(base)
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=5)
    conn.putrequest('GET', path)
    conn.putheader('Host', '%s:%d' % (u.hostname, u.port))
    conn.endheaders()
    r = conn.getresponse()
    return r.status, r.read()


def raw_req(method, path, base, host=None, headers=None, body=None):
    # Like raw_get, with a caller-controlled (or missing) Host, extra
    # headers and a body. Returns (status, body bytes).
    u = urllib.parse.urlparse(base)
    conn = http.client.HTTPConnection(u.hostname, u.port, timeout=5)
    conn.putrequest(method, path, skip_host=True)
    if host is not None:
        conn.putheader('Host', host)
    for k, vv in (headers or {}).items():
        conn.putheader(k, vv)
    if body is not None:
        conn.putheader('Content-Length', str(len(body)))
    conn.endheaders(body)
    r = conn.getresponse()
    return r.status, r.read()


def raw_socket_status(request_lines, base):
    # A request with no Host at all needs a bare socket and HTTP/1.0 (Node
    # rejects a Host-less HTTP/1.1 request before the handler). Returns
    # the status.
    u = urllib.parse.urlparse(base)
    s = socket.create_connection((u.hostname, u.port), timeout=5)
    try:
        s.sendall(request_lines)
        data = b''
        while b'\r\n\r\n' not in data:
            chunk = s.recv(4096)
            if not chunk:
                break
            data += chunk
        return int(data.split(b' ')[1])
    finally:
        s.close()


def resp_headers(method, path, base):
    # (status, {lower-cased header: value}) for one request.
    r = urllib.request.Request(base + path, method=method)
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            return resp.status, {k.lower(): vv for k, vv in resp.headers.items()}
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): vv for k, vv in e.headers.items()}


craft = v.craft
craft_prev = v.craft_prev
txid_of = v.txid_of
start = v.start
stop = v.stop
wait_up = v.wait_up
STUB = v.STUB
SENTINEL_TXID = v.SENTINEL_TXID
FINNEY = v.FINNEY
SECOND = v.SECOND

GOAL = v.GOAL
APP = v.app_dir(GOAL)
DATA = TMP + '/standby-test'
CHECKIN_DIR = TMP + '/standby-test-checkin'
PORT = 3438
BASE = 'http://127.0.0.1:%d' % PORT
RECEIVER_PORT = 3439
RBASE = 'http://127.0.0.1:%d' % RECEIVER_PORT
STUB_P = 18235
STUB_S = 18236
STUB_BASE_P = 'http://127.0.0.1:%d' % STUB_P
STUB_BASE_S = 'http://127.0.0.1:%d' % STUB_S
APP_ENV = {'PORT': str(PORT), 'DATA_DIR': DATA, 'CHECKIN_DIR': CHECKIN_DIR,
           'SLIPSTREAM_API_URL': STUB_BASE_P,
           'PRICE_API_URL': STUB_BASE_P}
# Profiles: default (code defaults, loopback bind) or umbrel
# (STANDBY_BIND=0.0.0.0 and STANDBY_ALLOWED_HOSTS set). CI runs each suite
# once per profile, sequentially (ports are fixed per suite). The receiver
# uses the same profile.
if os.environ.get('STANDBY_TEST_PROFILE') == 'umbrel':
    APP_ENV['STANDBY_BIND'] = '0.0.0.0'
    APP_ENV['STANDBY_ALLOWED_HOSTS'] = 'standby.local'
RECEIVER_ENV = {'PORT': str(RECEIVER_PORT), 'CHECKIN_DIR': CHECKIN_DIR}
if os.environ.get('STANDBY_TEST_PROFILE') == 'umbrel':
    RECEIVER_ENV['STANDBY_BIND'] = '0.0.0.0'
    RECEIVER_ENV['STANDBY_ALLOWED_HOSTS'] = 'standby.local'
LOG = TMP + '/standby-test-proc.log'

# The stub's fixed values: tip height 900000, economy fee 1 sat/vB.
STUB_TIP = 900000
STUB_ECONOMY_FEE = 1


def iso_ago(**kw):
    return (datetime.now(timezone.utc) - timedelta(**kw)).isoformat().replace('+00:00', 'Z')


def iso_now():
    return datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')


def iso_in(**kw):
    return (datetime.now(timezone.utc) + timedelta(**kw)).isoformat().replace('+00:00', 'Z')


def load_state_file():
    return read_json(os.path.join(DATA, 'state.json'))


def holder_of(stj, tx_id):
    """The set a transaction is in, in a state file (every transaction has
    one); its trigger, slices, arm and check-in freeze are the set's. A
    transaction in no set (an old file) holds them itself."""
    for st in stj.get('bitcoin', {}).get('sets', []) or []:
        if tx_id in (st.get('txIds') or []):
            return st
    for t in stj.get('bitcoin', {}).get('txs', []):
        if t.get('id') == tx_id:
            return t
    return None


def save_state_file(stj):
    # Atomic: the app re-reads state.json on every request and timer, so a
    # truncate-then-write could be read half-written (recovered from backup
    # with a recovery grace that then holds every release). A seeded
    # state.json defines the world, but the app merges its heartbeat file
    # over the state's own lastOnlineAt, so drop the heartbeat whenever
    # state is seeded.
    tmp = os.path.join(DATA, 'state.json.tmp')
    with open(tmp, 'w') as f:
        json.dump(stj, f, indent=2)
    os.replace(tmp, os.path.join(DATA, 'state.json'))
    try:
        os.remove(os.path.join(DATA, 'heartbeat.json'))
    except OSError:
        pass


# A third txid for conflict fixtures.
CONFLICT = 'cc' * 32


def set_clock(days_back, online_days=0):
    """Backdate the check-in clock by N days plus 30 s (so floored days land
    exactly), keeping lastOnlineAt fresh so no grace sets; a backdated
    lastOnlineAt gets the same margin.

    Verify the backdate stuck: a handler that loaded the old state first
    and saves after this write (a background tick mid-evaluation) restores
    the fresh clock, so rewrite until the app's own /api/state shows it.
    Skipped while the app is down (restart seeds with the app stopped).
    """
    want = iso_ago(days=days_back, seconds=30)
    online = iso_ago(days=online_days, seconds=30) if online_days else iso_ago(days=0)
    for _ in range(10):
        stj = load_state_file()
        stj['checkin']['lastCheckinAt'] = want
        stj['checkin']['lastOnlineAt'] = online
        save_state_file(stj)
        if port_closed(PORT):
            return
        if checkin_last() == want:
            return
        time.sleep(0.2)
    raise AssertionError('set_clock(%d): backdated lastCheckinAt never stuck '
                         '(app shows %s, want %s)' % (days_back, checkin_last(), want))


def checkin_last(base=BASE):
    _, st = req('GET', '/api/state', base=base)
    return st.get('checkin', {}).get('lastCheckinAt')


def set_price(usd=None, fail=None, bad='__keep__', provider=None):
    """Drive the price stub. bad=None clears a malformed reading; provider=None
    applies to every provider.
    """
    body = {}
    if usd is not None:
        body['usd'] = usd
    if fail is not None:
        body['fail'] = fail
    if bad != '__keep__':
        body['bad'] = bad
    if provider is not None:
        body['provider'] = provider
    return req('POST', '/__test__/price', body, base=STUB_BASE_P)


def set_outspend(txid, vout, block_height):
    """Set (or with None clear) the primary stub's spend height for an
    outpoint (900000 - height + 1 confirmations).
    """
    body = {'txid': txid, 'vout': vout}
    if block_height is None:
        body['clear'] = True
    else:
        body['blockHeight'] = block_height
    return req('POST', '/__test__/outspend', body, base=STUB_BASE_P)


def patch_trigger_state(tx_id, **fields):
    """Merge fields into the stored trigger state of a transaction's set
    (fresh defaults when it has none)."""
    stj = load_state_file()
    t = holder_of(stj, tx_id)
    if t is not None:
        ts = t.get('triggerState')
        ts = ts[0] if isinstance(ts, list) and ts and isinstance(ts[0], dict) else (ts if isinstance(ts, dict) else {})
        fresh = {'lastEvalAt': iso_now(), 'status': 'watching', 'reason': 'seeded',
                 'lastPrice': None, 'lastPriceAt': None, 'lastOutspend': None, 'lastError': None}
        fresh.update(ts)
        fresh.update(fields)
        t['triggerState'] = fresh
    save_state_file(stj)


def set_tx_fate(tx_id, release=None, broadcasted='__keep__'):
    """Set a transaction's release record and broadcasted fact in state.json
    (None clears; '__keep__' leaves the fact)."""
    stj = load_state_file()
    for t in stj.get('bitcoin', {}).get('txs', []):
        if t.get('id') == tx_id:
            t['release'] = release
            if broadcasted != '__keep__':
                t['broadcasted'] = broadcasted
    save_state_file(stj)


def set_freeze(tx_id, offset_ms='__keep__', inactive_since='__keep__'):
    """Set the check-in freeze of a transaction's set in state.json, to
    simulate days passing while inactive."""
    stj = load_state_file()
    h = holder_of(stj, tx_id)
    if h is not None:
        if offset_ms != '__keep__':
            h['checkinOffsetMs'] = offset_ms
        if inactive_since != '__keep__':
            h['checkinInactiveSince'] = inactive_since
    save_state_file(stj)


def freeze_of(tx_id):
    """(checkinOffsetMs, checkinInactiveSince) of a transaction's set, as
    served."""
    t = holder_of(req('GET', '/api/state')[1], tx_id)
    return ((t or {}).get('checkinOffsetMs'), (t or {}).get('checkinInactiveSince'))


def state_tx(tx_id, base=BASE):
    s, st = req('GET', '/api/state', base=base)
    for t in st.get('bitcoin', {}).get('txs', []):
        if t.get('id') == tx_id:
            return t
    return None


def rule_slice(t, i=0):
    """One rule's slice: a one-rule set's state is served flat, a multi-rule
    set's as an array.
    """
    ts = (t or {}).get('triggerState')
    if isinstance(ts, list):
        return ts[i] if i < len(ts) else {}
    return ts if isinstance(ts, dict) else {}


def wait_until(cond, deadline=20, interval=0.5):
    """Poll cond() until truthy or the deadline (seconds) passes; True if it
    fired. Exceptions inside cond() count as not yet.
    """
    end = time.time() + deadline
    while time.time() < end:
        try:
            if cond():
                return True
        except Exception:
            pass
        time.sleep(interval)
    return False


def wait_slice(tx_id, want, deadline=12, interval=0.5, i=0):
    """Poll until the tx's rule slice matches every key in want."""
    def cond():
        t = state_tx(tx_id)
        if t is None:
            return False
        sl = rule_slice(t, i)
        return all(sl.get(k) == v for k, v in want.items())
    return wait_until(cond, deadline, interval)


def wait_last_eval(tx_id, before, deadline=12, interval=0.5, i=0):
    """Poll until the rule slice's lastEvalAt is newer than before: one
    observed tick, for negative checks.
    """
    def cond():
        t = state_tx(tx_id)
        if t is None:
            return False
        cur = rule_slice(t, i).get('lastEvalAt')
        return isinstance(cur, str) and cur != before
    return wait_until(cond, deadline, interval)


# Sets are what the API changes: a transaction's arm, trigger, label,
# route and membership are its set's; only its notes are its own.
def broadcast_counts():
    """Broadcast attempts the primary and secondary stubs have seen."""
    return tuple(req('GET', '/__test__/broadcast-count', base=b)[1].get('count') for b in (STUB_BASE_P, STUB_BASE_S))


def setting(values, base=None):
    """Save settings a section needs: a fixture step, not a check. Only a
    refused save is reported (as a failure naming the values)."""
    s, r = req('PUT', '/api/settings', values, base=base)
    if s != 200:
        check('setting %s saves' % values, False, (s, r))
    return s == 200


def set_of(tx_id, base=None):
    return v.set_of(base or BASE, tx_id)


def put_set(set_id, body, base=None):
    return req('PUT', '/api/bitcoin/sets/' + str(set_id), body, base=base)


def delete_set(set_id, base=None):
    return req('DELETE', '/api/bitcoin/sets/' + str(set_id), base=base)


def broadcast_set(set_id, base=None):
    """Broadcast a set now (the page's Broadcast). Returns (status, body)
    with body['results'] one per transaction."""
    return req('POST', '/api/bitcoin/sets/' + str(set_id) + '/broadcast', {}, base=base)


def result_for(r, tx_id):
    """A transaction's own result in a set broadcast's results."""
    return next((x for x in (r or {}).get('results', []) if x.get('id') == tx_id), {})


def add_set(label, hexes, trigger=None, enabled=True, trigger_confirmed=False, base=None):
    """Build a set the way the page does: the first transaction creates it
    (label, trigger, arm), the rest join it. Returns (status, served set,
    transaction ids): the status of the first add that failed, else 201;
    the ids padded with None to len(hexes)."""
    ids, set_id, served = [], None, {}
    for h in hexes:
        body = {'txHex': h, 'notes': ''}
        if set_id:
            body['setId'] = set_id
        else:
            body['setLabel' if len(hexes) > 1 else 'label'] = label
            body['enabled'] = enabled
            if trigger is not None:
                body['trigger'] = trigger
        if trigger_confirmed:
            body['triggerConfirmed'] = True
        s, r = req('POST', '/api/bitcoin/txs', body, base=base)
        if s != 201:
            return s, r, ids + [None] * (len(hexes) - len(ids))
        ids.append(r['tx']['id'])
        set_id, served = r['set']['id'], r['set']
    return 201, served, ids


def delete_all_txs(base=BASE):
    # Every transaction is in a set, and deleting a set deletes its
    # transactions.
    s, st = req('GET', '/api/state', base=base)
    for x in st.get('bitcoin', {}).get('sets', []):
        delete_set(x['id'], base=base)


def release_results(base=BASE):
    # Keyed by id; a set's result is also found under each of its
    # transactions (a transaction is evaluated through its set), unless a
    # transaction has a result of its own (a broadcast attempt).
    s, r = req('POST', '/api/release/check', {}, base=base)
    out = {}
    for x in r.get('results', []):
        for tid in x.get('txIds') or []:
            out.setdefault(tid, x)
    for x in r.get('results', []):
        out[x.get('id')] = x
    return s, r, out


def port_closed(port):
    try:
        import socket
        s = socket.create_connection(('127.0.0.1', port), timeout=1)
        s.close()
        return False
    except OSError:
        return True


def add_tx(label, trigger, value, trigger_confirmed=False):
    body = {'txHex': craft(1, value), 'label': label, 'notes': '', 'trigger': trigger}
    if trigger_confirmed:
        body['triggerConfirmed'] = True
    return req('POST', '/api/bitcoin/txs', body)


# --- harness: one app, receiver and two stubs per group ---
app = None
p_primary = p_secondary = p_receiver = None
# Paths for the sections that start their own instances.
_bind_log = TMP + '/standby-test-bind.log'
_bind_data = TMP + '/standby-test-bind'
_bind_checkin = TMP + '/standby-test-bind-checkin'
# Every port a group may use, for the end-of-run check.
ALL_PORTS = (PORT, RECEIVER_PORT, STUB_P, STUB_S, 18190, 18191, 18197, 18198, 3440, 3441, 3442)



def restart(before_start=None):
    """Restart the app and wait for the startup tick (it stamps
    nodeCheckedAt.primary and fills currentFees), up to 4 s. Call before
    seeding firing state. before_start runs between stop and start, for
    state that must be on disk at boot.
    """
    global app
    # Wait for a node-check stamp newer than this one, so a stale
    # stamp cannot satisfy the poll.
    prev_stamp = None
    try:
        _, st = req('GET', '/api/state')
        prev_stamp = (st.get('bitcoin', {}).get('connection', {}).get('nodeCheckedAt') or {}).get('primary')
    except Exception:
        pass
    if app is not None:
        stop(app)
    if before_start is not None:
        before_start()
    app = start(['node', 'server.js'], env=APP_ENV, cwd=APP, log=LOG)
    ok = wait_up(BASE)
    if ok:
        end = time.time() + 4
        while time.time() < end:
            try:
                _, st = req('GET', '/api/state')
                conn = st.get('bitcoin', {}).get('connection', {})
                stamp = (conn.get('nodeCheckedAt') or {}).get('primary')
                cur_fees = st.get('bitcoin', {}).get('currentFees') or {}
                if (isinstance(stamp, str) and stamp != prev_stamp
                        and isinstance(cur_fees.get('economyFee'), (int, float))):
                    break
            except Exception:
                pass
            time.sleep(0.25)
    return ok

def restart_after_gap(days=10, **checkin):
    """Restart the app as if it had been offline for `days` days
    (lastOnlineAt backdated), so its startup decides on a grace exactly as
    after a real outage. checkin: other check-in fields to set on disk too
    (e.g. lastCheckinAt=iso_ago(days=40))."""
    def seed():
        stj = load_state_file()
        stj['checkin']['lastOnlineAt'] = iso_ago(days=days)
        stj['checkin'].update(checkin)
        save_state_file(stj)
    return restart(seed)


def clear_caches():
    """Cold caches without a restart (price, fee, tip, current fees,
    outspend). Use restart() when a real restart is the subject or the
    fresh tick window matters.
    """
    s, r = req('POST', '/api/__test__/clear-caches', {})
    return s == 200 and r.get('ok') is True

def restart_stubs(own=None):
    """Restart both stubs with their env. own sets STUB_OWN_SPEND_TXID, so
    'ee'*32 reads as spent by that txid.
    """
    global p_primary, p_secondary
    stop(p_primary); stop(p_secondary)
    e1 = {'SENTINEL_TXID': SENTINEL_TXID, 'STUB_CONFLICT_MODE': 'unconfirmed',
          'STUB_PRICE_USD': '98200'}
    e2 = {'SENTINEL_TXID': SENTINEL_TXID, 'STUB_CONFLICT_MODE': 'confirmed',
          'STUB_PRICE_USD': '98200'}
    if own:
        e1['STUB_OWN_SPEND_TXID'] = own
        e2['STUB_OWN_SPEND_TXID'] = own
    p_primary = start(['node', STUB, str(STUB_P)], env=e1, log=LOG)
    p_secondary = start(['node', STUB, str(STUB_S)], env=e2, log=LOG)
    # Poll for the stubs instead of sleeping (a slow stub would refuse
    # the probe).
    wait_up(STUB_BASE_P, path='/api/v3/simple/price')
    wait_up(STUB_BASE_S, path='/api/v3/simple/price')


def start_app():
    global app
    app = start(['node', 'server.js'], env=APP_ENV, cwd=APP, log=LOG)


def stop_app():
    stop(app)


def read_log():
    try:
        return read_text(LOG)
    except OSError:
        return ''


def outspend_counts():
    _, rp = req('GET', '/__test__/outspend-count', base=STUB_BASE_P)
    _, rs = req('GET', '/__test__/outspend-count', base=STUB_BASE_S)
    _, bp = req('GET', '/__test__/outspends-count', base=STUB_BASE_P)
    _, bs = req('GET', '/__test__/outspends-count', base=STUB_BASE_S)
    return rp.get('count', -1), rs.get('count', -1), bp.get('count', -1), bs.get('count', -1)


def boot():
    """Fresh data, stubs, receiver and app, nodes pointed at the stubs."""
    global p_primary, p_secondary, p_receiver
    for d in (DATA, CHECKIN_DIR):
        shutil.rmtree(d, ignore_errors=True)
    # A fresh process log per group, as on a CI runner (read_log() reads it).
    write_text(LOG, '')
    # --- pre-flight: our ports are free (nothing 09x left running) ---
    for port in (PORT, RECEIVER_PORT, STUB_P, STUB_S):
        check('preflight: port %d free' % port, port_closed(port))
    # --- stubs + receiver + app ---
    p_primary = start(['node', STUB, str(STUB_P)],
                      env={'SENTINEL_TXID': SENTINEL_TXID, 'STUB_CONFLICT_MODE': 'unconfirmed',
                           'STUB_PRICE_USD': '98200'}, log=LOG)
    p_secondary = start(['node', STUB, str(STUB_S)],
                        env={'SENTINEL_TXID': SENTINEL_TXID, 'STUB_CONFLICT_MODE': 'confirmed',
                             'STUB_PRICE_USD': '98200'}, log=LOG)
    p_receiver = start(['node', 'checkin-receiver/server.js'],
                       env=RECEIVER_ENV,
                       cwd=APP, log=LOG)
    # Poll for the stubs instead of sleeping.
    wait_up(STUB_BASE_P, path='/api/v3/simple/price')
    wait_up(STUB_BASE_S, path='/api/v3/simple/price')
    s, pr = req('GET', '/api/v3/simple/price', base=STUB_BASE_P)
    check('stubs up: primary price route answers 98200', s == 200 and pr.get('bitcoin', {}).get('usd') == 98200, pr)
    s, pr = req('GET', '/api/v3/simple/price', base=STUB_BASE_S)
    check('stubs up: secondary price route answers 98200', s == 200 and pr.get('bitcoin', {}).get('usd') == 98200, pr)
    check('app up', restart())
    check('receiver up', wait_up(RBASE, path='/health'))
    # Point the nodes at the stubs, so tip and outspend reads are the
    # stubs' fixed values.
    s, r = req('PUT', '/api/settings', {'primaryApiUrl': STUB_BASE_P, 'secondaryApiUrl': STUB_BASE_S})
    check('0 node endpoints point at the stubs',
          s == 200 and r.get('primaryApiUrl') == STUB_BASE_P and r.get('secondaryApiUrl') == STUB_BASE_S, r)


def shutdown():
    global app
    for p in list(v.procs):
        stop(p)
    v.procs.clear()
    app = None
