// Actions for approval gates, and the rule that keeps screens past an unapproved gate closed.
import { state, render, say, go, gateApplies } from './store.js';
import { approvalsApi } from '../services/approvals.js';
import { setOpenGuard } from '../engine/initiative.js';

// Screens that need each gate approved first.
const AFTER = {
  define: ['learning', 'assess', 'evidence', 'upload', 'classify', 'map', 'paths', 'pathedit', 'handoff'],
  learning: ['upload', 'classify', 'map', 'paths', 'pathedit', 'handoff']
};
// A gate that does not apply to the initiative (vendor initiatives) never holds screens closed.
const approved = (id, key) => !gateApplies(state, id, key) || (((state.approvals.byInitiative || {})[id] || {})[key] || {}).status === 'approved';

export function installApprovalGuard() {
  setOpenGuard({
    allows(init, screen) {
      if (!state.approvals.enabled || !init) return true;
      if (AFTER.define.includes(screen) && !approved(init.id, 'define')) return false;
      if (AFTER.learning.includes(screen) && !approved(init.id, 'learning')) return false;
      return true;
    },
    stop(init) {
      if (!approved(init.id, 'define')) return 'capability';
      if (!approved(init.id, 'learning')) return 'evidence';
      return null;
    }
  });
}
// Why a screen is closed, when an approval is the reason.
export function blockedByApproval(init, screen) {
  if (!state.approvals.enabled || !init) return null;
  if (AFTER.define.includes(screen) && !approved(init.id, 'define')) return 'The Define gate needs approval before Learning Modes open. Submit it on the Capability Architecture screen.';
  if (AFTER.learning.includes(screen) && !approved(init.id, 'learning')) return 'The Learning and assessment gate needs approval before Upload Activities opens. Submit it on the Readiness Evidence screen.';
  return null;
}

function apply(st) {
  state.approvals = { ...state.approvals, enabled: true, gates: st.gates, byInitiative: st.byInitiative, waiting: st.waiting,
    canApprove: st.canApprove, isReviewer: st.isReviewer, vendorInitiatives: st.vendorInitiatives || [], vendorGates: st.vendorGates || ['handoff'], delegation: st.delegation, isBackup: st.isBackup, settings: st.settings };
}
let pollTimer = null, lastSig = '';
export async function refreshApprovals({ quiet = true } = {}) {
  try {
    const st = await approvalsApi.status();
    const sig = JSON.stringify([st.byInitiative, st.waiting, st.canApprove, st.delegation, st.vendorInitiatives]);
    apply(st);
    if (state.screen === 'approvals') state.approvals.queue = (await approvalsApi.queue()).items;
    if (sig !== lastSig || !quiet) { lastSig = sig; render(); }
  } catch (e) { if (!quiet) say(e.message); }
}
export function startApprovals() {
  if (pollTimer) return;
  refreshApprovals({ quiet: false });
  const tick = () => { if (document.visibilityState !== 'hidden') refreshApprovals(); pollTimer = setTimeout(tick, 15000); };
  pollTimer = setTimeout(tick, 15000);
}

const TOAST = { submit: 'Submitted. The initiative is read-only until a decision is made.', withdraw: 'Submission withdrawn. You can edit again.' };
export const approvalClicks = {
  'approval-act': async el => {
    const { id, gate, action } = el.dataset;
    state.approvals = { ...state.approvals, busy: gate }; render();
    try {
      apply(await approvalsApi.act(id, gate, action, action === 'submit' ? { note: state.approvals.note || '' } : {}));
      state.approvals = { ...state.approvals, busy: null, note: '' };
      say(TOAST[action] || 'Done.');
    } catch (e) { state.approvals = { ...state.approvals, busy: null }; say(e.message); }
    render();
  },
  'approval-decide': async el => {
    const { id, gate, decision } = el.dataset, comment = (state.approvals.comment || '').trim();
    if (decision === 'return' && !comment) { say('Write what needs to change in the comment box first.'); document.getElementById('ap-comment')?.focus(); return; }
    state.approvals = { ...state.approvals, busy: gate }; render();
    try {
      apply(await approvalsApi.act(id, gate, decision, { comment }));
      state.approvals = { ...state.approvals, busy: null, comment: '' };
      say(decision === 'approve' ? 'Approved. The next phase is open.' : 'Returned for changes, with your comment.');
    } catch (e) { state.approvals = { ...state.approvals, busy: null }; say(e.message); }
    render();
  },
  'approval-review': async el => {
    const { id, gate, decision } = el.dataset, comment = (state.approvals.comment || '').trim();
    if (decision === 'send-back' && !comment) { say('Write what needs to change in the review comment first.'); document.getElementById('ap-comment')?.focus(); return; }
    state.approvals = { ...state.approvals, busy: gate }; render();
    try {
      apply(await approvalsApi.act(id, gate, decision, { comment }));
      state.approvals = { ...state.approvals, busy: null, comment: '' };
      say(decision === 'pass' ? 'Passed to the approver.' : 'Sent back for changes, with your comment.');
    } catch (e) { state.approvals = { ...state.approvals, busy: null }; say(e.message); }
    render();
  },
  'approval-history': async el => {
    const id = el.dataset.id;
    if (state.approvals.historyFor === id) { state.approvals = { ...state.approvals, historyFor: null, history: null }; render(); return; }
    try { state.approvals = { ...state.approvals, historyFor: id, history: (await approvalsApi.history(id)).items }; } catch (e) { say(e.message); }
    render();
  },
  'approval-open': el => {
    const i = state.inits.find(x => x.id === el.dataset.id);
    if (!i) { say('That initiative is not available to your account.'); return; }
    state.draft = null; state.activeId = i.id; state.ui = {};
    go(el.dataset.screen);
    setTimeout(() => document.getElementById('gate-' + ({ capability: 'define', evidence: 'learning', handoff: 'handoff' }[el.dataset.screen]))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  },
  'approval-revoke': async el => {
    try { state.admin = { ...state.admin, approvalSettings: await approvalsApi.revoke(el.dataset.id) }; say('Delegation cancelled.'); } catch (e) { say(e.message); }
    render(); refreshApprovals();
  }
};
export const approvalInputs = {
  'approval-note': el => { state.approvals.note = el.value; },
  'approval-comment': el => { state.approvals.comment = el.value; }
};
export const approvalSubmits = {
  'approval-settings': async f => {
    try {
      state.admin = { ...state.admin, approvalSettings: await approvalsApi.saveSettings({
        backupApprover: f.elements.backupApprover.value || null, overdueDays: Number(f.elements.overdueDays.value), escalateDays: Number(f.elements.escalateDays.value) }) };
      say('Escalation settings saved.');
    } catch (e) { say(e.message); }
    render(); refreshApprovals();
  },
  'approval-delegate': async f => {
    try {
      state.admin = { ...state.admin, approvalSettings: await approvalsApi.delegate({ userId: f.elements.userId.value, from: f.elements.from.value, to: f.elements.to.value }) };
      say('Delegation added.');
    } catch (e) { say(e.message); }
    render(); refreshApprovals();
  }
};
export async function loadApprovalQueue() {
  try { state.approvals = { ...state.approvals, queue: (await approvalsApi.queue()).items }; } catch (e) { say(e.message); }
  render();
}
export async function loadApprovalSettings() {
  try { state.admin = { ...state.admin, approvalSettings: await approvalsApi.settings() }; } catch (e) { say(e.message); }
  render();
}
