import { useParams } from 'react-router';
import { SeasonNav } from '../main';
import type { ReviewData } from '../types';
import { ErrorBox, Loading, fmtBalance, fmtMin, fmtPct, useApi } from '../ui';

export function ReviewPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<ReviewData>(`/api/seasons/${seasonId}/review`);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const m = data.metrics;
  const d = m.definitions;
  return (
    <div className="wrap">
      <SeasonNav seasonId={seasonId!} />
      <h1>Fairness &amp; pilot review</h1>
      <p className="muted">Descriptive pilot measurements from recorded history. No universal pass/fail threshold has been established; reference values are comparisons, not promises.</p>
      <div className="kpis">
        <div className="kpi"><div className="v">{m.totals.rankedCompleted}</div><div className="l">Completed ranked sets</div></div>
        <div className="kpi"><div className="v">{m.totals.validatedResults}</div><div className="l">Counted results ({m.totals.reconciles ? 'numbers add up' : 'numbers do not add up'})</div></div>
        <div className="kpi"><div className="v">{m.totals.coachSets}</div><div className="l">Coach sets (unranked)</div></div>
        <div className="kpi"><div className="v">{m.totals.interrupted}</div><div className="l">Interrupted starts</div></div>
        <div className="kpi"><div className="v">{fmtPct(m.repeatPartnerRate)}</div><div className="l">Repeat partnerships ({m.repeatPartnerships}/{m.partnerships})</div></div>
        <div className="kpi"><div className="v">{fmtPct(m.sameResultRate)}</div><div className="l">Same-result groups (all {m.rankedStarts} starts)</div></div>
        <div className="kpi"><div className="v">{fmtPct(m.sameResultRateEligible)}</div><div className="l">Same-result, eligible starts ({m.sameResultEligibleStarts})</div></div>
        <div className="kpi"><div className="v">{m.giniPerEligibleHour === null ? '—' : m.giniPerEligibleHour.toFixed(3)}</div><div className="l">Gini, sets per eligible hour (n={m.giniSample})</div></div>
        <div className="kpi"><div className="v">{fmtMin(m.waitP50)} / {fmtMin(m.waitP90)}</div><div className="l">Wait P50 / P90 (pooled, {m.waitSpells} spells)</div></div>
        <div className="kpi"><div className="v">{fmtMin(m.waitMax)}</div><div className="l">Longest wait (incl. terminal)</div></div>
      </div>

      <h2>Per Monday</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Session</th><th className="num">Attended</th><th className="num">Ranked sets</th><th className="num">Validated</th><th className="num">Coach</th><th className="num">Interrupted (min lost)</th><th className="num">Overruns</th><th className="num">Expired holds</th><th className="num">Cohort gap (n)</th><th className="num">Wait P90</th>
            </tr>
          </thead>
          <tbody>
            {m.sessions.map((s) => (
              <tr key={s.sessionId}>
                <td>{s.label}</td>
                <td className="num">{s.attendance}</td>
                <td className="num">{s.rankedCompleted}</td>
                <td className="num">{s.validatedResults}</td>
                <td className="num">{s.coachSets}</td>
                <td className="num">{s.interrupted} ({Math.round(s.interruptedMinutes)})</td>
                <td className="num">{s.overruns}</td>
                <td className="num">{s.expired}</td>
                <td className="num">{s.cohortGap === null ? `— (${s.cohortSize})` : `${s.cohortGap} (${s.cohortSize})`}</td>
                <td className="num">{fmtMin(s.waitP90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: '0.88rem' }}>Season-long strict cohort: {m.seasonCohortSize} players{m.seasonCohortGap !== null ? `, gap ${m.seasonCohortGap}` : ' (unavailable: fewer than two)'}.</p>

      <h2>Forecast vs actual</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Session</th><th className="num">Pre-session forecast (5–95%)</th><th className="num">Actual</th><th className="num">Error</th><th>In range?</th></tr></thead>
          <tbody>
            {data.forecastCheck.map((f) => (
              <tr key={f.sessionId}>
                <td>{f.label}</td>
                <td className="num">{f.forecast ? `${f.forecast.p05}–${f.forecast.p95} (mean ${f.forecast.mean?.toFixed(1)})` : 'No pre-session forecast saved'}</td>
                <td className="num">{f.actual ?? '—'}</td>
                <td className="num">{f.error === null ? '—' : f.error.toFixed(1)}</td>
                <td>{f.covered === null ? '—' : f.covered ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ fontSize: '0.88rem' }}>Observed coverage of forecast ranges is reported separately from Monte Carlo error. With four Mondays it is anecdotal.</p>

      <h2>Return attendance</h2>
      <div className="card">
        <ul className="list">
          {data.returnAttendance.map((r) => (
            <li key={r.from}>
              <span>{r.from} → {r.to}</span>
              <span className="mono">{r.returned}/{r.attended} returned</span>
            </li>
          ))}
        </ul>
        <p className="muted">{d.returnAttendance}</p>
      </div>

      <h2>Opportunity balances</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Player</th><th className="num">Balance</th><th className="num">Delivered</th><th className="num">Credit</th><th className="num">Eligible h</th></tr></thead>
          <tbody>
            {data.balances.map((b) => (
              <tr key={b.id}><td>{b.name}</td><td className="num">{fmtBalance(b.balance)}</td><td className="num">{b.delivered}</td><td className="num">{b.credit.toFixed(2)}</td><td className="num">{b.eligibleHours.toFixed(1)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Set durations and calibration</h2>
      <div className="card">
        <p>{data.calibration.samples} completed full sets recorded{data.calibration.meanCompleted !== null ? `, mean ${data.calibration.meanCompleted.toFixed(1)} min` : ''}.</p>
        <p className="muted">{data.calibration.note}</p>
      </div>

      <details className="card explain">
        <summary>Definitions</summary>
        {Object.entries(d).map(([k, v]) => (
          <p key={k}><strong>{k}:</strong> {v}</p>
        ))}
        <p><strong>Reference comparison:</strong> {data.references.note} Same-result {fmtPct(data.references.sameResultRate)}, repeat partners {fmtPct(data.references.repeatPartnerRate)}, daily gap {data.references.dailyGap}, wait P90 {data.references.waitP90} min.</p>
      </details>
    </div>
  );
}
