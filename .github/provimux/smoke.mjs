// provimux-ui browser check (.github/provimux/SYNC.md, "Promotion"), run by the "smoke"
// job of provimux-ui-release.yml after release-check.sh, before the "promote" job makes
// a release the latest. Node.js 22+ and Chrome or Chromium; no npm package.
//
//   node smoke.mjs <management.html> [<version>]
//
// Serves the file at http://127.0.0.1:<port>/management.html next to a small stub of the
// management API (rejecting wrong keys with 401 and accepting a valid throwaway key on
// GET /v8/management/config plus the post-login boot endpoints), opens it in headless
// Chrome over the DevTools protocol and checks:
//   - the login page renders: the title "Provimux by providers.dev", a password field
//     and a submit button in a form;
//   - signing in with a wrong throwaway key reaches the stub's /v8/management/ with that
//     key as a bearer token, gets 401, and the page stays on the login page with an error
//     shown;
//   - signing in with a valid throwaway key calls GET /v8/management/config with that key
//     as a bearer token, receives a minimal valid Provimux v8 management config payload,
//     dismisses the login form, renders the authenticated console shell (header, sidebar,
//     main content) without crashing back to login, and completes post-login boot cleanly;
//   - nothing leaves the stub, for the WHOLE browser process (every page, worker and
//     WebSocket, and the browser's own traffic): Chrome runs with the stub as its only
//     proxy (--proxy-server, loopback not bypassed, every host name unresolvable except
//     the stub, WebRTC kept off non-proxied UDP); the stub serves only requests for its
//     own origin and refuses and counts every other request, CONNECT tunnel and upgrade;
//     any such attempt fails the check. The page's own requests seen over the DevTools
//     protocol must stay on the stub too (data: and blob: URLs are inline);
//   - no uncaught exception and no console.error call;
//   - with <version>: the page carries it.
// Prints each result; every failure is an ::error line; exit 1 if any check failed.
// Env: CHROME, the browser: chrome-headless-shell (the workflow installs a pinned build
// with @puppeteer/browsers). Not full Chrome: its own Google services (sign-in, network
// time, optimization hints) call out at start and would count as blocked attempts.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [file, version] = process.argv.slice(2);
if (!file) {
  console.error('usage: node smoke.mjs <management.html> [<version>]');
  process.exit(2);
}
const page = readFileSync(file);
const WRONG_KEY = 'provimux-smoke-wrong-key';
const VALID_KEY = 'provimux-smoke-valid-key';
const STUB_SERVER_VERSION = '8.1.0-pmx.1';
const STUB_TIMESTAMP = '2026-01-01T00:00:00Z';
const MANAGEMENT_HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  'x-cpa-version': STUB_SERVER_VERSION,
  'x-cpa-build-date': STUB_TIMESTAMP,
  'x-cpa-support-plugin': 'false',
};
const CONFIG_PAYLOAD = {
  'config-version': 8,
  server: { 'server-id': 'provimux-smoke' },
  access: { 'api-keys': [] },
  requests: { 'proxy-url': '' },
  routing: {
    strategy: 'round-robin',
    'force-model-prefix': false,
    retry: { 'request-retry': 3 },
  },
  observability: {
    logs: {
      debug: false,
      'request-log': false,
      'logging-to-file': false,
      'logs-max-total-size-mb': 0,
    },
  },
  'api-keys': {},
  oauth: {
    'excluded-models': {},
    providers: {
      aistudio: { 'ws-auth': true },
      antigravity: { 'antigravity-credits': false },
    },
  },
};
const AUTH_BOOT_RESPONSES = new Map([
  ['/v8/management/config', CONFIG_PAYLOAD],
  ['/v8/management/credentials', { files: [] }],
  ['/v8/management/observability/usage/api-keys', {}],
  ['/v8/management/provimux/model-routes', { observed_at: STUB_TIMESTAMP, models: [] }],
  [
    '/v8/management/provimux/model-lists',
    {
      observed_at: STUB_TIMESTAMP,
      options: { live_lists: false, published_lists: true },
      built_in: { dataset_version: 'smoke', generated_at: STUB_TIMESTAMP },
      readings: { state: 'ready' },
      login_types: [],
      logins: [],
      keys: [],
    },
  ],
  [
    '/v8/management/provimux/savings',
    {
      observed_at: STUB_TIMESTAMP,
      timezone: 'UTC',
      utc_offset_seconds: 0,
      today: '2026-01-01',
      range: { period: 'today', from: '2026-01-01', to: '2026-01-01' },
      recording: { persistent: false },
      prices: { currency: 'USD' },
      totals: {},
      breakdowns: [],
      models: [],
    },
  ],
]);
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitUntil = async (fn, seconds) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (await fn()) return true;
    await sleep(250);
  }
  return false;
};

// --- the stub, which is also the browser's only proxy ---
const served = [];
const blocked = [];
let origin = '';
// path REQ: the path of a request for the stub (direct, or through the proxy in absolute
// form for the stub's own origin), or null for anything else.
const pathOf = (req) => {
  if (req.url.startsWith('/')) return req.url;
  if (origin && req.url.startsWith(`${origin}/`)) return req.url.slice(origin.length);
  return null;
};
const server = createServer((req, res) => {
  const path = pathOf(req);
  if (path === null) {
    blocked.push(`${req.method} ${req.url}`);
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('blocked by the smoke check');
    return;
  }
  req.url = path;
  const pathname = req.url.split('?', 1)[0];
  const auth = req.headers.authorization || '';
  const reply = (status, headers, body) => {
    served.push({ method: req.method, url: req.url, pathname, auth, status });
    res.writeHead(status, headers);
    res.end(body);
  };
  if (pathname === '/management.html' || pathname === '/') {
    reply(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, page);
  } else if (pathname.startsWith('/v8/management/') || pathname.startsWith('/v0/management/')) {
    if (auth !== `Bearer ${VALID_KEY}`) {
      reply(401, MANAGEMENT_HEADERS, '{"error":"invalid management key"}');
    } else if (req.method === 'GET' && AUTH_BOOT_RESPONSES.has(pathname)) {
      reply(200, MANAGEMENT_HEADERS, JSON.stringify(AUTH_BOOT_RESPONSES.get(pathname)));
    } else {
      reply(404, MANAGEMENT_HEADERS, '{"error":"not found"}');
    }
  } else if (req.method === 'GET' && pathname === '/v1/models') {
    reply(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, '{"object":"list","data":[]}');
  } else {
    reply(404, { 'content-type': 'text/plain' }, 'not found');
  }
});
// Tunnels (https, wss, anything over CONNECT) and upgrades (WebSocket) go nowhere.
server.on('clientError', (err, socket) => socket.destroy());
server.on('connect', (req, socket) => {
  socket.on('error', () => {});
  blocked.push(`CONNECT ${req.url}`);
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
});
server.on('upgrade', (req, socket) => {
  socket.on('error', () => {});
  blocked.push(`UPGRADE ${req.url}`);
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
origin = `http://127.0.0.1:${server.address().port}`;

// --- the browser ---
const candidates = [process.env.CHROME, 'chrome-headless-shell'].filter(Boolean);
const profile = mkdtempSync(join(tmpdir(), 'provimux-smoke-'));
const args = [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-extensions',
  '--disable-domain-reliability',
  '--disable-client-side-phishing-detection',
  // Chrome's own services, which would call Google: network time, sign-in, component
  // extensions, hints. Whatever still calls out is blocked and fails the check.
  '--disable-features=NetworkTimeServiceQuerying,OptimizationHints,MediaRouter,Translate,AutofillServerCommunication,CertificateTransparencyComponentUpdater,InterestFeedContentSuggestions',
  '--disable-default-apps',
  '--disable-component-extensions-with-background-pages',
  '--bwsi',
  '--disable-search-engine-choice-screen',
  '--metrics-recording-only',
  '--no-pings',
  '--no-sandbox',
  // All traffic of the browser through the stub; nothing bypasses it, not even loopback.
  `--proxy-server=${origin}`,
  '--proxy-bypass-list=<-loopback>',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  'about:blank',
];
let chrome;
let wsUrl;
for (const bin of candidates) {
  if (bin.startsWith('/') && !existsSync(bin)) continue;
  try {
    chrome = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    wsUrl = await new Promise((resolve, reject) => {
      let err = '';
      const t = setTimeout(() => reject(new Error('no DevTools URL within 20s')), 20000);
      chrome.on('error', (e) => { clearTimeout(t); reject(e); });
      chrome.stderr.on('data', (d) => {
        err += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
        if (m) { clearTimeout(t); resolve(m[1]); }
      });
    });
    console.log(`browser: ${bin}`);
    break;
  } catch {
    chrome?.kill('SIGKILL');
    chrome = undefined;
  }
}
const done = (code) => {
  chrome?.kill('SIGKILL');
  server.close();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may hold it */ }
  process.exit(code);
};
if (!wsUrl) {
  console.log(`::error title=browser check::no chrome-headless-shell could be started (${candidates.join(', ')})`);
  done(1);
}

// --- the DevTools protocol: one page target ---
const port = new URL(wsUrl).port;
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('cannot connect to the page')); });
let seq = 0;
const pending = new Map();
const requests = [];
const exceptions = [];
const consoleErrors = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method === 'Network.requestWillBeSent') {
    requests.push(msg.params.request.url);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    exceptions.push(d.exception?.description?.split('\n')[0] || d.text);
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    const text = (msg.params.args || [])
      .map((a) => a.description || (a.value !== undefined ? String(a.value) : a.type))
      .join(' ')
      .split('\n')[0];
    consoleErrors.push(text || 'console.error');
  }
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
// waitFor EXPRESSION SECONDS: true once EXPRESSION is truthy.
const waitFor = async (expression, seconds) =>
  waitUntil(() => evaluate(expression).catch(() => false), seconds);
// Sign in with a key: a React-controlled input takes the value through the native setter
// and an input event.
const submitKey = (key) =>
  evaluate(`(async () => {
    const i = document.querySelector('form input[type="password"]');
    const b = document.querySelector('form button[type="submit"]');
    if (!i || !b || b.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(key)});
    i.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    const submit = document.querySelector('form button[type="submit"]');
    if (!submit || submit.disabled) return false;
    submit.click();
    return true;
  })()`);

try {
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `${origin}/management.html` });

  const form = `(() => { const f = document.querySelector('form');
    return !!(f && f.querySelector('input[type="password"]') && f.querySelector('button[type="submit"]')); })()`;
  const noLoginForm = `!document.querySelector('form input[type="password"]')`;
  const alertShown = `(() => { const r = document.querySelector('[role="alert"]');
    return !!(r && r.textContent.trim()); })()`;
  const shell = `(() => {
    const root = document.querySelector('.app-shell');
    if (!root) return false;
    const header = root.querySelector('header.main-header');
    const sidebar = root.querySelector('aside.sidebar');
    const main = root.querySelector('main.main-content');
    const navLinks = sidebar ? sidebar.querySelectorAll('a[href]').length : 0;
    return !!(header && sidebar && main && navLinks > 0);
  })()`;
  const shellHasVersion = `(() => {
    const main = document.querySelector('.app-shell main.main-content');
    return !!(main && main.textContent.includes(${JSON.stringify(STUB_SERVER_VERSION)}));
  })()`;

  check(await waitFor(form, 30), 'the login page renders: a form with a password field and a submit button');
  const title = await evaluate('document.title');
  check(title === 'Provimux by providers.dev', `the title is "Provimux by providers.dev" (${title})`);
  if (version) {
    check(page.includes(`"${version}"`) || page.includes(`\`${version}\``), `the page carries its version ${version}`);
  }

  // Case 1: wrong throwaway key -> 401 refusal, login page stays visible with alert.
  check(await submitKey(WRONG_KEY), 'submits the wrong throwaway key on the login form');
  const reachedRefused = await waitUntil(
    () => served.some((s) => s.pathname.startsWith('/v8/management/') && s.auth === `Bearer ${WRONG_KEY}` && s.status === 401),
    15
  );
  check(reachedRefused, 'signing in with a wrong key reaches the stub management API (/v8/management/) with the key as a bearer token and receives 401');
  await waitFor(alertShown, 10);
  await sleep(1000);
  check(await waitFor(form, 5), 'after the stub refuses the key the login page is still shown');
  check(await evaluate(alertShown), 'the refused sign-in shows an error');

  // Case 2: valid throwaway key -> 200 on GET /v8/management/config, authenticated shell renders.
  check(await submitKey(VALID_KEY), 'submits the valid throwaway key on the login form');
  const reachedConfig = await waitUntil(
    () => served.some((s) => s.method === 'GET' && s.pathname === '/v8/management/config' && s.auth === `Bearer ${VALID_KEY}` && s.status === 200),
    15
  );
  check(reachedConfig, 'authenticated sign-in calls GET /v8/management/config with the valid bearer token');
  check(await waitFor(noLoginForm, 15), 'after authenticated sign-in the login form disappears');
  check(await waitFor(shell, 15), 'the authenticated console shell renders (header, sidebar, main content)');
  check(await waitFor(shellHasVersion, 10), `the authenticated console reflects stub management metadata (${STUB_SERVER_VERSION})`);

  // Wait for all post-login boot endpoints and settle, then confirm the session stays authenticated.
  const expectedBootPaths = [...AUTH_BOOT_RESPONSES.keys(), '/v1/models'];
  const missingBootPaths = () =>
    expectedBootPaths.filter(
      (p) =>
        !served.some(
          (s) =>
            s.method === 'GET' &&
            s.pathname === p &&
            s.status === 200 &&
            (p === '/v1/models' || s.auth === `Bearer ${VALID_KEY}`)
        )
    );
  await waitUntil(() => missingBootPaths().length === 0, 10);
  await sleep(1500);
  const missing = missingBootPaths();
  check(
    missing.length === 0,
    `post-login boot requested all expected endpoints with 200 (${expectedBootPaths.length} endpoints${missing.length ? `; missing: ${missing.join(', ')}` : ''})`
  );
  const unanswered = served.filter((s) => s.auth === `Bearer ${VALID_KEY}` && s.status !== 200);
  check(
    unanswered.length === 0,
    `every authenticated management request returned 200 (${unanswered.length} non-200${unanswered.length ? `: ${unanswered.map((s) => `${s.method} ${s.url} (${s.status})`).join(', ')}` : ''})`
  );
  check(
    await evaluate(`${noLoginForm} && ${shell} && ${shellHasVersion}`),
    'the authenticated console stays mounted with stub management metadata after post-login boot settles'
  );

  // Everything the page asked for, across both refused and authenticated flows.
  const outside = requests.filter((u) => !u.startsWith(`${origin}/`) && !u.startsWith('data:') && !u.startsWith('blob:'));
  check(outside.length === 0, `no request leaves 127.0.0.1 (${requests.length} requests${outside.length ? `; outside: ${[...new Set(outside)].slice(0, 5).join(' ')}` : ''})`);
  check(blocked.length === 0, `the browser tried nothing outside the stub (${blocked.length} blocked attempts${blocked.length ? `: ${[...new Set(blocked)].slice(0, 8).join(' ')}` : ''})`);
  check(exceptions.length === 0, `no uncaught exception${exceptions.length ? ` (${exceptions.slice(0, 3).join('; ')})` : ''}`);
  check(consoleErrors.length === 0, `no console.error call${consoleErrors.length ? ` (${consoleErrors.slice(0, 3).join('; ')})` : ''}`);
  console.log(`stub requests: ${served.map((s) => `${s.method} ${s.url} (${s.status})`).join(', ')}`);
} catch (e) {
  check(false, `the browser check ran to its end (${e.message})`);
}
for (const f of failures) console.log(`::error title=browser check::${f}`);
ws.close();
done(failures.length ? 1 : 0);
