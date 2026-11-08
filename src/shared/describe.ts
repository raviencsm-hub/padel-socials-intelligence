// Plain-language descriptions of domain events for the audit timeline/exports.
import type { DomainEvent } from '../domain/types';
import { fmtClock } from './time';

export function describeEvent(e: DomainEvent, names: Record<string, string>, tz: string, matchCourt: (id: string) => number | null = () => null): string {
  const n = (id: string) => names[id] ?? 'Unknown player';
  const at = (x: number | null) => fmtClock(x, tz);
  const score = (s: { gamesA: number; gamesB: number } | null) => (s ? `${s.gamesA}–${s.gamesB}` : 'no score yet');
  switch (e.type) {
    case 'session.configured':
      return `Session set for ${at(e.scheduledStart)}–${at(e.scheduledEnd)}; boundary policy “${e.boundaryPolicy}”${e.boundaryPolicyConfirmed ? ' (confirmed)' : e.demoAssumptions ? ' (demo assumption)' : ' (not yet confirmed)'}`;
    case 'session.activated':
      return 'Session went live';
    case 'session.closed':
      return `Session closed${e.reason ? `: ${e.reason}` : ''}`;
    case 'session.reopened':
      return `Session reopened for corrections: ${e.reason}`;
    case 'session.coaching_set':
      return `Coaching ${e.enabled ? 'enabled' : 'disabled'} for this session`;
    case 'court.windows_set':
      return `Court ${e.court} windows: ${e.windows.map((w) => `${at(w.start)}–${at(w.end)} ${w.status}${w.purpose === 'development' ? ' (development)' : ''}`).join(', ') || 'none'}${e.reason ? ` (${e.reason})` : ''}`;
    case 'court.withdrawn':
      return `Court ${e.court} withdrawn: ${e.reason}`;
    case 'court.hold_started':
      return `Court ${e.court} held until ${at(e.until)} (experimental holding)`;
    case 'coach.availability_set':
      return e.available ? `Coach available${e.from ? ` from ${at(e.from)}` : ''}${e.until ? ` until ${at(e.until)}` : ''}` : 'Coach unavailable';
    case 'coach.consent_set':
      return `${n(e.playerId)} ${e.consent ? 'consented to' : 'withdrew consent for'} coach play (${e.source})`;
    case 'player.rsvp_set':
      return `${n(e.playerId)} RSVP: ${e.status}${e.expectedArrival ? `, arriving ${at(e.expectedArrival)}` : ''}${e.expectedDeparture ? `, leaving ${at(e.expectedDeparture)}` : ''}`;
    case 'player.checked_in':
      return `${n(e.playerId)} checked in${e.plannedDeparture ? ` (plans to leave ${at(e.plannedDeparture)})` : ''}`;
    case 'player.departure_planned':
      return `${n(e.playerId)} planned departure: ${e.plannedDeparture ? at(e.plannedDeparture) : 'stays to the end'}`;
    case 'player.rest_started':
      return `${n(e.playerId)} started resting${e.reason ? ` (${e.reason})` : ''}`;
    case 'player.rest_ended':
      return `${n(e.playerId)} returned from rest`;
    case 'player.left':
      return `${n(e.playerId)} left`;
    case 'player.ranked_refusal':
      return `${n(e.playerId)} declined a ranked set: ${e.reason}`;
    case 'match.reserved':
      return `${e.kind === 'coach' ? 'Coach set' : 'Ranked set'} reserved on Court ${e.court}: ${e.teams ? `${n(e.teams[0][0])} & ${n(e.teams[0][1])} vs ${n(e.teams[1][0])} & ${n(e.teams[1][1])}` : e.players.map(n).join(', ')}${e.snapshot.override ? ` — override: ${e.snapshot.override.reason}` : ''}`;
    case 'match.cancelled':
      return `${e.expired ? 'Reservation expired' : 'Reservation cancelled'}${matchCourt(e.matchId) ? ` on Court ${matchCourt(e.matchId)}` : ''}: ${e.reason}`;
    case 'match.started':
      return `Match started${matchCourt(e.matchId) ? ` on Court ${matchCourt(e.matchId)}` : ''}`;
    case 'match.completed':
      return `Full set completed${matchCourt(e.matchId) ? ` (Court ${matchCourt(e.matchId)})` : ''}: ${score(e.score)}`;
    case 'match.interrupted':
      return `Match interrupted: ${e.reason}`;
    case 'match.relocated':
      return `Match relocated to Court ${e.toCourt}: ${e.reason}`;
    case 'match.extension_granted':
      return `Boundary extension to ${at(e.until)} approved by ${e.venueConfirmation}: ${e.reason}`;
    case 'result.recorded':
      return `Result recorded: ${score(e.score)}`;
    case 'result.corrected':
      return `Result corrected to ${score(e.score)}: ${e.reason}`;
    case 'result.voided':
      return `Result voided: ${e.reason}`;
    case 'attendance.corrected':
      return `Attendance time corrected to ${at(e.newOccurredAt)}: ${e.reason}`;
    case 'rest.backdated':
      return `Late-entered rest for ${n(e.playerId)} ${at(e.start)}–${at(e.end)}: ${e.reason}`;
    case 'participation.corrected':
      return `Participant corrected: ${n(e.outPlayer)} → ${n(e.inPlayer)}: ${e.reason}`;
  }
}
