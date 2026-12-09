// Approval gates in the interface: the panel at each gate, the approvers' queue, the approval
// settings in the admin panel, and short status labels for lists.
import { esc, icon, each, when } from '../dom.js';
import { gates } from '../../engine/initiative.js';
import { isVendorInit, reviewerFinal } from '../store.js';

const READY = { define: g => g.capability, learning: g => g.assessConfirmed, handoff: g => g.handoff };
const NEXT = { define: ['learning', 'Continue to Learning Modes'], learning: ['upload', 'Continue to Upload Activities'], handoff: null };
const fmt = d => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const day = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const AS = { admin: '', delegate: ' (delegated approver)', backup: ' (backup approver, after escalation)', reviewer: ' (senior reviewer)' };

export const gateState = (s, id, key) => ((s.approvals.byInitiative || {})[id] || {})[key] || { status: 'none' };
// A gate's name for one initiative: on vendor initiatives the hand-off gate is the Design Document gate.
export const gateName = (s, id, key) => (key === 'handoff' && isVendorInit(s, id) ? 'Design Document' : ((s.approvals.gates || []).find(g => g.key === key) || {}).label || key);
const VENDOR_CHECKS = 'The Design Document: learning paths, the deviation register and every section of the document';

function dueChip(st) {
  if (st.escalated) return '<span class="chip warn">Escalated to the backup approver</span>';
  if (st.overdue) return '<span class="chip warn">Overdue</span>';
  return `<span class="chip soft">Due ${esc(fmt(st.dueAt))}</span>`;
}

// Whether the signed-in user may decide this pending submission.
export function canDecide(s, st) {
  const me = s.auth.user, a = s.approvals;
  if (!me || !a.canApprove || st.status !== 'pending' || st.submittedBy === me.id || st.reviewedBy === me.id) return false;
  return me.role === 'admin' || !!a.delegation || (a.isBackup && !!st.escalated);
}
// Whether the signed-in user may review this submission: its reviewer, or an admin stepping in.
export function canReviewIt(s, st) {
  const me = s.auth.user;
  return !!(me && st.status === 'in_review' && st.submittedBy !== me.id && (st.reviewerId === me.id || me.role === 'admin'));
}

export function gatePanel(s, init, key) {
  const a = s.approvals;
  if (!a.enabled || !init || !init.created) return '';
  const g0 = (a.gates || []).find(g => g.key === key);
  if (!g0) return '';
  const vendor = isVendorInit(s, init.id), doc = vendor && key === 'handoff', final = reviewerFinal(s, init.id, key);
  const gate = doc ? { ...g0, label: gateName(s, init.id, key), checks: VENDOR_CHECKS } : g0;
  const st = gateState(s, init.id, key), me = s.auth.user;
  const order = (a.gates || []).map(g => g.key);
  const earlier = order.slice(0, order.indexOf(key)).filter(k => gateState(s, init.id, k).status !== 'approved');
  const ready = READY[key] ? READY[key](gates(init)) : false;
  const busy = a.busy === key;
  const head = (tone, title) => `<div class="row between" style="gap:10px"><div class="row" style="gap:10px">${icon('shield', 18, tone)}<h3 class="h3" style="font-size:16px">${title}</h3></div>
    <button class="link small" data-act="approval-history" data-id="${esc(init.id)}">${a.historyFor === init.id ? 'Hide history' : 'History'}</button></div>`;
  let body;
  if (st.status === 'approved') {
    const next = NEXT[key];
    body = `${head('#8BD46A', `${esc(gate.label)} gate approved`)}
      <p class="small">Approved by <b>${esc(st.decidedByName)}</b>${AS[st.decidedAs] || ''} on ${esc(fmt(st.decidedAt))}.${st.comment ? ` “${esc(st.comment)}”` : ''}</p>
      ${next ? `<div><button class="btn small" data-act="go" data-screen="${next[0]}">${esc(next[1])} ${icon('arrow', 14)}</button></div>` : doc ? '<p class="small">The Design Document is approved and can now be downloaded.</p>' : '<p class="small">The Design Document can now be downloaded and sent to the vendor.</p>'}`;
  } else if (st.status === 'in_review') {
    const review = canReviewIt(s, st), mine = me && st.submittedBy === me.id, stepIn = review && st.reviewerId !== me.id;
    body = `${head('#66BEFF', `${esc(gate.label)} gate: with the reviewer`)}
      <div class="row" style="gap:8px;flex-wrap:wrap"><span class="chip info">Review by ${esc(st.reviewerName || '')}</span>${st.overdue ? '<span class="chip warn">Review overdue</span>' : `<span class="chip soft">Review due ${esc(fmt(st.dueAt))}</span>`}</div>
      <p class="small">Submitted by <b>${esc(st.submittedByName)}</b> on ${esc(fmt(st.submittedAt))}.${st.note ? ` Note: “${esc(st.note)}”` : ''} ${esc(st.reviewerName || 'The reviewer')} ${final ? 'approves it, which opens the next phase, or sends it back' : 'checks it first, then passes it to the approver or sends it back'}. The initiative is read-only meanwhile.</p>
      ${review ? `${stepIn ? `<p class="small" style="color:var(--quantum-pale)">You are stepping in for ${esc(st.reviewerName)} as admin.</p>` : ''}
        <div class="field"><label for="ap-comment">Review comment <span class="tiny">(required to send it back)</span></label>
          <textarea class="textarea" id="ap-comment" rows="2" maxlength="2000" data-inp="approval-comment" placeholder="What is good, or what needs to change">${esc(a.comment || '')}</textarea></div>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <button class="btn small" data-act="approval-review" data-id="${esc(init.id)}" data-gate="${key}" data-decision="pass" ${final ? 'data-final="1"' : ''} ${busy ? 'disabled' : ''}>${icon('check', 14)} ${final ? 'Approve' : 'Pass to approver'}</button>
          <button class="btn small ghost" data-act="approval-review" data-id="${esc(init.id)}" data-gate="${key}" data-decision="send-back" ${busy ? 'disabled' : ''}>Send back for changes</button>
        </div><p class="tiny">${final ? 'Vendor initiative: you are the approver for this gate, and approving it opens the next phase. (Only the Design Document gate also goes to the team lead.)' : 'Whoever reviews a submission cannot also approve it.'}</p>` : ''}
      ${when(mine || (me && me.role === 'admin'), `<div><button class="btn small ghost" data-act="approval-act" data-id="${esc(init.id)}" data-gate="${key}" data-action="withdraw" ${busy ? 'disabled' : ''}>Withdraw submission</button></div>`)}`;
  } else if (st.status === 'pending') {
    const decide = canDecide(s, st), mine = me && st.submittedBy === me.id;
    body = `${head('#66BEFF', `${esc(gate.label)} gate: waiting for approval`)}
      <div class="row" style="gap:8px;flex-wrap:wrap">${dueChip(st)}</div>
      <p class="small">Submitted by <b>${esc(st.submittedByName)}</b> on ${esc(fmt(st.submittedAt))}.${st.note ? ` Note: “${esc(st.note)}”` : ''} The initiative is read-only until the approver decides.</p>
      ${st.reviewedBy ? `<p class="small">Reviewed by <b>${esc(st.reviewedByName)}</b> on ${esc(fmt(st.reviewedAt))}.${st.reviewComment ? ` “${esc(st.reviewComment)}”` : ''}</p>` : ''}
      ${me && st.reviewedBy === me.id ? '<p class="tiny">You reviewed this submission, so another approver will decide.</p>' : ''}
      <p class="small">The approver checks: ${esc(gate.checks)}.</p>
      ${decide ? `<div class="field"><label for="ap-comment">Comment ${'<span class="tiny">(required to return it)</span>'}</label>
          <textarea class="textarea" id="ap-comment" rows="2" maxlength="2000" data-inp="approval-comment" placeholder="What is good, or what needs to change">${esc(a.comment || '')}</textarea></div>
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <button class="btn small" data-act="approval-decide" data-id="${esc(init.id)}" data-gate="${key}" data-decision="approve" ${busy ? 'disabled' : ''}>${icon('check', 14)} Approve</button>
          <button class="btn small ghost" data-act="approval-decide" data-id="${esc(init.id)}" data-gate="${key}" data-decision="return" ${busy ? 'disabled' : ''}>Return for changes</button>
          ${a.delegation && me.role !== 'admin' ? `<span class="tiny">You are approving on the admin's behalf until ${esc(day(a.delegation.to))}.</span>` : ''}
        </div>`
      : mine ? '<p class="tiny">You cannot approve your own submission. Another approver will decide.</p>' : ''}
      ${when(mine || (me && me.role === 'admin'), `<div><button class="btn small ghost" data-act="approval-act" data-id="${esc(init.id)}" data-gate="${key}" data-action="withdraw" ${busy ? 'disabled' : ''}>Withdraw submission</button></div>`)}`;
  } else {
    const returned = st.status === 'returned', changed = st.status === 'changed';
    const blocked = earlier.length ? `The ${esc(gateName(s, init.id, earlier[0]))} gate must be approved first.` : (!ready ? esc(gate.readyText) : '');
    body = `${head(returned || changed ? '#F5A3F5' : '#66BEFF', `${esc(gate.label)} gate: ${returned ? 'returned for changes' : changed ? 'changed after approval' : 'approval needed'}`)}
      ${returned ? `<div class="notice warn">${icon('alert', 16, '#F5A3F5')}<span><b>${esc(st.decidedByName)}</b>${st.decidedAs === 'reviewer' ? ' (reviewer) sent it back' : ' returned it'} on ${esc(fmt(st.decidedAt))}: “${esc(st.comment || '')}” Make the changes, then submit again.</span></div>` : ''}
      ${changed ? `<div class="notice warn">${icon('alert', 16, '#F5A3F5')}<span>This gate was approved by ${esc(st.decidedByName)} on ${esc(day(st.decidedAt))}, but something it covers changed on ${esc(day(st.changedAt))}. Submit it again; later steps wait until it is re-approved.</span></div>` : ''}
      ${doc ? `<p class="small">When the Design Document is ready, submit it: a senior team member reviews it first, then the team lead gives the final review and approval. You can see the document below at any time; the final copy can be downloaded once it is approved.</p>
      <p class="small">Checked: ${esc(gate.checks)}.</p>` : ''}
      ${final ? `<p class="small">Before the next phase opens, your senior reviewer checks: ${esc(gate.checks)}. Once they approve it, the next phase opens.</p>` : ''}
      <p class="small" ${vendor ? 'hidden' : ''}>Before the next phase opens, an approver checks: ${esc(gate.checks)}. Overdue after ${a.settings.overdueDays} working day${a.settings.overdueDays === 1 ? '' : 's'}; escalated to the backup approver after ${a.settings.escalateDays} more.</p>
      ${blocked ? `<p class="small" style="color:var(--quantum-pale)">${blocked}</p>` : ''}
      <div class="field"><label for="ap-note">Note for the ${vendor ? 'reviewer' : 'approver'} <span class="tiny">(optional)</span></label>
        <textarea class="textarea" id="ap-note" rows="2" maxlength="1000" data-inp="approval-note" placeholder="Anything the ${vendor ? 'reviewer' : 'approver'} should know">${esc(a.note || '')}</textarea></div>
      <div><button class="btn small" data-act="approval-act" data-id="${esc(init.id)}" data-gate="${key}" data-action="submit" ${blocked || busy ? 'disabled' : ''}>${icon('shield', 14)} ${doc ? 'Submit Design Document for review' : vendor ? 'Submit for review' : 'Submit for approval'}</button></div>`;
  }
  const hist = a.historyFor === init.id && Array.isArray(a.history) ? `<div class="table-wrap"><table class="data"><thead><tr><th>Gate</th><th>Outcome</th><th>Submitted</th><th>Decided</th><th>Comment</th></tr></thead><tbody>
    ${each(a.history, h => `<tr><td class="small">${esc(gateName(s, init.id, h.gate))}</td>
      <td class="small">${esc({ in_review: 'With the reviewer', pending: 'Waiting', approved: 'Approved', changed: 'Approved, then changed', returned: 'Returned', withdrawn: 'Withdrawn' }[h.status] || h.status)}</td>
      <td class="small">${esc(h.submittedByName)}<br><span class="tiny">${esc(fmt(h.submittedAt))}</span></td>
      <td class="small">${h.decidedAt ? `${esc(h.decidedByName || '')}${AS[h.decidedAs] || ''}<br><span class="tiny">${esc(fmt(h.decidedAt))}</span>` : '—'}</td>
      <td class="tiny" style="max-width:280px">${esc(h.comment || h.note || '')}</td></tr>`)}</tbody></table></div>` : '';
  return `<div class="card gate-panel gate-${st.status}" id="gate-${key}">${body}${hist}</div>`;
}

// Short label for lists: the furthest gate's state.
export function approvalLabel(s, id) {
  if (!s.approvals.enabled) return '';
  const order = (s.approvals.gates || []).map(g => g.key);
  for (const k of order.slice().reverse()) {
    const st = gateState(s, id, k), label = gateName(s, id, k);
    if (st.status === 'in_review') return `${label}: with the reviewer (${st.reviewerName || ''})${st.overdue ? ', overdue' : ''}`;
    if (st.status === 'pending') return `${label}: waiting for approval${st.escalated ? ' (escalated)' : st.overdue ? ' (overdue)' : ''}`;
    if (st.status === 'returned') return `${label}: returned for changes`;
    if (st.status === 'changed') return `${label}: needs re-approval`;
    if (st.status === 'approved') return `${label} gate approved`;
  }
  return '';
}

export function approvalsQueueView(s) {
  const a = s.approvals;
  if (!a.queue) return '<div class="empty"><span class="spinner"></span><span class="small">Loading approvals…</span></div>';
  const mine = a.queue.filter(x => x.canDecide), other = a.queue.filter(x => !x.canDecide);
  const row = x => `<tr>
    <td><b style="font-weight:500">${esc(x.initiativeName)}</b><br><span class="tiny">${esc(x.gateLabel)} gate · ${x.stage === 'review' ? `review by ${esc(x.reviewerName || '')}` : x.reviewedByName ? `reviewed by ${esc(x.reviewedByName)}` : 'approval'}</span></td>
    <td class="small">${esc(x.submittedByName)}<br><span class="tiny">${esc(fmt(x.submittedAt))}</span></td>
    <td>${x.stage === 'review' ? (x.overdue ? '<span class="chip warn">Review overdue</span>' : `<span class="chip soft">Review due ${esc(fmt(x.dueAt))}</span>`) : dueChip(x)}</td>
    <td class="tiny" style="max-width:260px">${esc(x.note || '')}</td>
    <td class="num"><button class="btn small ${x.canDecide ? '' : 'ghost'}" data-act="approval-open" data-id="${esc(x.initiativeId)}" data-screen="${esc(x.screen)}">${x.canDecide ? 'Review' : 'Open'}</button></td></tr>`;
  const table = list => `<div class="table-wrap"><table class="data" style="min-width:760px"><thead><tr><th>Initiative and gate</th><th>Submitted</th><th>Timing</th><th>Note</th><th class="num">Action</th></tr></thead><tbody>${each(list, row)}</tbody></table></div>`;
  return `<section class="stack" style="gap:18px">
    <div class="stack" style="gap:6px"><h2 style="font-size:22px">Approvals</h2>
      <p class="lead">Gate submissions waiting for a review or a decision, oldest first. Open one to check the initiative, then pass it on, approve it, or send it back with a comment.</p>
      ${when(a.delegation && s.auth.user.role !== 'admin', () => `<p class="small">You can approve on the admin's behalf from ${esc(day(a.delegation.from))} to ${esc(day(a.delegation.to))}.</p>`)}
      ${when(a.isBackup, '<p class="small">You are the backup approver: you can decide submissions once they escalate.</p>')}</div>
    <div class="card" style="padding:8px 24px 14px">${mine.length ? table(mine) : '<div class="empty"><b>Nothing waiting for you</b><p class="small">New submissions appear here.</p></div>'}</div>
    ${when(other.length, () => `<h3 class="h3">Waiting for someone else</h3><p class="small">Your own submissions, or ones you can decide only after they escalate.</p><div class="card" style="padding:8px 24px 14px">${table(other)}</div>`)}
  </section>`;
}

export function approvalSettingsView(s) {
  const st = s.admin.approvalSettings, users = s.admin.users || [];
  if (!st) return '<div class="card"><div class="empty"><span class="spinner"></span></div></div>';
  const members = users.filter(u => u.role === 'member' && u.status === 'active');
  const active = users.filter(u => u.status === 'active' && u.role !== 'vendor');
  const STATE = { active: '<span class="chip info">Active now</span>', scheduled: '<span class="chip soft">Scheduled</span>', ended: '<span class="chip soft">Ended</span>', revoked: '<span class="chip soft">Cancelled</span>' };
  const reviewed = users.filter(u => u.role !== 'admin' && u.reviewerId);
  const nameOf = id => (users.find(u => u.id === id) || {}).displayName || id;
  return `<div class="stack" style="gap:16px">
    <div class="card">
      <h3 class="h3" style="font-size:17px">Review stage</h3>
      <p class="small">A team member with a reviewer sends each gate submission to that reviewer first. The reviewer passes it to the approver or sends it back with a comment. Whoever reviews a submission cannot also approve it, and an admin can step in for a reviewer. The escalation clock below starts when a submission reaches the approver; a review is overdue after the same number of working days.</p>
      ${reviewed.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Person</th><th>Reviewed by</th></tr></thead><tbody>
        ${each(reviewed, u => `<tr><td class="small">${esc(u.displayName)} <span class="tiny">${esc(u.id)}${u.role === 'vendor' ? ' · vendor' : ''}</span></td><td class="small">${esc(nameOf(u.reviewerId))} <span class="tiny">${esc(u.reviewerId)}</span></td></tr>`)}</tbody></table></div>` : '<p class="small">Nobody has a reviewer yet.</p>'}
      <p class="tiny">Set or change a reviewer in Accounts: Edit the person, then choose a Reviewer. Vendors always have one: that senior team member approves the vendor's Define and Learning gates, and reviews the Design Document before the team lead's final approval.</p>
    </div>
    <form class="card" data-submit="approval-settings" novalidate>
      <h3 class="h3" style="font-size:17px">Escalation</h3>
      <p class="small">Working days are Monday to Friday (${esc(st.timezone)} time). Admins can always approve; nobody can approve their own submission.</p>
      <div class="grid2">
        <div class="field"><label for="as-backup">Backup approver</label><select class="select" id="as-backup" name="backupApprover">
          <option value="">No backup approver</option>${each(active, u => `<option value="${esc(u.id)}" ${st.backupApprover === u.id ? 'selected' : ''}>${esc(u.displayName)} (${esc(u.id)})</option>`)}</select>
          <span class="tiny">Decides submissions that have escalated. Usually a second admin or a senior team member.</span></div>
        <div class="field"><label for="as-overdue">Overdue after (working days)</label><input class="input" id="as-overdue" name="overdueDays" type="number" min="1" max="20" value="${esc(st.overdueDays)}"></div>
        <div class="field"><label for="as-esc">Escalate after a further (working days)</label><input class="input" id="as-esc" name="escalateDays" type="number" min="1" max="20" value="${esc(st.escalateDays)}"></div>
      </div>
      <div><button class="btn small" type="submit">Save escalation settings</button></div>
    </form>
    <form class="card" data-submit="approval-delegate" novalidate>
      <h3 class="h3" style="font-size:17px">Delegate approval while you are away</h3>
      <p class="small">The team member can approve gate submissions between these dates (not their own). Every decision is recorded as made by them as delegated approver.</p>
      <div class="grid2">
        <div class="field"><label for="dg-user">Team member</label><select class="select" id="dg-user" name="userId">${members.length ? each(members, u => `<option value="${esc(u.id)}">${esc(u.displayName)} (${esc(u.id)})</option>`) : '<option value="">No active team members</option>'}</select></div>
        <div class="field"><label for="dg-from">From</label><input class="input" id="dg-from" name="from" type="date" required></div>
        <div class="field"><label for="dg-to">To (inclusive)</label><input class="input" id="dg-to" name="to" type="date" required></div>
      </div>
      <div><button class="btn small" type="submit" ${members.length ? '' : 'disabled'}>Add delegation</button></div>
      ${st.delegations.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Team member</th><th>From</th><th>To</th><th>State</th><th class="num">Action</th></tr></thead><tbody>
        ${each(st.delegations, d => `<tr><td class="small">${esc(d.userName)} <span class="tiny">${esc(d.userId)}</span></td><td class="small">${esc(day(d.from))}</td><td class="small">${esc(day(d.to))}</td><td>${STATE[d.state] || ''}</td>
          <td class="num">${d.state === 'active' || d.state === 'scheduled' ? `<button class="btn small ghost" type="button" data-act="approval-revoke" data-id="${d.id}">Cancel</button>` : ''}</td></tr>`)}</tbody></table></div>` : ''}
    </form>
  </div>`;
}

// Gate approvals for the Design Document's sign-off section, or null without approvals.
export function docApprovals(s, id) {
  if (!s.approvals.enabled) return null;
  const AS2 = { delegate: ' (delegated approver)', backup: ' (backup approver)', reviewer: ' (senior reviewer)' };
  return (s.approvals.gates || []).map(g => {
    const st = gateState(s, id, g.key);
    return { gate: gateName(s, id, g.key), status: st.status, statusText: { none: 'Not submitted', in_review: 'With the reviewer', pending: 'Waiting for approval', returned: 'Returned for changes', changed: 'Needs re-approval' }[st.status] || st.status,
      submittedBy: st.submittedByName, submittedAt: day(st.submittedAt), reviewedBy: st.reviewedByName, reviewedAt: day(st.reviewedAt), decidedBy: st.decidedByName, decidedAt: day(st.decidedAt), as: AS2[st.decidedAs] || '', comment: st.comment };
  });
}
