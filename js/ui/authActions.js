// Actions for sign-in, the account menu and the admin panel.
import { state, render, go, say } from './store.js';
import { signIn, signOut, changePassword, admin } from '../services/session.js';
import { PERM_LABELS } from './views/admin.js';
import { loadApprovalSettings } from './approvalActions.js';
import { toggleShowPassword } from './loginMascot.js';

let onSignedIn = () => {};
export function setSignedInHandler(fn) { onSignedIn = fn; }

const setAuth = patch => { state.auth = { ...state.auth, ...patch }; render(); };
const setAdmin = patch => { state.admin = { ...state.admin, ...patch }; render(); };

export async function loadAdmin(what = 'users') {
  try {
    if (what === 'users') setAdmin({ users: (await admin.users()).users });
    else setAdmin({ audit: (await admin.audit()).items });
  } catch (e) { say(e.message); }
}

// Reads the account form into the shape the server expects.
function readForm(f, creating) {
  const val = n => (f.elements[n] ? f.elements[n].value : undefined);
  const out = { displayName: val('displayName'), username: val('username') };
  if (f.elements.role && !f.elements.role.disabled) out.role = val('role');
  else if (creating) out.role = 'member';
  if (f.elements.status && !f.elements.status.disabled) out.status = val('status');
  if (f.elements.scope) {
    out.permissions = Object.fromEntries(PERM_LABELS.map(([k]) => [k, !!(f.elements['perm-' + k] && f.elements['perm-' + k].checked)]));
    out.scope = val('scope');
    out.rafeeqDailyLimit = val('rafeeqDailyLimit') === '' ? null : Number(val('rafeeqDailyLimit'));
    out.expiresAt = val('expiresAt') || null;
    out.reviewerId = val('reviewerId') || null;
  }
  return out;
}
const showTemp = (u, password) => ({ id: u.id, name: u.displayName, username: u.username, password });

export const submits = {
  'sign-in': async f => {
    const username = f.elements.username.value.trim(), password = f.elements.password.value;
    if (!username || !password) return setAuth({ error: 'Enter your username and password.', username });
    setAuth({ busy: true, error: null, username });
    try {
      const me = await signIn(username, password);
      // A short welcome from the mascot before the tool opens (skipped when motion is reduced).
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!calm) { setAuth({ busy: false, error: null, welcome: me.user.displayName || true }); await new Promise(r => setTimeout(r, 1300)); }
      state.auth = { mode: 'signed-in', user: me.user, rafeeqUsedToday: me.rafeeqUsedToday };
      onSignedIn(me.user);
    } catch (e) { setAuth({ busy: false, error: e.message, errorAt: Date.now() }); document.getElementById('login-pass')?.focus(); }
  },
  'change-password': async f => {
    const current = f.elements.current.value, next = f.elements.next.value, again = f.elements.again.value;
    if (!current || !next) return setAuth({ error: 'Fill in all three fields.' });
    if (next !== again) return setAuth({ error: 'The two new passwords do not match.' });
    const wasRequired = !!state.auth.user?.mustChange;
    setAuth({ busy: true, error: null });
    try {
      const me = await changePassword(current, next);
      state.auth = { mode: 'signed-in', user: me.user, rafeeqUsedToday: me.rafeeqUsedToday };
      if (wasRequired) onSignedIn(me.user);
      else { go('dash'); say('Password changed.'); }
    } catch (e) { setAuth({ busy: false, error: e.message }); }
  },
  'admin-create': async f => {
    setAdmin({ busy: true, formError: null });
    try {
      const { user, temporaryPassword } = await admin.create(readForm(f, true));
      state.admin = { ...state.admin, busy: false, creating: false, form: null, temp: showTemp(user, temporaryPassword) };
      await loadAdmin('users');
    } catch (e) { setAdmin({ busy: false, formError: e.message }); }
  },
  'admin-save': async f => {
    setAdmin({ busy: true, formError: null });
    try {
      await admin.update(f.dataset.id, readForm(f, false));
      state.admin = { ...state.admin, busy: false, editId: null, form: null };
      await loadAdmin('users');
      say('Changes saved.');
    } catch (e) { setAdmin({ busy: false, formError: e.message }); }
  }
};

export const authClicks = {
  'login-show': el => toggleShowPassword(el),
  'sign-out': async () => {
    try { await signOut(); } catch (e) { /* signed out locally anyway */ }
    window.location.reload();
  },
  'admin-tab': el => { setAdmin({ tab: el.dataset.tab }); if (el.dataset.tab === 'audit') loadAdmin('audit'); if (el.dataset.tab === 'approvals') loadApprovalSettings(); },
  'admin-new': () => setAdmin({ creating: true, editId: null, form: null, formError: null }),
  'admin-edit': el => { setAdmin({ editId: el.dataset.id, creating: false, form: null, formError: null }); window.scrollTo?.(0, 0); },
  'admin-close': () => setAdmin({ editId: null, creating: false, form: null, formError: null }),
  'admin-reset': async el => {
    try {
      const { user, temporaryPassword } = await admin.resetPassword(el.dataset.id);
      state.admin = { ...state.admin, editId: null, temp: showTemp(user, temporaryPassword) };
      await loadAdmin('users');
    } catch (e) { say(e.message); }
  },
  'admin-signout': async el => {
    try { await admin.signOutUser(el.dataset.id); say('Signed out on every device.'); } catch (e) { say(e.message); }
  },
  'admin-copy-temp': async () => {
    try { await navigator.clipboard.writeText(state.admin.temp.password); say('Copied.'); }
    catch (e) { say('Copying is blocked here. Select the password and copy it by hand.'); }
  },
  'admin-hide-temp': () => setAdmin({ temp: null })
};

// Role changes redraw the form so permission fields appear or disappear.
export const authChanges = {
  'af-role': el => {
    const f = el.form;
    setAdmin({ form: { ...readForm(f, !f.dataset.id), role: el.value } });
  }
};
