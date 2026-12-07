// Shared storage for initiatives in PostgreSQL. Used when DATABASE_URL is set; without it the app
// keeps initiatives in each browser, as before.
//
// Tables (created on start-up if missing):
//   initiatives          one row per initiative: its JSON, a version number and a soft-delete time
//   initiative_history   every save and delete, so any initiative can be restored
//
// Each save carries the version the browser last saw. If someone else saved in between, the save
// is refused with a conflict, so nobody silently overwrites a colleague's work.
//
// Environment:
//   DATABASE_URL       postgres connection string (Render: the database's Internal Database URL)
//   DATABASE_SSL       optional; "require" for servers that need TLS (an External URL, most clouds),
//                      "off" to never use it. Default: TLS only when the URL asks for it (sslmode).
//   HISTORY_DAYS       optional; days of history and deleted initiatives kept (default 90)
import pg from 'pg';

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS initiatives (
     id          text PRIMARY KEY,
     data        jsonb NOT NULL,
     name        text NOT NULL DEFAULT '',
     version     integer NOT NULL DEFAULT 1,
     created_at  timestamptz NOT NULL DEFAULT now(),
     updated_at  timestamptz NOT NULL DEFAULT now(),
     deleted_at  timestamptz
   )`,
  `CREATE TABLE IF NOT EXISTS initiative_history (
     seq            bigserial PRIMARY KEY,
     initiative_id  text NOT NULL,
     version        integer NOT NULL,
     action         text NOT NULL CHECK (action IN ('save', 'delete', 'restore')),
     data           jsonb NOT NULL,
     at             timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS initiative_history_by_initiative ON initiative_history (initiative_id, seq DESC)`
];

export const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function sslOption(url, mode) {
  if (mode === 'off') return false;
  if (mode === 'require') return { rejectUnauthorized: false };
  return /sslmode=(require|verify-ca|verify-full)/.test(url) ? { rejectUnauthorized: false } : false;
}

function conflict(current) {
  const e = new Error('conflict');
  e.code = 'conflict';
  e.current = current;
  return e;
}

export async function openStore(env = process.env) {
  if (!env.DATABASE_URL) return null;
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, ssl: sslOption(env.DATABASE_URL, env.DATABASE_SSL), max: 5, idleTimeoutMillis: 30000 });
  pool.on('error', e => console.error('database pool:', e.message));
  for (const sql of MIGRATIONS) await pool.query(sql);
  const keepDays = Number(env.HISTORY_DAYS) || 90;

  // Removes history and deleted initiatives older than the retention period (runs once a day).
  const prune = () => Promise.all([
    pool.query(`DELETE FROM initiative_history WHERE at < now() - make_interval(days => $1)`, [keepDays]),
    pool.query(`DELETE FROM initiatives WHERE deleted_at IS NOT NULL AND deleted_at < now() - make_interval(days => $1)`, [keepDays])
  ]).catch(e => console.error('prune:', e.message));
  prune();
  const pruneTimer = setInterval(prune, 24 * 3600 * 1000); pruneTimer.unref();

  const row = r => ({ id: r.id, version: r.version, data: r.data, updatedAt: r.updated_at, deletedAt: r.deleted_at });

  return {
    kind: 'postgres',
    async list() {
      const { rows } = await pool.query(`SELECT id, version, data, updated_at, deleted_at FROM initiatives WHERE deleted_at IS NULL ORDER BY updated_at DESC`);
      return rows.map(row);
    },

    // baseVersion: the version the browser last loaded, or null when it believes the initiative is new.
    async save(id, data, baseVersion) {
      const name = String(data?.needs?.name || '').slice(0, 200);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const cur = (await client.query(`SELECT id, version, data, updated_at, deleted_at FROM initiatives WHERE id = $1 FOR UPDATE`, [id])).rows[0];
        let version;
        if (!cur) {
          version = 1;
          await client.query(`INSERT INTO initiatives (id, data, name, version) VALUES ($1, $2, $3, 1)`, [id, data, name]);
        } else if (cur.deleted_at) {
          // Someone deleted it while this browser still had it open.
          await client.query('ROLLBACK');
          throw conflict(null);
        } else {
          if (baseVersion !== cur.version) { await client.query('ROLLBACK'); throw conflict(row(cur)); }
          version = cur.version + 1;
          await client.query(`UPDATE initiatives SET data = $2, name = $3, version = $4, updated_at = now() WHERE id = $1`, [id, data, name, version]);
        }
        await client.query(`INSERT INTO initiative_history (initiative_id, version, action, data) VALUES ($1, $2, 'save', $3)`, [id, version, data]);
        await client.query('COMMIT');
        return { version };
      } catch (e) {
        if (e.code !== 'conflict') await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { client.release(); }
    },

    async remove(id) {
      const { rows } = await pool.query(`UPDATE initiatives SET deleted_at = now(), version = version + 1 WHERE id = $1 AND deleted_at IS NULL RETURNING version, data`, [id]);
      if (rows[0]) await pool.query(`INSERT INTO initiative_history (initiative_id, version, action, data) VALUES ($1, $2, 'delete', $3)`, [id, rows[0].version, rows[0].data]);
      return { removed: rows.length > 0 };
    },

    async deleted() {
      const { rows } = await pool.query(`SELECT id, name, deleted_at FROM initiatives WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 50`);
      return rows.map(r => ({ id: r.id, name: r.name, deletedAt: r.deleted_at }));
    },

    async restore(id) {
      const { rows } = await pool.query(`UPDATE initiatives SET deleted_at = NULL, version = version + 1, updated_at = now() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id, version, data, updated_at, deleted_at`, [id]);
      if (!rows[0]) return null;
      await pool.query(`INSERT INTO initiative_history (initiative_id, version, action, data) VALUES ($1, $2, 'restore', $3)`, [id, rows[0].version, rows[0].data]);
      return row(rows[0]);
    },

    async health() { await pool.query('SELECT 1'); return true; },
    async close() { clearInterval(pruneTimer); await pool.end(); }
  };
}
