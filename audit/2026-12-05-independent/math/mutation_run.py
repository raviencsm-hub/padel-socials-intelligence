"""Mutation checks on a COPY of src/domain + tests/domain (mut/base). The repo itself is never edited."""
import subprocess, shutil, os, re, json, sys
BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mut', 'base')
REPO = '/home/user'
MUTS = [
 ("M01 cutoff off-by-one (>= 38 min becomes > 38 min) in FRE", "src/domain/v2/fre.ts", "w !== null && w[1] - t >= this.cutoffMs;", "w !== null && w[1] - t > this.cutoffMs;"),
 ("M02 overrun set (finished after the booking, no extension) counts in standings", "src/domain/engine.ts", "  if (m.completion !== 'within' && m.completion !== 'grace') return false;\n", ""),
 ("M03 a correction is ignored: standings use the FIRST revision", "src/domain/engine.ts", "  const last = m.results[m.results.length - 1];\n  return last && last.kind !== 'voided' ? last : null;", "  const last = m.results[m.results.length - 1];\n  return last && last.kind !== 'voided' ? m.results[0] : null;"),
 ("M04 shadow prediction sees the session's own results (post-match rating used to predict)", "src/domain/v2/shadow.ts", "    const r = fit(evidence, w, cfg);", "    const r = fit([...evidence, ...ms.map((m) => toAcr(m, w))], w, cfg);"),
 ("M05 winners-split rule dropped in the optimiser", "src/domain/v2/ame.ts", "        const wr = Number(repeat(sess, ta[0], ta[1], true)) + Number(repeat(sess, tb[0], tb[1], true));\n        const lr = Number(repeat(sess, ta[0], ta[1], false)) + Number(repeat(sess, tb[0], tb[1], false));\n        opts.push(", "        const wr = 0;\n        const lr = Number(repeat(sess, ta[0], ta[1], false)) + Number(repeat(sess, tb[0], tb[1], false));\n        opts.push("),
 ("M06 fairness traded for quality: places may be filled from ANY lower tier, not only the boundary tier", "src/domain/v2/ame.ts", "const pool = order.filter((q) => cmpTier(tiers[q], boundary) === 0);", "const pool = order.filter((q) => cmpTier(tiers[q], boundary) <= 0);"),
 ("M07 duplicate match id no longer rejected by the rating fit", "src/domain/v2/acr.ts", "    if (seen.has(m.id)) throw new AcrInputError(`duplicate match id ${m.id}: a corrected result replaces the evidence, it is not added`);\n", ""),
 ("M08 average-differential tie-break dropped from the points board", "src/domain/competition.ts", "|| cmpFrac(a.rate, b.rate) || cmpFrac(a.diff, b.diff);", "|| cmpFrac(a.rate, b.rate);"),
 ("M09 protection needs 3 bypasses instead of 2 (>= becomes >)", "src/domain/v2/fre.ts", "return p.skips >= this.p.protectedBypasses;", "return p.skips > this.p.protectedBypasses;"),
 ("M10 resting players keep earning expected starts", "src/domain/v2/fre.ts", "    const elig = [...this.players.values()].filter((p) => ELIGIBLE.has(p.status));\n    const bystanders", "    const elig = [...this.players.values()].filter((p) => ELIGIBLE.has(p.status) || p.status === 'resting');\n    const bystanders"),
 ("M11 prediction ignores skill uncertainty (variance forced to 0)", "src/domain/v2/acr.ts", "return setWinProbability(mean, variance ?? 0, cfg.sigmaMatch);", "return setWinProbability(mean, 0 * (variance ?? 0), cfg.sigmaMatch);"),
 ("M12 organizer can put a winning pair back together without a reason", "src/domain/decide.ts", "if (kept.length && !cmd.teamsReason?.trim())", "if (false && kept.length && !cmd.teamsReason?.trim())"),
 ("M13 reservation may still start exactly at / after its expiry (>= becomes >)", "src/domain/decide.ts", "if (now >= m.expiresAt) err(AVAILABILITY_CHANGED, 'The reservation expired.", "if (now > m.expiresAt + 60000) err(AVAILABILITY_CHANGED, 'The reservation expired."),
 ("M14 winner continuation counted for ANY past winner, not only those just released", "src/domain/v2/ame.ts", "sess.players.get(q)!.releasedAt === t && sess.players.get(q)!.lastRankedWon === true", "sess.players.get(q)!.lastRankedWon === true"),
 ("M15 simultaneous starts: a waiting player is skipped once per MATCH instead of once per dispatch", "src/domain/v2/fre.ts", "        p.skips += 1;\n        p.consecutive = 0;", "        p.skips += ranked.length;\n        p.consecutive = 0;"),
 ("M16 an interrupted (abandoned) set can be given a result and counts", "src/domain/engine.ts", "  if (m.kind !== 'ranked' || m.status !== 'completed') return false;\n  if (m.completion", "  if (m.kind !== 'ranked' || (m.status !== 'completed' && m.status !== 'interrupted')) return false;\n  if (m.status === 'completed' && m.completion"),
 ("M17 late arrival is back-dated: check-in grants the expected starts of the best-served player", "src/domain/v2/fre.ts", "    if (ELIGIBLE.has(p.status)) return;\n    this.beginWait(p, t);", "    if (ELIGIBLE.has(p.status)) return;\n    for (const o of this.players.values()) if (o.eStarts.sub(p.eStarts).toNumber() > 0) p.eStarts = o.eStarts;\n    this.beginWait(p, t);"),
 ("M18 override ignores the booking cutoff", "src/domain/decide.ts", "  if (cmd.kind === 'ranked' && !av.canStartRanked) err(", "  if (cmd.kind === 'ranked' && !av.canStartRanked && !cmd.override) err("),
]
only = sys.argv[1:] 
results = []
for name, path, old, new in MUTS:
    if only and not any(name.startswith(o) for o in only): continue
    src = os.path.join(REPO, path); dst = os.path.join(BASE, path)
    text = open(src).read()
    if text.count(old) != 1:
        results.append((name, 'NOT APPLIED (pattern count %d)' % text.count(old), '')); print(results[-1], flush=True); continue
    open(dst, 'w').write(text.replace(old, new))
    try:
        p = subprocess.run(['npx', 'vitest', 'run'], cwd=BASE, capture_output=True, text=True, timeout=900)
        out = p.stdout + p.stderr
        failed = sorted(set(re.findall(r'FAIL\s+(tests/\S+)\s*>\s*([^\n]*)', out)))
        m = re.search(r'Tests\s+(.*)', out)
        verdict = 'CAUGHT' if p.returncode != 0 else 'SURVIVED'
        results.append((name, verdict, (m.group(1).strip() if m else '') + ' :: ' + '; '.join(f'{a} > {b}'[:150] for a, b in failed[:4])))
    finally:
        shutil.copyfile(src, dst)
    print(results[-1], flush=True)
json.dump(results, open(os.path.join(os.path.dirname(BASE), 'mutation_results.json'), 'w'), indent=1)
