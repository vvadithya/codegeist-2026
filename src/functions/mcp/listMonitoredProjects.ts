/**
 * @fileoverview Atlassian MCP tool (`list_monitored_projects`).
 * Lists all live synced projects (with sample fallback) and their Release Readiness verdicts.
 */
import { demoSnapshot } from '../../risk/demoSnapshot';
import { computeReleaseReadiness } from '../../risk/readiness';
import { getAllRiskSnapshots } from '../../storage/riskSnapshots';
import type { SnapshotSource } from '../../storage/liveSnapshots';
import type { ReleaseVerdict } from '../../types';

export interface MonitoredProjectSummary {
  projectKey: string;
  source: SnapshotSource;
  computedAt: string;
  readinessScore: number;
  verdict: ReleaseVerdict;
  totalRisks: number;
  criticalCount: number;
  highCount: number;
  trend: 'improving' | 'stable' | 'worsening';
  teamworkGraphConnected: boolean;
}

export interface ListMonitoredProjectsResult {
  projects: MonitoredProjectSummary[];
}

export async function handler(): Promise<ListMonitoredProjectsResult> {
  const live = await getAllRiskSnapshots();
  const entries: Array<{ snapshot: typeof demoSnapshot; source: SnapshotSource }> =
    live.length > 0
      ? live.map((snapshot) => ({ snapshot, source: 'live' }))
      : [{ snapshot: demoSnapshot, source: 'sample' }];

  const projects = entries
    .map(({ snapshot, source }) => {
      const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
      return {
        projectKey: snapshot.projectKey,
        source,
        computedAt: snapshot.computedAt,
        readinessScore: readiness.score,
        verdict: readiness.verdict,
        totalRisks: snapshot.summary.total,
        criticalCount: snapshot.summary.bySeverity.critical,
        highCount: snapshot.summary.bySeverity.high,
        trend: snapshot.summary.trend,
        teamworkGraphConnected: Boolean(snapshot.teamworkGraph?.available),
      };
    })
    .sort((a, b) => a.readinessScore - b.readinessScore || a.projectKey.localeCompare(b.projectKey));

  return { projects };
}
