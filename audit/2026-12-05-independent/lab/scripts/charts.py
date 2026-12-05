#!/usr/bin/env python3
"""Charts for the audit (PNG + the plotted data as CSV). Palette: dataviz reference slots 1-3, validated with
validate_palette.js (--pairs all, light). Blue = V2 / rating candidate, orange = legacy / score-aware Elo, aqua = third series."""
import pandas as pd, numpy as np, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
BLUE, ORANGE, AQUA, GRAY, INK, SUB = '#257de0', '#f47230', '#00b894', '#8a8a8a', '#191919', '#666666'
plt.rcParams.update({'font.size': 10, 'axes.spines.top': False, 'axes.spines.right': False, 'axes.edgecolor': '#bdbdbd', 'axes.labelcolor': SUB, 'xtick.color': SUB, 'ytick.color': SUB, 'axes.grid': True, 'grid.color': '#ececec', 'grid.linewidth': 0.8,
                     'axes.titlesize': 10.5, 'axes.titleweight': 'bold', 'axes.titlecolor': INK, 'figure.dpi': 150, 'savefig.bbox': 'tight', 'legend.frameon': False, 'axes.axisbelow': True, 'lines.linewidth': 2, 'lines.markersize': 6})
C = 'charts'
ENG = {'v2': ('V2 rotation', BLUE), 'legacy': ('Live (legacy) rotation', ORANGE)}
def foot(fig, t): fig.text(0.01, -0.02, t, fontsize=8, color=SUB, ha='left', va='top')

# 1 ---- engine comparison
t = pd.read_csv('tables/engine_comparison_heldout.csv', index_col=0)
items = [('booked utilization (any play)', 'Court use, any play (% of booked)', 100), ('productive utilization (finalized sets only)', 'Court use, finished sets only (%)', 100), ('sets interrupted / session', 'Sets cut off per session', 1),
         ('start gap, full-window no-rest (mean)', 'Gap in sets started, full-session players', 1), ('court-minute gap, full-window (mean)', 'Gap in court minutes, same players', 1), ('wait per player incl. call time (min)', 'Waiting per player (min)', 1)]
rows = [dict(measure=lab, v2=float(t.loc[k, 'v2']) * m, legacy=float(t.loc[k, 'legacy']) * m) for k, lab, m in items]
d = pd.DataFrame(rows); d.to_csv(f'{C}/01_engine_comparison.csv', index=False)
fig, axs = plt.subplots(2, 3, figsize=(11, 4.6))
for ax, r in zip(axs.flat, rows):
    for i, e in enumerate(['v2', 'legacy']):
        ax.barh(1 - i, r[e], height=0.5, color=ENG[e][1]); ax.text(r[e], 1 - i, f'  {r[e]:.1f}', va='center', color=INK, fontsize=9.5)
    ax.set_yticks([1, 0], ['V2', 'Legacy']); ax.set_title(r['measure'], loc='left'); ax.set_xlim(0, max(r['v2'], r['legacy']) * 1.22); ax.grid(axis='y', visible=False)
fig.suptitle('V2 is fairer and cuts off fewer sets; finished-set court use is the same', x=0.01, ha='left', fontsize=12.5, fontweight='bold', color=INK)
foot(fig, 'Held-out seeds, 400 sessions per engine, recounted from event traces. Blue = V2 rotation, orange = live (legacy) rotation.')
fig.tight_layout(); fig.savefig(f'{C}/01_engine_comparison.png'); plt.close(fig)

# 2 ---- idle court time over the session
p = pd.read_csv('raw/recount-heldout/idle_profile.csv')
p['idle'] = p.idle_avoid + p.idle_noplayers + p.idle_cutoff_with4 + p.idle_cutoff_without4
g = p.groupby(['engine', 'bin_start_min'])[['idle', 'idle_avoid', 'idle_noplayers', 'idle_cutoff_with4', 'idle_cutoff_without4', 'called', 'play']].mean().reset_index(); g.to_csv(f'{C}/02_idle_over_session.csv', index=False)
fig, ax = plt.subplots(figsize=(8.6, 4))
for e in ['v2', 'legacy']:
    x = g[g.engine == e]; ax.plot(x.bin_start_min + 5, x.idle, color=ENG[e][1], marker='o', label=ENG[e][0])
    ax.text(238, x.idle.iloc[-1], f' {ENG[e][0]}', color=INK, va='center', fontsize=9)
ax.axvline(202, color=GRAY, lw=1, ls='--'); ax.text(201, 2.55, 'V2 last start\n(38 min before end)', ha='right', va='top', color=SUB, fontsize=8.5)
ax.set_xlim(0, 290); ax.set_ylim(0, 2.7); ax.set_xticks(range(0, 241, 30)); ax.set_xlabel('Minutes into the 240-minute session (10-minute bins)'); ax.set_ylabel('Free courts out of 3 (mean)')
ax.set_title('Idle court time is concentrated in the last 38 minutes under V2', loc='left'); ax.legend(loc='upper left')
foot(fig, 'Held-out seeds. A court is free when nobody is playing on it or called to it. Early idle time is mostly late arrivals (fewer than four players ready).')
fig.savefig(f'{C}/02_idle_over_session.png'); plt.close(fig)

# 3 ---- repetition by attendance
a = pd.concat([pd.read_csv(f'tables/repetition_by_attendance_{s}.csv').assign(seedset=s) for s in ['dev', 'heldout']])
a = a.groupby(['engine', 'attendance']).apply(lambda x: pd.Series(dict(sessions=x.sessions.sum(), same3=np.average(x.same3, weights=x.sessions), straight=np.average(x.straight, weights=x.sessions))), include_groups=False).reset_index()
r22 = pd.read_csv('raw/stress-recount/w8-roster22/sessions.csv').groupby(['engine', 'attendance']).agg(sessions=('week', 'size'), same3=('same3_share', 'mean'), straight=('same3_straight_back_share', 'mean')).reset_index()
a = pd.concat([a.assign(source='16-player roster (dev + held-out)'), r22[r22.sessions >= 20].assign(source='22-player roster (8-session stress)')]); a.to_csv(f'{C}/03_repetition_by_attendance.csv', index=False)
fig, axs = plt.subplots(1, 2, figsize=(11, 4), sharey=True)
for ax, col, ttl in zip(axs, ['same3', 'straight'], ['Three or four of the four shared their previous set', '...and came straight back on (within 3 minutes)']):
    for e in ['v2', 'legacy']:
        for src, ls in [('16-player roster (dev + held-out)', '-'), ('22-player roster (8-session stress)', ':')]:
            x = a[(a.engine == e) & (a.source == src)]; ax.plot(x.attendance, 100 * x[col], color=ENG[e][1], marker='o', ls=ls, label=f'{ENG[e][0]}' if ls == '-' else None)
        x = a[a.engine == e]
        if col == 'same3': ax.text(x.attendance.max() + 0.2, 100 * x[col].iloc[-1], 'V2' if e == 'v2' else 'Legacy', color=INK, fontsize=9, va='center')
    ax.set_title(ttl, loc='left'); ax.set_xlabel('Players attending (3 courts = 12 places)'); ax.set_ylim(0, 80); ax.set_xlim(11.5, 24.5)
axs[0].set_ylabel('% of sets'); axs[0].legend(loc='upper right')
fig.suptitle('With 16 or more players V2 still sends groups on together (after a wait); legacy mixes more', x=0.01, ha='left', fontsize=12.5, fontweight='bold', color=INK)
foot(fig, 'Solid: 16-player roster, 1,600 sessions. Dotted: 22-player roster stress run. Recounted from event traces.')
fig.tight_layout(); fig.savefig(f'{C}/03_repetition_by_attendance.png'); plt.close(fig)

# 4 ---- log loss by week
w = pd.read_csv('raw/acr-eval/logloss_by_week.csv'); w = w[(w.seedset == 'heldout') & (w.engine == 'both')]
models = [('acr', 'Rating candidate (ACR)', BLUE, '-'), ('eloScore_labK0.02', 'Score-aware Elo', ORANGE, '-'), ('eloWin_labK0.1', 'Winner-only Elo', AQUA, '-'), ('oracle(hidden d)', 'Oracle (hidden skill of the day)', GRAY, '--'), ('coin', 'Coin flip', GRAY, ':')]
w[w.model.isin([m[0] for m in models])].to_csv(f'{C}/04_logloss_by_week.csv', index=False)
fig, ax = plt.subplots(figsize=(8.6, 4.2))
for m, lab, col, ls in models:
    x = w[w.model == m].sort_values('week'); ax.plot(x.week, x.logloss, color=col, ls=ls, marker='o' if ls == '-' else None, label=lab)
    ax.text(4.06, x.logloss.iloc[-1] + (0.012 if m == 'acr' else -0.012 if m == 'eloScore_labK0.02' else 0), f'{lab}  {x.logloss.iloc[-1]:.3f}', color=INK, fontsize=8.5, va='center')
ax.set_xticks([1, 2, 3, 4]); ax.set_xlim(0.9, 5.6); ax.set_ylim(0.38, 0.72); ax.set_xlabel('Session (predictions frozen before each session)'); ax.set_ylabel('Log loss per set (lower is better)')
ax.set_title('The candidate predicts worse than Elo in every later session, and both are far from the oracle', loc='left'); ax.legend(loc=(0.33, 0.22), fontsize=8.5)
foot(fig, 'Held-out seeds, both rotations pooled, 12,412 finalized sets. Baselines implemented independently; Elo step sizes tuned on development seeds only.')
fig.savefig(f'{C}/04_logloss_by_week.png'); plt.close(fig)

# 5 ---- calibration
c = pd.read_csv('raw/acr-eval/calibration.csv'); c = c[(c.seedset == 'heldout') & (c.model.isin(['acr', 'eloScore_lab'])) & (c.group != 'all')]; c.to_csv(f'{C}/05_calibration.csv', index=False)
fig, axs = plt.subplots(1, 2, figsize=(10.5, 4.3), sharey=True)
for ax, gname in zip(axs, ['independent', 'misspecified']):
    ax.plot([50, 100], [50, 100], color=GRAY, lw=1, ls='--'); ax.text(93, 96.5, 'perfect', color=SUB, fontsize=8.5, rotation=38, ha='center')
    for m, lab, col in [('acr', 'Rating candidate (ACR)', BLUE), ('eloScore_lab', 'Score-aware Elo', ORANGE)]:
        x = c[(c.model == m) & (c.group == gname)]
        ax.errorbar(100 * x.mean_predicted, 100 * x.observed, yerr=196 * x.observed_se, color=col, marker='o', capsize=2, lw=2, elinewidth=1, label=lab)
    ax.set_title(f'{gname.capitalize()} generator', loc='left'); ax.set_xlabel('Predicted chance of the favourite (%)'); ax.set_xlim(49, 100); ax.set_ylim(45, 100)
axs[0].set_ylabel('Favourite actually won (%)'); axs[0].legend(loc='upper left')
fig.suptitle('The candidate is overconfident across the range; Elo sits on the line', x=0.01, ha='left', fontsize=12.5, fontweight='bold', color=INK)
foot(fig, 'Held-out seeds, sessions 2 to 4 only (session 1 is always exactly 50%). Bars: 95% interval. Elo makes few predictions above 80%.')
fig.tight_layout(); fig.savefig(f'{C}/05_calibration.png'); plt.close(fig)

# 6 ---- first-session movement
m = pd.read_csv('raw/acr-eval/first_session_moves_heldout.csv'); m[['seed', 'engine', 'generator', 'player', 'rating', 'absmove', 'xc', 'tc']].to_csv(f'{C}/06_first_session_moves.csv', index=False)
fig, axs = plt.subplots(1, 2, figsize=(11, 4.1))
ax = axs[0]; ax.hist(m.rating, bins=np.arange(0.3, 3.01, 0.05), color=BLUE, edgecolor='white', linewidth=0.6)
ax.axvline(1, color=INK, lw=1); ax.text(1.02, ax.get_ylim()[1] * 0.95, 'start 1.00', color=SUB, fontsize=8.5, va='top')
ax.set_xlabel('Candidate rating after the first session'); ax.set_ylabel('Players'); ax.set_title(f'After one session: median move {m.absmove.median():.2f}, 1 in 10 moves {m.absmove.quantile(.9):.2f} or more', loc='left')
ax = axs[1]; bins = pd.cut(m.xc, np.arange(-1.0, 1.01, 0.2)); b = m.groupby(bins, observed=True).agg(est=('xc', 'mean'), truth=('tc', 'mean'), n=('tc', 'size')).reset_index(drop=True); b.to_csv(f'{C}/06_first_session_shrinkage.csv', index=False)
ax.plot([-1, 1], [-1, 1], color=GRAY, lw=1, ls='--'); ax.text(0.78, 0.9, 'estimate = truth', color=SUB, fontsize=8.5, ha='right')
ax.plot(b.est, b.truth, color=BLUE, marker='o'); ax.set_xlabel('Estimated skill after session 1 (centred, latent units)'); ax.set_ylabel('Mean hidden skill of those players')
ax.set_title('Hidden skill is only about 0.57 of the first estimate', loc='left'); ax.set_xlim(-1, 1); ax.set_ylim(-1, 1)
fig.suptitle('First-session rating movements are about 1.75 times too large', x=0.01, ha='left', fontsize=12.5, fontweight='bold', color=INK)
foot(fig, 'Held-out seeds, 200 runs, about 3,050 players rated after session 1. Synthetic players only.')
fig.tight_layout(); fig.savefig(f'{C}/06_first_session_moves.png'); plt.close(fig)

# 7 ---- eight-session trends (baseline scenario)
W = pd.read_csv('tables/eight_session_trends.csv'); W = W[W.scenario == 'w8-baseline']; N = pd.read_csv('tables/eight_session_partner_novelty.csv'); N = N[N.scenario == 'w8-baseline']; R = pd.read_csv('tables/eight_session_rating.csv'); R = R[R.scenario == 'w8-baseline']
W = W.merge(N, on=['scenario', 'engine', 'week']); W[['engine', 'week', 'same3', 'start_gap', 'idle_tail', 'wait', 'seen_before_share', 'gap2']].to_csv(f'{C}/07_eight_session_rotation.csv', index=False); R.to_csv(f'{C}/07_eight_session_rating.csv', index=False)
fig, axs = plt.subplots(2, 3, figsize=(12, 6.2))
panels = [('same3', 'Same-group sets (% of sets)', 100), ('seen_before_share', 'Partnerships already seen this season (%)', 100), ('start_gap', 'Gap in sets started, full-session players', 1), ('idle_tail', 'Free court-minutes in last 38 min', 1)]
for ax, (col, ttl, k) in zip(axs.flat, panels):
    for e in ['v2', 'legacy']:
        x = W[W.engine == e].sort_values('week'); ax.plot(x.week, k * x[col], color=ENG[e][1], marker='o', label=ENG[e][0]); ax.text(8.15, k * x[col].iloc[-1], ENG[e][0].split(' ')[0].replace('Live', 'Legacy'), color=INK, fontsize=8.5, va='center')
    ax.set_title(ttl, loc='left'); ax.set_xlim(0.8, 9.2); ax.set_xticks(range(1, 9)); ax.set_ylim(0, None)
axs[0, 0].legend(loc='lower left', fontsize=8.5)
ax = axs[1, 1]; x = R[R.week > 1]
ax.plot(x.week, x.acr_logloss, color=BLUE, marker='o', label='Rating candidate (ACR)'); ax.plot(x.week, x.elo_score_logloss, color=ORANGE, marker='o', label='Score-aware Elo')
ax.text(8.15, x.acr_logloss.iloc[-1] + 0.008, 'ACR', color=INK, fontsize=8.5, va='center'); ax.text(8.15, x.elo_score_logloss.iloc[-1] - 0.008, 'Elo', color=INK, fontsize=8.5, va='center')
ax.set_title('Log loss per set by session', loc='left'); ax.set_xlim(0.8, 9.2); ax.set_xticks(range(1, 9)); ax.set_ylim(0.5, 0.7); ax.legend(loc='lower left', fontsize=8.5)
ax = axs[1, 2]; ax.plot(x.week, x.acr_slope, color=BLUE, marker='o'); ax.axhline(1, color=GRAY, lw=1, ls='--'); ax.text(8.9, 1.02, 'calibrated', color=SUB, fontsize=8.5, ha='right')
ax.set_title('ACR calibration slope (1 = calibrated)', loc='left'); ax.set_xlim(0.8, 9.2); ax.set_xticks(range(1, 9)); ax.set_ylim(0, 1.2)
for ax in axs[1]: ax.set_xlabel('Session')
fig.suptitle('Over eight sessions the problems stay flat; only partner repetition grows', x=0.01, ha='left', fontsize=12.5, fontweight='bold', color=INK)
foot(fig, 'Baseline scenario extended to eight sessions, 40 development seeds per engine (320 sessions each). Rating panels pool both rotations.')
fig.tight_layout(); fig.savefig(f'{C}/07_eight_session_trends.png'); plt.close(fig)

# 8 ---- cutoff experiment
ce = pd.read_csv('tables/cutoff_experiment.csv'); ce.to_csv(f'{C}/08_cutoff_experiment.csv', index=False)
fig, ax = plt.subplots(figsize=(8.2, 4))
ax.plot(ce.cutoff_min, ce.finalized, color=BLUE, marker='o', label='Sets finished per session'); ax.plot(ce.cutoff_min, ce.finalized + ce.interrupted, color=ORANGE, marker='o', label='Sets started per session')
ax.text(45.5, ce.finalized.iloc[-1], 'finished', color=INK, fontsize=9, va='center'); ax.text(45.5, (ce.finalized + ce.interrupted).iloc[-1] + 0.25, 'started', color=INK, fontsize=9, va='center')
ax.axvline(38, color=GRAY, lw=1, ls='--'); ax.text(38.3, 13.2, 'current rule', color=SUB, fontsize=8.5)
ax.set_ylim(13, 18); ax.set_xlim(19, 49); ax.set_xlabel('V2 last-start cutoff (minutes before the end of the booking)'); ax.set_ylabel('Sets per session'); ax.legend(loc='upper right')
ax.set_title('A shorter cutoff starts more sets but finishes no more of them', loc='left')
foot(fig, 'V2 rotation, development seeds, 400 sessions per setting. Cutoff changed in memory in the audit driver only.')
fig.savefig(f'{C}/08_cutoff_experiment.png'); plt.close(fig)
print('charts written')
