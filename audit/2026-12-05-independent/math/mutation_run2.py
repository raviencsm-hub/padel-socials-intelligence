"""Survivors of the tests/domain run, re-checked against tests/personal (local backend tests) in mut/full."""
import subprocess, shutil, os, re, json, importlib.util
here = os.path.dirname(os.path.abspath(__file__)); FULL = os.path.join(here, 'mut', 'full')
spec = importlib.util.spec_from_file_location('m1', os.path.join(here, 'mutation_run.py'))
src = open(os.path.join(here, 'mutation_run.py')).read()
MUTS = eval(src[src.index('MUTS = [') + 7: src.index(']\nonly')] + ']')
res = []
for name, path, old, new in MUTS:
    if name[:3] not in ('M03', 'M12', 'M13', 'M16'): continue
    s = os.path.join('/home/user', path); d = os.path.join(FULL, path); t = open(s).read()
    open(d, 'w').write(t.replace(old, new))
    try:
        p = subprocess.run(['npx', 'vitest', 'run', 'tests/personal'], cwd=FULL, capture_output=True, text=True, timeout=900)
        out = p.stdout + p.stderr; m = re.search(r'Tests\s+(.*)', out)
        failed = sorted(set(re.findall(r'FAIL\s+(tests/\S+)\s*>\s*([^\n]*)', out)))
        res.append((name, 'CAUGHT by tests/personal' if p.returncode else 'SURVIVED tests/personal too', (m.group(1).strip() if m else '') + ' :: ' + '; '.join(f'{a} > {b}'[:140] for a, b in failed[:3])))
    finally: shutil.copyfile(s, d)
    print(res[-1], flush=True)
json.dump(res, open(os.path.join(here, 'mut', 'mutation_results_personal.json'), 'w'), indent=1)
