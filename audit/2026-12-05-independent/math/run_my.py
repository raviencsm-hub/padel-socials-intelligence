import json, sys
import my_acr
out = {}
for s in json.load(open('acr_scenarios.json')):
    r = my_acr.fit(s['matches'], s['asof'], entry=s['entry'])
    out[s['name']] = dict(x=r['x'], sd=r['sd'], preds=[my_acr.predict_match(r, p['a'], p['b'])['q_set'] for p in s['preds']], pvar=[my_acr.predict_match(r, p['a'], p['b'])['var'] for p in s['preds']])
json.dump(out, open('out_my.json', 'w'), indent=1)
