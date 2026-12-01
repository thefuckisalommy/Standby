"""API suite: Malformed requests, secure defaults, login, encrypted backups (sections 32, 39-41)."""
from api.common import *  # noqa: F401,F403 (the suite's helpers and constants)
from api.common import _bind_checkin, _bind_data, _bind_log  # noqa: F401


def run():
    # --- 32. malformed requests and security headers ---
    # A malformed request target is a 400 and the process keeps
    # serving (app and receiver); security headers on the page, the
    # API and the receiver.
    s, body = raw_get('//[', BASE)
    check('32 crash: malformed request line gets 400, not a dead server',
          s == 400 and body == b'Bad request URL', (s, body))
    s, r = req('GET', '/api/health')
    check('32 crash: app still answers after the malformed request',
          s == 200 and r.get('version') == VERSION, (s, r))
    s, body = raw_get('//[', RBASE)
    check('32 crash: malformed request line to the receiver gets 400',
          s == 400 and body == b'Bad request URL', (s, body))
    check('32 crash: receiver still answers after the malformed request',
          wait_up(RBASE, path='/health'))
    # Exercise the server's error handler, not just route rejection.
    for label, path, payload, expected_status, expected_error in (
            ('invalid JSON', '/api/broadcast/all', b'{"ids":', 400, 'invalid JSON'),
            ('oversized restore', '/api/restore', b' ' * (16 * 1024 * 1024 + 1), 413, 'body too large')):
        s, body = raw_req('POST', path, BASE, host=urllib.parse.urlparse(BASE).netloc,
                          headers={'Content-Type': 'application/json'}, body=payload)
        check('32 crash: ' + label + ' returns its JSON error',
              s == expected_status and json.loads(body) == {'error': expected_error}, (s, body))
        s, r = req('GET', '/api/health')
        check('32 crash: app still answers after ' + label,
              s == 200 and r.get('version') == VERSION, (s, r))
    s, hdrs = resp_headers('GET', '/', BASE)
    check('32 headers: / carries X-Frame-Options DENY',
          hdrs.get('x-frame-options') == 'DENY', hdrs)
    check('32 headers: / carries nosniff',
          hdrs.get('x-content-type-options') == 'nosniff', hdrs)
    check('32 headers: / carries the CSP (script-src self, inline styles allowed)',
          hdrs.get('content-security-policy') == CSP_0810, hdrs.get('content-security-policy'))
    s, hdrs = resp_headers('GET', '/api/health', BASE)
    check('32 headers: /api/health carries X-Frame-Options DENY',
          hdrs.get('x-frame-options') == 'DENY', hdrs)
    check('32 headers: /api/health carries nosniff',
          hdrs.get('x-content-type-options') == 'nosniff', hdrs)
    check('32 headers: /api/health carries the full CSP',
          hdrs.get('content-security-policy') == CSP_0810, hdrs.get('content-security-policy'))
    s, hdrs = resp_headers('GET', '/health', RBASE)
    check('32 headers: receiver /health carries nosniff',
          hdrs.get('x-content-type-options') == 'nosniff', hdrs)
    check('32 headers: receiver /health carries frame-ancestors only (no full CSP)',
          hdrs.get('content-security-policy') == "frame-ancestors 'self'",
          hdrs.get('content-security-policy'))
    check('32 headers: receiver /health carries no X-Frame-Options',
          'x-frame-options' not in hdrs, hdrs)

    # --- 39. secure defaults: STANDBY_BIND + startup security notes
    # ---
    # The default bind is loopback; the compose files set 0.0.0.0. The
    # startup warning is about the app login (an API reachable without
    # one); the generic Docker install gets an info line; the receiver
    # logs no warning.
    _expected_bind = APP_ENV.get('STANDBY_BIND', '127.0.0.1')
    check('39 bind: main instance listen line names the profile bind',
          ('Standby %s listening on %s:%d (data: ' % (VERSION, _expected_bind, PORT)) in read_log(),
          read_log()[-500:])

    def _bind_log_text():
        try:
            return read_text(_bind_log)
        except OSError:
            return ''

    def _fresh_bind_log():
        # start() appends to the log; truncate so each instance is
        # judged on its own lines.
        write_text(_bind_log, b'', mode='wb')

    def _bind_instance(extra, drop=()):
        shutil.rmtree(_bind_data, ignore_errors=True)
        shutil.rmtree(_bind_checkin, ignore_errors=True)
        _fresh_bind_log()
        e = dict(APP_ENV)
        e.update({'PORT': '3440', 'DATA_DIR': _bind_data, 'CHECKIN_DIR': _bind_checkin})
        for k in ('STANDBY_ALLOWED_HOSTS', 'STANDBY_PASSWORD', 'STANDBY_DEPLOYMENT') + tuple(drop):
            e.pop(k, None)
        e.update(extra)
        return start(['node', 'server.js'], env=e, cwd=APP, log=_bind_log)

    _NO_LOGIN_WARN = 'WARNING: listening on 0.0.0.0 with no app login'
    # (a) 0.0.0.0, no password, bare: warns, and still answers.
    _bind_app = _bind_instance({'STANDBY_BIND': '0.0.0.0'})
    check('39 warn: 0.0.0.0 instance comes up', wait_up('http://127.0.0.1:3440'))
    s, body = raw_req('GET', '/api/health', 'http://127.0.0.1:3440', host='127.0.0.1:3440')
    check('39 warn: 0.0.0.0 instance answers on 127.0.0.1', s == 200, (s, body))
    check('39 warn: 0.0.0.0 with no password logs the no-login warning',
          _NO_LOGIN_WARN in _bind_log_text(), _bind_log_text()[-500:])
    check('39 warn: the listen line names the deployment (bare)',
          'deployment: bare)' in _bind_log_text(), _bind_log_text()[-500:])
    stop(_bind_app)
    # (b) An allowlist does NOT silence it (it widens access).
    _bind_app = _bind_instance({'STANDBY_BIND': '0.0.0.0', 'STANDBY_ALLOWED_HOSTS': 'bind.example'})
    check('39 warn: 0.0.0.0 + allowlist instance comes up', wait_up('http://127.0.0.1:3440'))
    s, body = raw_req('GET', '/api/health', 'http://127.0.0.1:3440', host='bind.example')
    check('39 warn: allowlisted name passes on the 0.0.0.0 instance', s == 200, (s, body))
    check('39 warn: an allowlist does not silence the no-login warning',
          _NO_LOGIN_WARN in _bind_log_text(), _bind_log_text()[-500:])
    stop(_bind_app)
    # (c) 0.0.0.0 with a password: no warning.
    _bind_app = _bind_instance({'STANDBY_BIND': '0.0.0.0', 'STANDBY_PASSWORD': 'a-long-enough-password'})
    check('39 warn: 0.0.0.0 + password instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 warn: 0.0.0.0 with a password logs no warning',
          'WARNING' not in _bind_log_text() and 'app login: required' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (d) A short password warns.
    _bind_app = _bind_instance({'STANDBY_PASSWORD': 'short'})
    check('39 warn: short-password instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 warn: a password under 12 characters warns',
          'WARNING: STANDBY_PASSWORD is shorter than 12 characters' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (e) Loopback bind with no password: no warning.
    _bind_app = _bind_instance({'STANDBY_BIND': '127.0.0.1'})
    check('39 warn: loopback instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 warn: loopback bind with no password logs no warning',
          'WARNING' not in _bind_log_text() and 'listening on 127.0.0.1:3440' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (f) Generic Docker, no password: an info line, no warning.
    _bind_app = _bind_instance({'STANDBY_BIND': '0.0.0.0', 'STANDBY_DEPLOYMENT': 'docker'})
    check('39 warn: docker instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 warn: docker with no password logs the info line, not a warning',
          'WARNING' not in _bind_log_text()
          and 'no app login (STANDBY_PASSWORD unset) — access is limited only by the host-side port mapping' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (g) Umbrel, no password: warns (other apps share the network).
    _bind_app = _bind_instance({'STANDBY_BIND': '0.0.0.0', 'STANDBY_DEPLOYMENT': 'umbrel'})
    check('39 warn: umbrel instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 warn: umbrel with no password warns',
          'WARNING: STANDBY_PASSWORD is unset — other apps on the Umbrel Docker network' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (h) Test-only overrides are ignored, and say so, outside test mode.
    _bind_app = _bind_instance({'STANDBY_TEST_MODE': '0', 'PRICE_API_URL': 'http://127.0.0.1:1',
                                'SLIPSTREAM_API_URL': 'http://127.0.0.1:1'})
    check('39 overrides: non-test-mode instance comes up', wait_up('http://127.0.0.1:3440'))
    check('39 overrides: PRICE_API_URL is ignored outside test mode, and logged',
          'PRICE_API_URL is set but ignored' in _bind_log_text()
          and 'SLIPSTREAM_API_URL is set but ignored' in _bind_log_text(),
          _bind_log_text()[-500:])
    stop(_bind_app)
    # (i) The receiver logs no bind warning.
    _fresh_bind_log()
    _recv_env = {'PORT': '3441', 'CHECKIN_DIR': _bind_checkin,
                 'STANDBY_BIND': '0.0.0.0'}
    _recv = start(['node', 'checkin-receiver/server.js'], env=_recv_env, cwd=APP, log=_bind_log)
    check('39 warn: receiver 0.0.0.0 instance comes up', wait_up('http://127.0.0.1:3441', path='/health'))
    check('39 warn: receiver 0.0.0.0 logs no warning',
          'WARNING' not in _bind_log_text() and 'listening on 0.0.0.0:3441' in _bind_log_text(),
          _bind_log_text()[-500:])
    # (i2) Rejected check-ins are limited per address: 20 in a minute are
    # answered 401 and logged; after that 429, logged once.
    codes = [req('POST', '/checkin', {}, base='http://127.0.0.1:3441', headers={'Authorization': 'Bearer wrong-key'})[0]
             for _ in range(23)]
    check('39 limit: 20 rejected check-ins are 401, then 429', codes == [401] * 20 + [429] * 3, codes)
    check('39 limit: the flood is logged as 20 rejections and one limit line',
          _bind_log_text().count('check-in rejected') == 20 and _bind_log_text().count('too many rejected check-ins') == 1,
          _bind_log_text()[-600:])
    stop(_recv)
    # (i3) A port setting that is not a port stops the app with the fix,
    # instead of listening on a random port.
    rr = subprocess.run(['node', 'server.js'], cwd=APP, capture_output=True, text=True, timeout=20,
                        env=dict(os.environ, PORT='abc', DATA_DIR=TMP + '/standby-test-badport'))
    check('39 port: PORT=abc stops the app with the fix',
          rr.returncode == 1 and 'PORT must be a port number' in rr.stderr, (rr.returncode, rr.stderr[-300:]))

    # --- 40. app login ---
    # With STANDBY_PASSWORD set, every /api route but health, auth
    # status and login needs a session token or the password as a
    # Bearer token. Tokens survive a restart; logout signs every token
    # out. Also: Sec-Fetch-Site, owner-only files, the startup
    # writability exit.
    _pw = 'correct horse battery staple'
    _ab = 'http://127.0.0.1:3440'
    _auth_app = _bind_instance({'STANDBY_PASSWORD': _pw})
    check('40 auth: instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/health', base=_ab)
    check('40 auth: health is public', s == 200 and r.get('version') == VERSION, (s, r))
    s, r = req('GET', '/api/auth/status', base=_ab)
    check('40 auth: status says required, not authenticated, set by STANDBY_PASSWORD',
          s == 200 and r.get('required') is True and r.get('authenticated') is False and r.get('source') == 'env', (s, r))
    s, r = req('POST', '/api/auth/password', {'current': _pw, 'password': 'a new long password'}, base=_ab,
               headers={'Authorization': 'Bearer ' + _pw})
    check('40 auth: a STANDBY_PASSWORD cannot be changed from the app (409)', s == 409, (s, r))
    s, r = req('GET', '/api/state', base=_ab)
    check('40 auth: state without a login is 401 login:true',
          s == 401 and r.get('login') is True, (s, r))
    s, r = req('POST', '/api/checkin', {}, base=_ab)
    check('40 auth: a mutation without a login is 401', s == 401, (s, r))
    s, r = req('POST', '/api/login', {'password': 'wrong'}, base=_ab)
    check('40 auth: wrong password is 401', s == 401 and r.get('error') == 'wrong password', (s, r))
    s, r = req('POST', '/api/login', {'password': _pw}, base=_ab)
    _tok = r.get('token') if isinstance(r, dict) else None
    check('40 auth: right password returns a v1 token',
          s == 200 and isinstance(_tok, str) and _tok.startswith('v1.'), (s, r))
    _th = {'X-Standby-Token': _tok or ''}
    s, r = req('GET', '/api/state', base=_ab, headers=_th)
    check('40 auth: state with the token is 200', s == 200, s)
    s, r = req('GET', '/api/auth/status', base=_ab, headers=_th)
    check('40 auth: status with the token says authenticated', s == 200 and r.get('authenticated') is True, (s, r))
    s, r = req('GET', '/api/state', base=_ab, headers={'Authorization': 'Bearer ' + _pw})
    check('40 auth: the password as a Bearer token works', s == 200, s)
    s, r = req('GET', '/api/state', base=_ab, headers={'Authorization': 'Bearer nope'})
    check('40 auth: a wrong Bearer password is 401', s == 401, s)
    _bad = (_tok or 'v1.0.x')[:-1] + ('A' if (_tok or 'x')[-1] != 'A' else 'B')
    s, r = req('GET', '/api/state', base=_ab, headers={'X-Standby-Token': _bad})
    check('40 auth: a tampered token is 401', s == 401, s)
    _old = 'v1.1000.' + (_tok or 'v1.0.' + 'x' * 43).split('.')[2]
    s, r = req('GET', '/api/state', base=_ab, headers={'X-Standby-Token': _old})
    check('40 auth: a token with a changed timestamp is 401', s == 401, s)
    # Fetch metadata: another site or another port on the host is refused.
    for _site, _want in (('same-origin', 200), ('none', 200), ('same-site', 403), ('cross-site', 403)):
        s, r = req('GET', '/api/state', base=_ab, headers=dict(_th, **{'Sec-Fetch-Site': _site}))
        check('40 fetch-site: Sec-Fetch-Site %s -> %d' % (_site, _want), s == _want, (s, r))
    # Files are owner-only. Windows has no POSIX modes (the user profile's
    # folder permissions apply), so there the files only need to exist.
    _mode = lambda p: os.stat(p).st_mode & 0o777
    if os.name == 'nt':
        check('40 modes: Windows has no POSIX modes; data files exist',
              all(os.path.exists(os.path.join(_bind_data, f)) for f in ('state.json', 'session.key')))
    else:
        check('40 modes: data directory is 0700', _mode(_bind_data) == 0o700, oct(_mode(_bind_data)))
        check('40 modes: state.json is 0600', _mode(os.path.join(_bind_data, 'state.json')) == 0o600,
              oct(_mode(os.path.join(_bind_data, 'state.json'))))
        check('40 modes: session.key is 0600', _mode(os.path.join(_bind_data, 'session.key')) == 0o600,
              oct(_mode(os.path.join(_bind_data, 'session.key'))))
    # A token survives a restart.
    stop(_auth_app)
    _e = dict(APP_ENV)
    _e.update({'PORT': '3440', 'DATA_DIR': _bind_data, 'CHECKIN_DIR': _bind_checkin, 'STANDBY_PASSWORD': _pw})
    _e.pop('STANDBY_ALLOWED_HOSTS', None)
    _auth_app = start(['node', 'server.js'], env=_e, cwd=APP, log=_bind_log)
    check('40 auth: instance restarts', wait_up(_ab))
    s, r = req('GET', '/api/state', base=_ab, headers=_th)
    check('40 auth: the token still works after a restart', s == 200, s)
    # A password change signs every token out: the token's
    # signature covers a hash of the password.
    stop(_auth_app)
    _e2 = dict(_e, STANDBY_PASSWORD='a different long password')
    _auth_app = start(['node', 'server.js'], env=_e2, cwd=APP, log=_bind_log)
    check('40 auth: instance restarts with a new password', wait_up(_ab))
    s, r = req('GET', '/api/state', base=_ab, headers=_th)
    check('40 auth: a token from the old password is 401 after the password changes', s == 401, s)
    s, r = req('GET', '/api/state', base=_ab, headers={'Authorization': 'Bearer ' + _pw})
    check('40 auth: the old password no longer works as a Bearer token', s == 401, s)
    stop(_auth_app)
    _auth_app = start(['node', 'server.js'], env=_e, cwd=APP, log=_bind_log)
    check('40 auth: instance restarts with the original password', wait_up(_ab))
    s, r = req('GET', '/api/state', base=_ab, headers=_th)
    check('40 auth: the original token works again under the original password', s == 200, s)
    # Logout signs every token out.
    s, r = req('POST', '/api/logout', {}, base=_ab, headers=_th)
    check('40 auth: logout is 200', s == 200, (s, r))
    s, r = req('GET', '/api/state', base=_ab, headers=_th)
    check('40 auth: the old token is 401 after logout', s == 401, s)
    # Brute-force brake: 10 wrong passwords a minute, then 429.
    for _ in range(10):
        req('POST', '/api/login', {'password': 'wrong'}, base=_ab)
    s, r = req('POST', '/api/login', {'password': _pw}, base=_ab)
    check('40 auth: the 11th login in a minute is 429, even with the right password', s == 429, (s, r))
    stop(_auth_app)
    # Without a password, login is a no-op and nothing is gated.
    _auth_app = _bind_instance({})
    check('40 auth-off: instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/auth/status', base=_ab)
    check('40 auth-off: status says not required', s == 200 and r.get('required') is False, (s, r))
    s, r = req('POST', '/api/login', {'password': 'anything'}, base=_ab)
    check('40 auth-off: login answers ok with no token', s == 200 and r.get('token') is None, (s, r))
    stop(_auth_app)

    # --- 40b. app password (set in the app) and first-open setup ---
    # Without STANDBY_PASSWORD the owner can set one: stored as a scrypt
    # hash in login.json, changed or removed with the current one, and
    # reset only by --reset-password at start (or deleting the file).
    _apw = 'an app password here'
    _auth_app = _bind_instance({})
    check('40b app-pw: instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/state', base=_ab)
    check('40b setup: a fresh install starts with setup not done', s == 200 and r.get('setup') == {'done': False}, (s, r.get('setup')))
    s, r = req('POST', '/api/setup', {'done': 'yes'}, base=_ab)
    check('40b setup: done must be a boolean', s == 400, (s, r))
    s, r = req('POST', '/api/setup', {'done': True}, base=_ab)
    s2, st = req('GET', '/api/state', base=_ab)
    check('40b setup: POST /api/setup marks it done', s == 200 and st.get('setup') == {'done': True}, (s, r, st.get('setup')))
    s, r = req('POST', '/api/auth/password', {'password': 'short'}, base=_ab)
    check('40b app-pw: under 12 characters is 400', s == 400 and '12' in r.get('error', ''), (s, r))
    s, r = req('POST', '/api/auth/password', {'password': _apw}, base=_ab)
    _atok = r.get('token') if isinstance(r, dict) else None
    check('40b app-pw: setting one answers a token', s == 200 and r.get('required') is True and isinstance(_atok, str), (s, r))
    _lf = os.path.join(_bind_data, 'login.json')
    _ldoc = read_json(_lf) if os.path.exists(_lf) else {}
    check('40b app-pw: login.json holds a scrypt hash, not the password',
          _ldoc.get('format') == 'standby-login' and _ldoc.get('kdf', {}).get('name') == 'scrypt' and _apw not in read_text(_lf), _ldoc)
    if os.name != 'nt':
        check('40b app-pw: login.json is 0600', _mode(_lf) == 0o600, oct(_mode(_lf)))
    s, r = req('GET', '/api/auth/status', base=_ab)
    check('40b app-pw: status says required, source app', r.get('required') is True and r.get('source') == 'app', r)
    check('40b app-pw: a non-standalone run names no data folder in the status', 'dataFolder' not in r, r)
    s, r = req('GET', '/api/state', base=_ab)
    check('40b app-pw: the API is gated now', s == 401 and r.get('login') is True, (s, r))
    _ah = {'X-Standby-Token': _atok or ''}
    s, r = req('GET', '/api/state', base=_ab, headers=_ah)
    check('40b app-pw: the returned token works', s == 200, s)
    s, r = req('POST', '/api/login', {'password': _apw}, base=_ab)
    check('40b app-pw: login with it works', s == 200 and str(r.get('token', '')).startswith('v1.'), (s, r))
    s, r = req('POST', '/api/auth/password', {'current': 'not the password', 'password': 'another app password'}, base=_ab, headers=_ah)
    check('40b app-pw: a change with a wrong current password is 401 (no login flag)', s == 401 and r.get('login') is None, (s, r))
    s, r = req('POST', '/api/auth/password', {'current': _apw, 'password': 'another app password'}, base=_ab, headers=_ah)
    _atok2 = r.get('token') if isinstance(r, dict) else None
    check('40b app-pw: a change with the current password works', s == 200 and isinstance(_atok2, str), (s, r))
    s, r = req('GET', '/api/state', base=_ab, headers=_ah)
    check('40b app-pw: the old token stops working after a change', s == 401, s)
    _ah = {'X-Standby-Token': _atok2 or ''}
    s, r = req('POST', '/api/state/reset', {'confirm': True, 'password': 'nope nope nope'}, base=_ab, headers=_ah)
    check('40b fresh: start fresh with the wrong password is 401', s == 401 and r.get('error') == 'wrong password', (s, r))
    s, r = req('POST', '/api/state/reset', {'confirm': True}, base=_ab, headers=_ah)
    check('40b fresh: start fresh without the password is 401', s == 401, (s, r))
    s, r = req('POST', '/api/state/reset', {'confirm': True, 'password': 'another app password'}, base=_ab, headers=_ah)
    check('40b fresh: start fresh with the password works', s == 200 and r.get('ok') is True, (s, r))
    s, r = req('GET', '/api/auth/status', base=_ab)
    check('40b fresh: start fresh removes the app password (setup asks for a new one)',
          r.get('required') is False and r.get('source') == 'none' and not os.path.exists(_lf), r)
    s, r = req('GET', '/api/state', base=_ab)
    check('40b fresh: setup runs again', s == 200 and r.get('setup') == {'done': False}, (s, r.get('setup')))
    s, r = req('POST', '/api/auth/password', {'password': 'another app password'}, base=_ab)
    _ah = {'X-Standby-Token': r.get('token') or ''}
    check('40b fresh: a new password can be set straight after', s == 200 and r.get('required') is True, (s, r))
    # A password sent as a Bearer token shares the login limit: wrong
    # guesses count, then even the right one is 429 (on both paths); a
    # session token keeps working.
    _bearer = [req('GET', '/api/state', base=_ab, headers={'Authorization': 'Bearer guess %d guess' % i})[0] for i in range(10)]
    # Three wrong passwords above (a change, two start-fresh attempts)
    # already count: every path shares one limit of ten a minute.
    check('40b bearer: wrong Bearer passwords are 401 until the shared limit (10 a minute, 3 used above), then 429',
          _bearer == [401] * 7 + [429] * 3, _bearer)
    s, r = req('GET', '/api/state', base=_ab, headers={'Authorization': 'Bearer another app password'})
    check('40b bearer: then even the right Bearer password is 429', s == 429, (s, r))
    s, r = req('POST', '/api/login', {'password': 'another app password'}, base=_ab)
    check('40b bearer: the login screen shares the limit (429)', s == 429, (s, r))
    s, r = req('GET', '/api/state', base=_ab, headers=_ah)
    check('40b bearer: a session token still works while limited', s == 200, s)
    # --reset-password at start removes it.
    stop(_auth_app)
    _e = dict(APP_ENV)
    _e.update({'PORT': '3440', 'DATA_DIR': _bind_data, 'CHECKIN_DIR': _bind_checkin})
    for _k in ('STANDBY_ALLOWED_HOSTS', 'STANDBY_PASSWORD', 'STANDBY_DEPLOYMENT'):
        _e.pop(_k, None)
    _fresh_bind_log()
    _auth_app = start(['node', 'server.js', '--reset-password'], env=_e, cwd=APP, log=_bind_log)
    check('40b reset: instance comes up with --reset-password', wait_up(_ab))
    s, r = req('GET', '/api/auth/status', base=_ab)
    check('40b reset: the app password is gone', r.get('required') is False and r.get('source') == 'none' and not os.path.exists(_lf), r)
    check('40b reset: the log says so', 'app password removed (--reset-password)' in _bind_log_text(), _bind_log_text()[-400:])
    s, r = req('GET', '/api/state', base=_ab)
    check('40b reset: the data is kept (setup flag unchanged)', s == 200 and r.get('setup') == {'done': False}, (s, r.get('setup')))
    # Remove from the app (needs the current password).
    s, r = req('POST', '/api/auth/password', {'password': _apw}, base=_ab)
    _ah = {'X-Standby-Token': r.get('token') or ''}
    s, r = req('POST', '/api/auth/password', {'current': 'wrong wrong wrong', 'remove': True}, base=_ab, headers=_ah)
    check('40b remove: a wrong current password is refused', s == 401 and os.path.exists(_lf), (s, r))
    s, r = req('POST', '/api/auth/password', {'current': _apw, 'remove': True}, base=_ab, headers=_ah)
    check('40b remove: the right one removes it', s == 200 and r.get('required') is False and not os.path.exists(_lf), (s, r))
    stop(_auth_app)
    # A damaged login.json stops the start (never silently login-off).
    write_text(_lf, '{damaged')
    _cp = subprocess.run(['node', 'server.js'], env=dict(os.environ, **_e), cwd=APP, capture_output=True, text=True, timeout=20)
    check('40b damaged: an unreadable login.json exits 1 and names the fix',
          _cp.returncode == 1 and 'login.json' in _cp.stderr and 'Delete it' in _cp.stderr, (_cp.returncode, _cp.stderr[-300:]))
    os.remove(_lf)
    # Every field is checked at start: a file that parses but cannot be
    # used stops the start too (scrypt would otherwise fall back to its
    # defaults and refuse the right password forever).
    import hashlib
    _salt = os.urandom(16)
    _good = {'format': 'standby-login', 'version': 1,
             'kdf': {'name': 'scrypt', 'N': 2 ** 15, 'r': 8, 'p': 1, 'keylen': 32},
             'salt': base64.b64encode(_salt).decode(),
             'hash': base64.b64encode(hashlib.scrypt(_apw.encode(), salt=_salt, n=2 ** 15, r=8, p=1, dklen=32, maxmem=2 ** 26)).decode()}
    _bad_docs = {
        'an empty kdf': dict(_good, kdf={}),
        'a kdf that is not scrypt': dict(_good, kdf=dict(_good['kdf'], name='pbkdf2')),
        'N not a power of two': dict(_good, kdf=dict(_good['kdf'], N=30000)),
        'N too large': dict(_good, kdf=dict(_good['kdf'], N=2 ** 22)),
        'r out of range': dict(_good, kdf=dict(_good['kdf'], r=0)),
        'too much memory': dict(_good, kdf=dict(_good['kdf'], N=2 ** 20, r=16)),
        'a short salt': dict(_good, salt=base64.b64encode(b'x' * 8).decode()),
        'a short hash': dict(_good, hash=base64.b64encode(b'x' * 16).decode()),
        'a hash that is not base64': dict(_good, hash='%' * 44),
        'a missing hash': {k: v for k, v in _good.items() if k != 'hash'},
    }
    for _what, _doc in _bad_docs.items():
        write_json(_lf, _doc)
        _cp = subprocess.run(['node', 'server.js'], env=dict(os.environ, **_e), cwd=APP, capture_output=True, text=True, timeout=20)
        check('40b damaged: %s stops the start with the fix' % _what,
              _cp.returncode == 1 and 'not a usable Standby login file' in _cp.stderr and 'Delete it' in _cp.stderr,
              (_cp.returncode, _cp.stderr[-300:]))
    write_json(_lf, _good)
    _auth_app = start(['node', 'server.js'], env=_e, cwd=APP, log=_bind_log)
    check('40b damaged: a well-formed file (made outside the app) is accepted', wait_up(_ab))
    s, r = req('POST', '/api/login', {'password': _apw}, base=_ab)
    check('40b damaged: and its password logs in', s == 200 and str(r.get('token', '')).startswith('v1.'), (s, r))
    stop(_auth_app)
    os.remove(_lf)
    # --- 40c. the check-in port a desktop or plain run opens itself ---
    # "Accept check-ins from other devices": off by default; on, the app
    # opens a check-in-only port (here 3442) serving the receiver's two
    # routes and nothing else; it reopens after a restart; off closes it.
    # Not offered on Docker/Umbrel (the separate receiver does it).
    _rc = 'http://127.0.0.1:3442'
    _rce = dict(_e, STANDBY_CHECKIN_PORT='3442')
    _auth_app = start(['node', 'server.js'], env=_rce, cwd=APP, log=_bind_log)
    check('40c check-in port: instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/remote-checkin', base=_ab)
    check('40c check-in port: offered on a plain run, off by default',
          s == 200 and r.get('available') is True and r.get('listening') is False and r.get('port') == 3442, r)
    check('40c check-in port: nothing listens while off', port_closed(3442))
    s, r = req('PUT', '/api/settings', {'acceptRemoteCheckins': 'yes'}, base=_ab)
    check('40c check-in port: the setting must be true or false', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'acceptRemoteCheckins': True}, base=_ab)
    check('40c check-in port: switched on', s == 200 and r.get('acceptRemoteCheckins') is True, (s, r))
    check('40c check-in port: the port opens', wait_up(_rc, path='/health'))
    s, r = req('POST', '/api/checkin-keys', {'label': '40c'}, base=_ab)
    _k40c = r.get('plain') if isinstance(r, dict) else None
    s, r = req('POST', '/checkin', {}, base=_rc, headers={'Authorization': 'Bearer ' + (_k40c or '')})
    check('40c check-in port: a check-in with the key is recorded', s == 200 and r.get('ok') is True, (s, r))
    s, r = req('POST', '/checkin', {}, base=_rc, headers={'Authorization': 'Bearer not-a-key'})
    check('40c check-in port: a wrong key is 401', s == 401, (s, r))
    for _p in ('/api/state', '/api/health', '/'):
        s, r = req('GET', _p, base=_rc)
        check('40c check-in port: %s is not served there (404)' % _p, s == 404, (s, r))
    s, st = req('GET', '/api/state', base=_ab)
    check('40c check-in port: the app sees the check-in', bool((st.get('checkin') or {}).get('lastCheckinAt')), st.get('checkin'))
    stop(_auth_app)
    _auth_app = start(['node', 'server.js'], env=_rce, cwd=APP, log=_bind_log)
    check('40c check-in port: it reopens after a restart', wait_up(_ab) and wait_up(_rc, path='/health'))
    s, r = req('PUT', '/api/settings', {'acceptRemoteCheckins': False}, base=_ab)
    time.sleep(0.5)
    check('40c check-in port: switched off, the port closes', s == 200 and port_closed(3442), (s, r))
    stop(_auth_app)
    _auth_app = start(['node', 'server.js'], env=dict(_rce, STANDBY_DEPLOYMENT='docker'), cwd=APP, log=_bind_log)
    check('40c check-in port: docker instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/remote-checkin', base=_ab)
    check('40c check-in port: not offered on Docker', s == 200 and r.get('available') is False, r)
    s, r = req('PUT', '/api/settings', {'acceptRemoteCheckins': True}, base=_ab)
    check('40c check-in port: switching it on there is refused', s == 400, (s, r))
    stop(_auth_app)
    # --- 40d. check for new versions; desktop-only options ---
    # Asks the (stub) GitHub for the latest release: off by default on a
    # plain run and Docker, on for the downloads, not offered on Umbrel.
    # Start with the computer and Stop Standby are the downloads' only.
    _rel = STUB_BASE_P + '/repos/thefuckisalommy/Standby/releases/latest'
    _ue = dict(_e, STANDBY_TEST_UPDATE_URL=_rel)
    req('POST', '/__test__/release', {'tag': 'v99.0.0'}, base=STUB_BASE_P)
    _auth_app = start(['node', 'server.js'], env=dict(_ue, STANDBY_CHECKIN_PORT='3442'), cwd=APP, log=_bind_log)
    check('40d updates: instance comes up', wait_up(_ab))
    s, r = req('GET', '/api/update', base=_ab)
    check('40d updates: offered on a plain run, off by default',
          s == 200 and r.get('available') is True and r.get('enabled') is False and r.get('current') == VERSION, r)
    _c0 = req('GET', '/__test__/release-count', base=STUB_BASE_P)[1].get('count')
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: "check now" is refused while off', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'updateCheck': 'yes'}, base=_ab)
    check('40d updates: the setting must be true or false', s == 400, (s, r))
    s, r = req('PUT', '/api/settings', {'updateCheck': True}, base=_ab)
    check('40d updates: switched on', s == 200 and r.get('updateCheck') is True, (s, r))
    check('40d updates: switching on checks at once',
          wait_until(lambda: (req('GET', '/api/update', base=_ab)[1] or {}).get('latest') == '99.0.0', 8), req('GET', '/api/update', base=_ab)[1])
    s, r = req('GET', '/api/update', base=_ab)
    check('40d updates: a newer release is reported, with its page',
          r.get('newer') is True and r.get('latest') == '99.0.0'
          and r.get('url') == 'https://github.com/thefuckisalommy/Standby/releases/tag/v99.0.0', r)
    req('POST', '/__test__/release', {'tag': 'v99.0.0', 'url': 'https://example.invalid/standby-v99.zip'}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: a release page that is not Standby\'s on GitHub is not linked',
          s == 200 and r.get('newer') is True and r.get('url') is None, r)
    req('POST', '/__test__/release', {'tag': 'nightly'}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: a release without a version tag is reported', s == 200 and 'no version tag' in (r.get('error') or ''), r)
    req('POST', '/__test__/release', {'tag': 'v' + VERSION + '.1'}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: a four-part version after this one is "newer"',
          s == 200 and r.get('newer') is True and r.get('latest') == VERSION + '.1' and r.get('error') is None, r)
    req('POST', '/__test__/release', {'tag': 'v0.0.1.5'}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: an older four-part version is not "newer"', s == 200 and r.get('newer') is False, r)
    req('POST', '/__test__/release', {'tag': 'v0.0.1'}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: an older release is not "newer"', s == 200 and r.get('newer') is False and r.get('latest') == '0.0.1', r)
    req('POST', '/__test__/release', {'tag': 'v' + VERSION}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: the same version is not "newer"', r.get('newer') is False, r)
    req('POST', '/__test__/release', {'status': 503}, base=STUB_BASE_P)
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    check('40d updates: a failed check is reported, not fatal', s == 200 and 'HTTP 503' in (r.get('error') or ''), r)
    req('POST', '/__test__/release', {'tag': 'v0.0.1'}, base=STUB_BASE_P)
    # Start fresh puts both back to their defaults (off on a plain run).
    s, r = req('PUT', '/api/settings', {'acceptRemoteCheckins': True}, base=_ab)
    check('40d fresh: check-in port open before start fresh', s == 200 and wait_up('http://127.0.0.1:3442', path='/health'), (s, r))
    s, r = req('POST', '/api/state/reset', {'confirm': True}, base=_ab)
    check('40d fresh: start fresh works', s == 200 and r.get('ok') is True, (s, r))
    time.sleep(0.5)
    s, r = req('GET', '/api/update', base=_ab)
    check('40d fresh: start fresh turns the update check back to its default (off)', r.get('enabled') is False, r)
    check('40d fresh: start fresh closes the check-in port', port_closed(3442))
    s, r = req('PUT', '/api/settings', {'updateCheck': False}, base=_ab)
    _c1 = req('GET', '/__test__/release-count', base=STUB_BASE_P)[1].get('count')
    s, r = req('POST', '/api/update/check', {}, base=_ab)
    _c2 = req('GET', '/__test__/release-count', base=STUB_BASE_P)[1].get('count')
    check('40d updates: switched off, nothing is asked', s == 400 and _c2 == _c1 and _c1 > _c0, (s, _c0, _c1, _c2))
    s, r = req('GET', '/api/desktop', base=_ab)
    check('40d desktop: start with the computer is not offered on a plain run', s == 200 and r.get('available') is False and r.get('stop') is False, r)
    s, r = req('PUT', '/api/settings', {'startAtLogin': False}, base=_ab)
    check('40d desktop: setting it there is refused', s == 400, (s, r))
    s, r = req('POST', '/api/app/stop', {}, base=_ab)
    check('40d desktop: Stop Standby is refused on a plain run (it keeps running)', s == 400 and wait_up(_ab), (s, r))
    stop(_auth_app)
    for _dep, _want in (('desktop', True), ('docker', False)):
        # A fresh data folder: a saved choice (above) outranks the default.
        _dd = _bind_data + '-' + _dep
        shutil.rmtree(_dd, ignore_errors=True)
        _auth_app = start(['node', 'server.js'], env=dict(_ue, STANDBY_DEPLOYMENT=_dep, DATA_DIR=_dd, CHECKIN_DIR=_dd + '/checkin'), cwd=APP, log=_bind_log)
        wait_up(_ab)
        s, r = req('GET', '/api/update', base=_ab)
        check('40d updates: %s default is %s' % (_dep, 'on' if _want else 'off'), r.get('available') is True and r.get('enabled') is _want, r)
        stop(_auth_app)
        shutil.rmtree(_dd, ignore_errors=True)
    _auth_app = start(['node', 'server.js'], env=dict(_ue, STANDBY_DEPLOYMENT='umbrel'), cwd=APP, log=_bind_log)
    wait_up(_ab)
    s, r = req('GET', '/api/update', base=_ab)
    check('40d updates: not offered on Umbrel', r.get('available') is False and r.get('enabled') is False, r)
    s, r = req('PUT', '/api/settings', {'updateCheck': True}, base=_ab)
    check('40d updates: switching it on there is refused', s == 400, (s, r))
    stop(_auth_app)
    # An install from before setup existed loads as set up.
    _sf = os.path.join(_bind_data, 'state.json')
    _st = read_json(_sf)
    _st.pop('setup', None)
    write_json(_sf, _st)
    _auth_app = start(['node', 'server.js'], env=_e, cwd=APP, log=_bind_log)
    check('40b setup: instance comes up on an older state', wait_up(_ab))
    s, r = req('GET', '/api/state', base=_ab)
    check('40b setup: an older install (no setup field) loads as done', s == 200 and r.get('setup') == {'done': True}, (s, r.get('setup')))
    stop(_auth_app)
    # A data directory that cannot be created: the app refuses to
    # start (exit 1) and names the problem and the fix.
    _blocker = TMP + '/standby-test-bind-blocker'
    shutil.rmtree(_blocker, ignore_errors=True)
    write_text(_blocker, '')
    _e = dict(os.environ, **APP_ENV)
    _e.update({'PORT': '3440', 'DATA_DIR': _blocker + '/data', 'CHECKIN_DIR': _bind_checkin,
               'STANDBY_DEPLOYMENT': 'docker'})
    _cp = subprocess.run(['node', 'server.js'], env=_e, cwd=APP, capture_output=True, text=True, timeout=20)
    check('40 writable: an unwritable data dir exits 1', _cp.returncode == 1, (_cp.returncode, _cp.stderr[-300:]))
    check('40 writable: the log names the problem and the chown fix',
          'FATAL: cannot write its files' in _cp.stderr and 'chown -R 1000:1000 data checkin' in _cp.stderr,
          _cp.stderr[-500:])
    os.remove(_blocker)

    # --- 41. encrypted backups ---
    # POST /api/backup { password } encrypts (lib/backupcrypto.js);
    # restore asks for the password; tools/decrypt-backup.js opens it
    # without Standby. No GET route.
    _bpw = 'a long enough backup passphrase'
    s, r = req('POST', '/api/backup', {'password': 'short'})
    check('41 backup: a password under 12 characters is 400', s == 400 and '12 characters' in r.get('error', ''), (s, r))
    s, r = req('GET', '/api/backup')
    check('41 backup: there is no GET backup route (404)', s == 404, (s, r))
    s, plain = req('POST', '/api/backup', {})
    s, r = req('POST', '/api/backup', {})
    check('41 backup: POST without a password returns the plain backup', s == 200 and r.get('format') == 'standby-backup', s)
    s, enc = req('POST', '/api/backup', {'password': _bpw}, timeout=60)
    check('41 backup: POST with a password returns the encrypted envelope',
          s == 200 and enc.get('format') == 'standby-backup-encrypted' and enc.get('version') == 1, (s, list(enc)))
    check('41 backup: nothing but the envelope fields is in the clear',
          sorted(enc) == ['cipher', 'data', 'format', 'kdf', 'version']
          and sorted(enc.get('kdf', {})) == ['N', 'name', 'p', 'r', 'salt']
          and sorted(enc.get('cipher', {})) == ['iv', 'name'], (sorted(enc), enc.get('kdf'), enc.get('cipher')))
    check('41 backup: scrypt N=2^17 r=8 p=1, AES-256-GCM',
          enc.get('kdf', {}).get('name') == 'scrypt' and enc['kdf'].get('N') == 2 ** 17
          and enc['kdf'].get('r') == 8 and enc['kdf'].get('p') == 1
          and enc.get('cipher', {}).get('name') == 'aes-256-gcm', (enc.get('kdf'), enc.get('cipher')))
    _txids = sorted(t.get('id') for t in plain['state']['bitcoin']['txs'])
    if _txids:
        _hex0 = plain['state']['bitcoin']['txs'][0].get('hex', '')
        check('41 backup: no signed hex appears in the encrypted file',
              _hex0 and _hex0 not in json.dumps(enc), '')
    # A crafted file asking for more than 256 MiB of key derivation is
    # refused before any work (N=2^18 with r=16 is 512 MiB).
    _big = copy.deepcopy(enc)
    _big['kdf'].update({'N': 2 ** 18, 'r': 16})
    s, r = req('POST', '/api/restore', dict(_big, password=_bpw), timeout=60)
    check('41 restore: key-derivation settings over 256 MiB are refused (400)',
          s == 400 and 'out of range' in (r.get('error') or ''), (s, r))
    # One key derivation at a time: of three at once, the others are asked
    # to try again, and none fails another way.
    _par = []
    _ths = [threading.Thread(target=lambda: _par.append(req('POST', '/api/backup', {'password': _bpw}, timeout=60))) for _ in range(3)]
    for th in _ths:
        th.start()
    for th in _ths:
        th.join(60)
    _ok = [x for x in _par if x[0] == 200]
    _busy = [x for x in _par if x[0] == 400 and 'in progress' in (x[1].get('error') or '')]
    check('41 backup: three at once: one runs, the others are asked to try again',
          len(_ok) >= 1 and len(_busy) >= 1 and len(_ok) + len(_busy) == 3, [x[0] for x in _par])
    # The standalone tool decrypts it to the same backup.
    _encf = TMP + '/standby-test-backup.encrypted.json'
    with open(_encf, 'w') as f:
        json.dump(enc, f)
    _tool = os.path.join(APP, '..', 'tools', 'decrypt-backup.js')
    _cp = subprocess.run(['node', _tool, _encf], env=dict(os.environ, STANDBY_BACKUP_PASSWORD=_bpw),
                         capture_output=True, text=True, timeout=60)
    _dec = None
    try:
        _dec = json.loads(_cp.stdout)
    except Exception:
        pass
    check('41 tool: decrypt-backup.js opens the file with the right password',
          _cp.returncode == 0 and isinstance(_dec, dict) and _dec.get('format') == 'standby-backup'
          and sorted(t.get('id') for t in _dec['state']['bitcoin']['txs']) == _txids,
          (_cp.returncode, _cp.stderr[-300:]))
    _cp = subprocess.run(['node', _tool, _encf], env=dict(os.environ, STANDBY_BACKUP_PASSWORD='the wrong passphrase'),
                         capture_output=True, text=True, timeout=60)
    check('41 tool: a wrong password exits 1 with a clear message',
          _cp.returncode == 1 and 'wrong password' in _cp.stderr and not _cp.stdout, (_cp.returncode, _cp.stderr[-200:]))
    os.remove(_encf)
    # Restore: missing, wrong, tampered, out-of-range, swapped header, right.
    s, r = req('POST', '/api/restore', enc, timeout=60)
    check('41 restore: no password is 400 asking for it', s == 400 and 'enter its password' in r.get('error', ''), (s, r))
    s, r = req('POST', '/api/restore', dict(enc, password='the wrong passphrase'), timeout=60)
    check('41 restore: a wrong password is 400', s == 400 and 'wrong password' in r.get('error', ''), (s, r))
    _raw = bytearray(base64.b64decode(enc['data']))
    _raw[3] ^= 1
    s, r = req('POST', '/api/restore', dict(enc, data=base64.b64encode(bytes(_raw)).decode(), password=_bpw), timeout=60)
    check('41 restore: a tampered file is 400', s == 400 and 'damaged' in r.get('error', ''), (s, r))
    s, r = req('POST', '/api/restore', dict(enc, kdf=dict(enc['kdf'], N=2 ** 22), password=_bpw), timeout=60)
    check('41 restore: an out-of-range scrypt N is refused before any work', s == 400 and 'out of range' in r.get('error', ''), (s, r))
    s, r = req('POST', '/api/restore', dict(enc, kdf=dict(enc['kdf'], N=2 ** 16), password=_bpw), timeout=60)
    check('41 restore: an altered header (N) fails authentication', s == 400 and 'damaged' in r.get('error', ''), (s, r))
    s, r = req('POST', '/api/restore', dict(enc, password=_bpw), timeout=60)
    check('41 restore: the right password restores', s == 200 and r.get('ok') is True, (s, r))
    s, after = req('POST', '/api/backup', {})
    check('41 restore: the restored transactions match the backup',
          sorted(t.get('id') for t in after['state']['bitcoin']['txs']) == _txids, '')
