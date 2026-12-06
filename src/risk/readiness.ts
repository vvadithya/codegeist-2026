/**
 * @fileoverview Pure-TypeScript Release Readiness Gate calculator (0–100 score + SHIP/CAUTION/HOLD verdict).
 */
import type { ReleaseReadiness, ReleaseVerdict, Risk, RiskCategory, RiskSeverity } from '../types';

const BASE_PENALTY: Record<RiskSeverity, number> = {
  critical: 25,
  high: 12,
  medium: 5,
  low: 2,
  info: 0,
};

const MAX_CATEGORY_PENALTY = 35;

/**
 * Computes a deterministic Release Readiness score (0–100) and SHIP/CAUTION/HOLD verdict.
 */
export function computeReleaseReadiness(
  risks: Risk[],
  previousReadinessScore?: number | null,
): ReleaseReadiness {
  const activeRisks = risks.filter((risk) => risk.status !== 'dismissed' && risk.status !== 'resolved');

  let criticalCount = 0;
  let highCount = 0;
  const penaltyByCategory = new Map<RiskCategory, number>();

  for (const risk of activeRisks) {
    if (risk.severity === 'critical') criticalCount++;
    if (risk.severity === 'high') highCount++;

    const confidenceFactor = Math.max(0.25, Math.min(1, (risk.confidence || 0) / 100));
    const weightedPenalty = BASE_PENALTY[risk.severity] * confidenceFactor;
    const currentCategoryPenalty = penaltyByCategory.get(risk.category) ?? 0;
    penaltyByCategory.set(
      risk.category,
      Math.min(MAX_CATEGORY_PENALTY, currentCategoryPenalty + weightedPenalty),
    );
  }

  let totalPenalty = 0;
  for (const penalty of penaltyByCategory.values()) {
    totalPenalty += penalty;
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));
  let verdict: ReleaseVerdict = 'HOLD';
  if (score >= 80 && criticalCount === 0) {
    verdict = 'SHIP';
  } else if (score >= 50 && criticalCount <= 1) {
    verdict = 'CAUTION';
  }

  const blockingCount = criticalCount + highCount;
  const deltaFromPrevious =
    typeof previousReadinessScore === 'number' && Number.isFinite(previousReadinessScore)
      ? score - previousReadinessScore
      : null;

  const topReasons = activeRisks
    .filter((risk) => risk.severity === 'critical' || risk.severity === 'high')
    .slice(0, 3)
    .map((risk) => `[${risk.severity.toUpperCase()}] ${risk.title}`);

  if (topReasons.length === 0) {
    topReasons.push('No critical or high delivery blockers detected');
  }

  return {
    score,
    verdict,
    blockingCount,
    deltaFromPrevious,
    topReasons,
  };
}
