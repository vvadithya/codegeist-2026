/**
 * @fileoverview Shared Rovo & MCP action (`get_release_readiness`).
 * Evaluates SHIP / CAUTION / HOLD gate status, readiness score, top blockers, and trend history.
 */
import { z } from 'zod';
import { compareRisks } from '../../risk/demoSnapshot';
import { computeReleaseReadiness } from '../../risk/readiness';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { listLiveProjectKeys, resolveLiveOrSampleSnapshot, type SnapshotSource } from '../../storage/liveSnapshots';
import { getReadinessHistory } from '../../storage/riskSnapshots';
import type { ReadinessHistoryPoint, ReleaseReadiness, TeamworkGraphSummary } from '../../types';

const inputs = z.object({
  projectKey: z.string().trim().min(1).optional(),
});

export type ReleaseReadinessParams = z.input<typeof inputs>;

export interface ReleaseReadinessResult {
  projectKey: string;
  source: SnapshotSource;
  computedAt: string;
  readiness: ReleaseReadiness;
  trend: 'improving' | 'stable' | 'worsening';
  history: ReadinessHistoryPoint[];
  topBlockers: Array<{
    id: string;
    title: string;
    severity: string;
    category: string;
    confidence: number;
    evidenceUrls: string[];
  }>;
  teamworkGraph?: TeamworkGraphSummary;
  citations: Array<{ title: string; url: string }>;
  summaryText: string;
}

export async function handler(params: ReleaseReadinessParams = {}): Promise<ReleaseReadinessResult> {
  const { projectKey } = inputs.parse(params);
  const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });

  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const hint = liveKeys.length > 0 ? `Available live projects: ${liveKeys.join(', ')}.` : 'Try PLATFORM.';
    throw new Error(`INVALID_PROJECT: No risk data for ${projectKey}. ${hint}`);
  }

  const { snapshot, source } = resolved;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const history = await getReadinessHistory(snapshot.projectKey);

  const blockers = [...snapshot.risks]
    .filter((r) => r.status !== 'dismissed' && r.status !== 'resolved')
    .sort(compareRisks)
    .slice(0, 5);

  const citations = blockers.flatMap((risk) =>
    risk.evidence
      .map((item) => {
        const safeUrl = toSafeHttpsUrl(item.url);
        return safeUrl ? { title: item.title, url: safeUrl } : null;
      })
      .filter((entry): entry is { title: string; url: string } => entry !== null),
  );

  const sourceLabel = source === 'live' ? 'Live data' : 'Sample data';
  const twgNote = snapshot.teamworkGraph?.available
    ? `Teamwork Graph: Connected (${snapshot.teamworkGraph.teams.length} teams)`
    : 'Teamwork Graph: Cached/Offline';

  const summaryLines = [
    `**Release Readiness for ${snapshot.projectKey}: ${readiness.verdict} (${readiness.score}/100)**`,
    `${sourceLabel} · ${twgNote} · Blocking risks: ${readiness.blockingCount} · Trend: ${snapshot.summary.trend}`,
    '',
    ...readiness.topReasons.map((reason) => `- ${reason}`),
  ];

  return {
    projectKey: snapshot.projectKey,
    source,
    computedAt: snapshot.computedAt,
    readiness,
    trend: snapshot.summary.trend,
    history,
    topBlockers: blockers.map((risk) => ({
      id: risk.id,
      title: risk.title,
      severity: risk.severity,
      category: risk.category,
      confidence: risk.confidence,
      evidenceUrls: risk.evidence
        .map((e) => toSafeHttpsUrl(e.url))
        .filter((u): u is string => u !== null),
    })),
    ...(snapshot.teamworkGraph ? { teamworkGraph: snapshot.teamworkGraph } : {}),
    citations,
    summaryText: summaryLines.join('\n'),
  };
}
