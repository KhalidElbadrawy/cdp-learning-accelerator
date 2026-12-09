// Sign-in, first-time password and the signed-in user's menu. Shown only when the server has
// sign-in switched on (a database is connected).
import { esc, icon, when } from '../dom.js';

export const brand = `<div class="auth-brand"><b>CDP</b> Learning Accelerator<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#66BEFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17.5 8.5 11l4 3.2L21 4.5"></path><path d="M15.5 4.5H21v5.5"></path></svg></div>`;

// The mascot (Rafeeq): generated artwork with a blank visor; the eyes are drawn here and driven by
// js/ui/loginMascot.js (they follow typing, close for a hidden password, look away from a shown one).
export const ROBOT_SRC = 'assets/rafeeq.webp';
const eye = x => `<g transform="translate(${x} 178)"><g class="eye"><rect class="eye-open" x="-17" y="-27" width="34" height="54" rx="17"></rect><path class="eye-happy" d="M-24 10 Q0 -22 24 10"></path></g></g>`;
const orbitDelay = () => -(Date.now() % 600000) / 1000;   // keeps the motion continuous across redraws
export function mascot() {
  const d = orbitDelay();
  return `<div class="mascot-wrap" aria-hidden="true" style="--t:${d}s">
    <svg class="orbits" viewBox="0 0 600 600" fill="none">
      <defs><linearGradient id="orb-a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#66BEFF" stop-opacity=".0"></stop><stop offset=".5" stop-color="#66BEFF" stop-opacity=".55"></stop><stop offset="1" stop-color="#E943E9" stop-opacity=".0"></stop></linearGradient></defs>
      <g class="orbit o1"><ellipse cx="300" cy="300" rx="278" ry="150" stroke="url(#orb-a)" stroke-width="1.4"></ellipse><circle class="sat" r="5" fill="#9BD8FF"><animateMotion dur="16s" begin="${d}s" repeatCount="indefinite" path="M578 300 A278 150 0 1 1 22 300 A278 150 0 1 1 578 300"></animateMotion></circle></g>
      <g class="orbit o2"><ellipse cx="300" cy="300" rx="236" ry="236" stroke="rgba(155,216,255,.14)" stroke-width="1" stroke-dasharray="2 10"></ellipse><circle class="sat" r="3.5" fill="#F5A3F5"><animateMotion dur="26s" begin="${d}s" repeatCount="indefinite" path="M300 64 A236 236 0 1 0 300 536 A236 236 0 1 0 300 64"></animateMotion></circle></g>
    </svg>
    <div class="mascot" id="mascot" data-mood="idle">
      <div class="mascot-tilt">
        <img src="${ROBOT_SRC}" alt="" width="774" height="698" draggable="false">
        <span class="mascot-core"></span>
        <svg class="mascot-face" viewBox="0 0 774 698">
          <defs><filter id="eye-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="7" result="b"></feGaussianBlur><feMerge><feMergeNode in="b"></feMergeNode><feMergeNode in="b"></feMergeNode><feMergeNode in="SourceGraphic"></feMergeNode></feMerge></filter>
            <clipPath id="visor-clip"><rect x="236" y="98" width="304" height="162" rx="74"></rect></clipPath></defs>
          <g clip-path="url(#visor-clip)"><rect class="visor-glint" x="150" y="80" width="70" height="200"></rect>
            <g class="eyes" filter="url(#eye-glow)">${eye(326)}${eye(450)}
              <g class="eye-lock" transform="translate(388 180)"><rect x="-9" y="-3" width="18" height="14" rx="3"></rect><path d="M-5.5 -3 v-4 a5.5 5.5 0 0 1 11 0 v4" fill="none" stroke-width="2.6"></path></g>
            </g></g>
        </svg>
        <span class="spark k1"></span><span class="spark k2"></span><span class="spark k3"></span><span class="spark k4"></span>
      </div>
    </div>
    <div class="mascot-shadow"></div>
  </div>`;
}

export function loginView(s) {
  const a = s.auth || {};
  return `<div class="login">
    <section class="login-stage" style="--t:${orbitDelay()}s">
      <div class="stars st1"></div><div class="stars st2"></div><div class="stage-glow"></div>
      <div class="login-brand">${brand}</div>
      ${mascot()}
      <div class="mascot-pill" aria-hidden="true"><i></i><span id="mascot-pill">Rafeeq is ready</span></div>
      <p class="stage-line">The learning design tool that turns every CDP initiative into a ready, capable workforce</p>
    </section>
    <section class="login-panel"><form class="login-form" data-submit="sign-in" novalidate>
      <div class="stack" style="gap:8px"><span class="eyebrow">Sign in</span><h1 class="login-title">Welcome <span>back</span></h1>
        <p class="small">Use the username and password your admin gave you.</p></div>
      ${when(a.adminReady === false, `<div class="notice warn">${icon('alert', 16, '#F5A3F5')}<span>The admin account is not set up yet. The person who runs this tool sets its first password on the server (ADMIN_INITIAL_PASSWORD).</span></div>`)}
      ${when(a.error, `<div class="notice warn" role="alert">${icon('alert', 16, '#F5A3F5')}<span>${esc(a.error)}</span></div>`)}
      <div class="field"><label for="login-user">Username</label>
        <input class="input" id="login-user" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="40" value="${esc(a.username || '')}"></div>
      <div class="field"><label for="login-pass">Password</label>
        <div class="pass-wrap"><input class="input" id="login-pass" name="password" type="${a.showPass ? 'text' : 'password'}" autocomplete="current-password" required maxlength="128">
          <button class="pass-toggle" type="button" data-act="login-show" aria-pressed="${a.showPass ? 'true' : 'false'}" aria-label="Show password">${a.showPass ? 'Hide' : 'Show'}</button></div></div>
      <button class="btn login-btn" type="submit" ${a.busy || a.welcome ? 'disabled' : ''}>${a.welcome ? 'Welcome' : a.busy ? 'Signing in…' : 'Sign in'} ${icon('arrow', 15)}</button>
      <p class="tiny" style="margin:0">This is a demonstration copy hosted outside the organisation. Do not enter confidential information.</p>
    </form></section>
  </div>`;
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
