// Starts the real server as a separate process on a fresh demo database, for black-box tests over HTTP.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
export const ADMIN_EMAIL = 'chair@test.edu';
export const ADMIN_PASSWORD = 'FirstStart2026';
// Read from seed.js so the test never hard-codes the demo password.
export const DEMO_PASSWORD = fs.readFileSync(path.join(SRC, 'seed.js'), 'utf8').match(/DEMO_PASSWORD = '([^']+)'/)[1];

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startServer({ seed = true, env = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counselling-bb-'));
  const port = await freePort();
  const baseEnv = {
    ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', TRUST_PROXY: '1',
    ADMIN_EMAIL, ADMIN_PASSWORD, JWT_SECRET: 'blackbox-secret', WEB_DIR: path.join(dataDir, 'no-web'), ...env,
  };
  if (seed) {
    const r = spawnSync(process.execPath, ['--no-warnings', path.join(SRC, 'seed.js')], { env: baseEnv, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`seed failed: ${r.stderr}`);
  }
  const child = spawn(process.execPath, ['--no-warnings', path.join(SRC, 'index.js')], { env: baseEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 50));
    if (i === 99) throw new Error(`server did not start:\n${log}`);
  }
  const stop = async () => {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  return { base, stop, log: () => log, dataDir };
}

let ipCounter = 0;
/** A different client address per sign-in, so the per-address sign-in limit does not interfere between tests. */
export const nextIp = () => `10.77.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

export function client(base) {
  async function call(method, url, { token, body, ip, form, headers = {} } = {}) {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (ip) h['X-Forwarded-For'] = ip;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = typeof body === 'string' ? body : JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers: h, body: payload });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: data, headers: res.headers };
  }
  const login = async (email, password, ip = nextIp()) => call('POST', '/api/auth/login', { body: { email, password }, ip });
  /** Sign in and return the token; fails the test if sign-in does not succeed. */
  const tokenFor = async (email, password = DEMO_PASSWORD) => {
    const r = await login(email, password);
    if (r.status !== 200) throw new Error(`sign-in for ${email} failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.token;
  };
  const upload = (url, token, filename, content, fields = {}) => {
    const form = new FormData();
    form.append('file', new Blob([content]), filename);
    for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
    return call('POST', url, { token, form });
  };
  return { call, login, tokenFor, upload };
}

export const ADMIN_NEW_PASSWORD = 'Advising2026x';
/** Sign in as the chairman, choosing a new password first as the app requires on first sign-in. */
export async function chairmanToken(api) {
  const first = await api.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  if (first.status !== 200) return api.tokenFor(ADMIN_EMAIL, ADMIN_NEW_PASSWORD);
  const r = await api.call('POST', '/api/me/password', {
    token: first.body.token, body: { current_password: ADMIN_PASSWORD, new_password: ADMIN_NEW_PASSWORD },
  });
  if (r.status !== 200) throw new Error(`password change failed: ${JSON.stringify(r.body)}`);
  return r.body.token;
}
