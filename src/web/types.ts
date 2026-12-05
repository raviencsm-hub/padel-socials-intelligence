// Type-only imports of server read models: the UI and API cannot drift apart.
import type { liveView, standingsView, playerHistory, auditView, reviewView, matchView } from '../server/views';
import type { ForecastResult } from '../domain/forecast';

export type LiveData = ReturnType<typeof liveView> & { role: 'organizer' | 'viewer' };
export type MatchData = ReturnType<typeof matchView>;
export type StandingsData = ReturnType<typeof standingsView> & { publications?: import('./local/store').StandingsPublication[] };
export type HistoryData = ReturnType<typeof playerHistory> & { timezone: string };
export type AuditData = ReturnType<typeof auditView> & { timezone: string; deletions?: import('./local/store').SessionDeletion[] };
export type ReviewData = ReturnType<typeof reviewView>;
export type Forecast = Omit<ForecastResult, 'perPlayer'> & { perPlayer: (ForecastResult['perPlayer'][number] & { name: string })[] };

export interface SeasonData {
  now: number;
  role: 'organizer' | 'viewer';
  league: { id: string; name: string; timezone: string; clockMode: string };
  season: {
    id: string;
    name: string;
    phase: 'pilot' | 'official';
    demoAssumptions: boolean;
    scoring: { tiePolicy: 'shared' | 'raw_rate_tiebreak'; adjustedK: number; setFormat: string; standings: string; qualification: string };
    scoringConfirmedAt: number | null;
    scoringFrozenAt: number | null;
    version: number;
  };
  ruleVersions: { version: number; effectiveAt: number; settings: Record<string, unknown>; reason: string; author: string; createdAt: number }[];
  currentRules: {
    version: number;
    meanSetMinutes: number;
    durationModel: { medianMinutes: number; logSd: number; label: string };
    flexTolerance: number;
    maxAlternatives: number;
    startBufferMinutes: number;
    bufferMode?: 'block' | 'warn';
    rotationEngine?: 'legacy' | 'v2';
    reservationTtlMinutes: number;
    holdingMinutes: number;
    boundaryWarningMinutes: number;
  };
  sessions: {
    id: string;
    label: string;
    localDate: string;
    scheduledStart: number;
    scheduledEnd: number;
    status: string;
    displayStatus: string;
    attendance: number;
    rsvpYes: number;
    rankedCompleted: number;
    boundaryPolicy: string;
    boundaryPolicyConfirmed: boolean;
    demoAssumptions: boolean;
  }[];
  roster: { id: string; name: string; status: string; enrolled: boolean }[];
  standings: StandingsData;
}
