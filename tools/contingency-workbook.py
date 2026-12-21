#!/usr/bin/env python3
"""Builds the contingency workbook: the tool's logic as an Excel file with formulas.

    python3 tools/contingency-workbook.py [output.xlsx]

The rules come from the tool itself (tools/contingency-rules.mjs prints them as JSON), so the
workbook follows the same framework. Only functions available in every Excel version since 2010
are used (no dynamic arrays), so it also opens in older Excel and in LibreOffice.
"""
import json, os, subprocess, sys
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.formatting.rule import FormulaRule

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'contingency', 'CDP-Learning-Accelerator-contingency.xlsx')
R = json.loads(subprocess.check_output(['node', os.path.join(ROOT, 'tools', 'contingency-rules.mjs')]))

LEVELS = R['LEVELS']
PERSONAS = R['PERSONAS']                       # keys, in the tool's order
TITLES = [R['PROFILES'][k]['title'] for k in PERSONAS]
NP = len(PERSONAS)
TYPES = list(R['CONTENT_TYPES'].keys())        # Judgement & Governance, Practice & Observation, Procedures
MANUAL = R['MANUAL_REVIEW']
N_ACT, N_ROLE, N_WF = 1500, 80, 250            # rows for activities, platform roles, processes

# ---------- sheet names ----------
S_START, S_NEEDS, S_PERS, S_PROF, S_CAP = 'Start', '1 Needs', '2 Personas', '3 Proficiency', '4 Capability'
S_MODES, S_ASSESS, S_ACT, S_ROLE, S_MAP = '5 Learning Modes', '6 Assessment', '7 Activities', '8 Role Mapping', '9 Activity Mapping'
S_PATHS, S_VIEW, S_LESSON, S_DOC, S_ENG, S_SETUP = '10 Learning Paths', '11 Path View', '12 Lesson Plan', '13 Design Document', 'Engine', 'Setup'
q = lambda s: "'" + s + "'!"

# ---------- styles ----------
NAVY, BLUE, INPUT, CALC, GREY, PINK, GREEN = '0B1B3A', '0095FF', 'FFF6CC', 'EAF2FB', 'E6E8EB', 'F9D7F9', 'DDF2D5'
thin = Side(style='thin', color='C9CED6')
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
fill = lambda c: PatternFill('solid', start_color=c, end_color=c)
WRAP = Alignment(wrap_text=True, vertical='top')
CENTER = Alignment(horizontal='center', vertical='center', wrap_text=True)

wb = Workbook()
wb.remove(wb.active)
ws = {n: wb.create_sheet(n) for n in [S_START, S_NEEDS, S_PERS, S_PROF, S_CAP, S_MODES, S_ASSESS, S_ACT, S_ROLE, S_MAP, S_PATHS, S_VIEW, S_LESSON, S_DOC, S_ENG, S_SETUP]}
TAB = {S_START: NAVY, S_ENG: '8A93A0', S_SETUP: '8A93A0', S_DOC: '4EA72E', S_VIEW: '4EA72E'}
for n, s in ws.items():
    s.sheet_properties.tabColor = TAB.get(n, BLUE)
    s.sheet_view.showGridLines = False

def put(s, ref, value, kind=None, bold=False, wrap=False, fmt=None, align=None, size=None, color=None):
    c = s[ref]
    c.value = value
    if kind == 'head':
        c.fill, c.font, c.alignment, c.border = fill(NAVY), Font(bold=True, color='FFFFFF', size=size or 10), CENTER, BORDER
    elif kind == 'input':
        c.fill, c.border = fill(INPUT), BORDER
    elif kind == 'calc':
        c.fill, c.border = fill(CALC), BORDER
    elif kind == 'label':
        c.font = Font(bold=True, size=size or 10)
    elif kind == 'title':
        c.font = Font(bold=True, size=size or 16, color=NAVY)
    elif kind == 'note':
        c.font = Font(italic=True, size=size or 9, color='5B6470')
    if bold: c.font = Font(bold=True, size=size or 10, color=color or '000000')
    if wrap: c.alignment = WRAP
    if align: c.alignment = align
    if fmt: c.number_format = fmt
    return c

def widths(s, spec):
    for col, w in spec.items():
        s.column_dimensions[col].width = w

def name(nm, sheet, rng):
    wb.defined_names[nm] = DefinedName(nm, attr_text=q(sheet) + rng)

def dv_list(s, rng, formula, allow_blank=True):
    d = DataValidation(type='list', formula1=formula, allow_blank=allow_blank)
    d.error, d.errorTitle = 'Choose a value from the list.', 'Not in the list'
    s.add_data_validation(d)
    d.add(rng)

def title(s, text, sub):
    put(s, 'A1', text, 'title')
    put(s, 'A2', sub, 'note', size=10)
    s.row_dimensions[1].height = 26

MARK = '[=1]"\u2713";[=2]"\u2713 not compliant";""'
MARK_MAP = '[=1]"\u2713";[=2]"\u2713 above level";""'
lvl_idx = lambda cell: f'IFERROR(MATCH({cell},Levels,0),0)'

# =====================================================================================
# Setup: every rule, in one place
# =====================================================================================
st = ws[S_SETUP]
title(st, 'Setup: the framework rules', 'Every list the workbook uses. Change wording here with care: names must stay exactly the same wherever they repeat.')
put(st, 'A3', 'Proficiency levels', 'label')
for i, l in enumerate(LEVELS): put(st, f'A{4 + i}', l, 'calc')
name('Levels', S_SETUP, '$A$4:$A$6')

put(st, 'A8', 'Personas', 'label')
for j, h in enumerate(['Key', 'Persona', 'Code', 'Archetype', 'Default level', 'Objective', 'Recognition', 'Typical roles', 'Summary']):
    put(st, f'{L(j + 1)}9', h, 'head')
P0 = 10
for i, k in enumerate(PERSONAS):
    p, plan = R['PROFILES'][k], R['PERSONA_PLAN'].get(k, {})
    for j, v in enumerate([k, p['title'], p['code'], p['archetype'], p['prof'], plan.get('objective', ''), plan.get('recognition', ''), p['roles'], p['summary']]):
        put(st, f'{L(j + 1)}{P0 + i}', v, 'calc')
name('PersonaTitles', S_SETUP, f'$B${P0}:$B${P0 + NP - 1}')

# Learning modes: where each is first offered, and from which level it is in the framework's default set.
modes, offered, default_from = [], {}, {}
for gi, g in enumerate(R['MODE_GROUPS']):
    for m, in_model in g['modes']:
        if m not in modes: modes.append(m); offered[m] = gi + 1
        if in_model and m not in default_from: default_from[m] = gi + 1
NM = len(modes)
STEP_N = {j['key']: j['n'] for j in R['JOURNEY']}
put(st, 'A20', 'Learning modes', 'label')
for j, h in enumerate(['Learning mode', 'Offered from', 'Offered index', 'In the default set from', 'Default index (9 = never)', 'Journey step', 'Step number', 'Where', 'Minutes per activity', 'Minutes per process', 'Fixed minutes', 'Minutes per session', 'Processes per session', 'On demand (1 = yes)']):
    put(st, f'{L(j + 1)}21', h, 'head')
M0 = 22
for i, m in enumerate(modes):
    r = R['MODE_RULES'].get(m, {'step': 'build', 'where': 'LMS', 'perWorkflow': 10})
    d = default_from.get(m)
    row = [m, LEVELS[offered[m] - 1], offered[m], LEVELS[d - 1] if d else 'Never', d or 9, r['step'], STEP_N[r['step']], r['where'],
           r.get('perTx', 0), r.get('perWorkflow', 0), r.get('fixed', 0), r.get('session', 0), r.get('perSessions', 1), 1 if r.get('ongoing') else 0]
    for j, v in enumerate(row): put(st, f'{L(j + 1)}{M0 + i}', v, 'calc')
M1 = M0 + NM - 1
setup_mode = lambda col, i: f"{q(S_SETUP)}${col}${M0 + i}"

# Assessment modes.
assess = []
for g in R['ASSESS_GROUPS']:
    for mode, evidence, source in g['modes']:
        assess.append((g['level'], mode, evidence, source, 1 if mode in R['ASSESS_DEFAULT'].get(g['level'], []) else 0, R['ASSESS_MINUTES'][g['level']]))
NA = len(assess)
A0 = M1 + 4
put(st, f'A{A0 - 2}', 'Assessment modes', 'label')
for j, h in enumerate(['Level', 'Level index', 'Assessment mode', 'Readiness evidence', 'Evidence source', 'In the default set (1 = yes)', 'Minutes']):
    put(st, f'{L(j + 1)}{A0 - 1}', h, 'head')
for i, (lv, mode, ev, src, dflt, mins) in enumerate(assess):
    for j, v in enumerate([lv, LEVELS.index(lv) + 1, mode, ev, src, dflt, mins]): put(st, f'{L(j + 1)}{A0 + i}', v, 'calc')
A1 = A0 + NA - 1

# Journey and timeline.
J0 = A1 + 4
put(st, f'A{J0 - 2}', 'The common learning journey, and its timing in weeks from go-live (negative = before; 5 = ongoing)', 'label')
for j, h in enumerate(['Step', 'Key', 'Title', 'In the learner\'s words'] + [f'{l} {w}' for l in LEVELS for w in ('start week', 'end week')]):
    put(st, f'{L(j + 1)}{J0 - 1}', h, 'head')
for i, jn in enumerate(R['JOURNEY']):
    row = [jn['n'], jn['key'], jn['title'], jn['voice']]
    for l in LEVELS: row += R['TIMELINE'][l][jn['key']]
    for j, v in enumerate(row): put(st, f'{L(j + 1)}{J0 + i}', v, 'calc')

# Signal words for classifying activities, and role words for the persona hints.
W0 = J0 + 10
put(st, f'A{W0 - 3}', 'Signal words (an entry matches the start of a word; an entry ending in a space must match a whole word)', 'label')
lists = [('SigApproval', 'Approval words', R['approval'])]
for t, nm in zip(TYPES, ['SigJG', 'SigPO', 'SigPR']): lists.append((nm, t, R['signals'][t]))
for t, nm in zip(TYPES, ['RoleJG', 'RolePO', 'RolePR']): lists.append((nm, 'Role words: ' + t, R['roleHints'][t]))
lists.append(('SigGeneric', 'Action verbs (default to Procedures)', R['genericVerbs']))
for i, k in enumerate(PERSONAS): lists.append((f'PersonaWords{i + 1}', 'Role words: ' + TITLES[i], R['PERSONA_ROLE_WORDS'][k]['role']))
col = 1
for nm, head, words in lists:
    put(st, f'{L(col)}{W0 - 1}', head, 'head')
    for i, w in enumerate(words): put(st, f'{L(col)}{W0 + i}', w, 'calc')
    name(nm, S_SETUP, f'${L(col)}${W0}:${L(col)}${W0 + len(words) - 1}')
    st.column_dimensions[L(col)].width = 24
    col += 1
# Phrases: checked before the single words; the last matching phrase decides.
pc = col
for j, h in enumerate(['Phrase', 'Content type', 'Order']): put(st, f'{L(pc + j)}{W0 - 1}', h, 'head')
for i, (ph, t) in enumerate(R['PHRASES']):
    put(st, f'{L(pc)}{W0 + i}', ph, 'calc'); put(st, f'{L(pc + 1)}{W0 + i}', t, 'calc'); put(st, f'{L(pc + 2)}{W0 + i}', i + 1, 'calc')
npz = len(R['PHRASES'])
name('Phrases', S_SETUP, f'${L(pc)}${W0}:${L(pc)}${W0 + npz - 1}')
name('PhraseTypes', S_SETUP, f'${L(pc + 1)}${W0}:${L(pc + 1)}${W0 + npz - 1}')
name('PhraseOrder', S_SETUP, f'${L(pc + 2)}${W0}:${L(pc + 2)}${W0 + npz - 1}')
for c in range(pc, pc + 3): st.column_dimensions[L(c)].width = 24
widths(st, {'A': 30, 'B': 24, 'C': 30, 'D': 34, 'E': 30, 'F': 26, 'G': 16, 'H': 30, 'I': 30})

# =====================================================================================
# 1 Needs
# =====================================================================================
s = ws[S_NEEDS]
title(s, 'Step 1 · Business Needs', 'Record what the platform is, what must change and when it goes live. Fill the yellow cells.')
for r, (lab, kind) in zip(range(4, 8), [('Platform name', None), ('Go-live date', 'date'), ('Initiative started', 'date'), ('Prepared by', None)]):
    put(s, f'A{r}', lab, 'label'); put(s, f'B{r}', None, 'input', fmt='dd mmm yyyy' if kind else None)
put(s, 'A9', 'Business outcomes (one per row)', 'label')
for r in range(10, 18): put(s, f'A{r}', r - 9, align=CENTER); put(s, f'B{r}', None, 'input', wrap=True)
put(s, 'A19', 'Critical processes (one per row)', 'label')
for r in range(20, 28): put(s, f'A{r}', r - 19, align=CENTER); put(s, f'B{r}', None, 'input', wrap=True)
put(s, 'A29', 'Status', 'label')
put(s, 'B29', '=IF(AND(B4<>"",B5<>"",COUNTA(B10:B17)>0,COUNTA(B20:B27)>0),"Complete","Fill the platform name, go-live date, at least one outcome and one process")', 'calc', wrap=True)
widths(s, {'A': 32, 'B': 80})
NEED_NAME, NEED_GOLIVE = q(S_NEEDS) + '$B$4', q(S_NEEDS) + '$B$5'

# =====================================================================================
# 2 Personas
# =====================================================================================
s = ws[S_PERS]
title(s, 'Step 2 · Persona Selection', 'Choose Yes for every persona the platform affects. Each selected persona gets its own level, modes and learning path.')
for j, h in enumerate(['Code', 'Persona', 'Archetype', 'Who they are', 'Typical roles', 'In scope?']): put(s, f'{L(j + 1)}4', h, 'head')
PR0 = 5
for i in range(NP):
    r = PR0 + i
    for j, c in enumerate(['C', 'B', 'D', 'I', 'H']): put(s, f'{L(j + 1)}{r}', f'={q(S_SETUP)}{c}{P0 + i}', 'calc', wrap=True)
    put(s, f'F{r}', None, 'input', align=CENTER)
    s.row_dimensions[r].height = 62
dv_list(s, f'F{PR0}:F{PR0 + NP - 1}', '"Yes,No"')
put(s, f'A{PR0 + NP + 1}', 'Status', 'label')
put(s, f'B{PR0 + NP + 1}', f'=IF(COUNTIF(F{PR0}:F{PR0 + NP - 1},"Yes")>0,COUNTIF(F{PR0}:F{PR0 + NP - 1},"Yes")&" persona(s) in scope","Choose Yes for at least one persona")', 'calc')
widths(s, {'A': 9, 'B': 24, 'C': 22, 'D': 60, 'E': 46, 'F': 12})
in_scope = lambda i: f"{q(S_PERS)}$F${PR0 + i}"

# =====================================================================================
# 3 Proficiency
# =====================================================================================
s = ws[S_PROF]
title(s, 'Step 3 · Proficiency Level', 'Answer Yes or No for each capability domain. The first "No" sets the level; three "Yes" answers mean Advanced. Each persona starts at its default level.')
for j, h in enumerate(['Persona', 'In scope', 'Capability domain'] + R['LEVEL_QUESTIONS'] + ['Domain level']): put(s, f'{L(j + 1)}4', h, 'head')
s.row_dimensions[4].height = 78
F0, ND = 5, len(R['DOMAINS'])
BASE = {'Essential': ['Yes', 'No', None], 'Proficient': ['Yes', 'Yes', 'No'], 'Advanced': ['Yes', 'Yes', 'Yes']}
for i, k in enumerate(PERSONAS):
    for j, d in enumerate(R['DOMAINS']):
        r = F0 + i * ND + j
        put(s, f'A{r}', f'={q(S_SETUP)}B{P0 + i}', 'calc', bold=(j == 0))
        put(s, f'B{r}', f'=IF({in_scope(i)}="Yes","Yes","No")', 'calc', align=CENTER)
        put(s, f'C{r}', d['name'], 'calc')
        for c, v in zip('DEF', BASE[R['PROFILES'][k]['prof']]): put(s, f'{c}{r}', v, 'input', align=CENTER)
        put(s, f'G{r}', f'=IF(D{r}="No","Essential",IF(D{r}<>"Yes","",IF(E{r}="No","Essential",IF(E{r}<>"Yes","",IF(F{r}="No","Proficient",IF(F{r}="Yes","Advanced",""))))))', 'calc', align=CENTER)
F1 = F0 + NP * ND - 1
dv_list(s, f'D{F0}:F{F1}', '"Yes,No"')
s.conditional_formatting.add(f'A{F0}:G{F1}', FormulaRule(formula=[f'$B{F0}="No"'], fill=fill(GREY), font=Font(color='9AA1AB')))
widths(s, {'A': 24, 'B': 10, 'C': 30, 'D': 30, 'E': 30, 'F': 30, 'G': 16})
s.freeze_panes = 'A5'

# =====================================================================================
# 4 Capability Architecture
# =====================================================================================
s = ws[S_CAP]
title(s, 'Step 4 · Capability Architecture', 'The proficiency matrix: every persona in scope against the four capability domains. Nothing to type here; check it, then go on.')
for j, h in enumerate(['Persona', 'In scope'] + [d['name'] for d in R['DOMAINS']] + ['Overall level', 'Level index', 'Status']): put(s, f'{L(j + 1)}4', h, 'head')
C0 = 5
for i in range(NP):
    r, base = C0 + i, F0 + i * ND
    put(s, f'A{r}', f'={q(S_SETUP)}B{P0 + i}', 'calc', bold=True)
    put(s, f'B{r}', f'=IF({in_scope(i)}="Yes","Yes","No")', 'calc', align=CENTER)
    for j in range(ND): put(s, f'{L(3 + j)}{r}', f'=IF($B{r}="Yes",{q(S_PROF)}G{base + j},"")', 'calc', align=CENTER)
    dl = [f'{L(3 + j)}{r}' for j in range(ND)]
    put(s, f'G{r}', f'=IF($B{r}<>"Yes","",IF(COUNTBLANK({dl[0]}:{dl[-1]})+COUNTIF({dl[0]}:{dl[-1]},"")>0,"",INDEX(Levels,MAX(' + ','.join(lvl_idx(x) for x in dl) + '))))', 'calc', align=CENTER, bold=True)
    put(s, f'H{r}', f'=IF(G{r}="",0,MATCH(G{r},Levels,0))', 'calc', align=CENTER)
    put(s, f'I{r}', f'=IF($B{r}<>"Yes","Not in scope",IF(G{r}="","Answer every domain on 3 Proficiency","Complete"))', 'calc')
put(s, f'A{C0 + NP + 1}', 'The overall level is the persona\'s highest domain level. It sets which learning and assessment modes are suggested.', 'note')
s.conditional_formatting.add(f'A{C0}:I{C0 + NP - 1}', FormulaRule(formula=[f'$B{C0}="No"'], fill=fill(GREY), font=Font(color='9AA1AB')))
widths(s, {'A': 24, 'B': 10, 'C': 20, 'D': 20, 'E': 26, 'F': 20, 'G': 16, 'H': 12, 'I': 36})
p_level = lambda i: f"{q(S_CAP)}$G${C0 + i}"
p_idx = lambda i: f"{q(S_CAP)}$H${C0 + i}"

def persona_heads(s, row, first_col, text_row=None, label=None):
    """Persona titles across eight columns, with each persona's level underneath."""
    for i in range(NP):
        c = L(first_col + i)
        put(s, f'{c}{row}', f'={q(S_SETUP)}B{P0 + i}', 'head')
        put(s, f'{c}{row + 1}', f'=IF({p_idx(i)}=0,"not in scope",{p_level(i)})', 'calc', align=CENTER)
        s.column_dimensions[c].width = 15
    s.row_dimensions[row].height = 32

# =====================================================================================
# 5 Learning Modes
# =====================================================================================
s = ws[S_MODES]
title(s, 'Step 5 · Learning Modes', 'The framework pre-selects modes for each persona\'s level (right-hand block). To change one, choose Add or Remove in the yellow block.')
for j, h in enumerate(['Learning mode', 'Offered from', 'In the default set from', 'Journey step']): put(s, f'{L(j + 1)}4', h, 'head'); put(s, f'{L(j + 1)}5', '', 'calc')
put(s, 'E3', 'Your changes (Add or Remove)', 'label'); put(s, f'{L(5 + NP)}3', 'Selected modes (calculated)', 'label')
persona_heads(s, 4, 5); persona_heads(s, 4, 5 + NP)
LM0 = 6
for i, m in enumerate(modes):
    r = LM0 + i
    put(s, f'A{r}', f'={setup_mode("A", i)}', 'calc', bold=True)
    put(s, f'B{r}', f'={setup_mode("B", i)}', 'calc', align=CENTER)
    put(s, f'C{r}', f'={setup_mode("D", i)}', 'calc', align=CENTER)
    put(s, f'D{r}', f'=INDEX({q(S_SETUP)}$C${J0}:$C${J0 + 5},{setup_mode("G", i)})', 'calc')
    for p in range(NP):
        chg, sel = f'{L(5 + p)}{r}', f'{L(5 + NP + p)}{r}'
        put(s, chg, None, 'input', align=CENTER)
        put(s, sel, f'=IF({p_idx(p)}=0,0,IF({chg}="Add",1,IF({chg}="Remove",0,IF({setup_mode("E", i)}<={p_idx(p)},1,0)))*IF({setup_mode("C", i)}>{p_idx(p)},2,1))', 'calc', fmt=MARK, align=CENTER)
LM1 = LM0 + NM - 1
dv_list(s, f'E{LM0}:{L(4 + NP)}{LM1}', '"Add,Remove"')
put(s, f'A{LM1 + 2}', 'Modes selected', 'label'); put(s, f'A{LM1 + 3}', 'Check', 'label')
for p in range(NP):
    c = L(5 + NP + p)
    put(s, f'{c}{LM1 + 2}', f'=COUNTIF({c}{LM0}:{c}{LM1},">0")', 'calc', align=CENTER)
    put(s, f'{c}{LM1 + 3}', f'=IF({p_idx(p)}=0,"",IF({c}{LM1 + 2}=0,"Needs a mode",IF(COUNTIF({c}{LM0}:{c}{LM1},2)>0,"Deviation","OK")))', 'calc', align=CENTER)
put(s, f'A{LM1 + 5}', '"\u2713 not compliant" marks a mode offered above the persona\'s level: Not Compliant with CDP Learning Framework. It is allowed, and it is recorded on 13 Design Document as a deviation to be decided.', 'note')
sel_rng = f'{L(5 + NP)}{LM0}:{L(4 + 2 * NP)}{LM1}'
s.conditional_formatting.add(sel_rng, FormulaRule(formula=[f'{L(5 + NP)}{LM0}=2'], fill=fill(PINK)))
s.conditional_formatting.add(sel_rng, FormulaRule(formula=[f'{L(5 + NP)}{LM0}=1'], fill=fill(GREEN)))
widths(s, {'A': 26, 'B': 13, 'C': 15, 'D': 30})
s.freeze_panes = f'E{LM0}'
mode_sel = lambda p, i=None: (f"{q(S_MODES)}${L(5 + NP + p)}${LM0 + i}" if i is not None else f"{q(S_MODES)}${L(5 + NP + p)}${LM0}:${L(5 + NP + p)}${LM1}")

# =====================================================================================
# 6 Assessment (assessment modes and readiness evidence)
# =====================================================================================
s = ws[S_ASSESS]
title(s, 'Step 6 · Assessment Modes and Readiness Evidence', 'Each mode comes with its evidence and source. The framework pre-selects three per level; choose Add or Remove to change. Filter a persona\'s column to list its evidence.')
for j, h in enumerate(['Level', 'Assessment mode', 'Readiness evidence', 'Evidence source']): put(s, f'{L(j + 1)}4', h, 'head'); put(s, f'{L(j + 1)}5', '', 'calc')
put(s, 'E3', 'Your changes (Add or Remove)', 'label'); put(s, f'{L(5 + NP)}3', 'Selected modes (calculated)', 'label'); put(s, f'{L(5 + 2 * NP)}3', 'Used in the learning path (calculated)', 'label')
persona_heads(s, 4, 5); persona_heads(s, 4, 5 + NP); persona_heads(s, 4, 5 + 2 * NP)
AS0 = 6
for i in range(NA):
    r, sr = AS0 + i, A0 + i
    for j, c in enumerate(['A', 'C', 'D', 'E']): put(s, f'{L(j + 1)}{r}', f'={q(S_SETUP)}{c}{sr}', 'calc', wrap=True)
    for p in range(NP):
        chg, sel, used = f'{L(5 + p)}{r}', f'{L(5 + NP + p)}{r}', f'{L(5 + 2 * NP + p)}{r}'
        lv, dflt = f'{q(S_SETUP)}$B${sr}', f'{q(S_SETUP)}$F${sr}'
        put(s, chg, None, 'input', align=CENTER)
        put(s, sel, f'=IF({p_idx(p)}=0,0,IF({chg}="Add",1,IF({chg}="Remove",0,IF(AND({dflt}=1,{lv}<={p_idx(p)}),1,0)))*IF({lv}>{p_idx(p)},2,1))', 'calc', fmt=MARK, align=CENTER)
        # Used when a mapped activity reaches the mode's level; above-level activities bring the framework's defaults.
        put(s, used, f'=IF(OR(AND({sel}>0,{lv}<={q(S_ENG)}{L(2 + p)}$4),AND({dflt}=1,{lv}<={q(S_ENG)}{L(2 + p)}$5)),1,0)', 'calc', fmt='[=1]"\u2713";""', align=CENTER)
AS1 = AS0 + NA - 1
dv_list(s, f'E{AS0}:{L(4 + NP)}{AS1}', '"Add,Remove"')
for k, l in enumerate(LEVELS):
    r = AS1 + 2 + k
    put(s, f'D{r}', f'{l} modes selected', 'label')
    for p in range(NP):
        c = L(5 + NP + p)
        put(s, f'{c}{r}', f'=COUNTIFS($A${AS0}:$A${AS1},"{l}",{c}${AS0}:{c}${AS1},">0")', 'calc', align=CENTER)
put(s, f'D{AS1 + 5}', 'Check', 'label')
for p in range(NP):
    c = L(5 + NP + p)
    need = '+'.join(f'IF(AND({p_idx(p)}>={k + 1},{c}{AS1 + 2 + k}=0),1,0)' for k in range(3))
    put(s, f'{c}{AS1 + 5}', f'=IF({p_idx(p)}=0,"",IF({need}>0,"Needs a mode per level",IF(COUNTIF({c}{AS0}:{c}{AS1},2)>0,"Deviation",IF(MAX({c}{AS1 + 2}:{c}{AS1 + 4})>3,"More than 3 at a level","OK"))))', 'calc', align=CENTER)
put(s, f'A{AS1 + 7}', 'Every level up to the persona\'s level needs at least one assessment mode; up to three per level is advised. A mode above the persona\'s level is marked not compliant.', 'note')
sel_rng = f'{L(5 + NP)}{AS0}:{L(4 + 2 * NP)}{AS1}'
s.conditional_formatting.add(sel_rng, FormulaRule(formula=[f'{L(5 + NP)}{AS0}=2'], fill=fill(PINK)))
s.conditional_formatting.add(sel_rng, FormulaRule(formula=[f'{L(5 + NP)}{AS0}=1'], fill=fill(GREEN)))
s.auto_filter.ref = f'A5:{L(4 + 3 * NP)}{AS1}'
widths(s, {'A': 12, 'B': 38, 'C': 36, 'D': 34})
s.freeze_panes = f'E{AS0}'
assess_sel = lambda p: f"{q(S_ASSESS)}${L(5 + NP + p)}${AS0}:${L(5 + NP + p)}${AS1}"
assess_used = lambda p: f"{q(S_ASSESS)}${L(5 + 2 * NP + p)}${AS0}:${L(5 + 2 * NP + p)}${AS1}"

# =====================================================================================
# 7 Activities: paste, classify, override
# =====================================================================================
s = ws[S_ACT]
title(s, 'Step 7 · Activities: upload and classify', f'Paste the vendor\'s activities into the four yellow columns (up to {N_ACT} rows). Each row is classified at once; change the content type or level in the yellow override columns.')
T0, T1 = 5, 5 + N_ACT - 1
heads = R['TEMPLATE_COLUMNS'] + ['Status', 'Content type (automatic)', 'Why', 'Confidence', 'Your content type', 'Content type', 'Your level', 'Proficiency']
for j, h in enumerate(heads): put(s, f'{L(j + 1)}4', h, 'head')
helpers = ['Text', 'Role and process', 'Approval', 'Phrase', 'J&G', 'P&O', 'Procedures', 'Role J&G', 'Role P&O', 'Role Proc', 'Process J&G', 'Process P&O', 'Process Proc', 'Action verb', 'Row key', 'Level index', 'Process name', 'Process number', 'Role number']
H0 = 14  # column N
for j, h in enumerate(helpers): put(s, f'{L(H0 + j)}4', h, 'head')
put(s, f'{L(H0)}3', 'Working columns (do not edit)', 'note')
cN, cO, cP, cQ, cR, cS, cT, cU, cV, cW, cX, cY, cZ, cAA, cAB, cAC, cAD, cAE, cAF = [L(H0 + j) for j in range(len(helpers))]
JG, PO, PRC = TYPES

def norm(cell):  # lower case, padded with spaces, punctuation turned into spaces (hyphens and colons stay: some signal words use them)
    out = f'LOWER(TRIM({cell}))'
    for ch in [',', '.', ';', ')', '(', '/', '""', "'", '[', ']', '!', '?', '&', '+']: out = f'SUBSTITUTE({out},"{ch}"," ")'
    return f'" "&{out}&" "'
def count(lst, text):  # how many words of the list start a word in the text
    return 'SUMPRODUCT(' + '+'.join(f'ISNUMBER(SEARCH("{pre}"&{lst},{text}))' for pre in [' ', '-']) + ')'

for r in range(T0, T1 + 1):
    has = f'$C{r}=""'
    for c in 'ABCD': put(s, f'{c}{r}', None, 'input')
    put(s, f'E{r}', f'=IF(TRIM($C{r})="",IF(TRIM($A{r}&$B{r}&$D{r})="","","No activity name"),IF(COUNTIF(${cAB}${T0}:{cAB}{r},{cAB}{r})>1,"Duplicate",IF(J{r}="{MANUAL}","Needs content type","OK")))', 'calc')
    nest = (f'IF({cP}{r}>0,"{JG}",IF({cQ}{r}>0,INDEX(PhraseTypes,{cQ}{r}),IF({cR}{r}>0,"{JG}",IF({cS}{r}>0,"{PO}",IF({cT}{r}>0,"{PRC}",'
            f'IF({cU}{r}>0,"{JG}",IF({cV}{r}>0,"{PO}",IF({cW}{r}>0,"{PRC}",IF({cX}{r}>0,"{JG}",IF({cY}{r}>0,"{PO}",IF({cZ}{r}>0,"{PRC}",IF({cAA}{r}>0,"{PRC}","{MANUAL}"))))))))))))')
    put(s, f'F{r}', f'=IF(TRIM($C{r})="","",{nest})', 'calc')
    why = (f'IF({cP}{r}>0,"Approval word: it needs a decision",IF({cQ}{r}>0,"Phrase: "&INDEX(Phrases,{cQ}{r}),IF({cR}{r}+{cS}{r}+{cT}{r}>0,'
           f'IF(({cR}{r}>0)+({cS}{r}>0)+({cT}{r}>0)>1,"Signal words of several types; the framework order decides","Signal word in the activity"),'
           f'IF({cU}{r}+{cV}{r}+{cW}{r}>0,"No signal word; the role or process suggests the type",IF({cX}{r}+{cY}{r}+{cZ}{r}>0,"No signal word; the process suggests the type",'
           f'IF({cAA}{r}>0,"Routine action verb, treated as a procedure","No signal word, role or verb: choose a content type"))))))')
    put(s, f'G{r}', f'=IF(TRIM($C{r})="","",{why})', 'calc')
    conf = (f'IF(OR({cP}{r}>0,{cQ}{r}>0),"High",IF({cR}{r}+{cS}{r}+{cT}{r}>0,IF(({cR}{r}>0)+({cS}{r}>0)+({cT}{r}>0)>1,"Low","Medium"),'
            f'IF({cU}{r}+{cV}{r}+{cW}{r}+{cX}{r}+{cY}{r}+{cZ}{r}+{cAA}{r}>0,"Low","None")))')
    put(s, f'H{r}', f'=IF(TRIM($C{r})="","",{conf})', 'calc', align=CENTER)
    put(s, f'I{r}', None, 'input')
    put(s, f'J{r}', f'=IF(TRIM($C{r})="","",IF(I{r}<>"",I{r},F{r}))', 'calc', bold=True)
    put(s, f'K{r}', None, 'input', align=CENTER)
    lvl = f'IF(J{r}="{JG}","Advanced",IF(J{r}="{PO}","Proficient",IF(J{r}="{PRC}","Essential","To be confirmed")))'
    put(s, f'L{r}', f'=IF(TRIM($C{r})="","",IF(AND(K{r}<>"",J{r}<>"{MANUAL}"),K{r},{lvl}))', 'calc', bold=True, align=CENTER)
    put(s, f'{cN}{r}', f'=IF(OR(TRIM($C{r})="",EXACT(UPPER($C{r}),LOWER($C{r}))),"",{norm(f"$C{r}")})')
    put(s, f'{cO}{r}', f'=IF({cN}{r}="","",IF(TRIM($D{r}&$B{r})="","",{norm(f"$D{r}&\" \"&$B{r}")}))')
    blank = f'IF({cN}{r}="",0,'
    put(s, f'{cP}{r}', f'={blank}{count("SigApproval", f"${cN}{r}")})')
    put(s, f'{cQ}{r}', f'={blank}SUMPRODUCT(MAX(ISNUMBER(SEARCH(Phrases,LOWER(TRIM($C{r}))))*PhraseOrder)))')
    for c, lst in zip([cR, cS, cT], ['SigJG', 'SigPO', 'SigPR']): put(s, f'{c}{r}', f'={blank}IF({cP}{r}+{cQ}{r}>0,0,{count(lst, f"${cN}{r}")}))')
    main = f'{cP}{r}+{cQ}{r}+{cR}{r}+{cS}{r}+{cT}{r}'
    for c, lst in zip([cU, cV, cW], ['RoleJG', 'RolePO', 'RolePR']): put(s, f'{c}{r}', f'=IF({cO}{r}="",0,IF({main}>0,0,{count(lst, f"${cO}{r}")}))')
    for c, lst in zip([cX, cY, cZ], ['SigJG', 'SigPO', 'SigPR']): put(s, f'{c}{r}', f'=IF({cO}{r}="",0,IF({main}+{cU}{r}+{cV}{r}+{cW}{r}>0,0,{count(lst, f"${cO}{r}")}))')
    put(s, f'{cAA}{r}', f'={blank}IF({main}>0,0,{count("SigGeneric", f"${cN}{r}")}))')
    put(s, f'{cAB}{r}', f'=IF(TRIM($C{r})="","",LOWER(TRIM($A{r})&"|"&TRIM($B{r})&"|"&TRIM($C{r})&"|"&TRIM($D{r})))')
    put(s, f'{cAC}{r}', f'=IF(E{r}="OK",{lvl_idx(f"L{r}")},0)')
    put(s, f'{cAD}{r}', f'=IF(E{r}="OK",IF(TRIM($B{r})="","(No process)",TRIM($B{r})),"")')
    put(s, f'{cAE}{r}', f'=IF({cAD}{r}="","",IF(COUNTIF(${cAD}${T0}:{cAD}{r},{cAD}{r})=1,MAX({cAE}${T0 - 1}:{cAE}{r - 1})+1,""))')
    put(s, f'{cAF}{r}', f'=IF(OR(E{r}<>"OK",TRIM($D{r})=""),"",IF(COUNTIFS($D${T0}:$D{r},$D{r},$E${T0}:$E{r},"OK")=1,MAX({cAF}${T0 - 1}:{cAF}{r - 1})+1,""))')
dv_list(s, f'I{T0}:I{T1}', '"' + ','.join(TYPES) + '"')
dv_list(s, f'K{T0}:K{T1}', '"' + ','.join(LEVELS) + '"')
put(s, 'G3', 'Read OK', 'label'); put(s, 'H3', f'=COUNTIF(E{T0}:E{T1},"OK")', 'calc', align=CENTER)
put(s, 'I3', 'Need a content type', 'label'); put(s, 'J3', f'=COUNTIF(E{T0}:E{T1},"Needs content type")', 'calc', align=CENTER)
put(s, 'K3', 'Skipped', 'label'); put(s, 'L3', f'=COUNTIF(E{T0}:E{T1},"Duplicate")+COUNTIF(E{T0}:E{T1},"No activity name")', 'calc', align=CENTER)
s.conditional_formatting.add(f'E{T0}:E{T1}', FormulaRule(formula=[f'OR($E{T0}="Needs content type",$E{T0}="Duplicate",$E{T0}="No activity name")'], fill=fill(PINK)))
s.conditional_formatting.add(f'H{T0}:H{T1}', FormulaRule(formula=[f'OR($H{T0}="Low",$H{T0}="None")'], fill=fill(PINK)))
s.auto_filter.ref = f'A4:L{T1}'
widths(s, {'A': 20, 'B': 22, 'C': 40, 'D': 22, 'E': 20, 'F': 24, 'G': 44, 'H': 12, 'I': 24, 'J': 24, 'K': 13, 'L': 15})
for j in range(len(helpers)): s.column_dimensions[L(H0 + j)].outlineLevel = 1; s.column_dimensions[L(H0 + j)].hidden = True
s.freeze_panes = f'E{T0}'
act = lambda col: f"{q(S_ACT)}${col}${T0}:${col}${T1}"

# =====================================================================================
# 8 Role Mapping
# =====================================================================================
s = ws[S_ROLE]
title(s, 'Step 8 · Map platform roles to personas', 'Each platform role found in the activities is listed. Choose Yes under a persona to give it every activity of that role. "\u25cf" is a hint from the role\'s name.')
put(s, 'A4', 'Platform role', 'head'); put(s, 'B4', 'Activities', 'head'); put(s, 'A5', '', 'calc'); put(s, 'B5', '', 'calc')
put(s, 'C3', 'Your mapping (Yes)', 'label'); put(s, f'{L(3 + NP)}3', 'Hint from the role name', 'label')
persona_heads(s, 4, 3); persona_heads(s, 4, 3 + NP)
RM0, RM1 = 6, 6 + N_ROLE - 1
for r in range(RM0, RM1 + 1):
    put(s, f'A{r}', f'=IFERROR(INDEX({act("D")},MATCH(ROW()-{RM0 - 1},{act(cAF)},0)),"")', 'calc', bold=True)
    put(s, f'B{r}', f'=IF($A{r}="","",COUNTIFS({act("D")},$A{r},{act("E")},"OK"))', 'calc', align=CENTER)
    for p in range(NP):
        put(s, f'{L(3 + p)}{r}', None, 'input', align=CENTER)
        put(s, f'{L(3 + NP + p)}{r}', f'=IF(OR($A{r}="",{p_idx(p)}=0),"",IF({count(f"PersonaWords{p + 1}", "\" \"&LOWER($A" + str(r) + ")&\" \"")}>0,"\u25cf",""))', 'calc', align=CENTER)
dv_list(s, f'C{RM0}:{L(2 + NP)}{RM1}', '"Yes"')
widths(s, {'A': 34, 'B': 11})
s.freeze_panes = f'C{RM0}'
role_rng = lambda col: f"{q(S_ROLE)}${col}${RM0}:${col}${RM1}"

# =====================================================================================
# 9 Activity Mapping
# =====================================================================================
s = ws[S_MAP]
title(s, 'Step 9 · Map single activities', 'The right-hand block shows which activities each persona learns (from the role mapping). To change one activity, choose Yes or No in the yellow block.')
for j, h in enumerate(['Activity', 'Process', 'Platform role', 'Proficiency']): put(s, f'{L(j + 1)}4', h, 'head'); put(s, f'{L(j + 1)}5', '', 'calc')
put(s, 'E2', 'Your changes (Yes or No)', 'label'); put(s, f'{L(5 + NP)}2', 'Mapped activities (calculated)', 'label')
persona_heads(s, 4, 5); persona_heads(s, 4, 5 + NP)
put(s, 'D3', 'Activities mapped', 'label')
MP0 = 6
MP1 = MP0 + N_ACT - 1
for p in range(NP):
    c = L(5 + NP + p)
    put(s, f'{c}3', f'=COUNTIF({c}{MP0}:{c}{MP1},">0")', 'calc', align=CENTER)
for k in range(N_ACT):
    r, a = MP0 + k, T0 + k
    put(s, f'A{r}', f'=IF({q(S_ACT)}E{a}="OK",{q(S_ACT)}C{a},"")', 'calc')
    put(s, f'B{r}', f'=IF($A{r}="","",{q(S_ACT)}B{a}&"")', 'calc')
    put(s, f'C{r}', f'=IF($A{r}="","",{q(S_ACT)}D{a}&"")', 'calc')
    put(s, f'D{r}', f'=IF($A{r}="","",{q(S_ACT)}L{a})', 'calc', align=CENTER)
    for p in range(NP):
        chg = f'{L(5 + p)}{r}'
        put(s, chg, None, 'input', align=CENTER)
        by_role = f'IF($C{r}="",0,IFERROR(IF(INDEX({role_rng(L(3 + p))},MATCH($C{r},{role_rng("A")},0))="Yes",1,0),0))'
        put(s, f'{L(5 + NP + p)}{r}', f'=IF(OR($A{r}="",{p_idx(p)}=0),0,IF({chg}="Yes",1,IF({chg}="No",0,{by_role}))*IF({q(S_ACT)}{cAC}{a}>{p_idx(p)},2,1))', 'calc', fmt=MARK_MAP, align=CENTER)
dv_list(s, f'E{MP0}:{L(4 + NP)}{MP1}', '"Yes,No"')
res_rng = f'{L(5 + NP)}{MP0}:{L(4 + 2 * NP)}{MP1}'
s.conditional_formatting.add(res_rng, FormulaRule(formula=[f'{L(5 + NP)}{MP0}=2'], fill=fill(PINK)))
s.conditional_formatting.add(res_rng, FormulaRule(formula=[f'{L(5 + NP)}{MP0}=1'], fill=fill(GREEN)))
put(s, 'A3', '"\u2713 above level" marks an activity above the persona\'s level. Remove it (No), lower its level on 7 Activities, or leave it: it is then taught with the framework\'s modes for its level and recorded as a deviation.', 'note')
s.auto_filter.ref = f'A5:{L(4 + 2 * NP)}{MP1}'
widths(s, {'A': 40, 'B': 22, 'C': 22, 'D': 14})
s.freeze_panes = f'E{MP0}'
mapped = lambda p: f"{q(S_MAP)}${L(5 + NP + p)}${MP0}:${L(5 + NP + p)}${MP1}"

# =====================================================================================
# Engine: the counting behind the learning paths
# =====================================================================================
s = ws[S_ENG]
title(s, 'Engine: working sheet', 'Counts that feed the learning paths. Nothing to type here.')
put(s, 'A3', 'Persona', 'label'); put(s, 'A4', 'Highest activity level within the persona\'s level', 'label'); put(s, 'A5', 'Highest activity level above the persona\'s level', 'label')
put(s, 'A6', 'Activities mapped', 'label'); put(s, 'A7', 'Processes covered', 'label')
E_W0 = 12                                    # first process row
E_W1 = E_W0 + N_WF - 1
cnt_col = lambda p, lv: L(2 + p * 3 + (lv - 1))      # counts by persona and level, columns B..Y
cnt = lambda p, lv: f'${cnt_col(p, lv)}${E_W0}:${cnt_col(p, lv)}${E_W1}'
put(s, 'A9', 'Activities by process, persona and level', 'label')
put(s, 'A11', 'Process', 'head')
for p in range(NP):
    put(s, f'{L(2 + p)}3', f'={q(S_SETUP)}B{P0 + p}', 'head')
    tot = [f'{cnt_col(p, lv)}{E_W1 + 1}' for lv in (1, 2, 3)]
    within = 'MAX(' + ','.join(f'IF(AND({lv}<={p_idx(p)},{tot[lv - 1]}>0),{lv},0)' for lv in (1, 2, 3)) + ')'
    above = 'MAX(' + ','.join(f'IF(AND({lv}>{p_idx(p)},{tot[lv - 1]}>0),{lv},0)' for lv in (1, 2, 3)) + ')'
    put(s, f'{L(2 + p)}4', f'={within}', 'calc', align=CENTER)
    put(s, f'{L(2 + p)}5', f'={above}', 'calc', align=CENTER)
    put(s, f'{L(2 + p)}6', f'={"+".join(tot)}', 'calc', align=CENTER)
    put(s, f'{L(2 + p)}7', f'=SUMPRODUCT(--(({cnt(p, 1)}+{cnt(p, 2)}+{cnt(p, 3)})>0))', 'calc', align=CENTER)
    for lv in (1, 2, 3):
        c = cnt_col(p, lv)
        put(s, f'{c}10', f'={q(S_SETUP)}B{P0 + p}', 'head'); put(s, f'{c}11', LEVELS[lv - 1], 'head')
        put(s, f'{c}{E_W1 + 1}', f'=SUM({c}{E_W0}:{c}{E_W1})', 'calc')
put(s, f'A{E_W1 + 1}', 'Total', 'label')
for r in range(E_W0, E_W1 + 1):
    put(s, f'A{r}', f'=IFERROR(INDEX({act(cAD)},MATCH(ROW()-{E_W0 - 1},{act(cAE)},0)),"")', 'calc')
    for p in range(NP):
        for lv in (1, 2, 3):
            put(s, f'{cnt_col(p, lv)}{r}', f'=IF($A{r}="",0,COUNTIFS({act(cAD)},$A{r},{mapped(p)},">0",{act(cAC)},{lv}))')
# Does a mode teach an activity of a given level, for a given persona?
G0 = E_W1 + 5
put(s, f'A{G0 - 2}', 'Is the mode used for activities of this level? (1 = yes)', 'label')
put(s, f'A{G0 - 1}', 'No selected mode at or below this level (the framework\'s defaults are used instead)', 'label')
off_rng, def_rng = f"{q(S_SETUP)}$C${M0}:$C${M1}", f"{q(S_SETUP)}$E${M0}:$E${M1}"
for p in range(NP):
    for lv in (1, 2, 3):
        c = cnt_col(p, lv)
        put(s, f'{c}{G0 - 1}', f'=IF(SUMPRODUCT(({mode_sel(p)}>0)*({off_rng}<={lv}))=0,1,0)', 'calc')
        for i in range(NM):
            put(s, f'{c}{G0 + i}', f'=IF(OR({lv}>{p_idx(p)},{c}${G0 - 1}=1),IF({setup_mode("E", i)}<={lv},1,0),IF(AND({mode_sel(p, i)}>0,{setup_mode("C", i)}<={lv}),1,0))')
for i in range(NM): put(s, f'A{G0 + i}', f'={setup_mode("A", i)}', 'calc')
eff = lambda p, lv, i: f'${cnt_col(p, lv)}${G0 + i}'
# Activities and processes taught through each mode, and the minutes that follow.
X0 = G0 + NM + 3
Y0 = X0 + NM + 3
Z0 = Y0 + NM + 3
put(s, f'A{X0 - 1}', 'Activities taught through the mode', 'label'); put(s, f'A{Y0 - 1}', 'Processes those activities belong to', 'label'); put(s, f'A{Z0 - 1}', 'Minutes (calculated)', 'label')
for i in range(NM):
    for base in (X0, Y0, Z0): put(s, f'A{base + i}', f'={setup_mode("A", i)}', 'calc')
    for p in range(NP):
        c = L(2 + p)
        put(s, f'{c}{X0 + i}', '=' + '+'.join(f'{eff(p, lv, i)}*${cnt_col(p, lv)}${E_W1 + 1}' for lv in (1, 2, 3)), 'calc')
        put(s, f'{c}{Y0 + i}', '=SUMPRODUCT(--((' + '+'.join(f'{cnt(p, lv)}*{eff(p, lv, i)}' for lv in (1, 2, 3)) + ')>0))', 'calc')
        tx, wf = f'{c}{X0 + i}', f'{c}{Y0 + i}'
        sm = lambda col: setup_mode(col, i)
        put(s, f'{c}{Z0 + i}', f'=IF(OR({sm("N")}=1,{tx}=0),0,ROUND({sm("I")}*{tx}+{sm("J")}*{wf}+{sm("K")}+IF({sm("L")}>0,{sm("L")}*MAX(1,ROUNDUP({wf}/{sm("M")},0)),0),0))', 'calc')
for base in (X0, Y0, Z0):
    for p in range(NP): put(s, f'{L(2 + p)}{base - 1}', f'={q(S_SETUP)}B{P0 + p}', 'head')
widths(s, {'A': 52})
for c in range(2, 2 + NP * 3): s.column_dimensions[L(c)].width = 14
eng = lambda base, p, i: f"{q(S_ENG)}${L(2 + p)}${base + i}"

# =====================================================================================
# 10 Learning Paths
# =====================================================================================
s = ws[S_PATHS]
title(s, 'Step 10 · Learning Paths', 'Learning time per persona on the common six-step journey, in minutes. To change a figure, type your minutes in the yellow block; the final block and the totals follow.')
by_step = lambda key: [i for i, m in enumerate(modes) if R['MODE_RULES'].get(m, {}).get('step', 'build') == key]
items = []   # (step number, label, kind, mode index)
for jn in R['JOURNEY']:
    if jn['source'] == 'fixed': items.append((jn['n'], jn['fixed']['asset'], 'fixed', jn['fixed']['minutes'][1]))
    elif jn['source'] == 'modes': items += [(jn['n'], modes[i], 'mode', i) for i in by_step(jn['key'])]
    else: items.append((jn['n'], 'Assessments (see 6 Assessment)', 'assess', None))
NI = len(items)
BLOCKS = [('Calculated minutes', 'calc'), ('Your minutes (optional)', 'input'), ('Final minutes', 'calc')]
LP0 = 6
for b, (bt, kind) in enumerate(BLOCKS):
    fc = 4 + b * (NP + 1)
    put(s, f'{L(fc)}3', bt, 'label')
    persona_heads(s, 4, fc)
for j, h in enumerate(['Step', 'Journey step', 'Item']): put(s, f'{L(j + 1)}4', h, 'head'); put(s, f'{L(j + 1)}5', '', 'calc')
fcs = [4 + b * (NP + 1) for b in range(3)]
for k, (n, label, kind, ref) in enumerate(items):
    r = LP0 + k
    put(s, f'A{r}', n, 'calc', align=CENTER)
    put(s, f'B{r}', f'=INDEX({q(S_SETUP)}$C${J0}:$C${J0 + 5},{n})', 'calc')
    put(s, f'C{r}', label, 'calc', bold=True)
    for p in range(NP):
        a, y, f = f'{L(fcs[0] + p)}{r}', f'{L(fcs[1] + p)}{r}', f'{L(fcs[2] + p)}{r}'
        if kind == 'fixed': put(s, a, f'=IF({p_idx(p)}>0,{ref},0)', 'calc', align=CENTER)
        elif kind == 'mode': put(s, a, f'={eng(Z0, p, ref)}', 'calc', align=CENTER)
        else: put(s, a, f'=SUMPRODUCT({assess_used(p)}*{q(S_SETUP)}$G${A0}:$G${A1})', 'calc', align=CENTER)
        put(s, y, None, 'input', align=CENTER)
        put(s, f, f'=IF({y}<>"",{y},{a})', 'calc', align=CENTER)
LP1 = LP0 + NI - 1
put(s, f'C{LP1 + 1}', 'Total learning time (minutes)', 'label'); put(s, f'C{LP1 + 2}', 'Total learning time', 'label')
put(s, f'C{LP1 + 3}', 'Activities in the path', 'label'); put(s, f'C{LP1 + 4}', 'Assessments in the path', 'label'); put(s, f'C{LP1 + 5}', 'Recognition', 'label')
hm = lambda c: f'IF({c}<60,{c}&" min",INT({c}/60)&" h"&IF(MOD({c},60)>0," "&MOD({c},60)&" min",""))'
for p in range(NP):
    for b in (0, 2):
        c = L(fcs[b] + p)
        put(s, f'{c}{LP1 + 1}', f'=SUM({c}{LP0}:{c}{LP1})', 'calc', align=CENTER, bold=True)
    c = L(fcs[2] + p)
    put(s, f'{c}{LP1 + 2}', f'=IF({q(S_ENG)}${L(2 + p)}$6=0,"",{hm(f"{c}{LP1 + 1}")})', 'calc', align=CENTER, bold=True)
    put(s, f'{c}{LP1 + 3}', f'={q(S_ENG)}${L(2 + p)}$6', 'calc', align=CENTER)
    put(s, f'{c}{LP1 + 4}', f'=SUM({assess_used(p)})', 'calc', align=CENTER)
    put(s, f'{c}{LP1 + 5}', f'=IF({p_idx(p)}=0,"",{q(S_SETUP)}$G${P0 + p})', 'calc', align=CENTER)
put(s, f'A{LP1 + 7}', 'Support agent and Community of practice are available on demand after go-live and are not counted in learning time. The two microlearning items are counted at 5 minutes each (3 to 5).', 'note')
# Timeline: when each step runs, from the go-live date.
TL0 = LP1 + 11
put(s, f'A{TL0 - 2}', 'When each step runs (from the go-live date on 1 Needs)', 'label')
for j, h in enumerate(['Step', 'Journey step', '']): put(s, f'{L(j + 1)}{TL0 - 1}', h, 'head')
for p in range(NP): put(s, f'{L(4 + p)}{TL0 - 1}', f'={q(S_SETUP)}B{P0 + p}', 'head')
for k, jn in enumerate(R['JOURNEY']):
    r = TL0 + k
    put(s, f'A{r}', jn['n'], 'calc', align=CENTER); put(s, f'B{r}', jn['title'], 'calc'); put(s, f'C{r}', 'from \u2192 to', 'calc', align=CENTER)
    for p in range(NP):
        sw = f'INDEX({q(S_SETUP)}$E${J0 + k}:$J${J0 + k},1,{p_idx(p)}*2-1)'
        ew = f'INDEX({q(S_SETUP)}$E${J0 + k}:$J${J0 + k},1,{p_idx(p)}*2)'
        off = lambda w: f'IF({w}<0,{w}*7,({w}-1)*7)'
        put(s, f'{L(4 + p)}{r}', f'=IF(OR({p_idx(p)}=0,{NEED_GOLIVE}=""),"",TEXT({NEED_GOLIVE}+{off(sw)},"dd mmm yy")&" \u2192 "&IF({ew}>=5,"ongoing",TEXT({NEED_GOLIVE}+{off(ew)}+6,"dd mmm yy")))', 'calc', align=CENTER)
        s.row_dimensions[r].height = 30
widths(s, {'A': 7, 'B': 30, 'C': 32, L(3 + NP + 1): 3, L(3 + 2 * (NP + 1)): 3})
s.freeze_panes = f'D{LP0}'
path = lambda block, p, row: f"{q(S_PATHS)}${L(fcs[block] + p)}${row}"

# =====================================================================================
# 11 Path View: one persona's path, laid out to read and print
# =====================================================================================
s = ws[S_VIEW]
title(s, 'Learning path for one persona', 'Choose a persona in the yellow cell. The page shows that persona\'s path; print it or save it as PDF.')
put(s, 'A4', 'Persona', 'label'); put(s, 'B4', TITLES[0], 'input', bold=True)
dv_list(s, 'B4', '=PersonaTitles', allow_blank=False)
put(s, 'D4', '=MATCH($B$4,PersonaTitles,0)', 'calc'); put(s, 'C4', 'number', 'note')
pick = lambda sheet, col0, row: f"INDEX({q(sheet)}${L(col0)}${row}:${L(col0 + NP - 1)}${row},1,$D$4)"
rows = [('Proficiency level', f'=IF({pick(S_CAP, 1, 1)}="","",INDEX({q(S_CAP)}$G${C0}:$G${C0 + NP - 1},$D$4))'),
        ('Objective', f'=INDEX({q(S_SETUP)}$F${P0}:$F${P0 + NP - 1},$D$4)'),
        ('Activities in the path', f'={pick(S_ENG, 2, 6)}'),
        ('Processes covered', f'={pick(S_ENG, 2, 7)}'),
        ('Total learning time', f'={pick(S_PATHS, fcs[2], LP1 + 2)}'),
        ('Recognition', f'={pick(S_PATHS, fcs[2], LP1 + 5)}')]
for k, (lab, f) in enumerate(rows):
    put(s, f'A{5 + k}', lab, 'label'); put(s, f'B{5 + k}', f, 'calc', wrap=True)
V0 = 13
for j, h in enumerate(['Step', 'Journey step', 'Learning item', 'Where', 'Activities taught', 'Minutes', 'When']): put(s, f'{L(j + 1)}{V0 - 1}', h, 'head')
for k, (n, label, kind, ref) in enumerate(items):
    r = V0 + k
    put(s, f'A{r}', n, 'calc', align=CENTER)
    put(s, f'B{r}', f'=INDEX({q(S_SETUP)}$C${J0}:$C${J0 + 5},{n})', 'calc')
    put(s, f'C{r}', label, 'calc', bold=True)
    mins = pick(S_PATHS, fcs[2], LP0 + k)
    if kind == 'mode':
        taught = pick(S_ENG, 2, X0 + ref)
        put(s, f'D{r}', f'={setup_mode("H", ref)}', 'calc')
        put(s, f'E{r}', f'={taught}', 'calc', align=CENTER)
        put(s, f'F{r}', f'=IF({taught}=0,"not used",IF({setup_mode("N", ref)}=1,"on demand",{mins}))', 'calc', align=CENTER)
    elif kind == 'fixed':
        put(s, f'D{r}', 'LMS', 'calc'); put(s, f'E{r}', '', 'calc'); put(s, f'F{r}', f'={mins}', 'calc', align=CENTER)
    else:
        put(s, f'D{r}', 'See 6 Assessment', 'calc'); put(s, f'E{r}', f'={pick(S_PATHS, fcs[2], LP1 + 4)}&" assessment(s)"', 'calc', align=CENTER); put(s, f'F{r}', f'={mins}', 'calc', align=CENTER)
    put(s, f'G{r}', f'=INDEX({q(S_PATHS)}$D${TL0 + n - 1}:${L(3 + NP)}${TL0 + n - 1},1,$D$4)', 'calc', align=CENTER)
V1 = V0 + NI - 1
s.conditional_formatting.add(f'A{V0}:G{V1}', FormulaRule(formula=[f'$F{V0}="not used"'], font=Font(color='A9B0BA')))
put(s, f'E{V1 + 1}', 'Total minutes', 'label'); put(s, f'F{V1 + 1}', f'={pick(S_PATHS, fcs[2], LP1 + 1)}', 'calc', align=CENTER, bold=True)
widths(s, {'A': 22, 'B': 34, 'C': 34, 'D': 20, 'E': 18, 'F': 14, 'G': 28})
s.page_setup.orientation = 'landscape'; s.page_setup.fitToWidth = 1; s.page_setup.fitToHeight = 0; s.sheet_properties.pageSetUpPr.fitToPage = True

# =====================================================================================
# 12 Lesson Plan: filled by hand (Rafeeq drafts this in the tool)
# =====================================================================================
s = ws[S_LESSON]
title(s, 'Step 11 · Lesson Plan (required for every persona)', 'In the tool Rafeeq drafts this. Here it is written by hand: one row per lesson, for each learning unit of each persona\'s path.')
guide = ['Units: unit 1 is the Awareness microlearning, unit 2 the Role microlearning, then one unit per process the persona\'s activities belong to.',
         'Each unit: 2 to 5 short lessons (1 to 2 for the two microlearning units), with clear outcomes.',
         'Each lesson uses one of the persona\'s selected learning modes, and names the activities it covers.',
         'Keep the unit\'s minutes in line with 10 Learning Paths.']
for k, g in enumerate(guide): put(s, f'A{3 + k}', '\u2022 ' + g, 'note', size=10)
LH = 8
for j, h in enumerate(['Persona', 'Learning unit', 'Unit outcomes (what the learner can do)', 'Lesson', 'Lesson title', 'Type', 'Learning mode', 'Minutes', 'Activities covered', 'Description', 'How the unit is assessed']):
    put(s, f'{L(j + 1)}{LH}', h, 'head')
for r in range(LH + 1, LH + 301):
    for j in range(11): put(s, f'{L(j + 1)}{r}', None, 'input', wrap=True)
dv_list(s, f'A{LH + 1}:A{LH + 300}', '=PersonaTitles')
if R['LESSON_TYPES']: dv_list(s, f'F{LH + 1}:F{LH + 300}', '"' + ','.join(R['LESSON_TYPES']) + '"')
name('ModeNames', S_SETUP, f'$A${M0}:$A${M1}')
dv_list(s, f'G{LH + 1}:G{LH + 300}', '=ModeNames')
widths(s, {'A': 22, 'B': 26, 'C': 40, 'D': 8, 'E': 30, 'F': 20, 'G': 24, 'H': 9, 'I': 36, 'J': 40, 'K': 30})
s.freeze_panes = f'A{LH + 1}'
lesson_count = lambda p: f'COUNTIF({q(S_LESSON)}$A${LH + 1}:$A${LH + 300},{q(S_SETUP)}$B${P0 + p})'

# =====================================================================================
# 13 Design Document: the hand-off summary
# =====================================================================================
s = ws[S_DOC]
put(s, 'A1', 'Common Digital Platforms \u00b7 CDP Learning Accelerator', 'note', size=10)
put(s, 'A2', f'=IF({NEED_NAME}="","[Platform]",{NEED_NAME})&" \u00b7 Design Document"', 'title', size=20)
put(s, 'A3', 'Defines the learning solution for this initiative: who is affected, the proficiency each persona needs, how each persona learns and proves readiness, and what the vendor builds.', 'note', size=10)
meta = [('Planned go-live', f'=IF({NEED_GOLIVE}="","",{NEED_GOLIVE})', 'dd mmm yyyy'), ('Initiative started', f'=IF({q(S_NEEDS)}$B$6="","",{q(S_NEEDS)}$B$6)', 'dd mmm yyyy'),
        ('Prepared by', f'={q(S_NEEDS)}$B$7&""', None), ('Prepared for', 'Platform vendor', None), ('Document date', '=TODAY()', 'dd mmm yyyy'),
        ('Source', 'Contingency workbook (the tool was not available)', None)]
for k, (lab, f, fmt) in enumerate(meta):
    put(s, f'A{5 + k}', lab, 'label'); put(s, f'B{5 + k}', f, 'calc', fmt=fmt, align=Alignment(horizontal='left'))
r = 12
put(s, f'A{r}', '1. Business outcomes', 'label', size=12); put(s, f'E{r}', 'Critical processes', 'label', size=12)
for k in range(8):
    put(s, f'A{r + 1 + k}', f'={q(S_NEEDS)}B{10 + k}&""', 'calc', wrap=True); s.merge_cells(f'A{r + 1 + k}:D{r + 1 + k}')
    put(s, f'E{r + 1 + k}', f'={q(S_NEEDS)}B{20 + k}&""', 'calc', wrap=True); s.merge_cells(f'E{r + 1 + k}:H{r + 1 + k}')
r = 22
put(s, f'A{r}', '2. Capability Architecture and learning paths', 'label', size=12)
for j, h in enumerate(['Persona', 'Level'] + [d['name'] for d in R['DOMAINS']] + ['Activities', 'Learning time', 'Learning modes', 'Assessments', 'Recognition', 'Lesson plan']):
    put(s, f'{L(j + 1)}{r + 1}', h, 'head')
D0 = r + 2
for p in range(NP):
    rr = D0 + p
    scope = f'{p_idx(p)}=0'
    put(s, f'A{rr}', f'={q(S_SETUP)}B{P0 + p}', 'calc', bold=True)
    put(s, f'B{rr}', f'=IF({scope},"not in scope",{p_level(p)})', 'calc', align=CENTER)
    for j in range(ND): put(s, f'{L(3 + j)}{rr}', f'={q(S_CAP)}{L(3 + j)}{C0 + p}&""', 'calc', align=CENTER)
    put(s, f'G{rr}', f'=IF({scope},"",{path(2, p, LP1 + 3)})', 'calc', align=CENTER)
    put(s, f'H{rr}', f'=IF({scope},"",{path(2, p, LP1 + 2)})', 'calc', align=CENTER)
    put(s, f'I{rr}', f'=IF({scope},"",COUNTIF({mode_sel(p)},">0"))', 'calc', align=CENTER)
    put(s, f'J{rr}', f'=IF({scope},"",{path(2, p, LP1 + 4)})', 'calc', align=CENTER)
    put(s, f'K{rr}', f'=IF({scope},"",{q(S_SETUP)}$G${P0 + p})', 'calc', align=CENTER)
    put(s, f'L{rr}', f'=IF({scope},"",IF({lesson_count(p)}>0,{lesson_count(p)}&" lesson(s)","Missing"))', 'calc', align=CENTER)
s.conditional_formatting.add(f'A{D0}:L{D0 + NP - 1}', FormulaRule(formula=[f'$B{D0}="not in scope"'], fill=fill(GREY), font=Font(color='9AA1AB')))
s.conditional_formatting.add(f'L{D0}:L{D0 + NP - 1}', FormulaRule(formula=[f'$L{D0}="Missing"'], fill=fill(PINK)))
r = D0 + NP + 1
put(s, f'A{r}', '3. Deviations from the CDP Learning Framework (each needs a decision)', 'label', size=12)
for j, h in enumerate(['Persona', 'Learning modes above level', 'Assessment modes above level', 'Activities above level', 'Decision (keep or remove)', 'Decided by', 'Reason']):
    put(s, f'{L(j + 1)}{r + 1}', h, 'head')
V0d = r + 2
for p in range(NP):
    rr = V0d + p
    put(s, f'A{rr}', f'={q(S_SETUP)}B{P0 + p}', 'calc', bold=True)
    put(s, f'B{rr}', f'=COUNTIF({mode_sel(p)},2)', 'calc', align=CENTER)
    put(s, f'C{rr}', f'=COUNTIF({assess_sel(p)},2)', 'calc', align=CENTER)
    put(s, f'D{rr}', f'=COUNTIF({mapped(p)},2)', 'calc', align=CENTER)
    for c in 'EFG': put(s, f'{c}{rr}', None, 'input', wrap=True)
s.conditional_formatting.add(f'B{V0d}:D{V0d + NP - 1}', FormulaRule(formula=[f'B{V0d}>0'], fill=fill(PINK)))
r = V0d + NP + 1
put(s, f'A{r}', '4. Measurement hand-off', 'label', size=12)
put(s, f'A{r + 1}', 'The readiness evidence on 6 Assessment feeds the Effectiveness Tracking Plan.', 'note', size=10)
for k, lab in enumerate(['Owner of the Effectiveness Tracking Plan', 'First measurement date', 'Notes']):
    put(s, f'A{r + 2 + k}', lab, 'label'); put(s, f'C{r + 2 + k}', None, 'input', wrap=True); s.merge_cells(f'C{r + 2 + k}:H{r + 2 + k}')
r = r + 6
put(s, f'A{r}', '5. Open items before hand-off', 'label', size=12)
checks = [
    ('Business needs', f'=IF({q(S_NEEDS)}$B$29="Complete","Complete","Open: see 1 Needs")'),
    ('Personas in scope', f'=IF(COUNTIF({q(S_PERS)}$F${PR0}:$F${PR0 + NP - 1},"Yes")>0,"Complete","Open: choose personas on 2 Personas")'),
    ('Proficiency levels', f'=IF(AND(COUNTIF({q(S_PERS)}$F${PR0}:$F${PR0 + NP - 1},"Yes")>0,COUNTIF({q(S_CAP)}$I${C0}:$I${C0 + NP - 1},"Answer*")=0),"Complete","Open: answer every domain on 3 Proficiency")'),
    ('Learning modes', f'=IF(COUNTIF({q(S_MODES)}${L(5 + NP)}${LM1 + 3}:${L(4 + 2 * NP)}${LM1 + 3},"Needs*")>0,"Open: a persona has no learning mode",IF(COUNTIF({q(S_MODES)}${L(5 + NP)}${LM1 + 3}:${L(4 + 2 * NP)}${LM1 + 3},"OK")+COUNTIF({q(S_MODES)}${L(5 + NP)}${LM1 + 3}:${L(4 + 2 * NP)}${LM1 + 3},"Deviation")>0,"Complete","Open"))'),
    ('Assessment modes', f'=IF(COUNTIF({q(S_ASSESS)}${L(5 + NP)}${AS1 + 5}:${L(4 + 2 * NP)}${AS1 + 5},"Needs*")>0,"Open: a level has no assessment mode",IF(COUNTIF({q(S_PERS)}$F${PR0}:$F${PR0 + NP - 1},"Yes")>0,"Complete","Open"))'),
    ('Activities read and classified', f'=IF({q(S_ACT)}$H$3=0,"Open: paste the activities on 7 Activities",IF({q(S_ACT)}$J$3>0,"Open: "&{q(S_ACT)}$J$3&" activity row(s) need a content type","Complete"))'),
    ('Every persona has activities', '=IF(SUMPRODUCT(--(' + f'{q(S_CAP)}$H${C0}:$H${C0 + NP - 1}>0),--(TRANSPOSE({q(S_ENG)}$B$6:${L(1 + NP)}$6)=0))>0,"Open: a persona in scope has no mapped activity","Complete")'),
    ('Deviations decided', f'=IF(SUMPRODUCT(--((B{V0d}:B{V0d + NP - 1}+C{V0d}:C{V0d + NP - 1}+D{V0d}:D{V0d + NP - 1})>0),--(E{V0d}:E{V0d + NP - 1}=""))>0,"Open: record a decision in section 3","Complete")'),
    ('Lesson plans', f'=IF(COUNTIF(L{D0}:L{D0 + NP - 1},"Missing")>0,"Open: write the lesson plan on 12 Lesson Plan","Complete")'),
    ('Measurement owner named', f'=IF(C{r - 4}="","Open: name the owner in section 4","Complete")'),
]
CK0 = r + 1
for k, (lab, f) in enumerate(checks):
    put(s, f'A{CK0 + k}', lab, 'label'); put(s, f'C{CK0 + k}', f, 'calc'); s.merge_cells(f'C{CK0 + k}:H{CK0 + k}')
CK1 = CK0 + len(checks) - 1
s.conditional_formatting.add(f'C{CK0}:C{CK1}', FormulaRule(formula=[f'LEFT($C{CK0},4)="Open"'], fill=fill(PINK)))
s.conditional_formatting.add(f'C{CK0}:C{CK1}', FormulaRule(formula=[f'$C{CK0}="Complete"'], fill=fill(GREEN)))
# "Every persona has activities" without TRANSPOSE (not reliable outside array formulas): count personas in scope with no activity.
SCOPE = f'COUNTIF({q(S_PERS)}$F${PR0}:$F${PR0 + NP - 1},"Yes")'
s[f'C{CK0 + 8}'].value = f'=IF({SCOPE}=0,"Open: choose personas first",IF(COUNTIF(L{D0}:L{D0 + NP - 1},"Missing")>0,"Open: write the lesson plan on 12 Lesson Plan","Complete"))'
s[f'C{CK0 + 6}'].value = f'=IF({SCOPE}=0,"Open: choose personas first",IF(' + '+'.join(f'IF(AND({p_idx(p)}>0,{q(S_ENG)}${L(2 + p)}$6=0),1,0)' for p in range(NP)) + '>0,"Open: a persona in scope has no mapped activity","Complete"))'
r = CK1 + 2
put(s, f'A{r}', '6. Sign-off', 'label', size=12)
for j, h in enumerate(['Role', 'Name', 'Signature', 'Date']): put(s, f'{L(1 + j * 2)}{r + 1}', h, 'head'); s.merge_cells(f'{L(1 + j * 2)}{r + 1}:{L(2 + j * 2)}{r + 1}')
for k, role in enumerate(['Prepared by (learning designer)', 'Reviewed by', 'Approved by (team lead)']):
    put(s, f'A{r + 2 + k}', role, 'calc'); s.merge_cells(f'A{r + 2 + k}:B{r + 2 + k}')
    for j in range(1, 4): put(s, f'{L(1 + j * 2)}{r + 2 + k}', None, 'input'); s.merge_cells(f'{L(1 + j * 2)}{r + 2 + k}:{L(2 + j * 2)}{r + 2 + k}')
    s.row_dimensions[r + 2 + k].height = 28
put(s, f'A{r + 6}', 'Attach to this page: 4 Capability, 5 Learning Modes, 6 Assessment, 9 Activity Mapping, 10 Learning Paths, 11 Path View (one per persona) and 12 Lesson Plan.', 'note', size=10)
widths(s, {'A': 34, 'B': 16, 'C': 18, 'D': 18, 'E': 26, 'F': 18, 'G': 14, 'H': 16, 'I': 16, 'J': 14, 'K': 16, 'L': 16})
s.page_setup.orientation = 'landscape'; s.page_setup.fitToWidth = 1; s.page_setup.fitToHeight = 0; s.sheet_properties.pageSetUpPr.fitToPage = True
DOC_CHECK = lambda k: f"{q(S_DOC)}$C${CK0 + k}"

# =====================================================================================
# Start
# =====================================================================================
s = ws[S_START]
put(s, 'A1', 'CDP Learning Accelerator \u00b7 contingency workbook', 'title', size=20)
put(s, 'A2', 'Use this workbook when the tool cannot be reached. It follows the same framework and the same rules, and produces the same Design Document content.', 'note', size=11)
put(s, 'A4', 'How to use it', 'label', size=12)
how = ['Save a copy of this file for each initiative, named after the platform.',
       'Work through the numbered sheets from left to right. The table below shows what each step needs.',
       'Type only in yellow cells. Blue-grey cells are calculated; do not overwrite them.',
       'When every step shows "Complete", print 13 Design Document and the sheets it lists, or save them as PDF.']
for k, h in enumerate(how): put(s, f'A{5 + k}', f'{k + 1}.  {h}')
put(s, 'A10', 'Colours', 'label', size=12)
for k, (c, t) in enumerate([(INPUT, 'Yellow: you type or choose here'), (CALC, 'Blue-grey: calculated for you'), (GREEN, 'Green: selected, or complete'), (PINK, 'Pink: needs your attention (a deviation, or something missing)')]):
    put(s, f'A{11 + k}', t).fill = fill(c)
put(s, 'A16', 'Steps and progress', 'label', size=12)
for j, h in enumerate(['Sheet', 'What you do', 'Status']): put(s, f'{L(j + 1)}17', h, 'head')
steps = [
    (S_NEEDS, 'Type the platform name, go-live date, business outcomes and critical processes.', f'={DOC_CHECK(0)}'),
    (S_PERS, 'Choose Yes for each persona the platform affects.', f'={DOC_CHECK(1)}'),
    (S_PROF, 'Answer Yes or No to three questions per capability domain, for each persona in scope.', f'={DOC_CHECK(2)}'),
    (S_CAP, 'Check the proficiency matrix. Nothing to type.', f'={DOC_CHECK(2)}'),
    (S_MODES, 'Check the pre-selected learning modes. Add or Remove where needed.', f'={DOC_CHECK(3)}'),
    (S_ASSESS, 'Check the pre-selected assessment modes and their readiness evidence. Add or Remove where needed.', f'={DOC_CHECK(4)}'),
    (S_ACT, 'Paste the vendor\'s activities. Check the automatic content type and level; override where wrong.', f'={DOC_CHECK(5)}'),
    (S_ROLE, 'Map each platform role to the personas who perform it.', f'={DOC_CHECK(6)}'),
    (S_MAP, 'Add or remove single activities for a persona. Deal with activities above a persona\'s level.', f'={DOC_CHECK(6)}'),
    (S_PATHS, 'Review the learning time per persona. Type your own minutes where needed.', f'=IF({DOC_CHECK(6)}="Complete","Ready to review","Open: finish the mapping first")'),
    (S_VIEW, 'Choose a persona to see its whole path on one page. Print one per persona.', ''),
    (S_LESSON, 'Write the lesson plan for every persona (required).', f'={DOC_CHECK(8)}'),
    (S_DOC, 'Record the decision for each deviation, name the measurement owner, check the open items, sign off.', f'=IF(COUNTIF({q(S_DOC)}$C${CK0}:$C${CK1},"Open*")=0,"Ready for hand-off",COUNTIF({q(S_DOC)}$C${CK0}:$C${CK1},"Open*")&" open item(s)")'),
]
for k, (sheet, what, f) in enumerate(steps):
    r = 18 + k
    c = put(s, f'A{r}', sheet, 'calc', bold=True); c.hyperlink = f"#'{sheet}'!A1"; c.font = Font(bold=True, color='0563C1', underline='single')
    put(s, f'B{r}', what, 'calc', wrap=True); put(s, f'C{r}', f, 'calc', wrap=True)
S1 = 18 + len(steps) - 1
s.conditional_formatting.add(f'C18:C{S1}', FormulaRule(formula=['LEFT($C18,4)="Open"'], fill=fill(PINK)))
s.conditional_formatting.add(f'C18:C{S1}', FormulaRule(formula=['OR($C18="Complete",LEFT($C18,5)="Ready")'], fill=fill(GREEN)))
r = S1 + 2
put(s, f'A{r}', 'What differs from the tool', 'label', size=12)
diffs = ['Rafeeq (AI suggestions) is not available: the lesson plan is written by hand on 12 Lesson Plan, and there is no wording polish.',
         f'Limits: {N_ACT} activity rows, {N_ROLE} platform roles and {N_WF} processes. To go further, copy the last row\'s formulas down on 7 Activities and 9 Activity Mapping.',
         'Duplicate activities are marked and skipped, as in the tool. Activities with no content type must be given one before they can be mapped.',
         'Persona hints on 8 Role Mapping use the role name only; the tool also reads the role\'s activities.',
         'There is no approval workflow, history or sharing: keep the file in a shared folder and record sign-off on 13 Design Document.',
         'The two sheets Engine and Setup hold the working counts and the framework rules. Leave them as they are unless the framework itself changes.']
for k, d in enumerate(diffs): put(s, f'A{r + 1 + k}', '\u2022 ' + d, wrap=True); s.merge_cells(f'A{r + 1 + k}:C{r + 1 + k}'); s.row_dimensions[r + 1 + k].height = 30
widths(s, {'A': 26, 'B': 86, 'C': 50})

wb.calculation.fullCalcOnLoad = True
os.makedirs(os.path.dirname(OUT), exist_ok=True)
wb.save(OUT)
print('written', OUT, round(os.path.getsize(OUT) / 1024), 'KB')
