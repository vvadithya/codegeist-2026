/**
 * @fileoverview Atlassian MCP tool (`get_risk_report`) exposing structured risk reports to AI clients.
 */
import { z } from 'zod';
import { compareRisks } from '../../risk/demoSnapshot';
import { computeReleaseReadiness } from '../../risk/readiness';
import {
  listLiveProjectKeys,
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../../storage/liveSnapshots';
import type { Risk, RiskEvidence, RiskSnapshot } from '../../types';

const inputs = z.object({
  projectKey: z.string().trim().min(1),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']).optional(),
  category: z.enum([
    'orphaned_dependency',
    'stale_spec',
    'deployment_drift',
    'missing_runbook',
    'single_point_of_failure',
    'blocked_critical_path',
    'scope_creep',
    'untested_integration',
    'team_ownership_gap',
    'cross_team_bottleneck',
  ]).optional(),
  timeframe: z.string().regex(/^P[1-9]\d{0,5}D$/i, 'Use an ISO day duration such as P30D.').optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

export type MCPGetRiskReportParams = z.input<typeof inputs>;

export interface MCPToolResult extends Omit<RiskSnapshot, 'risks'> {
  source: SnapshotSource;
  risks: Array<
    Pick<
      Risk,
      'id' | 'title' | 'category' | 'severity' | 'confidence' | 'affectedEpics' | 'affectedProjects' | 'status'
    > & { evidence: Pick<RiskEvidence, 'type' | 'id' | 'title' | 'url'>[] }
  >;
}

export async function handler(params: MCPGetRiskReportParams): Promise<MCPToolResult> {
  const { projectKey, severity, category, timeframe, limit } = inputs.parse(params);
  const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });

  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const hint = liveKeys.length > 0 ? `Available live projects: ${liveKeys.join(', ')}.` : 'Try PLATFORM.';
    throw new Error(`INVALID_PROJECT: No risk data for ${projectKey}. ${hint}`);
  }

  const { snapshot, source } = resolved;
  const cutoff = timeframe ? Date.now() - Number(timeframe.slice(1, -1)) * 86_400_000 : -Infinity;
  const risks = snapshot.risks
    .filter(
      (risk) =>
        (!severity || risk.severity === severity) &&
        (!category || risk.category === category) &&
        Date.parse(risk.createdAt) >= cutoff,
    )
    .sort(compareRisks)
    .slice(0, limit)
    .map((risk) => ({
      id: risk.id,
      title: risk.title,
      category: risk.category,
      severity: risk.severity,
      confidence: risk.confidence,
      evidence: risk.evidence.map(({ type, id, title, url }) => ({ type, id, title, url })),
      affectedEpics: risk.affectedEpics,
      affectedProjects: risk.affectedProjects,
      status: risk.status,
    }));

  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);

  return {
    projectKey: snapshot.projectKey,
    computedAt: snapshot.computedAt,
    source,
    readiness,
    ...(snapshot.teamworkGraph ? { teamworkGraph: snapshot.teamworkGraph } : {}),
    summary: snapshot.summary,
    risks,
  };
}
