import { readFileSync, writeFileSync } from 'fs';
import { fit } from '../../../src/domain/v2/acr';
const S = JSON.parse(readFileSync(new URL('./acr_scenarios.json', import.meta.url), 'utf8'));
const out: any = {};
for (const s of S) {
  const ms = s.matches.map((m: any) => ({ id: m.id, week: m.week, teamA: m.a, teamB: m.b, gamesA: m.sa, gamesB: m.sb, revision: m.revision }));
  const r = fit(ms, s.asof, undefined, s.entry);
  const x: any = {}, sd: any = {}, status: any = {}, weak: any = {};
  for (const [p, e] of Object.entries(r.players)) { x[p] = e.x; sd[p] = e.sigma; status[p] = e.status; weak[p] = e.weakContrast; }
  out[s.name] = { x, sd, preds: s.preds.map((p: any) => r.predictSetWin(p.a, p.b)), pvar: s.preds.map((p: any) => r.contrast(p.a, p.b).variance), conv: r.converged, cov: r.covarianceValid, status, weak, comps: r.components, checksum: r.inputChecksum };
}
writeFileSync(new URL('./out_ts.json', import.meta.url), JSON.stringify(out, null, 1));
