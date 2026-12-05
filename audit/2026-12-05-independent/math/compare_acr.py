import json
my, ref, ts = (json.load(open(f'out_{k}.json')) for k in ('my', 'ref', 'ts'))
worst = {}
for name in my:
    def dmax(a, b):
        d = 0
        for k in ('x', 'sd'):
            for p in a[k]:
                if b[k].get(p) is None: return float('nan')
                d = max(d, abs(a[k][p] - b[k][p]))
        for u, v in zip(a['preds'], b['preds']): d = max(d, abs(u - v))
        for u, v in zip(a['pvar'], b['pvar']): d = max(d, abs(u - v))
        return d
    print(f"{name:32s} my-ts {dmax(my[name], ts[name]):.2e} my-ref {dmax(my[name], ref[name]):.2e} ts-ref {dmax(ts[name], ref[name]):.2e} conv={ts[name]['conv']} cov={ts[name]['cov']}")
print()
for name in my:
    t = ts[name]
    print(name)
    print('   R  ', {p: round(__import__('math').exp(v), 3) for p, v in t['x'].items()})
    print('   sd ', {p: round(v, 3) for p, v in t['sd'].items()}, ' weak', [p for p, v in t['weak'].items() if v])
    print('   pred', [round(v, 4) for v in t['preds']], 'dvar', [round(v, 4) for v in t['pvar']])
