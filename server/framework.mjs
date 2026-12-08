// Framework content versions (the content editor), stored in Postgres.
//   framework_draft     one shared draft the admins edit
//   framework_versions  every published version; version 0 is the built-in framework (not stored)
// Publishing checks the draft with catalogProblems() so the framework's logic cannot be broken.
// Initiatives record the version they started on (catalogVersion) and keep it until an admin moves them.
import { builtInCatalog, catalogProblems, catalogChanges } from '../js/engine/catalog.js';

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS framework_versions (
     version       integer PRIMARY KEY,
     content       jsonb NOT NULL,
     note          text,
     changes       jsonb,
     published_by  text,
     published_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS framework_draft (
     id          integer PRIMARY KEY CHECK (id = 1),
     content     jsonb NOT NULL,
     updated_by  text,
     updated_at  timestamptz NOT NULL DEFAULT now()
   )`
];
const MAX_BYTES = 400 * 1024;
const bad = (code, message, extra) => Object.assign(new Error(message), { code }, extra);

export async function openFramework(pool, auth) {
  for (const sql of MIGRATIONS) await pool.query(sql);

  const latest = async () => (await pool.query(`SELECT version, content, published_at FROM framework_versions ORDER BY version DESC LIMIT 1`)).rows[0] || null;
  const names = async ids => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return {};
    const { rows } = await pool.query(`SELECT id, display_name FROM users WHERE id = ANY($1)`, [list]);
    return Object.fromEntries(rows.map(r => [r.id, r.display_name]));
  };
  function check(content) {
    if (!content || typeof content !== 'object' || Array.isArray(content)) throw bad('invalid', 'The content is missing.');
    if (JSON.stringify(content).length > MAX_BYTES) throw bad('too_large', 'The content is too large.');
    const problems = catalogProblems(content);
    if (problems.length) throw bad('invalid', problems[0], { problems });
  }

  return {
    // The version new initiatives start on, with its content (null for the built-in framework).
    async current() {
      const l = await latest();
      return l ? { version: l.version, content: l.content } : { version: 0, content: null };
    },
    async version(v) {
      if (Number(v) === 0) return { version: 0, content: null };
      const { rows } = await pool.query(`SELECT version, content FROM framework_versions WHERE version = $1`, [Number(v)]);
      if (!rows[0]) throw bad('not_found', 'No such framework version.');
      return rows[0];
    },

    // Everything the editor needs.
    async editorState() {
      const l = await latest();
      const { rows: d } = await pool.query(`SELECT content, updated_by, updated_at FROM framework_draft WHERE id = 1`);
      const { rows: versions } = await pool.query(`SELECT version, note, changes, published_by, published_at FROM framework_versions ORDER BY version DESC LIMIT 50`);
      const { rows: usage } = await pool.query(`SELECT coalesce((data->>'catalogVersion')::int, 0) AS v, count(*)::int AS n FROM initiatives WHERE deleted_at IS NULL GROUP BY 1`);
      const who = await names([...versions.map(v => v.published_by), d[0] && d[0].updated_by]);
      const published = l ? l.content : builtInCatalog();
      const draft = d[0] ? d[0].content : null;
      return {
        currentVersion: l ? l.version : 0, published, draft,
        draftBy: d[0] ? who[d[0].updated_by] || d[0].updated_by : null, draftAt: d[0] ? d[0].updated_at : null,
        draftChanges: draft ? catalogChanges(published, draft) : [],
        draftProblems: draft ? catalogProblems(draft) : [],
        versions: [
          ...versions.map(v => ({ version: v.version, note: v.note, changes: v.changes || [], publishedBy: who[v.published_by] || v.published_by, publishedAt: v.published_at })),
          { version: 0, note: 'The built-in CDP Learning Framework', changes: [], publishedBy: null, publishedAt: null }
        ],
        usage: Object.fromEntries(usage.map(u => [u.v, u.n]))
      };
    },
    // Saves the shared draft. It may have problems while being edited; publishing refuses them.
    async saveDraft(admin, content) {
      if (!content || typeof content !== 'object' || Array.isArray(content)) throw bad('invalid', 'The content is missing.');
      if (JSON.stringify(content).length > MAX_BYTES) throw bad('too_large', 'The content is too large.');
      await pool.query(`INSERT INTO framework_draft (id, content, updated_by) VALUES (1, $1, $2) ON CONFLICT (id) DO UPDATE SET content = $1, updated_by = $2, updated_at = now()`, [content, admin.id]);
    },
    async discardDraft(admin) {
      await pool.query(`DELETE FROM framework_draft WHERE id = 1`);
      await auth.audit(admin.id, 'framework.draft_discarded');
    },
    async publish(admin, note) {
      const { rows: d } = await pool.query(`SELECT content FROM framework_draft WHERE id = 1`);
      if (!d[0]) throw bad('invalid', 'There is no draft to publish.');
      check(d[0].content);
      const l = await latest();
      const changes = catalogChanges(l ? l.content : builtInCatalog(), d[0].content);
      if (!changes.length) throw bad('invalid', 'The draft is the same as the current version.');
      const version = (l ? l.version : 0) + 1;
      const text = note ? String(note).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500) : null;
      await pool.query(`INSERT INTO framework_versions (version, content, note, changes, published_by) VALUES ($1, $2, $3, $4, $5)`, [version, d[0].content, text, JSON.stringify(changes), admin.id]);
      await pool.query(`DELETE FROM framework_draft WHERE id = 1`);
      await auth.audit(admin.id, 'framework.published', null, { version, changes: changes.slice(0, 20) });
      return version;
    },
    // Publishes an earlier version's content again as a new version.
    async restore(admin, v) {
      const target = Number(v) === 0 ? builtInCatalog() : (await this.version(v)).content;
      const l = await latest();
      const changes = catalogChanges(l ? l.content : builtInCatalog(), target);
      if (!changes.length) throw bad('invalid', 'That version is the same as the current one.');
      const version = (l ? l.version : 0) + 1;
      await pool.query(`INSERT INTO framework_versions (version, content, note, changes, published_by) VALUES ($1, $2, $3, $4, $5)`, [version, target, `Restored version ${Number(v)}`, JSON.stringify(changes), admin.id]);
      await auth.audit(admin.id, 'framework.restored', null, { version, from: Number(v) });
      return version;
    }
  };
}
