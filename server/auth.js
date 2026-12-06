// Sign-in for MyTube (claude-2, 6 Dec 2026, Daniel #mytube 9881/9883/9887). Cloudflare Access sign-in is gone.
//
// AUTH_MODE=local (default)  People sign in with: email + password, Google, or one other OpenID Connect provider
//                            (Microsoft 365, Authentik, Keycloak...). An admin switches each method on or off in
//                            Settings -> Sign-in. Only INVITED emails can sign in, by any method.
// AUTH_MODE=demo             A demo with made-up data: /demo/signin lists demo people; picking one sets a signed cookie.
//
// Safety rules kept in this file:
//  - sessions are a signed cookie (HttpOnly, SameSite=Lax, Secure on https), carry a per-user session version so a password
//    change or reset signs every device out, and expire after 7 days
//  - the SSO redirect address comes from the admin's saved "public address", never from the Host header
//  - SSO uses the authorisation-code flow with PKCE, a state value and a nonce; the id_token signature, issuer, audience,
//    expiry, nonce and verified email are all checked
//  - the client secrets are stored encrypted (AES-256-GCM, key derived from the server's session secret) and are never sent back
//  - passwords: bcrypt, 10+ characters, wrong-password lock-out per address and per email, same answer for unknown emails
//  - invite and reset links are random, single-use, stored only as a hash, and expire after 7 days
//  - there is no way in without an invitation: first start shows a one-time setup page (works only while there are no users)
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const express = require('express');
const { v4: uuidv4 } = require('uuid');

const MODE = (process.env.AUTH_MODE || 'local').toLowerCase();
if (MODE === 'cloudflare') throw new Error('AUTH_MODE=cloudflare was removed. Use the default (local): set up sign-in in Settings -> Sign-in.');
if (!['local', 'demo'].includes(MODE)) throw new Error(`AUTH_MODE must be "local" or "demo", not "${MODE}"`);

const SESSION_COOKIE = 'mt_session', DEMO_COOKIE = 'mt_demo', OIDC_COOKIE = 'mt_oidc';
const SESSION_MS = 7 * 24 * 3600_000, INVITE_MS = 7 * 24 * 3600_000, OIDC_MS = 10 * 60_000;
const DEMO_PEOPLE = [
    { key: 'admin', email: 'alex.admin@demo.test', name: 'Alex (admin)', role: 'admin' },
    { key: 'viewer', email: 'sam.viewer@demo.test', name: 'Sam (viewer)', role: 'user' },
];
const GOOGLE_ISSUER = 'https://accounts.google.com';
const MIN_PASSWORD = 10, MAX_PASSWORD = 128;
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[^\s@<>"']{2,}$/;

/* ---------- small helpers ---------- */
const sign = (secret, v) => `${v}.${crypto.createHmac('sha256', secret).update(v).digest('base64url')}`;
function unsign(secret, s) {
    const i = String(s || '').lastIndexOf('.');
    if (i < 1) return null;
    const v = s.slice(0, i), mac = Buffer.from(s.slice(i + 1)), want = Buffer.from(sign(secret, v).slice(i + 1));
    return mac.length === want.length && crypto.timingSafeEqual(mac, want) ? v : null;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const unb64 = (s) => { try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch { return null; } };
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const normEmail = (v) => String(v || '').trim().toLowerCase();
const cleanName = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80);
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

/* ---------- encrypted settings ---------- */
const secretKey = (secret) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret), Buffer.from('mytube'), Buffer.from('auth-settings'), 32));
function seal(secret, text) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secretKey(secret), iv);
    const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
function open(secret, sealed) {
    const [v, iv, tag, ct] = String(sealed || '').split('.');
    if (v !== 'v1' || !iv || !tag || !ct) return '';
    try {
        const d = crypto.createDecipheriv('aes-256-gcm', secretKey(secret), Buffer.from(iv, 'base64url'));
        d.setAuthTag(Buffer.from(tag, 'base64url'));
        return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
    } catch { return ''; }
}
const DEFAULT_SETTINGS = () => ({ publicUrl: '', password: { enabled: true }, google: { enabled: false, clientId: '', secret: '' }, oidc: { enabled: false, name: 'Company SSO', issuer: '', clientId: '', secret: '' } });
const mergeSettings = (stored) => {
    const d = DEFAULT_SETTINGS(), s = stored || {};
    return { publicUrl: s.publicUrl || '', password: { ...d.password, ...(s.password || {}) }, google: { ...d.google, ...(s.google || {}) }, oidc: { ...d.oidc, ...(s.oidc || {}) } };
};
const httpsOrLocal = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(x.hostname)); } catch { return false; } };
const cleanBase = (u) => String(u || '').trim().replace(/\/+$/, '');

/* ---------- OIDC discovery and token checks (cached) ---------- */
const disco = new Map(), jwksCache = new Map();
// Calls to the SSO provider go through guardedLookup: any address that is private, loopback, link-local or otherwise reserved is
// refused at connect time (so a DNS answer that changes between the check and the connection cannot slip through), and
// redirects are never followed. Set AUTH_ALLOW_PRIVATE_OIDC=1 only for tests or a provider on your own network.
const blocked = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96]]) blocked.addSubnet(a, n, 'ipv6');
function isBlockedAddress(addr) {
    if (net.isIPv4(addr)) return blocked.check(addr, 'ipv4');
    if (net.isIPv6(addr)) {
        const m = addr.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (m) return blocked.check(m[1], 'ipv4');
        return blocked.check(addr, 'ipv6');
    }
    return true;
}
const allowPrivate = () => process.env.AUTH_ALLOW_PRIVATE_OIDC === '1';
function guardedLookup(hostname, options, cb) {
    dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
        if (err) return cb(err);
        const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: net.isIPv6(addrs) ? 6 : 4 }];
        if (!allowPrivate() && list.some((a) => isBlockedAddress(a.address))) return cb(new Error('That address points at a private or reserved network'));
        if (options?.all) return cb(null, list);
        cb(null, list[0].address, list[0].family);
    });
}
function getJson(url, opts = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        if (!httpsOrLocal(url) && !allowPrivate()) return reject(new Error('The provider address must be https'));
        if (!allowPrivate() && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && isBlockedAddress(u.hostname.replace(/^\[|\]$/g, ''))) return reject(new Error('That address points at a private or reserved network'));
        const lib = u.protocol === 'https:' ? https : http;
        const req = lib.request(u, { method: opts.method || 'GET', headers: opts.headers, lookup: guardedLookup, timeout: 8000 }, (res) => {
            if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return reject(new Error(`${u.host} answered ${res.statusCode}`)); }
            const chunks = []; let size = 0;
            res.on('data', (c) => { size += c.length; if (size > 1_000_000) { req.destroy(new Error('The provider answer is too large')); } else chunks.push(c); });
            res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('The provider answer was not JSON')); } });
        });
        req.on('timeout', () => req.destroy(new Error('The provider took too long')));
        req.on('error', reject);
        if (opts.body) req.write(opts.body);
        req.end();
    });
}
async function discover(issuer) {
    const hit = disco.get(issuer);
    if (hit && Date.now() - hit.at < 3600_000) return hit.doc;
    const doc = await getJson(`${issuer}/.well-known/openid-configuration`);
    if (cleanBase(doc.issuer) !== issuer) throw new Error('The provider reports a different issuer address');
    for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) if (!httpsOrLocal(doc[k])) throw new Error(`The provider's ${k} is not an https address`);
    disco.set(issuer, { at: Date.now(), doc });
    return doc;
}
async function signingKey(doc, kid) {
    let hit = jwksCache.get(doc.jwks_uri);
    const load = async () => { const body = await getJson(doc.jwks_uri); hit = { at: Date.now(), keys: new Map((body.keys || []).filter((k) => k.kid).map((k) => [k.kid, crypto.createPublicKey({ key: k, format: 'jwk' })])) }; jwksCache.set(doc.jwks_uri, hit); };
    if (!hit || Date.now() - hit.at > 3600_000) await load();
    if (!hit.keys.has(kid)) await load();   // keys rotated
    return hit.keys.get(kid) || null;
}

/* ---------- the module ---------- */
function createAuth({ readDb, writeDb, sessionSecret, demoReadonly = false }) {
    const loginFails = new Map();   // key -> { n, until }
    const failKey = (req, email) => [`ip:${req.ip}`, `em:${email}`];
    const locked = (keys) => keys.some((k) => (loginFails.get(k)?.until || 0) > Date.now());
    const noteFail = (keys) => keys.forEach((k) => { const r = loginFails.get(k) || { n: 0, until: 0 }; r.n += 1; if (r.n >= (k.startsWith('ip:') ? 20 : 5)) { r.until = Date.now() + 15 * 60_000; r.n = 0; } loginFails.set(k, r); });
    const clearFails = (keys) => keys.forEach((k) => { if (k.startsWith('em:')) loginFails.delete(k); });
    setInterval(() => { const now = Date.now(); for (const [k, r] of loginFails) if (r.until < now && !r.n) loginFails.delete(k); }, 600_000).unref();

    const settings = () => mergeSettings(readDb().authSettings);
    const publicView = (s) => ({
        publicUrl: s.publicUrl, password: { enabled: s.password.enabled },
        google: { enabled: s.google.enabled, clientId: s.google.clientId, secretSet: !!s.google.secret },
        oidc: { enabled: s.oidc.enabled, name: s.oidc.name, issuer: s.oidc.issuer, clientId: s.oidc.clientId, secretSet: !!s.oidc.secret },
        redirects: { google: s.publicUrl ? `${s.publicUrl}/auth/google/callback` : '', oidc: s.publicUrl ? `${s.publicUrl}/auth/oidc/callback` : '' },
    });
    const providerReady = (s, p) => s.publicUrl && httpsOrLocal(s.publicUrl) && s[p].enabled && s[p].clientId && s[p].secret && (p === 'google' || httpsOrLocal(s.oidc.issuer));

    const cookieOpts = (req, maxAge, path = '/') => ({ httpOnly: true, sameSite: 'lax', secure: !!req.secure, maxAge, path });
    function startSession(req, res, user) {
        const payload = b64({ u: user.id, v: user.sessionVersion || 0, e: Date.now() + SESSION_MS });
        res.cookie(SESSION_COOKIE, sign(sessionSecret, payload), cookieOpts(req, SESSION_MS));
    }

    // Returns the stored user for this request, or null. Demo mode builds (and, unless read-only, stores) the demo person.
    function identify(req) {
        if (MODE === 'demo') {
            const key = unsign(sessionSecret, req.cookies?.[DEMO_COOKIE]);
            const p = DEMO_PEOPLE.find((x) => x.key === key);
            if (!p) return null;
            const db = readDb();
            let user = db.users.find((u) => normEmail(u.email) === p.email);
            if (!user) {
                const id = demoReadonly ? 'demo-' + sha(p.email).slice(0, 16) : uuidv4();
                user = { id, email: p.email, username: p.email.split('@')[0], name: p.name, role: p.role, createdAt: new Date().toISOString() };
                if (!demoReadonly) { db.users.push(user); writeDb(db); }
            }
            return user;
        }
        const raw = unsign(sessionSecret, req.cookies?.[SESSION_COOKIE]);
        const s = raw && unb64(raw);
        if (!s || !(s.e > Date.now())) return null;
        const user = readDb().users.find((u) => u.id === s.u);
        if (!user || user.status === 'invited' || user.disabled || (user.sessionVersion || 0) !== (s.v || 0)) return null;
        return user;
    }
    const authenticate = (req, res, next) => { const u = identify(req); if (!u) return res.status(401).json({ error: 'Sign in required' }); req.user = u; next(); };

    const tokenFor = () => crypto.randomBytes(32).toString('base64url');
    const linkBase = (req) => settings().publicUrl || `${req.protocol}://${req.get('host')}`;

    function register(app) {
        const json = express.json({ limit: '4kb' });
        const sameOrigin = (req, res, next) => {   // browser forms and fetches from our own page only
            const o = req.get('origin');
            if (o && (() => { try { return new URL(o).host !== req.get('host'); } catch { return true; } })()) return res.status(403).json({ error: 'Not allowed from another site' });
            next();
        };
        const needLocal = (req, res, next) => (MODE === 'local' ? next() : res.status(404).json({ error: 'Not available in demo mode' }));
        const adminOnly = (req, res, next) => authenticate(req, res, () => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required' })));
        const safeUser = (u) => ({ id: u.id, email: u.email, name: u.name || '', role: u.role || 'user', status: u.status === 'invited' ? 'invited' : 'active', hasPassword: !!u.passwordHash });

        if (MODE === 'demo') demoRoutes(app);

        app.get('/api/auth/config', (req, res) => {
            const s = settings(), db = readDb();
            res.json({
                mode: MODE, readOnly: demoReadonly, signIn: MODE === 'demo' ? '/demo/signin' : null,
                setupRequired: MODE === 'local' && db.users.length === 0,
                methods: MODE === 'local' ? { password: !!s.password.enabled, google: !!providerReady(s, 'google'), oidc: !!providerReady(s, 'oidc') ? (s.oidc.name || 'Company SSO') : null } : {},
            });
        });

        // ----- first start: create the first admin (only while there are no users) -----
        app.post('/api/auth/setup', needLocal, sameOrigin, json, async (req, res) => {
            const email = normEmail(req.body?.email), pw = String(req.body?.password || '');
            if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
            if (pw.length < MIN_PASSWORD || pw.length > MAX_PASSWORD) return res.status(400).json({ error: `The password needs ${MIN_PASSWORD} to ${MAX_PASSWORD} characters` });
            const hash = await bcrypt.hash(pw, 12);
            const db = readDb();
            if (db.users.length) return res.status(409).json({ error: 'Setup is already done' });
            const user = { id: uuidv4(), email, username: email.split('@')[0], name: cleanName(req.body?.name), role: 'admin', passwordHash: hash, sessionVersion: 0, createdAt: new Date().toISOString() };
            db.users.push(user); writeDb(db);
            startSession(req, res, user);
            res.status(201).json({ ok: true });
        });

        // ----- email + password -----
        app.post('/api/auth/login', needLocal, sameOrigin, json, async (req, res) => {
            const email = normEmail(req.body?.email), pw = String(req.body?.password || '');
            const keys = failKey(req, email);
            if (locked(keys)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes and try again.' });
            const bad = () => { noteFail(keys); return res.status(401).json({ error: 'That email and password do not match' }); };
            if (!settings().password.enabled || !email || pw.length > MAX_PASSWORD) { await bcrypt.compare(pw.slice(0, MAX_PASSWORD), DUMMY_HASH); return bad(); }
            const user = readDb().users.find((u) => normEmail(u.email) === email);
            const ok = await bcrypt.compare(pw, user?.passwordHash || DUMMY_HASH);
            if (!user || !user.passwordHash || user.status === 'invited' || user.disabled || !ok) return bad();
            clearFails(keys); startSession(req, res, user);
            res.json({ ok: true });
        });

        // ----- invitations (admin) and accepting one -----
        app.post('/api/users/invite', needLocal, sameOrigin, json, adminOnly, (req, res) => {
            const email = normEmail(req.body?.email), role = req.body?.role === 'admin' ? 'admin' : 'user';
            if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
            const db = readDb();
            if (db.users.some((u) => normEmail(u.email) === email)) return res.status(409).json({ error: 'That email is already invited or has an account' });
            const token = tokenFor();
            db.users.push({ id: uuidv4(), email, username: email.split('@')[0], name: '', role, status: 'invited', inviteHash: sha(token), inviteExpires: Date.now() + INVITE_MS, sessionVersion: 0, createdAt: new Date().toISOString() });
            writeDb(db);
            res.status(201).json({ link: `${linkBase(req)}/invite/${token}`, expiresInDays: 7 });
        });
        app.post('/api/users/:id/reset-link', needLocal, sameOrigin, json, adminOnly, (req, res) => {
            const db = readDb(), user = db.users.find((u) => u.id === req.params.id);
            if (!user) return res.status(404).json({ error: 'User not found' });
            const token = tokenFor();
            user.inviteHash = sha(token); user.inviteExpires = Date.now() + INVITE_MS; writeDb(db);
            res.json({ link: `${linkBase(req)}/invite/${token}`, expiresInDays: 7 });
        });
        const findInvite = (token) => { const h = sha(String(token || '')); return readDb().users.find((u) => u.inviteHash && u.inviteHash === h && u.inviteExpires > Date.now()); };
        app.get('/api/auth/invite/:token', needLocal, (req, res) => { const u = findInvite(req.params.token); u ? res.json({ email: u.email }) : res.status(404).json({ error: 'This link has expired or was already used. Ask an admin for a new one.' }); });
        app.post('/api/auth/invite/:token', needLocal, sameOrigin, json, async (req, res) => {
            const pw = String(req.body?.password || '');
            if (pw.length < MIN_PASSWORD || pw.length > MAX_PASSWORD) return res.status(400).json({ error: `The password needs ${MIN_PASSWORD} to ${MAX_PASSWORD} characters` });
            const hash = await bcrypt.hash(pw, 12);
            const db = readDb(), h = sha(String(req.params.token || ''));
            const user = db.users.find((u) => u.inviteHash && u.inviteHash === h && u.inviteExpires > Date.now());
            if (!user) return res.status(404).json({ error: 'This link has expired or was already used. Ask an admin for a new one.' });
            user.passwordHash = hash; user.status = 'active'; user.inviteHash = undefined; user.inviteExpires = undefined;
            user.sessionVersion = (user.sessionVersion || 0) + 1;
            if (req.body?.name) user.name = cleanName(req.body.name);
            writeDb(db); startSession(req, res, user);
            res.json({ ok: true });
        });

        // ----- admin: sign-in settings (secrets are write-only) -----
        app.get('/api/auth/settings', needLocal, adminOnly, (req, res) => res.json(publicView(settings())));
        app.put('/api/auth/settings', needLocal, sameOrigin, json, adminOnly, (req, res) => {
            const b = req.body || {}, db = readDb(), cur = mergeSettings(db.authSettings), next = mergeSettings(db.authSettings);
            if (b.publicUrl !== undefined) { next.publicUrl = cleanBase(b.publicUrl); if (next.publicUrl && !httpsOrLocal(next.publicUrl)) return res.status(400).json({ error: 'The public address must start with https:// (http:// is allowed only for localhost)' }); }
            if (b.password) next.password.enabled = !!b.password.enabled;
            if (b.google) { next.google.enabled = !!b.google.enabled; if (b.google.clientId !== undefined) next.google.clientId = String(b.google.clientId).trim().slice(0, 300); if (b.google.clientSecret) next.google.secret = seal(sessionSecret, String(b.google.clientSecret).trim().slice(0, 500)); }
            if (b.oidc) {
                next.oidc.enabled = !!b.oidc.enabled;
                if (b.oidc.name !== undefined) next.oidc.name = cleanName(b.oidc.name).slice(0, 40) || 'Company SSO';
                if (b.oidc.issuer !== undefined) next.oidc.issuer = cleanBase(b.oidc.issuer);
                if (b.oidc.clientId !== undefined) next.oidc.clientId = String(b.oidc.clientId).trim().slice(0, 300);
                if (b.oidc.clientSecret) next.oidc.secret = seal(sessionSecret, String(b.oidc.clientSecret).trim().slice(0, 500));
            }
            for (const p of ['google', 'oidc']) if (next[p].enabled) {
                if (!next.publicUrl) return res.status(400).json({ error: 'Set the public address first: it is used for the redirect address you give to the provider' });
                if (!next[p].clientId || !next[p].secret) return res.status(400).json({ error: `${p === 'google' ? 'Google' : 'Other SSO'} needs a client ID and a client secret` });
                if (p === 'oidc' && !httpsOrLocal(next.oidc.issuer)) return res.status(400).json({ error: 'The SSO provider address must start with https://' });
            }
            if (!next.password.enabled && !next.google.enabled && !next.oidc.enabled) return res.status(400).json({ error: 'Keep at least one sign-in method switched on, or nobody can get in' });
            db.authSettings = next; writeDb(db);
            res.json(publicView(next));
        });

        // ----- Google / other SSO (OpenID Connect, code flow + PKCE) -----
        const provider = async (p) => {
            const s = settings();
            if (!['google', 'oidc'].includes(p) || !providerReady(s, p)) return null;
            const issuer = p === 'google' ? GOOGLE_ISSUER : s.oidc.issuer;
            return { p, issuer, clientId: s[p].clientId, clientSecret: open(sessionSecret, s[p].secret), redirect: `${s.publicUrl}/auth/${p}/callback`, doc: await discover(issuer) };
        };
        const failPage = (res, msg) => res.status(400).type('html').send(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Sign-in</title><body style="font:16px system-ui;background:#faf8f4;color:#26231f;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:420px;background:#fff;border:1px solid #e6ddd0;border-radius:22px;padding:32px"><h1 style="margin:0 0 8px;font-size:22px">Could not sign you in</h1><p style="color:#756d62">${msg.replace(/[&<>"']/g, '')}</p><p><a href="/" style="color:#b94a35;font-weight:600">Back to sign in</a></p></main>`);
        app.get('/auth/:p/start', needLocal, async (req, res) => {
            try {
                const pr = await provider(req.params.p);
                if (!pr) return failPage(res, 'This sign-in method is not switched on.');
                const state = tokenFor(), nonce = tokenFor(), verifier = crypto.randomBytes(48).toString('base64url');
                res.cookie(OIDC_COOKIE, sign(sessionSecret, b64({ p: pr.p, s: state, n: nonce, v: verifier, e: Date.now() + OIDC_MS })), cookieOpts(req, OIDC_MS, '/auth'));
                const q = new URLSearchParams({ response_type: 'code', client_id: pr.clientId, redirect_uri: pr.redirect, scope: 'openid email profile', state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
                res.redirect(`${pr.doc.authorization_endpoint}${pr.doc.authorization_endpoint.includes('?') ? '&' : '?'}${q}`);
            } catch (e) { console.warn('SSO start failed:', e.message); failPage(res, 'The sign-in provider could not be reached. Try again, or ask an admin.'); }
        });
        app.get('/auth/:p/callback', needLocal, async (req, res) => {
            res.clearCookie(OIDC_COOKIE, { path: '/auth' });
            try {
                const raw = unsign(sessionSecret, req.cookies?.[OIDC_COOKIE]), st = raw && unb64(raw);
                if (!st || !(st.e > Date.now()) || st.p !== req.params.p || !req.query.state || String(req.query.state) !== st.s) return failPage(res, 'That sign-in attempt expired or did not start here. Please try again.');
                if (req.query.error || !req.query.code) return failPage(res, 'The provider did not complete the sign-in.');
                const pr = await provider(req.params.p);
                if (!pr) return failPage(res, 'This sign-in method is not switched on.');
                const tok = await getJson(pr.doc.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: pr.redirect, client_id: pr.clientId, client_secret: pr.clientSecret, code_verifier: st.v }).toString() });
                const head = jwt.decode(tok.id_token || '', { complete: true })?.header;
                const key = head?.kid && await signingKey(pr.doc, head.kid);
                if (!key) throw new Error('unknown signing key');
                const claims = jwt.verify(tok.id_token, key, { algorithms: ['RS256', 'ES256'], audience: pr.clientId, issuer: pr.issuer });
                if (claims.nonce !== st.n) throw new Error('nonce mismatch');
                const email = normEmail(claims.email);
                if (!EMAIL_RE.test(email) || claims.email_verified === false || claims.email_verified === 'false') return failPage(res, 'The provider did not give a verified email address.');
                const db = readDb(), user = db.users.find((u) => normEmail(u.email) === email);
                if (!user || user.disabled) return failPage(res, 'That email has not been invited. Ask an admin to invite you first.');
                if (user.status === 'invited') { user.status = 'active'; user.inviteHash = undefined; user.inviteExpires = undefined; }
                if (!user.name && claims.name) user.name = cleanName(claims.name);
                writeDb(db); startSession(req, res, user);
                res.redirect('/');
            } catch (e) { console.warn('SSO callback refused:', e.message); failPage(res, 'The sign-in could not be checked. Please try again, or ask an admin.'); }
        });

        app.post('/api/auth/logout', (req, res) => { res.clearCookie(SESSION_COOKIE); res.clearCookie(DEMO_COOKIE); res.json({ message: 'Logged out' }); });
    }

    function demoRoutes(app) {
        const page = (body) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MyTube demo</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf8f4;color:#26231f;font:16px system-ui,sans-serif}main{width:min(420px,92vw)}h1{margin:0 0 6px}p{color:#756d62;margin:0 0 20px}
button{display:block;width:100%;text-align:left;margin:0 0 10px;padding:16px 18px;border-radius:14px;border:1.5px solid #e6ddd0;background:#fff;color:#26231f;font:inherit;cursor:pointer}button:hover{border-color:#b94a35}button small{display:block;color:#756d62;margin-top:2px}</style></head><body><main>${body}</main></body></html>`;
        app.get('/demo/signin', (req, res) => {
            res.set('Cache-Control', 'no-store').send(page(`<h1>MyTube demo</h1><p>Made-up videos. Pick who to be:</p>
${demoReadonly ? '<p><b>Public read-only demo:</b> browse and watch only. Uploads and changes are switched off.</p>' : ''}
<form method="post" action="/demo/signin">${DEMO_PEOPLE.map((p) => `<button name="who" value="${p.key}">${p.name}<small>${demoReadonly ? (p.role === 'admin' ? 'Sees the admin view (read-only here)' : 'Sees the viewer view') : p.role === 'admin' ? 'Can upload, edit, delete and manage users' : 'Can watch and upload'}</small></button>`).join('')}</form>`));
        });
        app.post('/demo/signin', express.urlencoded({ extended: false, limit: '1kb' }), (req, res) => {
            const p = DEMO_PEOPLE.find((x) => x.key === req.body?.who);
            if (!p) return res.redirect('/demo/signin');
            res.cookie(DEMO_COOKIE, sign(sessionSecret, p.key), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 8 * 3600_000 });
            res.redirect('/');
        });
    }

    return { identify, authenticate, register, normEmail };
}

module.exports = { MODE, createAuth, SESSION_COOKIE, DEMO_COOKIE, _sign: sign, _unsign: unsign, _seal: seal, _open: open };
