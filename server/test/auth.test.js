// Sign-in (claude-2, 6 Dec 2026, Daniel #mytube 9881/9887). Real server in a child process with a throwaway data folder.
// Covers: first-run setup, password sign-in + lock-out, invite-only, invite links (single use), settings (secrets hidden,
// cannot switch every method off), and a full Google-style OpenID sign-in against a tiny fake provider.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

let nextPort = 3510;
async function startServer(t, env = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytube-auth-'));
    fs.mkdirSync(path.join(dir, 'uploads'));
    const port = nextPort++;
    const child = spawn(process.execPath, ['index.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, AUTH_MODE: 'local', PORT: String(port), HOST: '127.0.0.1', DB_PATH: path.join(dir, 'db.json'), UPLOADS_DIR: path.join(dir, 'uploads'), ...env }, stdio: 'ignore' });
    t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/api/auth/config')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
    const jar = {};
    const keep = (res) => (res.headers.getSetCookie?.() || []).forEach((c) => { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)) delete jar[k]; else jar[k] = v.join('='); });
    const call = async (m, p, body, extra = {}) => {
        const res = await fetch(base + p, { method: m, redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
        keep(res); return res;
    };
    return { base, call, jar, dir, port, clear: () => Object.keys(jar).forEach((k) => delete jar[k]) };
}
const PW = 'correct horse battery';

test('first start: setup page creates one admin, then closes; everything else needs sign-in', async (t) => {
    const s = await startServer(t);
    assert.equal((await (await s.call('GET', '/api/auth/config')).json()).setupRequired, true);
    assert.equal((await s.call('GET', '/api/videos')).status, 401);
    assert.equal((await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: 'short' })).status, 400, 'short password refused');
    assert.equal((await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW })).status, 201);
    assert.equal((await s.call('GET', '/api/auth/me')).status, 200, 'setup signs the admin in');
    const cfg = await (await s.call('GET', '/api/auth/config')).json();
    assert.equal(cfg.setupRequired, false);
    assert.equal((await s.call('POST', '/api/auth/setup', { email: 'evil@example.test', password: PW })).status, 409, 'setup cannot run twice');
    assert.equal((await s.call('POST', '/api/auth/setup', { email: 'x@example.test', password: PW }, { origin: 'https://evil.test' })).status, 403, 'other sites refused');
});

test('password sign-in, wrong-password lock-out, sign-out', async (t) => {
    const s = await startServer(t);
    await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW });
    s.clear();
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'boss@example.test', password: 'nope-nope-nope' })).status, 401);
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'nobody@example.test', password: PW })).status, 401, 'unknown email gives the same answer');
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'boss@example.test', password: PW })).status, 200);
    assert.equal((await s.call('GET', '/api/auth/me')).status, 200);
    await s.call('POST', '/api/auth/logout');
    assert.equal((await s.call('GET', '/api/auth/me')).status, 401, 'signed out');
    for (let i = 0; i < 5; i++) await s.call('POST', '/api/auth/login', { email: 'boss@example.test', password: 'wrong-wrong-wrong' });
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'boss@example.test', password: PW })).status, 429, 'locked after repeated wrong passwords');
});

test('invite only: invited email can set a password once; link is single-use; uninvited cannot get in', async (t) => {
    const s = await startServer(t);
    await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW });
    const inv = await (await s.call('POST', '/api/users/invite', { email: 'Sam@Example.test', role: 'user' })).json();
    assert.match(inv.link, /\/invite\/[\w-]{40,}$/);
    assert.equal((await s.call('POST', '/api/users/invite', { email: 'sam@example.test' })).status, 409, 'duplicate invite refused');
    const token = inv.link.split('/invite/')[1];
    s.clear();
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'sam@example.test', password: PW })).status, 401, 'invited but no password yet');
    assert.equal((await (await s.call('GET', `/api/auth/invite/${token}`)).json()).email, 'sam@example.test');
    assert.equal((await s.call('POST', `/api/auth/invite/${token}`, { password: 'short' })).status, 400);
    assert.equal((await s.call('POST', `/api/auth/invite/${token}`, { password: 'sams new password 1' })).status, 200);
    const me = await (await s.call('GET', '/api/auth/me')).json();
    assert.equal(me.role, 'user');
    assert.equal((await s.call('GET', '/api/users')).status, 403, 'a member is not an admin');
    assert.equal((await s.call('GET', `/api/auth/invite/${token}`)).status, 404, 'link used up');
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'stranger@example.test', password: PW })).status, 401);
});

test('sign-in settings: secrets are never sent back, public address is required, cannot lock everyone out', async (t) => {
    const s = await startServer(t);
    await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW });
    assert.equal((await s.call('PUT', '/api/auth/settings', { google: { enabled: true, clientId: 'abc', clientSecret: 'shh' } })).status, 400, 'needs a public address first');
    assert.equal((await s.call('PUT', '/api/auth/settings', { publicUrl: 'http://evil.example.test' })).status, 400, 'plain http refused');
    const ok = await s.call('PUT', '/api/auth/settings', { publicUrl: 'https://tube.example.test/', google: { enabled: true, clientId: 'abc.apps.googleusercontent.com', clientSecret: 'super-secret-value' } });
    assert.equal(ok.status, 200);
    const text = await ok.text();
    assert.ok(!text.includes('super-secret-value'), 'secret not echoed');
    const body = JSON.parse(text);
    assert.equal(body.google.secretSet, true);
    assert.equal(body.redirects.google, 'https://tube.example.test/auth/google/callback');
    assert.ok(!fs.readFileSync(path.join(s.dir, 'db.json'), 'utf8').includes('super-secret-value'), 'secret encrypted on disk');
    assert.equal((await s.call('PUT', '/api/auth/settings', { password: { enabled: false }, google: { enabled: false }, oidc: { enabled: false } })).status, 400, 'at least one method stays on');
    const cfg = await (await s.call('GET', '/api/auth/config')).json();
    assert.equal(cfg.methods.google, true);
    assert.equal(cfg.methods.password, true);
});

test('Google-style sign-in: full code flow with PKCE against a fake provider; uninvited email is refused', async (t) => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
    let idp, issuer, lastNonce, challenge, claimEmail = 'sam@example.test';
    idp = http.createServer((req, res) => {
        const u = new URL(req.url, issuer);
        res.setHeader('Content-Type', 'application/json');
        if (u.pathname === '/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` }));
        if (u.pathname === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
        if (u.pathname === '/token') {
            let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
                const f = new URLSearchParams(b);
                if (f.get('client_secret') !== 'idp-secret' || crypto.createHash('sha256').update(f.get('code_verifier')).digest('base64url') !== challenge) { res.statusCode = 400; return res.end('{}'); }
                const idToken = jwt.sign({ email: claimEmail, email_verified: true, name: 'Sam Member', nonce: lastNonce }, privateKey, { algorithm: 'RS256', keyid: 'k1', issuer, audience: 'cid', expiresIn: 300 });
                res.end(JSON.stringify({ id_token: idToken, access_token: 'x' }));
            }); return;
        }
        res.statusCode = 404; res.end('{}');
    });
    await new Promise((r) => idp.listen(0, '127.0.0.1', r)); t.after(() => idp.close());
    issuer = `http://127.0.0.1:${idp.address().port}`;
    const s = await startServer(t, { AUTH_ALLOW_PRIVATE_OIDC: '1' });   // the fake provider lives on 127.0.0.1
    await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW });
    await s.call('POST', '/api/users/invite', { email: 'sam@example.test', role: 'user' });
    assert.equal((await s.call('PUT', '/api/auth/settings', { publicUrl: s.base, oidc: { enabled: true, name: 'Test SSO', issuer, clientId: 'cid', clientSecret: 'idp-secret' } })).status, 200);
    const cfg = await (await s.call('GET', '/api/auth/config')).json();
    assert.equal(cfg.methods.oidc, 'Test SSO');
    const attempt = async () => {
        s.clear();
        const start = await s.call('GET', '/auth/oidc/start');
        assert.equal(start.status, 302);
        const to = new URL(start.headers.get('location'));
        assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(to.searchParams.get('redirect_uri'), `${s.base}/auth/oidc/callback`);
        lastNonce = to.searchParams.get('nonce'); challenge = to.searchParams.get('code_challenge');
        return { state: to.searchParams.get('state') };
    };
    let { state } = await attempt();
    assert.equal((await s.call('GET', `/auth/oidc/callback?code=abc&state=WRONG`)).status, 400, 'state must match');
    ({ state } = await attempt());
    const done = await s.call('GET', `/auth/oidc/callback?code=abc&state=${state}`);
    assert.equal(done.status, 302, 'invited person signed in');
    const me = await (await s.call('GET', '/api/auth/me')).json();
    assert.equal(me.email, 'sam@example.test');
    claimEmail = 'stranger@example.test';
    ({ state } = await attempt());
    const refused = await s.call('GET', `/auth/oidc/callback?code=abc&state=${state}`);
    assert.equal(refused.status, 400, 'an email that was not invited is refused');
    assert.equal((await s.call('GET', '/api/auth/me')).status, 401);
});

test('SSO provider address cannot point at private or internal networks (SSRF guard)', async (t) => {
    const s = await startServer(t);   // AUTH_ALLOW_PRIVATE_OIDC is NOT set
    await s.call('POST', '/api/auth/setup', { email: 'boss@example.test', password: PW });
    for (const issuer of ['https://127.0.0.1:9', 'https://10.0.0.5', 'https://192.168.55.236', 'https://169.254.169.254', 'https://[::1]', 'https://localhost', 'https://[::ffff:10.0.0.1]', 'http://example.test']) {
        await s.call('PUT', '/api/auth/settings', { publicUrl: 'https://tube.example.test', oidc: { enabled: true, name: 'X', issuer, clientId: 'c', clientSecret: 's' } });
        const start = await s.call('GET', '/auth/oidc/start');
        assert.equal(start.status, 400, `${issuer} must be refused`);
        assert.match(await start.text(), /could not be reached|not switched on/);
    }
    assert.equal((await s.call('GET', '/api/auth/me')).status, 200);
});
