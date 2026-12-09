// Sign-in, first-time password and the signed-in user's menu. Shown only when the server has
// sign-in switched on (a database is connected).
import { esc, icon, when } from '../dom.js';

const brand = `<div class="auth-brand"><b>CDP</b> Learning Accelerator<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#66BEFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17.5 8.5 11l4 3.2L21 4.5"></path><path d="M15.5 4.5H21v5.5"></path></svg></div>`;

export function loginView(s) {
  const a = s.auth || {};
  return `<div class="auth-wrap"><form class="auth-card card" data-submit="sign-in" novalidate>
    ${brand}
    <div class="stack" style="gap:4px"><h1 class="h2" style="font-size:22px">Sign in</h1>
      <p class="small">Use the username and password your admin gave you.</p></div>
    ${when(a.adminReady === false, `<div class="notice warn">${icon('alert', 16, '#F5A3F5')}<span>The admin account is not set up yet. The person who runs this tool sets its first password on the server (ADMIN_INITIAL_PASSWORD).</span></div>`)}
    ${when(a.error, `<div class="notice warn" role="alert">${icon('alert', 16, '#F5A3F5')}<span>${esc(a.error)}</span></div>`)}
    <div class="field"><label for="login-user">Username</label>
      <input class="input" id="login-user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="40" value="${esc(a.username || '')}"></div>
    <div class="field"><label for="login-pass">Password</label>
      <input class="input" id="login-pass" name="password" type="password" autocomplete="current-password" required maxlength="128"></div>
    <button class="btn" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'Signing in…' : 'Sign in'}</button>
    <p class="tiny" style="margin:0">This is a demonstration copy hosted outside the organisation. Do not enter confidential information.</p>
  </form></div>`;
}

export function passwordView(s, { required }) {
  const a = s.auth || {}, u = a.user || {};
  return `<div class="${required ? 'auth-wrap' : ''}"><form class="auth-card card" data-submit="change-password" novalidate>
    ${when(required, brand)}
    <div class="stack" style="gap:4px"><h1 class="h2" style="font-size:22px">${required ? 'Set your own password' : 'Change your password'}</h1>
      <p class="small">${required ? `Welcome, ${esc(u.displayName || '')} (${esc(u.id || '')}). Replace the temporary password with one only you know.` : 'You stay signed in here; other devices are signed out.'}</p></div>
    ${when(a.error, `<div class="notice warn" role="alert">${icon('alert', 16, '#F5A3F5')}<span>${esc(a.error)}</span></div>`)}
    <div class="field"><label for="pw-current">${required ? 'Temporary password' : 'Current password'}</label>
      <input class="input" id="pw-current" name="current" type="password" autocomplete="current-password" required maxlength="128"></div>
    <div class="field"><label for="pw-next">New password</label>
      <input class="input" id="pw-next" name="next" type="password" autocomplete="new-password" required minlength="12" maxlength="128" aria-describedby="pw-rules">
      <span class="tiny" id="pw-rules">At least 12 characters, not a common password, and not containing your username. A short sentence works well.</span></div>
    <div class="field"><label for="pw-again">New password again</label>
      <input class="input" id="pw-again" name="again" type="password" autocomplete="new-password" required maxlength="128"></div>
    <div class="row" style="gap:10px">
      <button class="btn" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'Saving…' : 'Save password'}</button>
      ${required ? '<button class="btn ghost" type="button" data-act="sign-out">Sign out</button>' : '<button class="btn ghost" type="button" data-act="back">Cancel</button>'}
    </div>
  </form></div>`;
}

const initials = name => String(name || '?').split(/\s+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

// The avatar in the top bar, with the account menu.
export function userMenu(s) {
  const u = s.auth && s.auth.user;
  if (!u) return '<div class="avatar" aria-hidden="true">KE</div>';
  const open = !!s.ui.userMenu;
  return `<div class="user-menu">
    <button class="avatar" data-act="ui-toggle" data-key="userMenu" aria-expanded="${open}" aria-label="Account menu for ${esc(u.displayName)}">${esc(initials(u.displayName))}</button>
    ${when(open, `<div class="user-pop card tight" role="menu">
      <div class="stack" style="gap:2px"><b style="font-weight:500">${esc(u.displayName)}</b>
        <span class="tiny">${esc(u.id)} · ${({ admin: 'Admin', vendor: 'Vendor' })[u.role] || 'Team member'} · ${esc(u.username)}</span></div>
      ${when(u.role === 'admin', `<button class="menu-item" role="menuitem" data-act="go" data-screen="admin">${icon('users', 15)} Admin panel</button>`)}
      <button class="menu-item" role="menuitem" data-act="go" data-screen="password">${icon('lock', 15)} Change password</button>
      <button class="menu-item" role="menuitem" data-act="sign-out">${icon('back', 15)} Sign out</button>
    </div>`)}
  </div>`;
}
