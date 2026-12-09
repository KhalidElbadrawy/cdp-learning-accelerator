// Admin panel: accounts, what each account may do, and the activity log.
import { esc, icon, each, when, plural } from '../dom.js';
import { approvalSettingsView } from './approvals.js';

export const PERM_LABELS = [
  ['create', 'Create initiatives'],
  ['edit', 'Edit initiatives'],
  ['delete', 'Delete and restore initiatives'],
  ['rafeeq', 'Use Rafeeq']
];
const ACTIONS = {
  'login': 'Signed in', 'logout': 'Signed out', 'login.failed': 'Failed sign-in', 'login.lockout': 'Locked out after wrong passwords',
  'login.locked': 'Sign-in while locked', 'password.changed': 'Changed own password', 'user.created': 'Created account',
  'user.updated': 'Changed account', 'user.password_reset': 'Issued temporary password', 'user.signed_out': 'Signed account out everywhere',
  'accounts.seeded': 'Starting accounts created', 'admin.initial_password_set': 'Admin first password set',
  'approval.submitted': 'Submitted a gate for approval', 'approval.approved': 'Approved a gate', 'approval.returned': 'Returned a gate for changes',
  'approval.withdrawn': 'Withdrew a submission', 'approval.invalidated': 'Approved content changed (needs re-approval)', 'approval.overdue': 'Approval overdue',
  'approval.escalated': 'Approval escalated to the backup approver', 'approval.delegated': 'Delegated approval', 'approval.delegation_revoked': 'Cancelled a delegation',
  'approval.settings_changed': 'Changed escalation settings',
  'approval.review_passed': 'Reviewed and passed to the approver', 'approval.review_returned': 'Reviewed and sent back for changes'
};
export const ROLE_LABEL = { admin: 'Admin', member: 'Team member', vendor: 'Vendor' };
const when2 = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

function statusChip(u) {
  if (u.status === 'pending' || !u.hasPassword) return '<span class="chip soft">Not set up</span>';
  if (u.status === 'disabled') return '<span class="chip warn">Disabled</span>';
  if (u.expiresAt && new Date(u.expiresAt).getTime() + 864e5 <= Date.now()) return '<span class="chip warn">Access ended</span>';
  if (u.locked) return '<span class="chip warn">Locked</span>';
  return '<span class="chip info">Active</span>';
}
function limits(u, users = []) {
  if (u.role === 'admin') return 'Full access';
  const rev = u.reviewerId ? users.find(x => x.id === u.reviewerId) : null;
  return [limitsText(u), rev ? `reviewed by ${rev.displayName}` : ''].filter(Boolean).join(' · ');
}
function limitsText(u) {
  const off = PERM_LABELS.filter(([k]) => !u.permissions[k]).map(([, l]) => l.toLowerCase());
  const bits = [off.length ? 'Cannot ' + off.join(', ').replace(' initiatives', '') : 'Full use of the tool'];
  if (u.scope === 'own' || u.role === 'vendor') bits.push('own initiatives only');
  if (u.rafeeqDailyLimit != null && u.permissions.rafeeq) bits.push(`Rafeeq ${u.rafeeqToday}/${u.rafeeqDailyLimit} today`);
  if (u.expiresAt) bits.push('until ' + new Date(u.expiresAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));
  return bits.join(' · ');
}

// The edit form for one account, or the create form (u = null).
function accountForm(s, u) {
  const creating = !u, me = s.auth.user, f = s.admin.form || {};
  const v = k => (f[k] !== undefined ? f[k] : u ? u[k] : undefined);
  const role = v('role') || 'member', perms = v('permissions') || { create: true, edit: true, delete: true, rafeeq: true };
  const self = u && u.id === me.id;
  return `<form class="card admin-form" data-submit="${creating ? 'admin-create' : 'admin-save'}" data-id="${esc(u ? u.id : '')}" novalidate>
    <div class="row between"><h3 class="h3" style="font-size:17px">${creating ? 'New account' : `${esc(u.displayName)} <span class="tiny">${esc(u.id)}</span>`}</h3>
      <button class="link small" type="button" data-act="admin-close">Close</button></div>
    ${when(s.admin.formError, `<div class="notice warn" role="alert">${icon('alert', 16, '#F5A3F5')}<span>${esc(s.admin.formError)}</span></div>`)}
    <div class="grid2">
      <div class="field"><label for="af-name">Name</label><input class="input" id="af-name" name="displayName" maxlength="80" required value="${esc(v('displayName') || '')}" placeholder="For example, Sara Ahmed"></div>
      <div class="field"><label for="af-user">Username</label><input class="input" id="af-user" name="username" maxlength="40" required autocapitalize="none" spellcheck="false" value="${esc(v('username') || '')}" placeholder="for example, sara.ahmed"></div>
      <div class="field"><label for="af-role">Role</label><select class="select" id="af-role" name="role" data-chg="af-role" ${self ? 'disabled' : ''}>
        ${each(['member', 'vendor', 'admin'], r => `<option value="${r}" ${role === r ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`)}</select>
        ${when(self, '<span class="tiny">You cannot change your own role.</span>')}</div>
      ${creating ? '' : `<div class="field"><label for="af-status">Status</label><select class="select" id="af-status" name="status" ${self || !u.hasPassword ? 'disabled' : ''}>
        <option value="active" ${u.status === 'active' ? 'selected' : ''}>Active</option><option value="disabled" ${u.status === 'disabled' ? 'selected' : ''}>Disabled (signed out, cannot sign in)</option></select>
        ${when(!u.hasPassword, '<span class="tiny">Becomes active when you issue a temporary password.</span>')}</div>`}
    </div>
    ${role === 'admin' ? '<p class="small">Admins can use everything, including this panel.</p>' : `
    ${when(role === 'vendor', '<p class="small">Vendors use the whole tool but only ever see the initiatives they created, in Ongoing and Completed. Every gate goes to their senior reviewer: the reviewer approves Define and Learning and assessment, and the Design Document then also goes to the team lead for final approval. Vendors cannot review or approve.</p>')}
    <fieldset class="perm-set"><legend class="label">What this person can do</legend>
      ${each(PERM_LABELS, ([k, l]) => `<label class="perm-check"><input class="check" type="checkbox" name="perm-${k}" ${perms[k] ? 'checked' : ''}> ${l}</label>`)}
    </fieldset>
    <div class="grid2">
      ${role === 'vendor' ? `<div class="field"><span class="label">Initiatives they see</span><input type="hidden" name="scope" value="own"><span class="small">Only initiatives they created (always, for vendors)</span></div>`
      : `<div class="field"><label for="af-scope">Initiatives they see</label><select class="select" id="af-scope" name="scope">
        <option value="all" ${(v('scope') || 'all') === 'all' ? 'selected' : ''}>All initiatives</option><option value="own" ${v('scope') === 'own' ? 'selected' : ''}>Only initiatives they created</option></select></div>`}
      <div class="field"><label for="af-limit">Rafeeq requests per day</label><input class="input" id="af-limit" name="rafeeqDailyLimit" type="number" min="0" max="10000" step="1" inputmode="numeric" value="${esc(v('rafeeqDailyLimit') ?? '')}" placeholder="No limit"></div>
      <div class="field"><label for="af-exp">Access ends on</label><input class="input" id="af-exp" name="expiresAt" type="date" value="${esc(v('expiresAt') || '')}"><span class="tiny">Leave empty for no end date.</span></div>
      <div class="field"><label for="af-rev">${role === 'vendor' ? 'Senior reviewer <span class="tiny">(required)</span>' : 'Reviewer'}</label><select class="select" id="af-rev" name="reviewerId">
        <option value="">${role === 'vendor' ? 'Choose the senior team member' : 'No reviewer (submits straight to the approver)'}</option>
        ${each((s.admin.users || []).filter(x => x.status !== 'disabled' && x.role !== 'vendor' && (!u || (x.id !== u.id && x.reviewerId !== u.id))), x => `<option value="${esc(x.id)}" ${v('reviewerId') === x.id ? 'selected' : ''}>${esc(x.displayName)} (${esc(x.id)})</option>`)}</select>
        <span class="tiny">${role === 'vendor' ? 'Approves the vendor\'s Define and Learning gates and reviews their Design Document before the team lead.' : 'For junior team members: a senior person checks their gate submissions before the approver sees them.'}</span></div>
    </div>`}
    <div class="row" style="gap:10px;flex-wrap:wrap">
      <button class="btn" type="submit" ${s.admin.busy ? 'disabled' : ''}>${creating ? 'Create account' : 'Save changes'}</button>
      ${creating ? '' : `<button class="btn ghost" type="button" data-act="admin-reset" data-id="${esc(u.id)}">${icon('lock', 14)} ${u.hasPassword ? 'Reset password' : 'Issue temporary password'}</button>
      ${when(!self && u.hasPassword, `<button class="btn ghost" type="button" data-act="admin-signout" data-id="${esc(u.id)}">Sign out everywhere</button>`)}`}
    </div>
    ${creating ? '<p class="tiny" style="margin:0">A one-time temporary password is shown after you create the account. The person sets their own password when they first sign in.</p>' : ''}
  </form>`;
}

export function adminView(s) {
  const a = s.admin || {};
  if (!a.users) return `<div class="empty"><span class="spinner"></span><span class="small">Loading accounts…</span></div>`;
  const tab = a.tab || 'accounts';
  const editing = a.editId && a.users.find(u => u.id === a.editId);
  const counts = { admin: a.users.filter(u => u.role === 'admin').length, member: a.users.filter(u => u.role === 'member').length, vendor: a.users.filter(u => u.role === 'vendor').length };
  return `<section class="stack" style="gap:18px">
    <div class="row between" style="align-items:flex-end">
      <div class="stack" style="gap:6px"><h2 style="font-size:22px">Admin panel</h2>
        <p class="lead">Create accounts, decide what each person can do, and see who did what. Changes apply straight away.</p></div>
      ${when(tab === 'accounts', '<button class="btn" data-act="admin-new">New account ' + icon('arrow', 15) + '</button>')}
    </div>
    <div class="tabs" role="tablist" aria-label="Admin panel">
      <button class="tab" role="tab" aria-selected="${tab === 'accounts'}" data-act="admin-tab" data-tab="accounts">Accounts <span class="chip soft" style="padding:1px 8px">${a.users.length}</span></button>
      <button class="tab" role="tab" aria-selected="${tab === 'approvals'}" data-act="admin-tab" data-tab="approvals">Approvals</button>
      <button class="tab" role="tab" aria-selected="${tab === 'audit'}" data-act="admin-tab" data-tab="audit">Activity log</button>
    </div>
    ${when(a.temp, () => `<div class="notice ok temp-pass" role="status">${icon('lock', 18, '#8BD46A')}<div class="stack" style="gap:6px;flex:1">
      <b>Temporary password for ${esc(a.temp.name)} (${esc(a.temp.id)}, username ${esc(a.temp.username)})</b>
      <code class="pass">${esc(a.temp.password)}</code>
      <span class="small">Give it to them in person or by phone. It is shown only once and must be changed at first sign-in.</span></div>
      <div class="stack" style="gap:6px"><button class="btn small" data-act="admin-copy-temp">${icon('copy', 14)} Copy</button><button class="btn small ghost" data-act="admin-hide-temp">Done</button></div></div>`)}
    ${tab === 'approvals' ? approvalSettingsView(s) : tab === 'accounts' ? `
      ${when(a.creating, () => accountForm(s, null))}
      ${when(editing, () => accountForm(s, editing))}
      <div class="card" style="padding:8px 24px 14px"><div class="table-wrap"><table class="data" style="min-width:900px">
        <thead><tr><th>ID</th><th>Name</th><th>Role</th><th>Status</th><th>Limits</th><th>Last sign-in</th><th class="num">Action</th></tr></thead>
        <tbody>${each(a.users, u => `<tr class="${a.editId === u.id ? 'hl' : ''}">
          <td class="tabular" style="white-space:nowrap">${esc(u.id)}</td>
          <td><b style="font-weight:500">${esc(u.displayName)}</b><br><span class="tiny">${esc(u.username)}${u.id === s.auth.user.id ? ' · you' : ''}</span></td>
          <td>${ROLE_LABEL[u.role] || u.role}</td>
          <td>${statusChip(u)}</td>
          <td class="small" style="max-width:300px">${esc(limits(u, a.users))}</td>
          <td class="small" style="white-space:nowrap">${esc(when2(u.lastLoginAt))}</td>
          <td class="num"><button class="btn small ghost" data-act="admin-edit" data-id="${esc(u.id)}">${icon('edit', 14)} Edit</button></td></tr>`)}</tbody></table></div></div>
      <p class="tiny">${plural(counts.admin, 'admin')} · ${plural(counts.member, 'team member')} · ${plural(counts.vendor, 'vendor')}. Every account keeps its ID for good; names and usernames can change.</p>`
    : `<div class="card" style="padding:8px 24px 14px">${a.audit ? `<div class="table-wrap"><table class="data" style="min-width:820px">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Account</th><th>Details</th></tr></thead>
        <tbody>${each(a.audit, e => `<tr>
          <td class="small" style="white-space:nowrap">${esc(when2(e.at))}</td>
          <td class="small">${esc(e.userName || e.userId || 'System')}</td>
          <td class="small">${esc(ACTIONS[e.action] || e.action)}</td>
          <td class="small tabular">${esc(e.target || '')}</td>
          <td class="tiny" style="max-width:320px;overflow-wrap:anywhere">${esc(detailText(e))}</td></tr>`)}</tbody></table></div>
        <p class="tiny">The latest ${a.audit.length} events.</p>` : '<div class="empty"><span class="spinner"></span></div>'}</div>`}
  </section>`;
}

function detailText(e) {
  const d = e.detail || {};
  if (e.action === 'login.failed') return { wrong_password: 'Wrong password', unknown_user: `Unknown username "${d.username || ''}"`, not_set_up: 'Account not set up', disabled: 'Account disabled', expired: 'Access ended' }[d.reason] || '';
  if (e.action.startsWith('approval.') && d.gate) return `${{ define: 'Define', learning: 'Learning and assessment', handoff: 'Hand-off' }[d.gate] || d.gate} gate${d.as && d.as !== 'admin' ? ` (as ${d.as} approver)` : ''}`;
  if (e.action === 'approval.delegated') return `from ${d.from} to ${d.to}`;
  if (e.action === 'user.created') return `${d.username} as ${(ROLE_LABEL[d.role] || 'team member').toLowerCase()}`;
  if (e.action === 'user.updated') return Object.entries(d).map(([k, v]) => `${{ display_name: 'name', rafeeq_daily_limit: 'Rafeeq limit', expires_at: 'access ends' }[k] || k}: ${v === null ? 'none' : typeof v === 'object' ? Object.entries(v).filter(([, on]) => !on).map(([p]) => 'no ' + p).join(', ') || 'all allowed' : v}`).join('; ');
  return '';
}
