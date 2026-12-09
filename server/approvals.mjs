// Approval gates and escalation, stored in Postgres next to accounts and initiatives.
//
// Gates (GATES below; add, remove or move gates here as the process evolves):
//   define    Business needs, personas and proficiency, submitted once the Capability Architecture is confirmed
//   learning  Learning and assessment modes, submitted once Readiness Evidence is confirmed
//   handoff   Learning paths, deviations and the Design Document, submitted once the paths are confirmed
// A gate can be submitted only when the gates before it are approved.
//
// Lifecycle of one submission: pending -> approved | returned | withdrawn. While a gate is pending the
// initiative is read-only for everyone. After approval, changing anything the gate covers makes the
// approval "changed" (needs re-approval) and later gates wait again.
//
// Who can approve: admins; a team member during a delegation the admin set (from/to dates); and the
// backup approver for submissions that have escalated. Nobody approves their own submission.
//
// Vendor initiatives (created by a vendor account) go through every gate, and every gate goes to a
// senior reviewer first (the vendor's reviewer). For Define and Learning and assessment the reviewer's
// OK approves the gate; the Design Document (handoff) gate then goes to the team lead (admin) for final
// approval. Vendors never review or approve.
//
// Escalation: a pending submission is overdue after OVERDUE working days (Monday to Friday) and
// escalates to the backup approver after ESCALATE more. Times are counted in APPROVAL_TZ (default UTC).
import crypto from 'node:crypto';
import { gates as initiativeGates, normalizeInitiative } from '../js/engine/initiative.js';

export const GATES = [
  { key: 'define', label: 'Define', screen: 'capability', checks: 'Business needs, selected personas and their proficiency levels',
    ready: g => g.capability, readyText: 'Confirm the Capability Architecture first.',
    fields: i => ({ needs: i.needs, rows: (i.rows || []).map(r => ({ persona: r.persona, answers: r.answers })) }) },
  { key: 'learning', label: 'Learning and assessment', screen: 'evidence', checks: 'Learning modes, assessment modes and any choices marked not compliant',
    ready: g => g.assessConfirmed, readyText: 'Confirm the assessment modes and readiness evidence first.',
    fields: i => ({ modes: i.modes, modesProf: i.modesProf, amodes: i.amodes, amodesProf: i.amodesProf }) },
  { key: 'handoff', label: 'Hand-off', screen: 'handoff', checks: 'Learning paths, the deviation register and the Design Document',
    ready: g => g.handoff, readyText: 'Review and confirm every learning path first.',
    fields: i => {
      const { generatedAt, ai, mappingDismissed, ...paths } = i.paths || {};
      return { paths, reviewed: i.reviewed, decisions: (i.handoff || {}).decisions, measure: (i.handoff || {}).measure };
    } }
];
const gateIndex = key => GATES.findIndex(g => g.key === key);
export const LEAD_GATES = ['handoff'];   // on vendor initiatives, the only gates the team lead approves
const gateLabel = (key, vendor) => (vendor && key === 'handoff' ? 'Design Document' : GATES[gateIndex(key)].label);

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS approval_requests (
     id               bigserial PRIMARY KEY,
     initiative_id    text NOT NULL,
     gate             text NOT NULL,
     status           text NOT NULL CHECK (status IN ('pending', 'approved', 'returned', 'withdrawn')),
     submitted_by     text NOT NULL,
     submitted_at     timestamptz NOT NULL DEFAULT now(),
     note             text,
     decided_by       text,
     decided_at       timestamptz,
     decided_as       text CHECK (decided_as IN ('admin', 'delegate', 'backup')),
     comment          text,
     fingerprint      text NOT NULL,
     changed_at       timestamptz,
     overdue_logged   boolean NOT NULL DEFAULT false,
     escalated_logged boolean NOT NULL DEFAULT false
   )`,
  `CREATE INDEX IF NOT EXISTS approval_requests_current ON approval_requests (initiative_id, gate, id DESC)`,
  `CREATE TABLE IF NOT EXISTS approval_delegations (
     id           bigserial PRIMARY KEY,
     user_id      text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     from_date    date NOT NULL,
     to_date      date NOT NULL CHECK (to_date >= from_date),
     created_by   text NOT NULL,
     created_at   timestamptz NOT NULL DEFAULT now(),
     revoked_at   timestamptz
   )`,
  `CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value jsonb NOT NULL)`,
  // Review stage: a junior's submission goes to their reviewer first ('in_review').
  `ALTER TABLE approval_requests DROP CONSTRAINT IF EXISTS approval_requests_status_check`,
  `ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_status_check CHECK (status IN ('in_review', 'pending', 'approved', 'returned', 'withdrawn'))`,
  `ALTER TABLE approval_requests DROP CONSTRAINT IF EXISTS approval_requests_decided_as_check`,
  `ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_decided_as_check CHECK (decided_as IN ('admin', 'delegate', 'backup', 'reviewer'))`,
  `ALTER TABLE approval_requests ADD COLUMN IF NOT EXISTS reviewer_id text`,
  `ALTER TABLE approval_requests ADD COLUMN IF NOT EXISTS reviewed_by text`,
  `ALTER TABLE approval_requests ADD COLUMN IF NOT EXISTS reviewed_at timestamptz`,
  `ALTER TABLE approval_requests ADD COLUMN IF NOT EXISTS review_comment text`,
  `ALTER TABLE approval_requests ADD COLUMN IF NOT EXISTS queued_at timestamptz`
];
const DEFAULT_SETTINGS = { backupApprover: null, overdueDays: 1, escalateDays: 1 };

// ---- helpers ----
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
export const fingerprint = (gateKey, data) => crypto.createHash('sha256').update(stable(GATES[gateIndex(gateKey)].fields(data || {}))).digest('hex');

// Adds n working days (Monday to Friday) to a date, keeping the time of day.
export function addWorkingDays(date, n) {
  const d = new Date(date);
  let added = 0;
  while (added < n) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) added++;
  }
  return d;
}
function todayIn(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}
const bad = (code, message) => Object.assign(new Error(message), { code });

export async function openApprovals(pool, auth, env = process.env) {
  for (const sql of MIGRATIONS) await pool.query(sql);
  const TZ = env.APPROVAL_TZ || 'UTC';

  async function settings() {
    const { rows } = await pool.query(`SELECT value FROM app_settings WHERE key = 'approvals'`);
    return { ...DEFAULT_SETTINGS, ...(rows[0] ? rows[0].value : {}) };
  }
  // Due and escalation times for a pending submission, counted from when it reached the approver
  // (after review, if it had one). A review is overdue after the same number of working days.
  const timing = (r, s) => {
    const due = addWorkingDays(r.queued_at || r.submitted_at, s.overdueDays);
    const escalateAt = addWorkingDays(due, s.escalateDays);
    const now = Date.now();
    return { dueAt: due, escalateAt, overdue: now >= due.getTime(), escalated: now >= escalateAt.getTime() };
  };
  const reviewTiming = (r, s) => {
    const due = addWorkingDays(r.submitted_at, s.overdueDays);
    return { dueAt: due, overdue: Date.now() >= due.getTime(), escalated: false };
  };
  // A submission in review can be decided by its reviewer, or by an admin stepping in (never the submitter).
  const canReview = (user, r) => !!(user && r && r.status === 'in_review' && user.role !== 'vendor' && user.id !== r.submitted_by && user.status === 'active' && (user.id === r.reviewer_id || user.role === 'admin'));
  // Which of these initiatives were created by a vendor account.
  async function vendorOwned(ids) {
    if (!ids.length) return new Set();
    const { rows } = await pool.query(`SELECT i.id FROM initiatives i JOIN users u ON u.id = i.created_by WHERE i.id = ANY($1) AND u.role = 'vendor'`, [ids]);
    return new Set(rows.map(r => r.id));
  }
  const reviewsAnyone = async user => !!(user && (await pool.query(`SELECT 1 FROM users WHERE reviewer_id = $1 AND status <> 'disabled' LIMIT 1`, [user.id])).rows[0]);

  async function activeDelegation(userId) {
    const { rows } = await pool.query(`SELECT * FROM approval_delegations WHERE user_id = $1 AND revoked_at IS NULL AND from_date <= $2::date AND to_date >= $2::date ORDER BY to_date DESC LIMIT 1`, [userId, todayIn(TZ)]);
    return rows[0] || null;
  }
  // How a user may approve: 'admin', 'delegate', 'backup' (escalated items only) or null.
  async function approverRole(user, request, s) {
    if (!user || user.status !== 'active' || user.role === 'vendor') return null;
    if (user.role === 'admin') return 'admin';
    if (await activeDelegation(user.id)) return 'delegate';
    if (request && s.backupApprover === user.id && request.status === 'pending' && timing(request, s).escalated) return 'backup';
    return null;
  }
  async function canApproveAnything(user, s) {
    if (!user || user.role === 'vendor') return false;
    if (user.role === 'admin' || (await activeDelegation(user.id))) return true;
    return s.backupApprover === user.id;
  }

  async function current(initiativeId) {
    const { rows } = await pool.query(`SELECT DISTINCT ON (gate) * FROM approval_requests WHERE initiative_id = $1 ORDER BY gate, id DESC`, [initiativeId]);
    return Object.fromEntries(rows.map(r => [r.gate, r]));
  }
  const names = async ids => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return {};
    const { rows } = await pool.query(`SELECT id, display_name FROM users WHERE id = ANY($1)`, [list]);
    return Object.fromEntries(rows.map(r => [r.id, r.display_name]));
  };
  // The state of one gate, as the browser sees it.
  function view(r, s, who) {
    if (!r || r.status === 'withdrawn') return { status: 'none' };
    const status = r.status === 'approved' && r.changed_at ? 'changed' : r.status;
    const out = {
      status, requestId: r.id, submittedBy: r.submitted_by, submittedByName: who[r.submitted_by] || r.submitted_by, submittedAt: r.submitted_at, note: r.note,
      decidedBy: r.decided_by, decidedByName: who[r.decided_by] || r.decided_by, decidedAt: r.decided_at, decidedAs: r.decided_as, comment: r.comment, changedAt: r.changed_at,
      reviewerId: r.reviewer_id || null, reviewerName: who[r.reviewer_id] || r.reviewer_id || null,
      reviewedBy: r.reviewed_by || null, reviewedByName: who[r.reviewed_by] || r.reviewed_by || null, reviewedAt: r.reviewed_at, reviewComment: r.review_comment
    };
    if (r.status === 'pending') Object.assign(out, timing(r, s));
    if (r.status === 'in_review') Object.assign(out, reviewTiming(r, s));
    return out;
  }
  const people = r => [r.submitted_by, r.decided_by, r.reviewer_id, r.reviewed_by];
  const approvedOk = r => r && r.status === 'approved' && !r.changed_at;

  async function loadInitiative(id) {
    const { rows } = await pool.query(`SELECT i.data, i.created_by, i.deleted_at, u.role AS creator_role, u.reviewer_id AS creator_reviewer FROM initiatives i LEFT JOIN users u ON u.id = i.created_by WHERE i.id = $1`, [id]);
    if (!rows[0] || rows[0].deleted_at) throw bad('not_found', 'No such initiative.');
    return { ...rows[0], vendor: rows[0].creator_role === 'vendor' };
  }

  const api = {
    GATES, settings,

    async isLocked(initiativeId) {
      return !!(await pool.query(`SELECT 1 FROM (SELECT DISTINCT ON (gate) status FROM approval_requests WHERE initiative_id = $1 ORDER BY gate, id DESC) c WHERE status IN ('pending', 'in_review')`, [initiativeId])).rows[0];
    },

    // After a save: approvals whose covered content changed need re-approval.
    async afterSave(initiativeId, data, userId) {
      const cur = await current(initiativeId);
      for (const g of GATES) {
        const r = cur[g.key];
        if (approvedOk(r) && r.fingerprint !== fingerprint(g.key, data)) {
          await pool.query(`UPDATE approval_requests SET changed_at = now() WHERE id = $1`, [r.id]);
          await auth.audit(userId, 'approval.invalidated', initiativeId, { gate: g.key, requestId: Number(r.id) });
        }
      }
    },

    // Gate states for every initiative the user can see, plus what is waiting for them.
    async status(user, initiativeIds) {
      const s = await settings();
      const ids = initiativeIds || [];
      const { rows } = ids.length ? await pool.query(`SELECT DISTINCT ON (initiative_id, gate) * FROM approval_requests WHERE initiative_id = ANY($1) ORDER BY initiative_id, gate, id DESC`, [ids]) : { rows: [] };
      const who = await names(rows.flatMap(people));
      const byInitiative = {};
      for (const r of rows) (byInitiative[r.initiative_id] = byInitiative[r.initiative_id] || {})[r.gate] = view(r, s, who);
      const delegation = user ? await activeDelegation(user.id) : null;
      const isReviewer = await reviewsAnyone(user);
      let waiting = 0;
      for (const r of rows) {
        if (r.status === 'in_review' && user && r.reviewer_id === user.id && canReview(user, r)) waiting++;
        else if (r.status === 'pending' && user && r.submitted_by !== user.id && r.reviewed_by !== user.id && (await approverRole(user, r, s))) waiting++;
      }
      return {
        gates: GATES.map(g => ({ key: g.key, label: g.label, screen: g.screen, checks: g.checks, readyText: g.readyText })),
        leadGates: LEAD_GATES, vendorInitiatives: [...(await vendorOwned(ids))],
        byInitiative, waiting, canApprove: await canApproveAnything(user, s), isReviewer,
        delegation: delegation ? { from: delegation.from_date, to: delegation.to_date } : null,
        isBackup: !!(user && s.backupApprover === user.id), settings: { overdueDays: s.overdueDays, escalateDays: s.escalateDays }
      };
    },

    // Full history of one initiative's approvals.
    async history(user, initiativeId) {
      if (user && user.role !== 'admin' && (user.role === 'vendor' || user.scope === 'own')) {
        const ini = await loadInitiative(initiativeId);
        if (ini.created_by !== user.id) throw bad('forbidden', 'That initiative is not available to your account.');
      }
      const { rows } = await pool.query(`SELECT * FROM approval_requests WHERE initiative_id = $1 ORDER BY id DESC LIMIT 100`, [initiativeId]);
      const who = await names(rows.flatMap(people));
      return rows.map(r => ({
        gate: r.gate, status: r.status === 'approved' && r.changed_at ? 'changed' : r.status,
        submittedByName: who[r.submitted_by] || r.submitted_by, submittedAt: r.submitted_at, note: r.note,
        reviewedByName: who[r.reviewed_by] || r.reviewed_by || null, reviewedAt: r.reviewed_at, reviewComment: r.review_comment,
        decidedByName: who[r.decided_by] || r.decided_by || null, decidedAt: r.decided_at, decidedAs: r.decided_as, comment: r.comment, changedAt: r.changed_at
      }));
    },

    // Everything a reviewer or approver can act on, oldest first.
    async queue(user) {
      const s = await settings();
      const approver = await canApproveAnything(user, s), reviewer = await reviewsAnyone(user);
      if (!approver && !reviewer) return [];
      const { rows } = await pool.query(`SELECT c.*, i.name, i.data FROM (SELECT DISTINCT ON (initiative_id, gate) * FROM approval_requests ORDER BY initiative_id, gate, id DESC) c
        JOIN initiatives i ON i.id = c.initiative_id AND i.deleted_at IS NULL WHERE c.status IN ('pending', 'in_review') ORDER BY c.submitted_at`);
      const who = await names(rows.flatMap(people));
      const vendors = await vendorOwned(rows.map(r => r.initiative_id));
      const out = [];
      for (const r of rows) {
        const vendor = vendors.has(r.initiative_id);
        const base = { initiativeId: r.initiative_id, initiativeName: r.name || 'Untitled initiative', gate: r.gate, gateLabel: gateLabel(r.gate, vendor), vendor, screen: GATES[gateIndex(r.gate)].screen, ...view(r, s, who), ownSubmission: r.submitted_by === user.id };
        if (r.status === 'in_review') {
          if (r.reviewer_id !== user.id && user.role !== 'admin') continue;
          out.push({ ...base, stage: 'review', canDecide: canReview(user, r) && r.reviewer_id === user.id, canStepIn: canReview(user, r) && r.reviewer_id !== user.id });
        } else {
          const role = await approverRole(user, r, s);
          if (!role && !(s.backupApprover === user.id)) continue;
          out.push({ ...base, stage: 'approval', canDecide: !!role && r.submitted_by !== user.id && r.reviewed_by !== user.id });
        }
      }
      return out;
    },

    // The reviewer passes a submission to the approver, or sends it back with a comment.
    async review(user, initiativeId, gateKey, decision, comment) {
      const r = (await current(initiativeId))[gateKey];
      if (!r || r.status !== 'in_review') throw bad('conflict', 'Nothing is waiting for review here.');
      if (r.submitted_by === user.id) throw bad('self', 'You cannot review your own submission.');
      if (!canReview(user, r)) throw bad('forbidden', 'Only the assigned reviewer (or an admin) can review this.');
      const text = comment ? String(comment).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 2000) : '';
      if (decision === 'returned' && !text) throw bad('invalid', 'Say what needs to change before sending it back.');
      let final = false;
      if (decision === 'passed') {
        const ini = await loadInitiative(initiativeId);
        if (fingerprint(gateKey, ini.data) !== r.fingerprint) throw bad('conflict', 'The initiative changed after it was submitted. Send it back so it can be resubmitted.');
        // On a vendor initiative the senior reviewer's OK approves every gate except the Design Document.
        final = ini.vendor && !LEAD_GATES.includes(gateKey);
        if (final) await pool.query(`UPDATE approval_requests SET status = 'approved', reviewed_by = $2, reviewed_at = now(), review_comment = $3, decided_by = $2, decided_at = now(), decided_as = 'reviewer', comment = $3 WHERE id = $1`, [r.id, user.id, text || null]);
        else await pool.query(`UPDATE approval_requests SET status = 'pending', reviewed_by = $2, reviewed_at = now(), review_comment = $3, queued_at = now() WHERE id = $1`, [r.id, user.id, text || null]);
      } else {
        await pool.query(`UPDATE approval_requests SET status = 'returned', reviewed_by = $2, reviewed_at = now(), review_comment = $3, decided_by = $2, decided_at = now(), decided_as = 'reviewer', comment = $3 WHERE id = $1`, [r.id, user.id, text]);
      }
      await auth.audit(user.id, final ? 'approval.approved' : decision === 'passed' ? 'approval.review_passed' : 'approval.review_returned', initiativeId, { gate: gateKey, requestId: Number(r.id), steppedIn: r.reviewer_id !== user.id, as: final ? 'reviewer' : undefined });
    },

    async submit(user, initiativeId, gateKey, note) {
      const gi = gateIndex(gateKey);
      if (gi < 0) throw bad('not_found', 'No such gate.');
      const ini = await loadInitiative(initiativeId);
      if (user.role !== 'admin' && user.scope === 'own' && ini.created_by !== user.id) throw bad('forbidden', 'You can only submit your own initiatives.');
      const cur = await current(initiativeId);
      if (cur[gateKey] && ['pending', 'in_review'].includes(cur[gateKey].status)) throw bad('conflict', 'This gate is already waiting for review or approval.');
      if (approvedOk(cur[gateKey])) throw bad('conflict', 'This gate is already approved.');
      for (const g of GATES.slice(0, gi)) if (!approvedOk(cur[g.key])) throw bad('order', `The ${g.label} gate must be approved first.`);
      const init = normalizeInitiative(ini.data);
      if (!init || !GATES[gi].ready(initiativeGates(init))) throw bad('not_ready', GATES[gi].readyText);
      const text = note ? String(note).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 1000) : null;
      // A person with an active reviewer goes to review first; everyone else straight to the approver.
      // A vendor's Design Document always needs a senior review: the submitter's reviewer, or else the
      // reviewer of the vendor who created it.
      const me = await auth.getUser(user.id);
      const active = async id => { const u = id && id !== user.id ? await auth.getUser(id) : null; return u && u.status === 'active' && u.role !== 'vendor' ? u : null; };
      const reviewer = (await active(me && me.reviewer_id)) || (ini.vendor ? await active(ini.creator_reviewer) : null);
      if (ini.vendor && !reviewer) throw bad('no_reviewer', 'Vendor work needs a senior team member to review it first, and no active reviewer is assigned. Ask the team lead to choose one in the admin panel.');
      const inReview = !!reviewer;
      const { rows } = await pool.query(`INSERT INTO approval_requests (initiative_id, gate, status, submitted_by, note, fingerprint, reviewer_id, queued_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [initiativeId, gateKey, inReview ? 'in_review' : 'pending', user.id, text || null, fingerprint(gateKey, ini.data), inReview ? reviewer.id : null, inReview ? null : new Date()]);
      await auth.audit(user.id, 'approval.submitted', initiativeId, { gate: gateKey, requestId: Number(rows[0].id), review: inReview ? reviewer.id : undefined });
      return { requestId: rows[0].id };
    },

    async withdraw(user, initiativeId, gateKey) {
      const r = (await current(initiativeId))[gateKey];
      if (!r || !['pending', 'in_review'].includes(r.status)) throw bad('conflict', 'Nothing is waiting for review or approval here.');
      if (r.submitted_by !== user.id && user.role !== 'admin') throw bad('forbidden', 'Only the person who submitted it (or an admin) can withdraw it.');
      await pool.query(`UPDATE approval_requests SET status = 'withdrawn', decided_by = $2, decided_at = now() WHERE id = $1`, [r.id, user.id]);
      await auth.audit(user.id, 'approval.withdrawn', initiativeId, { gate: gateKey, requestId: Number(r.id) });
    },

    async decide(user, initiativeId, gateKey, decision, comment) {
      const s = await settings();
      const r = (await current(initiativeId))[gateKey];
      if (r && r.status === 'in_review') throw bad('conflict', 'This submission is still with its reviewer.');
      if (!r || r.status !== 'pending') throw bad('conflict', 'Nothing is waiting for approval here.');
      if (r.submitted_by === user.id) throw bad('self', 'You cannot approve or return your own submission. Another approver must decide.');
      if (r.reviewed_by === user.id) throw bad('self', 'You reviewed this submission, so another approver must decide.');
      const role = await approverRole(user, r, s);
      if (!role) throw bad('forbidden', 'Your account cannot approve this.');
      const text = comment ? String(comment).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 2000) : '';
      if (decision === 'returned' && !text) throw bad('invalid', 'Say what needs to change before returning it.');
      // Approve what was submitted: the content must not have changed since (it is locked while pending).
      if (decision === 'approved') {
        const ini = await loadInitiative(initiativeId);
        if (fingerprint(gateKey, ini.data) !== r.fingerprint) throw bad('conflict', 'The initiative changed after it was submitted. Return it so it can be resubmitted.');
      }
      await pool.query(`UPDATE approval_requests SET status = $2, decided_by = $3, decided_at = now(), decided_as = $4, comment = $5 WHERE id = $1`, [r.id, decision, user.id, role, text || null]);
      await auth.audit(user.id, decision === 'approved' ? 'approval.approved' : 'approval.returned', initiativeId, { gate: gateKey, requestId: Number(r.id), as: role });
    },

    // ---- admin ----
    async getSettings() {
      const s = await settings();
      const { rows } = await pool.query(`SELECT d.*, u.display_name FROM approval_delegations d JOIN users u ON u.id = d.user_id ORDER BY d.revoked_at IS NOT NULL, d.to_date DESC LIMIT 50`);
      const today = todayIn(TZ);
      return {
        ...s, timezone: TZ,
        delegations: rows.map(d => {
          const from = new Date(d.from_date).toISOString().slice(0, 10), to = new Date(d.to_date).toISOString().slice(0, 10);
          return { id: Number(d.id), userId: d.user_id, userName: d.display_name, from, to, revoked: !!d.revoked_at,
            state: d.revoked_at ? 'revoked' : to < today ? 'ended' : from > today ? 'scheduled' : 'active' };
        })
      };
    },
    async saveSettings(admin, body) {
      const s = await settings(), next = { ...s };
      if (body.backupApprover !== undefined) {
        if (body.backupApprover === null || body.backupApprover === '') next.backupApprover = null;
        else {
          const u = await auth.getUser(String(body.backupApprover));
          if (!u || u.status === 'disabled' || u.role === 'vendor') throw bad('invalid', 'Choose an active team member or admin as the backup approver.');
          next.backupApprover = u.id;
        }
      }
      for (const k of ['overdueDays', 'escalateDays']) if (body[k] !== undefined) {
        const n = Number(body[k]);
        if (!Number.isInteger(n) || n < 1 || n > 20) throw bad('invalid', 'Working days must be a whole number from 1 to 20.');
        next[k] = n;
      }
      await pool.query(`INSERT INTO app_settings (key, value) VALUES ('approvals', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [next]);
      await auth.audit(admin.id, 'approval.settings_changed', null, next);
      return api.getSettings();
    },
    async addDelegation(admin, body) {
      const u = await auth.getUser(String(body.userId || ''));
      if (!u || u.role !== 'member' || u.status !== 'active') throw bad('invalid', 'Choose an active team member.');
      const re = /^\d{4}-\d{2}-\d{2}$/;
      if (!re.test(body.from || '') || !re.test(body.to || '') || isNaN(Date.parse(body.from)) || isNaN(Date.parse(body.to))) throw bad('invalid', 'Enter a start and end date.');
      if (body.to < body.from) throw bad('invalid', 'The end date is before the start date.');
      if (body.to < todayIn(TZ)) throw bad('invalid', 'The end date is in the past.');
      if ((Date.parse(body.to) - Date.parse(body.from)) / 864e5 > 92) throw bad('invalid', 'A delegation can last at most three months.');
      const { rows } = await pool.query(`INSERT INTO approval_delegations (user_id, from_date, to_date, created_by) VALUES ($1, $2, $3, $4) RETURNING id`, [u.id, body.from, body.to, admin.id]);
      await auth.audit(admin.id, 'approval.delegated', u.id, { from: body.from, to: body.to, delegationId: Number(rows[0].id) });
      return api.getSettings();
    },
    async revokeDelegation(admin, id) {
      const { rows } = await pool.query(`UPDATE approval_delegations SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING user_id`, [id]);
      if (!rows[0]) throw bad('not_found', 'No such delegation.');
      await auth.audit(admin.id, 'approval.delegation_revoked', rows[0].user_id, { delegationId: Number(id) });
      return api.getSettings();
    },

    // Records overdue and escalated submissions in the activity log (runs every 15 minutes).
    async sweep() {
      const s = await settings();
      const { rows } = await pool.query(`SELECT c.* FROM (SELECT DISTINCT ON (initiative_id, gate) * FROM approval_requests ORDER BY initiative_id, gate, id DESC) c WHERE c.status = 'pending' AND (NOT c.overdue_logged OR NOT c.escalated_logged)`);
      for (const r of rows) {
        const t = timing(r, s);
        if (t.overdue && !r.overdue_logged) { await pool.query(`UPDATE approval_requests SET overdue_logged = true WHERE id = $1`, [r.id]); await auth.audit(null, 'approval.overdue', r.initiative_id, { gate: r.gate, requestId: Number(r.id) }); }
        if (t.escalated && !r.escalated_logged) { await pool.query(`UPDATE approval_requests SET escalated_logged = true WHERE id = $1`, [r.id]); await auth.audit(null, 'approval.escalated', r.initiative_id, { gate: r.gate, requestId: Number(r.id), to: s.backupApprover }); }
      }
    }
  };
  api.sweep().catch(() => {});
  setInterval(() => api.sweep().catch(e => console.error('approval sweep:', e.message)), 15 * 60 * 1000).unref();
  return api;
}
