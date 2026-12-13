// The paste sheet: a spreadsheet inside the tool for the Upload step. Where an organisation's
// policy stops a file from being uploaded, the user copies the rows from their own spreadsheet and
// pastes them here; nothing leaves their computer as a file.
import { esc, icon, each, when } from './dom.js';
import { state, setUi, render } from './store.js';
import { TEMPLATE_COLUMNS } from '../rules/workbook.js';
import { parseClipboard, pasteIntoSheet } from '../engine/transactions.js';
import { ROBOT_BODY } from './robotParts.js';

export const PASTE_SOURCE = 'the pasted sheet';
const W = TEMPLATE_COLUMNS.length, PAGE = 100, MIN_ROWS = 20;
const blank = () => Array(W).fill('');

// The sheet lives here, not in the page: only one page of rows is ever drawn, so large pastes stay fast.
let sheet = [], page = 0, note = '';

const used = r => r.some(v => String(v).trim());
const named = r => String(r[2]).trim();
export const sheetRows = () => sheet.filter(used);
const count = () => sheet.filter(named).length;
const pages = () => Math.max(1, Math.ceil(sheet.length / PAGE));
const num = n => n.toLocaleString('en-GB');

// Always at least 20 rows, and a few empty ones after the last filled row to type or paste into.
function pad() {
  let last = -1;
  sheet.forEach((r, i) => { if (used(r)) last = i; });
  sheet.length = Math.max(last + 1, 0);
  const want = Math.max(MIN_ROWS, last + 6);
  while (sheet.length < want) sheet.push(blank());
  page = Math.min(page, pages() - 1);
}

export function closeSheet({ clear = false } = {}) {
  if (clear) { sheet = []; page = 0; }
  note = '';
  setUi({ pasteOpen: false });
}

// Rafeeq introduces the sheet when a file could not be read. Without Rafeeq the same offer is a plain notice.
export function pasteOffer(s) {
  const btn = `<button class="btn small rafiq-btn" data-act="paste-open">${icon('copy', 14)} Paste the data instead</button>`;
  if (!s.rafiq || !s.rafiq.on) return `<div class="notice" id="paste-offer">${icon('info', 18, '#66BEFF')}<span style="flex:1"><b>Is the file blocked?</b> Copy the rows from your spreadsheet and paste them into a sheet here. No file is uploaded.</span>${btn}</div>`;
  return `<div class="rafiq-card paste-offer" id="paste-offer">
    <img class="paste-bot" src="${ROBOT_BODY}" alt="" width="52" height="47">
    <div class="stack" style="gap:4px;flex:1 1 320px;min-width:0"><b>I can help with that.</b>
      <span class="small">Some organisations block file uploads. Copy the rows from your spreadsheet and paste them into a sheet here instead. No file is uploaded, and thousands of rows are fine.</span></div>
    ${btn}</div>`;
}

export function pasteSheetView() {
  pad();
  const from = page * PAGE, rows = sheet.slice(from, from + PAGE), n = count(), pp = pages();
  return `<div class="paste-sheet" id="paste-sheet">
    <div class="row between" style="align-items:flex-start"><div class="stack" style="gap:4px;flex:1 1 360px;min-width:0"><b style="font-weight:500">Paste your activities</b>
      <span class="small">Copy the rows in Excel or any spreadsheet, click a cell here and press <kbd>Ctrl</kbd> + <kbd>V</kbd>. Rows are added as needed. If your copy includes the header row, each column goes to the right place.</span></div>
      <button class="btn small ghost" data-act="paste-close">Close</button></div>
    <div class="table-wrap paste-wrap"><table class="grid"><thead><tr><th class="rn" aria-hidden="true"></th>${each(TEMPLATE_COLUMNS, c => `<th>${esc(c)}</th>`)}</tr></thead>
      <tbody>${each(rows, (r, i) => `<tr><td class="rn">${from + i + 1}</td>${each(r, (v, c) => `<td><input class="paste-cell" data-inp="paste-cell" data-r="${from + i}" data-c="${c}" value="${esc(v)}" aria-label="${esc(TEMPLATE_COLUMNS[c])}, row ${from + i + 1}" autocomplete="off" spellcheck="false"></td>`)}</tr>`)}</tbody></table></div>
    <div class="row between">
      <span class="small" id="paste-status" role="status">${esc(note || status(n))}</span>
      ${when(pp > 1, `<span class="row" style="gap:8px"><button class="btn small ghost" data-act="paste-page" data-to="${page - 1}" ${page ? '' : 'disabled'}>Previous</button><span class="tiny">Rows ${num(from + 1)} to ${num(Math.min(from + PAGE, sheet.length))} of ${num(sheet.length)}</span><button class="btn small ghost" data-act="paste-page" data-to="${page + 1}" ${page < pp - 1 ? '' : 'disabled'}>Next</button></span>`)}
    </div>
    <div class="row between"><button class="btn small ghost" data-act="paste-clear">Clear the sheet</button>
      <button class="btn" id="paste-use" data-act="paste-use" ${n ? '' : 'disabled'}>${useLabel(n)}</button></div>
  </div>`;
}
const status = n => (n ? `${num(n)} ${n === 1 ? 'row has' : 'rows have'} an activity.` : 'The sheet is empty. The Activity column is the only one that must be filled.');
const useLabel = n => (n ? `Use ${n === 1 ? 'this activity' : `these ${num(n)} activities`}` : 'Use these activities');

// Typing changes the count and the button without redrawing the sheet (a redraw would lose the cursor).
function refresh() {
  const n = count(), st = document.getElementById('paste-status'), b = document.getElementById('paste-use');
  if (st) st.textContent = status(n);
  if (b) { b.disabled = !n; b.textContent = useLabel(n); }
}
function focusCell(r, c) {
  setTimeout(() => {
    const el = document.querySelector(`.paste-cell[data-r="${r}"][data-c="${c}"]`);
    if (el) { el.focus(); el.select(); }
  }, 0);
}

export const pasteClicks = {
  'paste-open': () => { note = ''; setUi({ pasteOpen: true }); focusCell(page * PAGE, 0); },
  'paste-close': () => closeSheet(),
  'paste-clear': () => { sheet = []; page = 0; note = ''; render(); focusCell(0, 0); },
  'paste-page': el => { page = Math.max(0, Math.min(pages() - 1, Number(el.dataset.to) || 0)); note = ''; render(); const w = document.querySelector('.paste-wrap'); if (w) w.scrollTop = 0; }
};
export const pasteInputs = {
  'paste-cell': el => {
    const r = Number(el.dataset.r), c = Number(el.dataset.c);
    if (!sheet[r]) return;
    sheet[r][c] = el.value;
    note = '';
    // The last drawn row was just filled: draw more empty rows below it.
    if (r >= sheet.length - 1 && el.value) { const at = el.selectionStart; render(); focusCell(r, c); setTimeout(() => { const n = document.querySelector(`.paste-cell[data-r="${r}"][data-c="${c}"]`); if (n) n.setSelectionRange(at, at); }, 0); }
    else refresh();
  }
};

function pasteAt(text, r, c) {
  const block = parseClipboard(text);
  if (!block.length) return;
  const res = pasteIntoSheet(sheet, block, r, c);
  sheet = res.sheet;
  note = `${num(res.rows)} ${res.rows === 1 ? 'row' : 'rows'} pasted${res.header ? ' (header row recognised)' : ''}. ${status(count())}`;
  render();
  focusCell(r, res.header ? 0 : c);
}

export function wirePasteSheet(root) {
  root.addEventListener('paste', e => {
    const el = e.target.closest('.paste-cell');
    if (!el || !state.ui.pasteOpen) return;
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    // A single value goes into the cell the usual way; a block of cells fills the sheet.
    if (!/[\t\r\n]/.test(text.replace(/[\r\n]+$/, ''))) return;
    e.preventDefault();
    pasteAt(text, Number(el.dataset.r), Number(el.dataset.c));
  });
  // Enter and the up and down arrows move between rows, as in a spreadsheet.
  root.addEventListener('keydown', e => {
    const el = e.target.closest('.paste-cell');
    if (!el || !['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const r = Number(el.dataset.r) + (e.key === 'ArrowUp' ? -1 : 1);
    const next = root.querySelector(`.paste-cell[data-r="${r}"][data-c="${el.dataset.c}"]`);
    if (next) { next.focus(); next.select(); }
  });
}

export const _sheet = { get: () => sheet, set: v => { sheet = v; page = 0; } };
