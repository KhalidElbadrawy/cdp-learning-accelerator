// The guided first run: a short tour that highlights the main parts of a flow screen. It starts by
// itself the first time someone starts an initiative, and again from "Take the tour" in the sidebar.
// It lives outside #app, so redraws of the page never interrupt it.
const KEY = 'cdp-tour-done';
const STEPS = [
  { sel: '.phases', title: 'Five phases, one flow', text: 'Every initiative moves through Define, Design and Assess. Deploy and Measure come later. The highlighted phase is the one you are in.' },
  { sel: '.steps', title: 'Steps in this phase', text: 'Each phase has a few steps. A tick marks a finished step, and later steps open as you complete the earlier ones.' },
  { sel: '#need-name', title: 'Start with the business need', text: 'Name the platform, then describe what should change for the people who use it. The rest of the design builds on this.' },
  { sel: '#save-chip', title: 'Saved as you go', text: 'A new initiative stays a draft until you save its Business Needs. After that, every change is saved for you.' },
  { sel: '.progress-chip', title: 'Your progress', text: 'This shows how much of the framework is complete for this initiative.' },
  { sel: '.bell', title: 'Notifications', text: 'Approvals waiting for you and initiatives past their due date appear here.' },
  { sel: '.side .nav', title: 'Find your work again', text: 'The Dashboard shows where every initiative stands. Ongoing and Completed list every initiative, with search and filters.' }
];
let box = null, at = 0, steps = [], timer = null;

export function tourSeen() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; } }
const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function endTour() {
  try { localStorage.setItem(KEY, '1'); } catch (e) { /* private window */ }
  clearInterval(timer); timer = null;
  document.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  window.removeEventListener('scroll', place, true);
  if (box) { box.remove(); box = null; }
}
function onKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); endTour(); }
  else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); show(at + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); show(at - 1); }
}
// Keeps the highlight on the current target, which is replaced whenever the page redraws.
function place() {
  if (!box) return;
  const el = document.querySelector(steps[at].sel);
  const hole = box.querySelector('.tour-hole'), card = box.querySelector('.tour-card');
  if (!visible(el)) { hole.style.opacity = '0'; card.style.left = '50%'; card.style.top = '50%'; card.style.transform = 'translate(-50%, -50%)'; return; }
  const r = el.getBoundingClientRect(), pad = 8, vw = window.innerWidth, vh = window.innerHeight;
  hole.style.opacity = '1';
  hole.style.left = Math.max(4, r.left - pad) + 'px'; hole.style.top = Math.max(4, r.top - pad) + 'px';
  hole.style.width = Math.min(vw - 8, r.width + pad * 2) + 'px'; hole.style.height = Math.min(vh - 8, r.height + pad * 2) + 'px';
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let top = r.bottom + pad + 14;
  if (top + ch > vh - 12) top = r.top - pad - 14 - ch;
  if (top < 12) top = Math.max(12, vh - ch - 12);
  card.style.transform = 'none';
  card.style.top = top + 'px';
  card.style.left = Math.min(vw - cw - 12, Math.max(12, r.left + r.width / 2 - cw / 2)) + 'px';
}
function show(i) {
  if (!box) return;
  if (i >= steps.length) { endTour(); return; }
  at = Math.max(0, i);
  const s = steps[at], last = at === steps.length - 1;
  box.querySelector('.tour-card').innerHTML = `<span class="tour-count">Step ${at + 1} of ${steps.length}</span>
    <h2 id="tour-title">${esc(s.title)}</h2><p>${esc(s.text)}</p>
    <div class="tour-btns"><button type="button" class="link small" data-tour="skip">${last ? 'Close' : 'Skip the tour'}</button>
      <span>${at ? '<button type="button" class="btn small ghost" data-tour="back">Back</button>' : ''}
      <button type="button" class="btn small" data-tour="next">${last ? 'Done' : 'Next'}</button></span></div>`;
  const el = document.querySelector(s.sel);
  if (visible(el)) el.scrollIntoView({ block: 'center', behavior: 'auto' });
  place();
  box.querySelector('[data-tour="next"]').focus({ preventScroll: true });
}

export function startTour() {
  if (box) endTour();
  steps = STEPS.filter(s => visible(document.querySelector(s.sel)));
  if (!steps.length) return;
  box = document.createElement('div');
  box.className = 'tour';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'tour-title');
  box.innerHTML = '<div class="tour-hole"></div><div class="tour-card"></div>';
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    if (b.dataset.tour === 'skip') endTour(); else show(at + (b.dataset.tour === 'back' ? -1 : 1));
  });
  document.body.appendChild(box);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  timer = setInterval(place, 400);
  show(0);
}
