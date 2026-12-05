import json
def m(id, week, a, b, sa, sb): return dict(id=id, week=week, a=list(a), b=list(b), sa=sa, sb=sb)
S = []
def add(name, matches, asof, preds=(), entry=None): S.append(dict(name=name, matches=matches, asof=asof, preds=[dict(a=list(a), b=list(b)) for a, b in preds], entry=entry or {}))
AB, CD = 'AB', 'CD'
add('empty_prior', [], 0, [(AB, CD)], entry=dict(A=0, B=0, C=0, D=0))
add('first_6-4', [m('m1', 0, AB, CD, 6, 4)], 0, [(AB, CD), ('AC', 'BD')])
add('blowout_6-0', [m('m1', 0, AB, CD, 6, 0)], 0, [(AB, CD)])
add('narrow_7-6', [m('m1', 0, AB, CD, 7, 6)], 0, [(AB, CD)])
add('narrow_loss_6-7', [m('m1', 0, AB, CD, 6, 7)], 0, [(AB, CD)])
add('repeat_partners_x5', [m(f'm{i}', 0, AB, CD, 6, 3) for i in range(5)], 0, [(AB, CD), ('AC', 'BD')])
add('repeat_partners_x12_weeks', [m(f'm{i:02d}', i // 3, AB, CD, 6, 3) for i in range(12)], 3, [(AB, CD), ('AC', 'BD')])
w3 = [m('s1', 0, AB, CD, 6, 2), m('s2', 0, 'AC', 'BD', 6, 1), m('s3', 0, 'AD', 'BC', 6, 3)]
add('W3_crosspair', w3, 0, [(AB, CD), ('AD', 'BC')])
hist = w3 + [m('s4', 1, 'AB', 'CD', 6, 4), m('s5', 1, 'AC', 'BD', 7, 5), m('s6', 2, 'BC', 'AD', 6, 4), m('s7', 2, 'AB', 'CD', 6, 1)]
add('newcomer_pre', hist, 3, [('AN', 'BC'), ('NB', 'CD'), ('NM', 'AB')])
add('newcomer_post', hist + [m('s8', 3, 'AN', 'BC', 6, 3)], 3, [('AN', 'BC'), ('ND', 'AB')])
g1 = [m('a1', 0, AB, CD, 6, 2), m('a2', 0, 'AC', 'BD', 6, 4), m('a3', 1, 'AD', 'BC', 7, 5)]
g2 = [m('e1', 0, 'EF', 'GH', 6, 1), m('e2', 1, 'EG', 'FH', 6, 3)]
g2b = [m('e1', 0, 'EF', 'GH', 1, 6), m('e2', 1, 'EG', 'FH', 3, 6), m('e3', 1, 'EH', 'FG', 0, 6)]
add('disconnected_g1_only', g1, 1, [(AB, CD)])
add('disconnected_g1_g2', g1 + g2, 1, [(AB, CD), ('AB', 'EF'), ('EF', 'GH')])
add('disconnected_g1_g2changed', g1 + g2b, 1, [(AB, CD), ('AB', 'EF')])
add('connected_later', g1 + g2 + [m('x1', 2, 'AE', 'BF', 6, 2), m('x2', 2, 'CG', 'DH', 6, 4)], 2, [('AB', 'EF'), ('AE', 'CG')])
orig = w3 + [m('k1', 1, 'AB', 'CD', 6, 4)]
corr = w3 + [dict(m('k1', 1, 'AB', 'CD', 4, 6), revision=2)]
add('correction_before', orig, 1, [(AB, CD)])
add('correction_after', corr, 1, [(AB, CD)])
add('correction_fresh_equiv', w3 + [m('k1', 1, 'AB', 'CD', 4, 6)], 1, [(AB, CD)])
add('void_removed', w3, 1, [(AB, CD)])
for asof in (0, 1, 10, 52, 200):
    add(f'inactivity_asof{asof}', w3, asof, [(AB, CD), ('AD', 'BC')])
add('inactive_indirect_wk1only', [m('h1', 0, AB, CD, 6, 3)], 1, [(AB, CD)])
add('inactive_indirect_both', [m('h1', 0, AB, CD, 6, 3), m('h2', 1, 'CE', 'DF', 6, 0), m('h3', 1, 'CF', 'DE', 6, 1), m('h4', 1, 'CD', 'EF', 6, 0)], 1, [(AB, CD)])
add('no_ceiling_40_blowouts', [m(f'z{i:02d}', i // 4, 'AB' if i % 2 else 'AC', 'CD' if i % 2 else 'BD', 6, 0) for i in range(40)], 9, [(AB, CD)])
add('same_week_multi_session', [m('q1', 0, AB, CD, 6, 2), m('q2', 0, 'AC', 'BD', 2, 6), m('q3', 0, 'AD', 'BC', 7, 6)], 0, [(AB, CD)])
add('dup_result_diff_id', [m('d1', 0, AB, CD, 6, 2), m('d2', 0, AB, CD, 6, 2)], 0, [(AB, CD)])
json.dump(S, open('acr_scenarios.json', 'w'), indent=1)
print(len(S))
