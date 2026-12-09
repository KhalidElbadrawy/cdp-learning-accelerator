// Drives the login mascot (Rafeeq). The artwork is a still image with a blank visor; this module sets
// a mood on it and moves the eyes drawn over the visor:
//   idle    eyes follow the pointer            watch   eyes follow the username being typed
//   closed  password hidden: eyes shut         away    password shown: Rafeeq looks away
//   busy    checking the sign-in               sad     sign-in refused        happy   signed in
import { state } from './store.js';

const PILL = {
  idle: 'Rafeeq is ready', watch: 'Rafeeq is following along', closed: 'Password hidden: eyes closed',
  away: 'Password shown: Rafeeq looks away', busy: 'Checking your details…', sad: 'That did not match', happy: 'Welcome back'
};
const SAD_MS = 2200;
let bound = false, frame = 0, sadTimer = null;
const pointer = { x: 0, y: 0, seen: false };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function mood(pass) {
  const a = state.auth || {}, act = document.activeElement;
  if (a.welcome) return 'happy';
  if (a.busy) return 'busy';
  if (a.error && Date.now() - (a.errorAt || 0) < SAD_MS) return 'sad';
  if (pass && act === pass) return pass.type === 'password' ? 'closed' : 'away';
  if (pass && pass.type !== 'password' && pass.value) return 'away';
  if (act && act.id === 'login-user') return 'watch';
  return 'idle';
}

export function syncMascot() {
  const el = document.getElementById('mascot');
  if (!el) return;
  const pass = document.getElementById('login-pass'), user = document.getElementById('login-user');
  const m = mood(pass);
  el.dataset.mood = m;
  const pill = document.getElementById('mascot-pill');
  const text = m === 'happy' && state.auth.welcome !== true ? `Welcome back, ${state.auth.welcome}` : PILL[m];
  if (pill && pill.textContent !== text) pill.textContent = text;
  // Where the eyes look (in the artwork's own units), and a slight lean of the whole body.
  let ex = 0, ey = 0, px = 0, py = 0;
  const r = el.getBoundingClientRect();
  if (pointer.seen && r.width) {
    px = clamp((pointer.x - (r.left + r.width / 2)) / (window.innerWidth / 2), -1, 1);
    py = clamp((pointer.y - (r.top + r.height * 0.28)) / (window.innerHeight / 2), -1, 1);
  }
  if (m === 'watch') { ex = 18 + Math.min((user && user.value.length) || 0, 24) * 0.9; ey = 13; px = 0.45; py = 0.2; }
  else if (m === 'away') { ex = -46; ey = -15; px = -0.7; py = -0.3; }
  else if (m === 'idle') { ex = px * 40; ey = py * 18; }
  else { px *= 0.3; py *= 0.3; }
  el.style.setProperty('--ex', ex.toFixed(1) + 'px');
  el.style.setProperty('--ey', ey.toFixed(1) + 'px');
  el.style.setProperty('--px', px.toFixed(3));
  el.style.setProperty('--py', py.toFixed(3));
  clearTimeout(sadTimer);
  if (m === 'sad') sadTimer = setTimeout(syncMascot, SAD_MS - (Date.now() - (state.auth.errorAt || 0)) + 30);
}
const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; syncMascot(); }); };

// Called after the sign-in page is drawn. Listeners are added once and do nothing on other pages.
export function mountMascot() {
  syncMascot();
  if (bound) return;
  bound = true;
  document.addEventListener('focusin', soon);
  document.addEventListener('focusout', () => setTimeout(soon, 0));
  document.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.seen = true; if (document.getElementById('mascot')) soon(); }, { passive: true });
  document.addEventListener('input', e => {
    const el = document.getElementById('mascot');
    if (!el || !e.target.closest || !e.target.closest('.login-form')) return;
    el.classList.remove('tap'); void el.offsetWidth; el.classList.add('tap');   // the chest light answers each keystroke
    soon();
  });
}

// "Show" / "Hide" on the password field, without redrawing the form (the typed password stays).
export function toggleShowPassword(btn) {
  const pass = document.getElementById('login-pass');
  if (!pass) return;
  const show = pass.type === 'password';
  state.auth.showPass = show;
  pass.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Hide' : 'Show';
  btn.setAttribute('aria-pressed', String(show));
  pass.focus();
  syncMascot();
}

// On the landing page Rafeeq also greets: once on arrival, every few seconds after, and whenever a
// main button is hovered or focused.
let greetTimer = null, greetOff = null;
export function greet() {
  const el = document.getElementById('mascot');
  if (!el || !el.closest('.landing')) return;
  el.classList.remove('greet'); void el.offsetWidth; el.classList.add('greet');
  clearTimeout(greetOff);
  greetOff = setTimeout(() => { const m = document.getElementById('mascot'); if (m) m.classList.remove('greet'); }, 1500);
}
export function mountLanding() {
  mountMascot();
  if (greetTimer) return;
  setTimeout(greet, 1500);
  greetTimer = setInterval(() => { if (!document.hidden) greet(); }, 9000);
  const onCta = e => { if (e.target.closest && e.target.closest('.landing-main')) greet(); };
  document.addEventListener('pointerover', onCta, { passive: true });
  document.addEventListener('focusin', onCta);
}
