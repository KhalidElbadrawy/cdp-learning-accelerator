// Accounts, sign-in sessions, permissions and the audit log, stored in the same Postgres database as
// the initiatives. Active whenever the server has DATABASE_URL.
//
// Roles
//   admin   everything, plus the admin panel (accounts, limits, audit log)
//   member  the whole tool by default; the admin can restrict create, edit, delete/restore, Rafeeq,
//           a daily Rafeeq limit, all or only own initiatives, and an access end date
//   vendor  the whole tool (same limits as a member), but only ever sees initiatives they created.
//           Needs a senior reviewer: their Design Document is reviewed by that person, then approved
//           by the team lead (admin). Vendors never review, approve or use the admin panel.
//
// First start creates AD-001 (admin) and TM-001..TM-003 (team members). The admin's first password
// comes from ADMIN_INITIAL_PASSWORD and must be changed at first sign-in. Members start "not set up"
// until the admin issues each a one-time temporary password.
//
// Security notes (OWASP ASVS): passwords hashed with scrypt N=2^14 r=8 p=5 (an OWASP-listed setting)
// and a per-user salt; session tokens are 256-bit random values stored only as SHA-256 hashes;
// sessions end after 4 hours idle or 12 hours in total; 5 wrong passwords lock an account for 15
// minutes; sign-in failures never say whether the username exists.
import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 5, keylen: 32, maxmem: 64 * 1024 * 1024 };
const IDLE_MS = 4 * 3600 * 1000, ABSOLUTE_MS = 12 * 3600 * 1000, TOUCH_MS = 5 * 60 * 1000;
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;
export const ROLES = ['admin', 'member', 'vendor'];
export const PERMS = ['create', 'edit', 'delete', 'rafeeq'];
const DEFAULT_PERMS = { create: true, edit: true, delete: true, rafeeq: true };
const COMMON = new Set(['password', 'password1', 'password123', '123456789012', 'qwertyuiopas', 'welcome12345', 'changeme1234', 'letmein12345', 'administrator', 'p@ssw0rd1234']);

export const AUTH_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS users (
     id                  text PRIMARY KEY,
     username            text NOT NULL UNIQUE,
     display_name        text NOT NULL,
     role                text NOT NULL CHECK (role IN ('admin', 'member')),
     status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'disabled')),
     password_hash       text,
     must_change         boolean NOT NULL DEFAULT true,
     permissions         jsonb NOT NULL DEFAULT '{}',
     scope               text NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'own')),
     rafeeq_daily_limit  integer CHECK (rafeeq_daily_limit >= 0),
     expires_at          date,
     failed_attempts     integer NOT NULL DEFAULT 0,
     locked_until        timestamptz,
     created_at          timestamptz NOT NULL DEFAULT now(),
     last_login_at       timestamptz
   )`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash  text PRIMARY KEY,
     user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at  timestamptz NOT NULL DEFAULT now(),
     last_seen   timestamptz NOT NULL DEFAULT now(),
     ip          text,
     user_agent  text
   )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
     seq      bigserial PRIMARY KEY,
     at       timestamptz NOT NULL DEFAULT now(),
     user_id  text,
     action   text NOT NULL,
     target   text,
     detail   jsonb,
     ip       text
   )`,
  `CREATE TABLE IF NOT EXISTS rafeeq_usage (
     user_id  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     day      date NOT NULL,
     count    integer NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, day)
   )`,
  // Junior team members have a reviewer who checks their gate submissions before the approver.
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS reviewer_id text`,
  // Vendor accounts.
  `ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`,
  `ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'member', 'vendor'))`
];

// ---- passwords ----
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem }, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, key] = parts;
  const want = Buffer.from(key, 'base64');
  const got = await new Promise((res, rej) => crypto.scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem }, (e, k) => (e ? rej(e) : res(k))));
  return crypto.timingSafeEqual(want, got);
}
let DUMMY = null;   // compared against for unknown usernames, so timing does not reveal them

export function passwordProblem(pw, username) {
  if (typeof pw !== 'string' || pw.length < 12) return 'Use at least 12 characters.';
  if (pw.length > 128) return 'Use at most 128 characters.';
  if (COMMON.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) return 'That password is too easy to guess.';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) return 'Do not include your username in the password.';
  return null;
}
// 16 characters from an alphabet without look-alikes (no 0/O, 1/l/I).
export function temporaryPassword() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(16);
  let s = '';
  for (const b of bytes) s += abc[b % abc.length];
  return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12);
}

const sha = t => crypto.createHash('sha256').update(t).digest('hex');
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80);

// What the browser is told about a user (never the hash).
export function publicUser(u) {
  const admin = u.role === 'admin';
  const p = { ...DEFAULT_PERMS, ...(u.permissions || {}) };
  return {
    id: u.id, username: u.username, displayName: u.display_name, role: u.role, status: u.status,
    mustChange: u.must_change, scope: admin ? 'all' : u.role === 'vendor' ? 'own' : u.scope, rafeeqDailyLimit: u.rafeeq_daily_limit, reviewerId: u.reviewer_id || null,
    expiresAt: u.expires_at ? new Date(u.expires_at).toISOString().slice(0, 10) : null,
    permissions: Object.fromEntries(PERMS.map(k => [k, admin ? true : !!p[k]])),
    lastLoginAt: u.last_login_at, createdAt: u.created_at,
    locked: !!(u.locked_until && new Date(u.locked_until) > new Date())
  };
}
export const can = (u, perm) => u.role === 'admin' || !!({ ...DEFAULT_PERMS, ...(u.permissions || {}) })[perm];
const expired = u => u.expires_at && new Date(u.expires_at).getTime() + 864e5 <= Date.now();

export async function openAuth(pool, env = process.env) {
  for (const sql of AUTH_MIGRATIONS) await pool.query(sql);
  DUMMY = DUMMY || await hashPassword(crypto.randomBytes(12).toString('hex'));

  const audit = (userId, action, target = null, detail = null, ip = null) =>
    pool.query(`INSERT INTO audit_log (user_id, action, target, detail, ip) VALUES ($1, $2, $3, $4, $5)`, [userId, action, target, detail, ip]).catch(e => console.error('audit:', e.message));

  // Seed the starting accounts once.
  const { rows: [{ n }] } = await pool.query(`SELECT count(*)::int AS n FROM users`);
  if (n === 0) {
    await pool.query(`INSERT INTO users (id, username, display_name, role, status, must_change, permissions) VALUES
      ('AD-001', 'admin', 'Team Lead (Admin)', 'admin', 'pending', true, '{}'),
      ('TM-001', 'member1', 'Team member 1', 'member', 'pending', true, $1),
      ('TM-002', 'member2', 'Team member 2', 'member', 'pending', true, $1),
      ('TM-003', 'member3', 'Team member 3', 'member', 'pending', true, $1)`, [DEFAULT_PERMS]);
    await audit(null, 'accounts.seeded', null, { ids: ['AD-001', 'TM-001', 'TM-002', 'TM-003'] });
  }
  // The admin's first password, while no admin has signed in yet.
  if (env.ADMIN_INITIAL_PASSWORD) {
    const { rows } = await pool.query(`SELECT id FROM users WHERE id = 'AD-001' AND status = 'pending' AND password_hash IS NULL`);
    if (rows[0]) {
      const problem = passwordProblem(env.ADMIN_INITIAL_PASSWORD, 'admin');
      if (problem) console.warn('ADMIN_INITIAL_PASSWORD not used:', problem);
      else { await pool.query(`UPDATE users SET password_hash = $1, status = 'active', must_change = true WHERE id = 'AD-001'`, [await hashPassword(env.ADMIN_INITIAL_PASSWORD)]); await audit(null, 'admin.initial_password_set', 'AD-001'); }
    }
  }
  const prune = () => pool.query(`DELETE FROM sessions WHERE last_seen < now() - interval '4 hours' OR created_at < now() - interval '12 hours'`).catch(() => {});
  prune(); setInterval(prune, 3600 * 1000).unref();

  const getUser = async id => (await pool.query(`SELECT * FROM users WHERE id = $1`, [id])).rows[0] || null;

  async function nextId(role) {
    const prefix = role === 'admin' ? 'AD-' : role === 'vendor' ? 'VN-' : 'TM-';
    const { rows } = await pool.query(`SELECT id FROM users WHERE id LIKE $1`, [prefix + '%']);
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.id.slice(3), 10) || 0), 0);
    return prefix + String(max + 1).padStart(3, '0');
  }
  const activeAdmins = async (exceptId) => (await pool.query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1`, [exceptId || ''])).rows[0].n;

  function validEdits(b, { creating } = {}) {
    const out = {};
    if (creating || b.displayName !== undefined) { out.display_name = cleanName(b.displayName); if (!out.display_name) throw bad('Enter a name.'); }
    if (creating || b.username !== undefined) { out.username = String(b.username || '').trim().toLowerCase(); if (!USERNAME_RE.test(out.username)) throw bad('Usernames are 3 to 40 lowercase letters, numbers, dots, dashes or underscores.'); }
    if (creating || b.role !== undefined) { if (!ROLES.includes(b.role)) throw bad('Choose a role.'); out.role = b.role; }
    if (b.status !== undefined) { if (!['active', 'disabled'].includes(b.status)) throw bad('Status must be active or disabled.'); out.status = b.status; }
    if (b.scope !== undefined) { if (!['all', 'own'].includes(b.scope)) throw bad('Choose which initiatives they see.'); out.scope = b.scope; }
    if (b.reviewerId !== undefined) {
      if (b.reviewerId === null || b.reviewerId === '') out.reviewer_id = null;
      else if (/^[A-Z]{2}-\d{3,6}$/.test(String(b.reviewerId))) out.reviewer_id = String(b.reviewerId);
      else throw bad('Choose a reviewer from the list.');
    }
    if (b.permissions !== undefined) {
      if (!b.permissions || typeof b.permissions !== 'object') throw bad('Permissions are missing.');
      out.permissions = Object.fromEntries(PERMS.map(k => [k, !!b.permissions[k]]));
    }
    if (b.rafeeqDailyLimit !== undefined) {
      if (b.rafeeqDailyLimit === null || b.rafeeqDailyLimit === '') out.rafeeq_daily_limit = null;   // no limit
      else { const n = Number(b.rafeeqDailyLimit); if (!Number.isInteger(n) || n < 0 || n > 10000) throw bad('The Rafeeq daily limit is a whole number from 0 to 10000, or empty for no limit.'); out.rafeeq_daily_limit = n; }
    }
    if (b.expiresAt !== undefined) {
      if (b.expiresAt === null || b.expiresAt === '') out.expires_at = null;
      else if (/^\d{4}-\d{2}-\d{2}$/.test(b.expiresAt) && !isNaN(Date.parse(b.expiresAt))) out.expires_at = b.expiresAt;
      else throw bad('The access end date is not a valid date.');
    }
    return out;
  }
  function bad(message, code = 'invalid') { return Object.assign(new Error(message), { code }); }
  // A reviewer must be another active account, and not someone this person reviews.
  async function checkReviewer(v, u) {
    if (!v.reviewer_id) return;
    if (u && v.reviewer_id === u.id) throw bad('A person cannot review their own work.');
    const r = await getUser(v.reviewer_id);
    if (!r || r.status === 'disabled') throw bad('Choose an active account as the reviewer.');
    if (r.role === 'vendor') throw bad('A vendor cannot review other people\'s work. Choose a team member or admin.');
    if (u && r.reviewer_id === u.id) throw bad(`${r.display_name} is reviewed by this person, so cannot also review them.`);
  }

  // Vendors always see only their own initiatives and must have a reviewer; nobody reviews for a vendor
  // account (it cannot become a vendor while it reviews others).
  async function vendorRules(v, u) {
    const role = v.role || (u && u.role);
    if (role !== 'vendor') return;
    v.scope = 'own';
    const reviewer = v.reviewer_id !== undefined ? v.reviewer_id : u && u.reviewer_id;
    if (!reviewer) throw bad('A vendor needs a reviewer: choose the senior team member who reviews their Design Document.');
    if (u && u.role !== 'vendor') {
      const { rows } = await pool.query(`SELECT display_name FROM users WHERE reviewer_id = $1 AND status <> 'disabled' LIMIT 1`, [u.id]);
      if (rows[0]) throw bad(`This person reviews ${rows[0].display_name}. Choose another reviewer for them first.`);
    }
  }

  return {
    audit, getUser,

    // Returns { user, token } or throws { code: 'invalid' | 'locked' | 'not_set_up' }.
    async login(username, password, ip, ua) {
      const name = String(username || '').trim().toLowerCase();
      const u = (await pool.query(`SELECT * FROM users WHERE username = $1`, [name])).rows[0];
      if (!u || !u.password_hash) {
        await verifyPassword(String(password || ''), DUMMY);
        await audit(u ? u.id : null, 'login.failed', u ? u.id : null, { reason: u ? 'not_set_up' : 'unknown_user', username: name.slice(0, 40) }, ip);
        throw bad('Wrong username or password.', 'invalid');
      }
      if (u.locked_until && new Date(u.locked_until) > new Date()) { await audit(u.id, 'login.locked', u.id, null, ip); throw bad('Too many wrong attempts. Try again in 15 minutes, or ask the admin.', 'locked'); }
      const ok = await verifyPassword(String(password || ''), u.password_hash);
      if (!ok) {
        const fails = u.failed_attempts + 1;
        await pool.query(`UPDATE users SET failed_attempts = $2, locked_until = $3 WHERE id = $1`, [u.id, fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MS) : null]);
        await audit(u.id, fails >= MAX_FAILS ? 'login.lockout' : 'login.failed', u.id, { reason: 'wrong_password' }, ip);
        throw bad('Wrong username or password.', 'invalid');
      }
      if (u.status !== 'active' || expired(u)) { await audit(u.id, 'login.failed', u.id, { reason: u.status !== 'active' ? 'disabled' : 'expired' }, ip); throw bad('This account is not active. Ask the admin.', 'inactive'); }
      const token = crypto.randomBytes(32).toString('base64url');
      await pool.query(`INSERT INTO sessions (token_hash, user_id, ip, user_agent) VALUES ($1, $2, $3, $4)`, [sha(token), u.id, ip, String(ua || '').slice(0, 200)]);
      await pool.query(`UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`, [u.id]);
      await audit(u.id, 'login', u.id, null, ip);
      return { user: await getUser(u.id), token };
    },

    // The signed-in user for a session token, or null.
    async session(token) {
      if (!token || token.length > 100) return null;
      const h = sha(token);
      const { rows } = await pool.query(`SELECT s.created_at AS s_created, s.last_seen AS s_seen, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1`, [h]);
      const r = rows[0];
      if (!r) return null;
      const now = Date.now();
      if (now - new Date(r.s_seen) > IDLE_MS || now - new Date(r.s_created) > ABSOLUTE_MS || r.status !== 'active' || expired(r)) {
        await pool.query(`DELETE FROM sessions WHERE token_hash = $1`, [h]);
        return null;
      }
      if (now - new Date(r.s_seen) > TOUCH_MS) await pool.query(`UPDATE sessions SET last_seen = now() WHERE token_hash = $1`, [h]);
      if (r.role === 'vendor') r.scope = 'own';
      return r;
    },
    async logout(token, user, ip) { if (token) await pool.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha(token)]); if (user) await audit(user.id, 'logout', user.id, null, ip); },

    async changePassword(user, current, next, token, ip) {
      const u = await getUser(user.id);
      if (!(await verifyPassword(String(current || ''), u.password_hash))) throw bad('Your current password is not right.', 'invalid');
      const problem = passwordProblem(next, u.username);
      if (problem) throw bad(problem, 'weak');
      if (await verifyPassword(next, u.password_hash)) throw bad('Choose a password different from the current one.', 'weak');
      await pool.query(`UPDATE users SET password_hash = $2, must_change = false WHERE id = $1`, [u.id, await hashPassword(next)]);
      await pool.query(`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, [u.id, sha(token || '')]);
      await audit(u.id, 'password.changed', u.id, null, ip);
    },

    // Rafeeq: counts one request; false when today's limit is used up.
    async useRafeeq(user) {
      const { rows } = await pool.query(`INSERT INTO rafeeq_usage (user_id, day, count) VALUES ($1, current_date, 1)
        ON CONFLICT (user_id, day) DO UPDATE SET count = rafeeq_usage.count + 1 RETURNING count`, [user.id]);
      return user.rafeeq_daily_limit == null || rows[0].count <= user.rafeeq_daily_limit;
    },
    async rafeeqUsedToday(id) { return (await pool.query(`SELECT count FROM rafeeq_usage WHERE user_id = $1 AND day = current_date`, [id])).rows[0]?.count || 0; },

    // ---- admin ----
    async listUsers() {
      const { rows } = await pool.query(`SELECT u.*, coalesce(r.count, 0) AS rafeeq_today FROM users u LEFT JOIN rafeeq_usage r ON r.user_id = u.id AND r.day = current_date ORDER BY u.role, u.id`);
      return rows.map(r => ({ ...publicUser(r), rafeeqToday: r.rafeeq_today, hasPassword: !!r.password_hash }));
    },
    async createUser(admin, body, ip) {
      const v = validEdits(body, { creating: true });
      await checkReviewer(v, null);
      await vendorRules(v, null);
      if ((await pool.query(`SELECT 1 FROM users WHERE username = $1`, [v.username])).rows[0]) throw bad('That username is already taken.', 'taken');
      const id = await nextId(v.role), temp = temporaryPassword();
      await pool.query(`INSERT INTO users (id, username, display_name, role, status, password_hash, must_change, permissions, scope, rafeeq_daily_limit, expires_at, reviewer_id)
        VALUES ($1, $2, $3, $4, 'active', $5, true, $6, $7, $8, $9, $10)`,
        [id, v.username, v.display_name, v.role, await hashPassword(temp), v.permissions || DEFAULT_PERMS, v.scope || 'all', v.rafeeq_daily_limit ?? null, v.expires_at ?? null, v.role === 'admin' ? null : (v.reviewer_id ?? null)]);
      await audit(admin.id, 'user.created', id, { username: v.username, role: v.role }, ip);
      return { user: publicUser(await getUser(id)), temporaryPassword: temp };
    },
    async updateUser(admin, id, body, ip) {
      const u = await getUser(id);
      if (!u) throw bad('No such account.', 'not_found');
      const v = validEdits(body);
      await checkReviewer(v, u);
      await vendorRules(v, u);
      if ((v.role || u.role) === 'admin') v.reviewer_id = null;   // admins are not reviewed
      if (v.username && v.username !== u.username && (await pool.query(`SELECT 1 FROM users WHERE username = $1`, [v.username])).rows[0]) throw bad('That username is already taken.', 'taken');
      const losesAdmin = u.role === 'admin' && u.status === 'active' && ((v.role && v.role !== 'admin') || v.status === 'disabled' || (v.expires_at && expired({ expires_at: v.expires_at })));
      if (losesAdmin && (await activeAdmins(u.id)) === 0) throw bad('Keep at least one active admin account.', 'last_admin');
      if (id === admin.id && ((v.role && v.role !== 'admin') || v.status === 'disabled')) throw bad('You cannot remove your own admin access. Ask another admin.', 'self');
      if (v.status === 'active' && !u.password_hash) delete v.status;   // stays "not set up" until a password is issued
      const keys = Object.keys(v);
      if (!keys.length) return publicUser(u);
      await pool.query(`UPDATE users SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...keys.map(k => v[k])]);
      // Permission changes apply on the next request; a new role or disabling signs the person out.
      if (v.status === 'disabled' || (v.role && v.role !== u.role)) await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
      await audit(admin.id, 'user.updated', id, Object.fromEntries(keys.map(k => [k, v[k]])), ip);
      return publicUser(await getUser(id));
    },
    async resetPassword(admin, id, ip) {
      const u = await getUser(id);
      if (!u) throw bad('No such account.', 'not_found');
      const temp = temporaryPassword();
      await pool.query(`UPDATE users SET password_hash = $2, must_change = true, failed_attempts = 0, locked_until = NULL, status = CASE WHEN status = 'pending' THEN 'active' ELSE status END WHERE id = $1`, [id, await hashPassword(temp)]);
      await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
      await audit(admin.id, 'user.password_reset', id, null, ip);
      return { temporaryPassword: temp, user: publicUser(await getUser(id)) };
    },
    async signOutUser(admin, id, ip) {
      await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
      await audit(admin.id, 'user.signed_out', id, null, ip);
    },
    async auditLog(limit = 100) {
      const { rows } = await pool.query(`SELECT a.seq, a.at, a.user_id, u.display_name, a.action, a.target, a.detail, a.ip FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.seq DESC LIMIT $1`, [Math.min(Math.max(1, limit), 500)]);
      return rows.map(r => ({ seq: r.seq, at: r.at, userId: r.user_id, userName: r.display_name, action: r.action, target: r.target, detail: r.detail, ip: r.ip }));
    },
    async adminReady() { return !!(await pool.query(`SELECT 1 FROM users WHERE role = 'admin' AND password_hash IS NOT NULL LIMIT 1`)).rows[0]; }
  };
}
