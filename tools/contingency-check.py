#!/usr/bin/env python3
"""Checks the contingency workbook against the tool's engine.

    python3 tools/contingency-check.py [workbook.xlsx]

Fills the workbook with a test scenario, recalculates it with LibreOffice, runs the same scenario
through the tool's engine (tools/contingency-engine.mjs) and compares classifications, levels and
learning-path minutes. Exits with 1 when anything differs.
"""
import json, os, random, shutil, subprocess, sys, tempfile
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter as L

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
BOOK = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'contingency', 'CDP-Learning-Accelerator-contingency.xlsx')
R = json.loads(subprocess.check_output(['node', os.path.join(ROOT, 'tools', 'contingency-rules.mjs')]))
LEVELS, PERSONAS = R['LEVELS'], R['PERSONAS']
TITLES = [R['PROFILES'][k]['title'] for k in PERSONAS]
NP = len(PERSONAS)
rnd = random.Random(7)

# ---- the same lists the workbook builds ----
modes, offered = [], {}
for gi, g in enumerate(R['MODE_GROUPS']):
    for m, _ in g['modes']:
        if m not in modes: modes.append(m); offered[m] = gi
assess = [(g['level'], m[0]) for g in R['ASSESS_GROUPS'] for m in g['modes']]
items = []
for jn in R['JOURNEY']:
    if jn['source'] == 'fixed': items.append(jn['fixed']['asset'])
    elif jn['source'] == 'modes': items += [m for m in modes if R['MODE_RULES'].get(m, {}).get('step', 'build') == jn['key']]
    else: items.append('__assess__')

# ---- scenario ----
words = R['approval'] + sum(R['signals'].values(), []) + R['genericVerbs'] + ['Zorp', 'Handle', 'Reevaluate', 'Logistics', 'Do']
objects = ['purchase order', 'supplier invoice', 'leave request', 'budget', 'risk register', 'contract', 'asset record', 'payment run', 'team objectives', 'the dashboard', 'vendor master data', 'journal entry', 'goods receipt', 'timesheet']
roles = ['Buyer', 'Procurement Manager', 'Approver', 'Finance Clerk', 'System Administrator', 'Employee', 'Director of Finance', 'Analyst', 'Supplier', 'Key User', '']
flows = ['Procure to Pay', 'Record to Report', 'Hire to Retire', 'Budget Planning', 'Risk Review', 'Asset Management', 'Coaching and feedback', '']
mods = ['Procurement', 'Finance', 'HR', 'Assets']
rows = [list(x) for x in R['TEMPLATE_EXAMPLES']]
for i in range(700):
    w = rnd.choice(words).strip()
    name = f'{w.capitalize()} {rnd.choice(objects)}'
    if i % 37 == 0: name = f'{rnd.choice(objects).capitalize()}: {w} and post, then file ({w})'
    if i % 53 == 0: name = f'Bulk-{w}/{rnd.choice(words).strip()} run'
    rows.append([rnd.choice(mods), rnd.choice(flows), name, rnd.choice(roles)])
rows += [['Finance', 'Budget Planning', '"Approve" budget [final]', 'Analyst'], ['Finance', 'Risk Review', 'Re-evaluate risk; sign-off & close', 'Analyst'],
         ['HR', 'Coaching and feedback', 'Hold 1:1 check-in', 'Procurement Manager'], ['HR', '', 'Logistics, purchase, order', 'Employee'], ['Assets', '', 'Zorp', ''],
         rows[5][:], ['Finance', 'Record to Report', '', 'Analyst'], ['HR', 'Hire to Retire', '12345', 'Employee'], rows[40][:]]
key = lambda r: '|'.join(str(x).strip() for x in r)

TYPES = list(R['CONTENT_TYPES'].keys())
overrides = {}
for i in range(20, len(rows), 41):
    if rows[i][2]: overrides[key(rows[i])] = {'type': TYPES[i % 3], 'level': LEVELS[(i // 3) % 3] if i % 2 else None}

overrides[key(['HR', 'Hire to Retire', '12345', 'Employee'])] = {'type': 'Procedures', 'level': None}   # a name with no letters must be given a type by hand
profs = {k: R['PROFILES'][k]['prof'] for k in PERSONAS}
profs['End users'] = 'Proficient'            # answered Yes, Yes, No in one domain
default_from = {}
for gi, g in enumerate(R['MODE_GROUPS']):
    for m, inm in g['modes']:
        if inm and m not in default_from: default_from[m] = gi
ess_default = [m for m in modes if default_from.get(m) == 0]
adv_only = [m for m in modes if offered[m] == 2]
mode_edits = {PERSONAS[1]: {'remove': ess_default[:2]}, 'End users': {'remove': ess_default}, PERSONAS[0]: {'add': adv_only[:1]}}
dflt = R['ASSESS_DEFAULT']
non_default = lambda lv: [m for l, m in assess if l == lv and m not in dflt[lv]]
assess_edits = {PERSONAS[2]: {'remove': [f"Essential|{dflt['Essential'][0]}"], 'add': [f"Essential|{non_default('Essential')[0]}"]},
                PERSONAS[0]: {'add': [f"Advanced|{non_default('Advanced')[0]}"]}}
role_map = {PERSONAS[0]: ['Director of Finance', 'Approver'], PERSONAS[1]: ['Key User', 'Buyer'], PERSONAS[2]: ['Procurement Manager', 'Approver'],
            PERSONAS[3]: ['System Administrator'], PERSONAS[4]: ['Analyst'], PERSONAS[5]: ['Finance Clerk', 'Buyer'], PERSONAS[6]: ['Employee'], PERSONAS[7]: ['Supplier']}
tx_map = {p: {} for p in PERSONAS}
for i in range(15, len(rows), 29):
    if rows[i][2]:
        p = PERSONAS[i % NP]
        tx_map[p][key(rows[i])] = not (rows[i][3] in role_map[p])

scenario = {'rows': rows, 'overrides': overrides, 'roleMap': {p: {r: True for r in rs} for p, rs in role_map.items()}, 'txMap': tx_map,
            'personas': [{'key': p, 'prof': profs[p], 'modeEdits': mode_edits.get(p, {}), 'assessEdits': assess_edits.get(p, {})} for p in PERSONAS]}
engine = json.loads(subprocess.run(['node', os.path.join(ROOT, 'tools', 'contingency-engine.mjs')], input=json.dumps(scenario), capture_output=True, text=True, check=True).stdout)

# ---- fill the workbook ----
wb = load_workbook(BOOK)
s = wb['1 Needs']; s['B4'] = 'Test platform'; s['B5'] = __import__('datetime').date(2027, 3, 1); s['B10'] = 'Outcome'; s['B20'] = 'Process'
for i in range(NP): wb['2 Personas'][f'F{5 + i}'] = 'Yes'
i = PERSONAS.index('End users')
for c, v in zip('DEF', ['Yes', 'Yes', 'No']): wb['3 Proficiency'][f'{c}{5 + i * 4 + 2}'] = v
for p, e in mode_edits.items():
    for kind, word in (('add', 'Add'), ('remove', 'Remove')):
        for m in e.get(kind, []): wb['5 Learning Modes'][f'{L(5 + PERSONAS.index(p))}{6 + modes.index(m)}'] = word
for p, e in assess_edits.items():
    for kind, word in (('add', 'Add'), ('remove', 'Remove')):
        for k in e.get(kind, []): wb['6 Assessment'][f'{L(5 + PERSONAS.index(p))}{6 + assess.index(tuple(k.split("|")))}'] = word
s = wb['7 Activities']
seen, ok_rows, role_order = set(), {}, []
for k, r in enumerate(rows):
    for c, v in zip('ABCD', r): s[f'{c}{5 + k}'] = v or None
    kk = key(r).lower()
    if r[2] and kk not in seen:
        seen.add(kk); ok_rows[key(r)] = k
        o = overrides.get(key(r))
        if o:
            s[f'I{5 + k}'] = o['type']
            if o['level']: s[f'K{5 + k}'] = o['level']
for p, m in tx_map.items():
    for kk, on in m.items():
        if kk in ok_rows: wb['9 Activity Mapping'][f'{L(5 + PERSONAS.index(p))}{6 + ok_rows[kk]}'] = 'Yes' if on else 'No'
tmp = tempfile.mkdtemp()
filled = os.path.join(tmp, 'filled.xlsx')

def recalc(path):
    out = os.path.join(tmp, 'out'); os.makedirs(out, exist_ok=True)
    subprocess.run(['soffice', '--headless', '--convert-to', 'xlsx', '--outdir', out, path], check=True, capture_output=True, timeout=900)
    return os.path.join(out, os.path.basename(path))

# The role list on 8 Role Mapping is calculated, so recalculate once to read it, then fill the mapping.
wb.save(filled)
first = load_workbook(recalc(filled), data_only=True)
role_rows = {first['8 Role Mapping'][f'A{r}'].value: r for r in range(6, 86) if first['8 Role Mapping'][f'A{r}'].value}
for p, rs in role_map.items():
    for r in rs: wb['8 Role Mapping'][f'{L(3 + PERSONAS.index(p))}{role_rows[r]}'] = 'Yes'
wb.save(filled)
done = recalc(filled)
shutil.copy(done, os.path.join(tmp, 'recalculated.xlsx'))
v = load_workbook(done, data_only=True)

# ---- compare ----
problems, checked = [], 0
def same(what, a, b):
    global checked
    checked += 1
    if a != b: problems.append(f'{what}: workbook {a!r}, tool {b!r}')

# formula errors anywhere
for ws in v.worksheets:
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith(('#', 'Err:')): problems.append(f'formula error {ws.title}!{c.coordinate}: {c.value}')

a = v['7 Activities']
status = [a[f'E{5 + k}'].value for k in range(len(rows))]
same('activities read', sum(1 for x in status if x in ('OK', 'Needs content type')), len(engine['transactions']))
conf = {'high': 'High', 'medium': 'Medium', 'low': 'Low', 'none': 'None'}
mismatch = []
for t in engine['transactions']:
    k = ok_rows[key([t['module'], t['workflow'], t['name'], t['role']])]
    r = 5 + k
    got = (a[f'F{r}'].value, a[f'H{r}'].value, a[f'J{r}'].value, a[f'L{r}'].value)
    want = (t['auto'], conf[t['confidence']], t['type'], t['level'])
    checked += 1
    if got != want: mismatch.append((t['name'], t['role'], t['workflow'], got, want, t['rule']))
for m in mismatch[:25]: problems.append(f'classification: {m}')
if len(mismatch) > 25: problems.append(f'... and {len(mismatch) - 25} more classification differences')

cap, pth, eng = v['4 Capability'], v['10 Learning Paths'], v['Engine']
total_row = 6 + len(items)
for i, p in enumerate(PERSONAS):
    e = engine['paths'][p]
    same(f'{p} level', cap[f'G{5 + i}'].value, profs[p])
    c = L(4 + i)
    for k, it in enumerate(items):
        got = pth[f'{c}{6 + k}'].value
        same(f'{p} · {it} minutes', got, e['assess'] if it == '__assess__' else e['items'].get(it, 0))
    same(f'{p} total minutes', pth[f'{c}{total_row}'].value, e['total'])
    same(f'{p} activities', eng[f'{L(2 + i)}6'].value, e['activities'])
    same(f'{p} processes', eng[f'{L(2 + i)}7'].value, e['workflows'])
    same(f'{p} assessments', pth[f'{L(4 + 2 * (NP + 1) + i)}{total_row + 3}'].value, e['assessCount'])
    same(f'{p} activities above level', v['13 Design Document'][f'D{24 + NP + 3 + i}'].value, e['above'])

print(f'{len(engine["transactions"])} activities, {NP} personas, {checked} values compared, {len(problems)} difference(s)')
print('paths:', {TITLES[i]: (engine['paths'][p]['activities'], engine['paths'][p]['total']) for i, p in enumerate(PERSONAS)})
for x in problems: print('  DIFF', x)
print('recalculated copy:', os.path.join(tmp, 'recalculated.xlsx'))
sys.exit(1 if problems else 0)
