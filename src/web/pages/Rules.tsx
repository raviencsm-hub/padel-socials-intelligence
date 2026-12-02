import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../api';
import { SeasonNav } from '../main';
import type { SeasonData } from '../types';
import { ErrorBox, Loading, useAction, useApi } from '../ui';
import { fmtClock, fmtDate } from '../../shared/time';

export function RulesPage() {
  const { seasonId } = useParams();
  const { data, error, reload } = useApi<SeasonData>(`/api/seasons/${seasonId}`);
  if (error) return <div className="wrap"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="wrap"><Loading /></div>;
  const s = data.season;
  const r = data.currentRules;
  const tz = data.league.timezone;
  const org = data.role === 'organizer';
  return (
    <div className="wrap">
      <SeasonNav seasonId={s.id} />
      <h1>League rules</h1>
      <div className="card explain">
        <h3>How a Monday works</h3>
        <p>Rotating-partner doubles. Each match is one full set. There are no fixed rounds: a court starts a new set as soon as four suitable players are ready.</p>
        <p>
          <strong>Who plays next:</strong> the ready player most behind in ranked opportunities always plays. The other three come from players with similar opportunity balances (within {r.flexTolerance.toFixed(1)}), preferring groups with the same latest result today, then new partnerships, then longest waiting.
        </p>
        <p>
          <strong>Opportunity balance</strong> is sets delivered minus the opportunity credit you have earned while checked in and available. Credit grows only while you are ready, reserved or playing ranked — not while resting, absent or in a coach set. It persists across the four Mondays. It is a scheduling estimate, not a guaranteed equal match count.
        </p>
        <p>
          <strong>Resting is never penalized.</strong> You simply do not earn opportunity credit while resting. Declining coach play is not a refusal.
        </p>
        <p>
          <strong>Booking boundaries:</strong>{' '}
          {r.bufferMode === 'warn'
            ? `you are warned before starting a set with under ${r.startBufferMinutes} minutes left on the court. You can still start it; a set that does not finish does not count.`
            : `a new set starts only if at least ${r.startBufferMinutes} minutes remain before the court’s confirmed boundary and before each player’s planned departure. This buffer reduces risk; it does not guarantee a set finishes.`}
        </p>
      </div>

      <h2>Standings rules (launch decision A)</h2>
      <ScoringDecision data={data} onDone={reload} />

      <h2>Operational settings</h2>
      <div className="card">
        <div className="kpis">
          <div className="kpi"><div className="v">{r.startBufferMinutes} min</div><div className="l">Start buffer (pilot assumption)</div></div>
          <div className="kpi"><div className="v">{r.flexTolerance.toFixed(1)}</div><div className="l">Flex tolerance (credits)</div></div>
          <div className="kpi"><div className="v">{r.maxAlternatives}</div><div className="l">Alternatives considered</div></div>
          <div className="kpi"><div className="v">{r.meanSetMinutes} min</div><div className="l">Mean set length (credit rate)</div></div>
          <div className="kpi"><div className="v">{r.reservationTtlMinutes} min</div><div className="l">Reservation expiry</div></div>
          <div className="kpi"><div className="v">{r.holdingMinutes ? `${r.holdingMinutes} min` : 'Off'}</div><div className="l">Court holding (experimental)</div></div>
        </div>
        <p className="muted" style={{ fontSize: '0.88rem' }}>
          Duration model: lognormal median {r.durationModel.medianMinutes} min, log SD {r.durationModel.logSd} — {r.durationModel.label}.
        </p>
        <details>
          <summary>Version history ({data.ruleVersions.length})</summary>
          <ul className="list">
            {data.ruleVersions.map((v) => (
              <li key={v.version}>
                <span className="who">
                  <strong>v{v.version}</strong>
                  <small>
                    Effective {v.effectiveAt === 0 ? 'from the start' : `${fmtDate(v.effectiveAt, tz)} ${fmtClock(v.effectiveAt, tz)}`} — {v.reason}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </details>
        {org && <RulesChange seasonId={s.id} current={r} onDone={reload} />}
      </div>
    </div>
  );
}

function ScoringDecision({ data, onDone }: { data: SeasonData; onDone: () => void }) {
  const s = data.season;
  const [tie, setTie] = useState<'shared' | 'raw_rate_tiebreak'>(s.scoring.tiePolicy);
  const [ack, setAck] = useState(false);
  const { busy, run } = useAction();
  const frozen = !!s.scoringFrozenAt;
  return (
    <div className="card">
      {frozen ? (
        <div className="banner info">Frozen: ranked play has started. Tie policy: {s.scoring.tiePolicy === 'shared' ? 'shared ranks (1, 1, 3)' : 'wins, then raw win rate'}.</div>
      ) : s.scoringConfirmedAt ? (
        <div className="banner ok">Confirmed. It freezes automatically when the first ranked set starts.</div>
      ) : (
        <div className="banner warn">Not yet confirmed. Live sessions cannot start ranked play until this is confirmed.</div>
      )}
      <fieldset disabled={frozen || data.role !== 'organizer'} style={{ border: 0, padding: 0 }}>
        <label className="check">
          <input type="radio" name="tie" checked={tie === 'shared'} onChange={() => setTie('shared')} />
          <span>
            <strong>Total wins, shared ranks (recommended).</strong> Equal wins share a rank: 7, 7, 5 → 1, 1, 3. Playing an extra set can never lower your own rank.
          </span>
        </label>
        <label className="check">
          <input type="radio" name="tie" checked={tie === 'raw_rate_tiebreak'} onChange={() => setTie('raw_rate_tiebreak')} />
          <span>
            <strong>Total wins, then raw win rate.</strong> Gives a strict order, but an extra loss lowers the rate and can drop a tied player’s rank even though wins are unchanged.
          </span>
        </label>
        {tie === 'raw_rate_tiebreak' && (
          <label className="check">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>I understand an extra loss can hurt a raw-rate tiebreak.</span>
          </label>
        )}
        <button
          className="btn primary"
          disabled={busy || (tie === 'raw_rate_tiebreak' && !ack)}
          onClick={() => run(async () => { await api.post(`/api/seasons/${s.id}/confirm-scoring`, { tiePolicy: tie, acknowledgeRawRateLossEffect: ack }); onDone(); }, 'Standings rules confirmed.')}
        >
          Confirm standings rules
        </button>
      </fieldset>
    </div>
  );
}

function RulesChange({ seasonId, current, onDone }: { seasonId: string; current: SeasonData['currentRules']; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [buffer, setBuffer] = useState(current.startBufferMinutes);
  const [tol, setTol] = useState(current.flexTolerance);
  const [hold, setHold] = useState(current.holdingMinutes);
  const [median, setMedian] = useState(current.durationModel.medianMinutes);
  const [logSd, setLogSd] = useState(current.durationModel.logSd);
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  if (!open) return <button className="btn" onClick={() => setOpen(true)}>Change settings (from now on)</button>;
  return (
    <div className="stack" style={{ marginTop: 10 }}>
      <div className="banner info">Changes apply from now on. Credit already earned is never recalculated with new settings.</div>
      <div className="win-row">
        <label className="field">Start buffer (min)<input type="number" value={buffer} onChange={(e) => setBuffer(+e.target.value)} /></label>
        <label className="field">Flex tolerance<input type="number" step="0.1" value={tol} onChange={(e) => setTol(+e.target.value)} /></label>
        <label className="field">Holding (min, 0 = off)<input type="number" value={hold} onChange={(e) => setHold(+e.target.value)} /></label>
        <label className="field">Duration median (min)<input type="number" value={median} onChange={(e) => setMedian(+e.target.value)} /></label>
        <label className="field">Duration log SD<input type="number" step="0.01" value={logSd} onChange={(e) => setLogSd(+e.target.value)} /></label>
      </div>
      <label className="field">Reason (required)<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div className="row">
        <button
          className="btn primary"
          disabled={busy || reason.trim().length < 3}
          onClick={() =>
            run(async () => {
              await api.post(`/api/seasons/${seasonId}/rules`, { reason, settings: { startBufferMinutes: buffer, flexTolerance: tol, holdingMinutes: hold, durationMedianMinutes: median, durationLogSd: logSd } });
              setOpen(false);
              onDone();
            }, 'New rule version saved (effective now).')
          }
        >
          Save new version
        </button>
        <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
