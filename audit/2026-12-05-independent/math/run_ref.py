import json, sys
sys.path.insert(0, '/home/user/reference-engine/v2')
from mmc_ref import acr
out = {}
cfg = acr.Config()
for s in json.load(open('acr_scenarios.json')):
    ms = [acr.Match(m['id'], m['week'], tuple(m['a']), tuple(m['b']), m['sa'], m['sb'], m.get('revision', 1)) for m in s['matches']]
    r = acr.fit(ms, s['asof'], cfg, s['entry'])
    out[s['name']] = dict(x={p: e.x for p, e in r.players.items()}, sd={p: e.sigma for p, e in r.players.items()},
        preds=[r.predict_set_win(tuple(p['a']), tuple(p['b']), cfg) for p in s['preds']], pvar=[r.contrast(tuple(p['a']), tuple(p['b']))[1] for p in s['preds']],
        conv=r.converged, cov=r.covariance_valid, status={p: e.status for p, e in r.players.items()}, weak={p: e.weak_contrast for p, e in r.players.items()})
json.dump(out, open('out_ref.json', 'w'), indent=1)
