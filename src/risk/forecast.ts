/**
 * @fileoverview Pure-TypeScript Predictive Release Weather Forecast.
 * Combines 14-point readiness history slope with upcoming Jira fixVersion release dates.
 */
import type {
  JiraProjectVersion,
  ReadinessHistoryPoint,
  ReleaseForecast,
  ReleaseReadiness,
  ReleaseVerdict,
} from '../types';
import { DAY_MS } from './rules/shared';

function verdictFromScore(score: number): ReleaseVerdict {
  if (score >= 80) return 'SHIP';
  if (score >= 50) return 'CAUTION';
  return 'HOLD';
}

export interface ForecastInput {
  projectKey: string;
  readiness: ReleaseReadiness;
  history: ReadinessHistoryPoint[];
  projectVersions?: JiraProjectVersion[];
  now?: Date;
}

/**
 * Computes a predictive readiness trajectory and release-window risk forecast.
 */
export function computeReleaseForecast(input: ForecastInput): ReleaseForecast {
  const nowMs = (input.now ?? new Date()).getTime();
  const sortedHistory = [...input.history].sort(
    (a, b) => Date.parse(a.computedAt) - Date.parse(b.computedAt),
  );

  let slopePerSync: number | null = null;
  if (sortedHistory.length >= 2) {
    const recent = sortedHistory.slice(-5);
    const first = recent[0];
    const last = recent[recent.length - 1];
    slopePerSync = Number(((last.readinessScore - first.readinessScore) / (recent.length - 1)).toFixed(1));
  }

  const upcomingVersions = (input.projectVersions || [])
    .filter((v) => !v.released && Boolean(v.releaseDate) && Number.isFinite(Date.parse(v.releaseDate!)))
    .sort((a, b) => Date.parse(a.releaseDate!) - Date.parse(b.releaseDate!));

  const nearest = upcomingVersions[0];
  if (!nearest || !nearest.releaseDate) {
    if (input.readiness.verdict === 'HOLD') {
      return {
        status: 'at_risk',
        slopePerSync,
        headline: `${input.projectKey} is currently HOLD (${input.readiness.score}/100) with ${input.readiness.blockingCount} active blockers.`,
      };
    }
    if (slopePerSync !== null && slopePerSync < -2) {
      return {
        status: 'watch',
        slopePerSync,
        headline: `Readiness is trending down (${slopePerSync} pts/sync) — monitor before next release cut.`,
      };
    }
    return {
      status: input.readiness.verdict === 'SHIP' ? 'on_track' : 'watch',
      slopePerSync,
      headline:
        input.readiness.verdict === 'SHIP'
          ? `${input.projectKey} is on track (${input.readiness.score}/100, SHIP).`
          : `${input.projectKey} requires attention (${input.readiness.score}/100, ${input.readiness.verdict}).`,
    };
  }

  const daysUntilRelease = Math.ceil((Date.parse(nearest.releaseDate) - nowMs) / DAY_MS);
  const projectedDelta =
    slopePerSync !== null && daysUntilRelease > 0
      ? Math.round(slopePerSync * Math.min(7, Math.max(1, daysUntilRelease)))
      : 0;
  const projectedScoreAtRelease = Math.max(
    0,
    Math.min(100, input.readiness.score + projectedDelta),
  );
  const projectedVerdictAtRelease = verdictFromScore(projectedScoreAtRelease);

  let status: ReleaseForecast['status'] = 'on_track';
  if (input.readiness.verdict === 'HOLD' || projectedVerdictAtRelease === 'HOLD' || daysUntilRelease < 0) {
    status = 'at_risk';
  } else if (projectedVerdictAtRelease === 'CAUTION' || (slopePerSync !== null && slopePerSync < 0)) {
    status = 'watch';
  }

  const windowNote =
    daysUntilRelease < 0
      ? `${Math.abs(daysUntilRelease)}d overdue`
      : daysUntilRelease === 0
        ? 'due today'
        : `in ${daysUntilRelease}d`;

  const headline =
    status === 'at_risk'
      ? `Version ${nearest.name} (${windowNote}) is projected ${projectedVerdictAtRelease} (${projectedScoreAtRelease}/100)${slopePerSync !== null ? ` at ${slopePerSync >= 0 ? `+${slopePerSync}` : slopePerSync} pts/sync` : ''}.`
      : status === 'watch'
        ? `Version ${nearest.name} (${windowNote}) projected at ${projectedScoreAtRelease}/100 (${projectedVerdictAtRelease}) — resolve blockers to lock SHIP.`
        : `Version ${nearest.name} (${windowNote}) is on track for SHIP (${projectedScoreAtRelease}/100).`;

  return {
    status,
    slopePerSync,
    nearestVersionName: nearest.name,
    releaseDate: nearest.releaseDate,
    daysUntilRelease,
    projectedScoreAtRelease,
    projectedVerdictAtRelease,
    headline,
  };
}
