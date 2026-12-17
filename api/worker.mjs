/*
 * Guava Chess — accounts and sync (DECISIONS D27-D29).
 *
 * A Cloudflare Worker on guavachess.com/api/*, with one D1 database
 * (api/schema.sql). It stores who a player is (passkeys) and their game
 * records (web/records.js). No chess runs here, and nothing else is kept:
 * no email, no IP addresses, no analytics.
 *
 *   POST /api/register/options  { name }            → WebAuthn creation options
 *   POST /api/register/verify   { challengeId, credential, identity } → { token, account }
 *   POST /api/login/options     {}                  → WebAuthn request options
 *   POST /api/login/verify      { challengeId, credential } → { token, account }
 *   GET  /api/me                                    → { account }
 *   POST /api/sync              { cursor, records, game? } → { cursor, records, more, game, identity }
 *   POST /api/passkey/options {}                  → creation options for another passkey
 *   POST /api/passkey/verify  { challengeId, credential } → { passkeys }
 *   POST /api/recovery          {}                  → { code } (new recovery code; the old one stops working)
 *   POST /api/recover           { code }            → { token, account, code } (sign in; the code is replaced)
 *   POST /api/name              { name }            → { account } (rename)
 *   POST /api/logout
 *   DELETE /api/account                             (deletes everything)
 *   GET  /api/admin                                 → players, games and levels (owner only, D55)
 *   GET  /api/admin/player?u=username               → { name, identity, records } (owner only, D55)
 *
 * Passkeys are verified with WebCrypto only: browsers hand us the public
 * key as SubjectPublicKeyInfo (AuthenticatorAttestationResponse
 * .getPublicKey()) and the authenticator data, so no CBOR parsing and no
 * dependencies. Attestation is "none": we trust the platform, as most
 * sites do.
 *
 * Everything else (static files) is served by the assets binding; the
 * Worker runs only for /api/* (wrangler.jsonc run_worker_first).
 */

const LIMITS = { body: 2 * 1024 * 1024, records: 200, record: 64 * 1024, page: 300, name: 24, diag: 24 * 1024, diagPerInstall: 300 };
const DIAG_KEEP_MS = 30 * 24 * 3600 * 1000;
const CHALLENGE_MS = 5 * 60 * 1000;
const enc = new TextEncoder();

// ---------- small helpers ----------

export function b64url(bytes) {
  let s = '';
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function random(n) { const u = new Uint8Array(n); crypto.getRandomValues(u); return u; }
async function sha256(data) { return new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data)); }
function hex(u) { return Array.from(u, (b) => b.toString(16).padStart(2, '0')).join(''); }
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

function origins(env) { return String(env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean); }

function cors(request, env) {
  const o = request.headers.get('Origin');
  const allowed = origins(env).concat(String(env.APP_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));
  if (!o || allowed.indexOf(o) < 0) return {};
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE', Vary: 'Origin' };
}

function json(data, status, extra) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, extra || {}) });
}

async function body(request) {
  const len = +(request.headers.get('Content-Length') || 0);
  if (len > LIMITS.body) fail(413, 'too large');
  const text = await request.text();
  if (text.length > LIMITS.body) fail(413, 'too large');
  try { return text ? JSON.parse(text) : {}; } catch (e) { fail(400, 'bad json'); }
}

// ---------- WebAuthn ----------

// clientDataJSON: type, challenge and origin must be what we asked for.
async function checkClientData(env, clientDataB64, type, challenge) {
  const raw = unb64url(clientDataB64);
  let cd;
  try { cd = JSON.parse(new TextDecoder().decode(raw)); } catch (e) { fail(400, 'bad client data'); }
  if (cd.type !== type) fail(400, 'wrong type');
  if (cd.challenge !== challenge) fail(400, 'wrong challenge');
  if (origins(env).indexOf(cd.origin) < 0) fail(400, 'wrong origin');
  return raw;
}

// Authenticator data: rpIdHash (32) | flags (1) | signCount (4) | ...
async function checkAuthData(env, authB64) {
  const a = unb64url(authB64);
  if (a.length < 37) fail(400, 'short authenticator data');
  if (!same(a.subarray(0, 32), await sha256(env.RP_ID))) fail(400, 'wrong rp');
  const flags = a[32];
  if (!(flags & 0x01)) fail(400, 'user not present');
  const count = ((a[33] << 24) >>> 0) + (a[34] << 16) + (a[35] << 8) + a[36];
  return { bytes: a, flags, count };
}

function importKey(spki, alg) {
  if (alg === -7) return crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  if (alg === -257) return crypto.subtle.importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  fail(400, 'unsupported algorithm');
}

// WebAuthn ES256 signatures are DER; WebCrypto wants r||s, 32 bytes each.
export function derToRaw(der) {
  if (der[0] !== 0x30) fail(400, 'bad signature');
  let i = 2;
  if (der[1] & 0x80) i = 2 + (der[1] & 0x7f);
  const out = new Uint8Array(64);
  for (let k = 0; k < 2; k++) {
    if (der[i] !== 0x02) fail(400, 'bad signature');
    let len = der[i + 1], start = i + 2;
    while (len > 32 && der[start] === 0) { start++; len--; }
    if (len > 32) fail(400, 'bad signature');
    out.set(der.subarray(start, start + len), k * 32 + (32 - len));
    i = i + 2 + der[i + 1];
  }
  return out;
}

async function newChallenge(env, kind, account) {
  const id = b64url(random(12)), challenge = b64url(random(32));
  await env.DB.prepare('DELETE FROM challenges WHERE expires < ?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO challenges (id, challenge, kind, account, expires) VALUES (?, ?, ?, ?, ?)')
    .bind(id, challenge, kind, account || null, Date.now() + CHALLENGE_MS).run();
  return { id, challenge };
}

async function takeChallenge(env, id, kind) {
  const row = await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind(String(id || '')).first();
  if (!row || row.kind !== kind || row.expires < Date.now()) fail(400, 'challenge expired');
  await env.DB.prepare('DELETE FROM challenges WHERE id = ?').bind(row.id).run();
  return row;
}

async function newSession(env, account) {
  const token = b64url(random(32));
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (hash, account, created, seen) VALUES (?, ?, ?, ?)').bind(hex(await sha256(token)), account, now, now).run();
  return token;
}

async function sessionAccount(env, request) {
  const h = request.headers.get('Authorization') || '';
  const m = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(h);
  if (!m) fail(401, 'sign in');
  const hash = hex(await sha256(m[1]));
  const s = await env.DB.prepare('SELECT account FROM sessions WHERE hash = ?').bind(hash).first();
  if (!s) fail(401, 'sign in');
  const a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(s.account).first();
  if (!a) fail(401, 'sign in');
  await env.DB.prepare('UPDATE sessions SET seen = ? WHERE hash = ?').bind(Date.now(), hash).run();
  return { account: a, hash };
}

function publicAccount(a) { return { id: a.id, name: a.name, username: a.handle ? a.name : null, profile: a.profile, identity: JSON.parse(a.identity), recovery: !!a.recovery }; }

// ---------- routes ----------

// ---------- usernames (D42) ----------
// 3-20 letters, digits or underscores, starting with a letter; unique
// across all players whatever the case.
const RESERVED = new Set(['admin', 'administrator', 'guava', 'guavachess', 'strawberryguava', 'support', 'help', 'root', 'system', 'moderator', 'mod', 'staff', 'official', 'null', 'undefined', 'anonymous', 'guest', 'player', 'you', 'me', 'api', 'www']);
function usernameProblem(u) {
  if (!/^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(u)) return u.length < 3 ? 'too short' : u.length > 20 ? 'too long' : 'letters, digits and _ only, starting with a letter';
  if (RESERVED.has(u.toLowerCase())) return 'taken';
  return null;
}
async function usernameFree(env, u, except) {
  const row = await env.DB.prepare('SELECT id FROM accounts WHERE handle = ?').bind(u.toLowerCase()).first();
  return !row || row.id === except;
}
async function checkUsername(env, u, except) {
  u = String(u || '').trim();
  const p = usernameProblem(u);
  if (p === 'taken') fail(409, 'taken');
  if (p) fail(400, p);
  if (!(await usernameFree(env, u, except))) fail(409, 'taken');
  return u;
}
async function usernameStatus(env, u) {
  u = String(u || '').trim();
  const p = usernameProblem(u);
  if (p) return { username: u, available: false, reason: p };
  return { username: u, available: await usernameFree(env, u), reason: null };
}
function uniqueViolation(e) { return /UNIQUE|constraint/i.test(String(e && e.message || e)); }

async function registerOptions(env, req) {
  const name = await checkUsername(env, req.name);
  const accountId = b64url(random(16));
  const c = await newChallenge(env, 'register', accountId);
  return {
    challengeId: c.id,
    publicKey: {
      challenge: c.challenge,
      rp: { id: env.RP_ID, name: 'Guava Chess' },
      user: { id: accountId, name: name, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      attestation: 'none',
      timeout: CHALLENGE_MS
    }
  };
}

function cleanIdentity(identity, name) {
  if (!identity || typeof identity.id !== 'string' || identity.id.length > 64) fail(400, 'bad profile');
  const out = { id: identity.id, name: String(name).slice(0, LIMITS.name), created: +identity.created || Date.now() };
  if (identity.base && typeof identity.base === 'object') {
    const b = JSON.stringify(identity.base);
    if (b.length > LIMITS.record) fail(400, 'bad profile');
    out.base = JSON.parse(b);
  }
  return out;
}

// Check a new passkey from navigator.credentials.create().
async function newPasskey(env, cr, challenge) {
  await checkClientData(env, cr.clientDataJSON, 'webauthn.create', challenge);
  const ad = await checkAuthData(env, cr.authenticatorData);
  if (!(ad.flags & 0x40)) fail(400, 'no credential data');
  const alg = +cr.publicKeyAlgorithm;
  const spki = unb64url(cr.publicKey);
  await importKey(spki, alg); // throws on a malformed key
  const credId = String(cr.id || '');
  if (!/^[A-Za-z0-9_-]{16,1400}$/.test(credId)) fail(400, 'bad credential id');
  return { id: credId, spki: b64url(spki), alg, count: ad.count };
}

function insertPasskey(env, account, pk) {
  return env.DB.prepare('INSERT INTO passkeys (id, account, spki, alg, sign_count, created) VALUES (?, ?, ?, ?, ?, ?)').bind(pk.id, account, pk.spki, pk.alg, pk.count, Date.now());
}

async function registerVerify(env, req) {
  const ch = await takeChallenge(env, req.challengeId, 'register');
  const pk = await newPasskey(env, req.credential || {}, ch.challenge);
  const name = await checkUsername(env, req.name);
  const identity = cleanIdentity(req.identity, name);
  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO accounts (id, name, profile, identity, created, handle) VALUES (?, ?, ?, ?, ?, ?)').bind(ch.account, name, identity.id, JSON.stringify(identity), now, name.toLowerCase()),
      insertPasskey(env, ch.account, pk)
    ]);
  } catch (e) { if (uniqueViolation(e)) fail(409, 'taken'); throw e; }
  const a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(ch.account).first();
  const code = await setRecovery(env, a.id);
  return { token: await newSession(env, a.id), account: publicAccount(a), code };
}

// Another passkey for a signed-in account: a second device or another
// ecosystem (an iPhone account used on a Windows PC, say).
async function addOptions(env, a) {
  const c = await newChallenge(env, 'add', a.id);
  const have = await env.DB.prepare('SELECT id FROM passkeys WHERE account = ?').bind(a.id).all();
  return {
    challengeId: c.id,
    publicKey: {
      challenge: c.challenge,
      rp: { id: env.RP_ID, name: 'Guava Chess' },
      user: { id: a.id, name: a.name, displayName: a.name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      excludeCredentials: (have.results || []).map((r) => ({ type: 'public-key', id: r.id })),
      attestation: 'none',
      timeout: CHALLENGE_MS
    }
  };
}

async function addVerify(env, a, req) {
  const ch = await takeChallenge(env, req.challengeId, 'add');
  if (ch.account !== a.id) fail(400, 'challenge expired');
  const pk = await newPasskey(env, req.credential || {}, ch.challenge);
  if (await env.DB.prepare('SELECT id FROM passkeys WHERE id = ?').bind(pk.id).first()) fail(409, 'passkey already added');
  await insertPasskey(env, a.id, pk).run();
  return { passkeys: await passkeyCount(env, a.id) };
}

async function passkeyCount(env, account) {
  return (await env.DB.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE account = ?').bind(account).first()).n;
}

async function loginOptions(env) {
  const c = await newChallenge(env, 'login');
  return { challengeId: c.id, publicKey: { challenge: c.challenge, rpId: env.RP_ID, userVerification: 'preferred', timeout: CHALLENGE_MS, allowCredentials: [] } };
}

async function loginVerify(env, req) {
  const ch = await takeChallenge(env, req.challengeId, 'login');
  const cr = req.credential || {};
  const pk = await env.DB.prepare('SELECT * FROM passkeys WHERE id = ?').bind(String(cr.id || '')).first();
  if (!pk) fail(401, 'unknown passkey');
  const cdRaw = await checkClientData(env, cr.clientDataJSON, 'webauthn.get', ch.challenge);
  const ad = await checkAuthData(env, cr.authenticatorData);
  const signed = new Uint8Array(ad.bytes.length + 32);
  signed.set(ad.bytes, 0); signed.set(await sha256(cdRaw), ad.bytes.length);
  const key = await importKey(unb64url(pk.spki), pk.alg);
  let sig = unb64url(cr.signature);
  const algo = pk.alg === -7 ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5' };
  if (pk.alg === -7) sig = derToRaw(sig);
  if (!(await crypto.subtle.verify(algo, key, sig, signed))) fail(401, 'bad signature');
  // A counter that goes backwards means a cloned authenticator. Synced
  // passkeys (iCloud Keychain) always report 0, which is fine.
  if (pk.sign_count > 0 && ad.count <= pk.sign_count) fail(401, 'passkey counter');
  await env.DB.prepare('UPDATE passkeys SET sign_count = ? WHERE id = ?').bind(ad.count, pk.id).run();
  const a = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(pk.account).first();
  if (!a) fail(401, 'unknown account');
  return { token: await newSession(env, a.id), account: publicAccount(a) };
}

function validRecord(r, profile) {
  return r && typeof r === 'object' && r.v === 1 && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 64 &&
    r.profile === profile && typeof r.ended === 'number' && isFinite(r.ended);
}

async function sync(env, a, req) {
  const recs = Array.isArray(req.records) ? req.records : [];
  if (recs.length > LIMITS.records) fail(413, 'too many records');
  const stmts = [];
  recs.forEach((r) => {
    if (!validRecord(r, a.profile)) return;
    const body = JSON.stringify(r);
    if (body.length > LIMITS.record) return;
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO records (account, id, ended, body) VALUES (?, ?, ?, ?)').bind(a.id, r.id, r.ended, body));
  });
  // The game in progress: the newest one wins.
  const g = req.game;
  if (g && typeof g.at === 'number' && (!a.game_at || g.at > a.game_at)) {
    const gb = g.body == null ? null : JSON.stringify(g.body);
    if (gb && gb.length > LIMITS.record * 2) fail(413, 'game too large');
    stmts.push(env.DB.prepare('UPDATE accounts SET game = ?, game_at = ? WHERE id = ?').bind(gb, g.at, a.id));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const cursor = Math.max(0, +req.cursor || 0);
  const rows = await env.DB.prepare('SELECT seq, body FROM records WHERE account = ? AND seq > ? ORDER BY seq LIMIT ?').bind(a.id, cursor, LIMITS.page + 1).all();
  const list = rows.results || [];
  const more = list.length > LIMITS.page;
  const page = list.slice(0, LIMITS.page);
  const fresh = await env.DB.prepare('SELECT game, game_at, identity FROM accounts WHERE id = ?').bind(a.id).first();
  return {
    cursor: page.length ? page[page.length - 1].seq : cursor,
    records: page.map((x) => JSON.parse(x.body)),
    more,
    identity: JSON.parse(fresh.identity),
    game: fresh.game_at ? { at: fresh.game_at, body: fresh.game ? JSON.parse(fresh.game) : null } : null
  };
}

// ---------- admin (D55) ----------
// Only the accounts listed in env.ADMINS (account ids, not usernames: a
// username can be given up and taken by someone else) may read this.
function isAdmin(env, a) {
  return String(env.ADMINS || '').split(',').map((s) => s.trim()).filter(Boolean).indexOf(a.id) >= 0;
}

async function admin(env, a) {
  if (!isAdmin(env, a)) fail(403, 'not allowed');
  const rows = await env.DB.prepare(
    "SELECT a.id, a.name, a.handle, a.created, " +
    // The level after the player's latest game, stamped on the record by
    // their device (records.elo); older games have none until the next one.
    "(SELECT json_extract(r.body, '$.elo') FROM records r WHERE r.account = a.id AND json_extract(r.body, '$.elo.value') IS NOT NULL ORDER BY r.ended DESC LIMIT 1) AS elo, " +
    "(SELECT MAX(r.ended) FROM records r WHERE r.account = a.id AND json_extract(r.body, '$.elo.value') IS NOT NULL) AS elo_at, " +
    "(SELECT COUNT(*) FROM records r WHERE r.account = a.id AND json_extract(r.body, '$.abandoned') IS NOT 1 AND json_extract(r.body, '$.external') IS NULL AND json_extract(r.body, '$.replay') IS NULL) AS played, " +
    "(SELECT COUNT(*) FROM records r WHERE r.account = a.id AND json_extract(r.body, '$.external') IS NOT NULL) AS imported, " +
    "(SELECT COUNT(*) FROM records r WHERE r.account = a.id AND json_extract(r.body, '$.abandoned') IS 1) AS abandoned, " +
    "(SELECT MAX(ended) FROM records r WHERE r.account = a.id) AS last_game, " +
    "(SELECT MAX(seen) FROM sessions s WHERE s.account = a.id) AS seen " +
    'FROM accounts a ORDER BY a.created').all();
  const players = (rows.results || []).map((r) => ({
    name: r.name, username: r.handle ? r.name : null, created: r.created,
    played: r.played, imported: r.imported, abandoned: r.abandoned, lastGame: r.last_game, seen: r.seen,
    elo: r.elo ? JSON.parse(r.elo) : null, eloAt: r.elo_at,
    you: r.id === a.id
  }));
  const diag = await env.DB.prepare('SELECT COUNT(DISTINCT install) AS installs, COUNT(*) AS games FROM diag WHERE at > ?').bind(Date.now() - 7 * 864e5).first();
  return {
    players,
    totals: { players: players.length, played: players.reduce((s, p) => s + p.played, 0), imported: players.reduce((s, p) => s + p.imported, 0) },
    week: { installs: diag ? diag.installs : 0, games: diag ? diag.games : 0 }
  };
}

// One player's game records, so the admin page can graph their level from
// every game (report.js history), not only games stamped since D55.
async function adminPlayer(env, a, handle) {
  if (!isAdmin(env, a)) fail(403, 'not allowed');
  const p = await env.DB.prepare('SELECT id, name, profile, identity FROM accounts WHERE handle = ?').bind(String(handle || '').toLowerCase()).first();
  if (!p) fail(404, 'no such player');
  const rows = await env.DB.prepare('SELECT body FROM records WHERE account = ? ORDER BY ended DESC LIMIT 3000').bind(p.id).all();
  return { name: p.name, identity: JSON.parse(p.identity), records: (rows.results || []).map((r) => JSON.parse(r.body)).reverse() };
}

// Recovery codes (D35): 20 characters from an alphabet without look-alikes
// (100 bits), shown once, stored only as a hash. They let a player who lost
// every passkey back in; using one replaces it.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  const r = random(20);
  let s = '';
  for (let i = 0; i < 20; i++) s += CODE_ALPHABET[r[i] & 31] + (i % 5 === 4 && i < 19 ? '-' : '');
  return s;
}
function normalCode(code) { return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
async function codeHash(code) { return hex(await sha256('guava-recovery:' + normalCode(code))); }

async function setRecovery(env, accountId) {
  const code = newCode();
  await env.DB.prepare('UPDATE accounts SET recovery = ? WHERE id = ?').bind(await codeHash(code), accountId).run();
  return code;
}

async function recover(env, req) {
  if (normalCode(req.code).length !== 20) fail(400, 'that code is not complete');
  const a = await env.DB.prepare('SELECT * FROM accounts WHERE recovery = ?').bind(await codeHash(req.code)).first();
  if (!a) fail(401, 'that code did not match an account');
  const code = await setRecovery(env, a.id);
  return { token: await newSession(env, a.id), account: publicAccount(a), code };
}

async function rename(env, a, req) {
  const name = await checkUsername(env, req.name, a.id);
  const ident = JSON.parse(a.identity);
  ident.name = name;
  try {
    await env.DB.prepare('UPDATE accounts SET name = ?, identity = ?, handle = ? WHERE id = ?').bind(name, JSON.stringify(ident), name.toLowerCase(), a.id).run();
  } catch (e) { if (uniqueViolation(e)) fail(409, 'taken'); throw e; }
  return { account: publicAccount(await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(a.id).first()) };
}

async function deleteAccount(env, a) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE account = ?').bind(a.id),
    env.DB.prepare('DELETE FROM passkeys WHERE account = ?').bind(a.id),
    env.DB.prepare('DELETE FROM sessions WHERE account = ?').bind(a.id),
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(a.id)
  ]);
  return { deleted: true };
}

// ---------- anonymous diagnostics (D39) ----------
// Every install sends each game's technical log, signed in or not. No
// account, no IP address, no cookies: a random install id the device made,
// the game's id and its log. One row per game, replaced as the game goes on.
async function diagUpload(env, request, req) {
  if (!cors(request, env)['Access-Control-Allow-Origin']) fail(403, 'origin');
  const install = String(req.install || '');
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(install)) fail(400, 'bad install');
  const game = Math.floor(+req.game);
  if (!(game > 1.6e12 && game < Date.now() + 864e5)) fail(400, 'bad game');
  const d = req.diag;
  if (!d || typeof d !== 'object' || !Array.isArray(d.ev)) fail(400, 'bad diag');
  const flags = (Array.isArray(d.flags) ? d.flags : []).map(String).filter((f) => /^[a-z]{1,12}$/.test(f)).slice(0, 12).join(',');
  const out = { v: +d.v || 1, ua: String(d.ua || '').slice(0, 40), ev: d.ev.slice(-160), n: +req.n || 0, over: req.over ? String(req.over).slice(0, 16) : null, ver: String(req.ver || '').slice(0, 16) };
  const text = JSON.stringify(out);
  if (text.length > LIMITS.diag) fail(413, 'too large');
  const now = Date.now();
  const have = await env.DB.prepare('SELECT COUNT(*) AS n FROM diag WHERE install = ?').bind(install).first();
  if (have && have.n >= LIMITS.diagPerInstall) {
    const row = await env.DB.prepare('SELECT 1 AS x FROM diag WHERE install = ? AND game = ?').bind(install, game).first();
    if (!row) return { ok: true, kept: false };
  }
  await env.DB.prepare('INSERT INTO diag (install, game, at, flags, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT (install, game) DO UPDATE SET at = excluded.at, flags = excluded.flags, body = excluded.body')
    .bind(install, game, now, flags, text).run();
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM diag WHERE at < ?').bind(now - DIAG_KEEP_MS).run();
  return { ok: true, kept: true };
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const h = cors(request, env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  try {
    let out;
    if (request.method === 'POST' && path === '/api/register/options') out = await registerOptions(env, await body(request));
    else if (request.method === 'POST' && path === '/api/register/verify') out = await registerVerify(env, await body(request));
    else if (request.method === 'POST' && path === '/api/login/options') out = await loginOptions(env);
    else if (request.method === 'POST' && path === '/api/login/verify') out = await loginVerify(env, await body(request));
    else if (request.method === 'GET' && path === '/api/me') { const s = await sessionAccount(env, request); out = { account: publicAccount(s.account), passkeys: await passkeyCount(env, s.account.id) }; }
    else if (request.method === 'POST' && path === '/api/sync') { const s = await sessionAccount(env, request); out = await sync(env, s.account, await body(request)); }
    else if (request.method === 'POST' && path === '/api/passkey/options') out = await addOptions(env, (await sessionAccount(env, request)).account);
    else if (request.method === 'POST' && path === '/api/passkey/verify') { const s = await sessionAccount(env, request); out = await addVerify(env, s.account, await body(request)); }
    else if (request.method === 'POST' && path === '/api/recovery') out = { code: await setRecovery(env, (await sessionAccount(env, request)).account.id) };
    else if (request.method === 'POST' && path === '/api/recover') out = await recover(env, await body(request));
    else if (request.method === 'POST' && path === '/api/name') out = await rename(env, (await sessionAccount(env, request)).account, await body(request));
    else if (request.method === 'POST' && path === '/api/logout') { const s = await sessionAccount(env, request); await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(s.hash).run(); out = { ok: true }; }
    else if (request.method === 'GET' && path === '/api/username') out = await usernameStatus(env, url.searchParams.get('u'));
    else if (request.method === 'POST' && path === '/api/diag') out = await diagUpload(env, request, await body(request));
    else if (request.method === 'GET' && path === '/api/admin/player') out = await adminPlayer(env, (await sessionAccount(env, request)).account, url.searchParams.get('u'));
    else if (request.method === 'GET' && path === '/api/admin') out = await admin(env, (await sessionAccount(env, request)).account);
    else if (request.method === 'DELETE' && path === '/api/account') out = await deleteAccount(env, (await sessionAccount(env, request)).account);
    else fail(404, 'not found');
    return json(out, 200, h);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status, h);
    return json({ error: 'server error' }, 500, h);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  }
};
