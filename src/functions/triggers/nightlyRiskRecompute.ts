/**
 * @fileoverview Scheduled and event-triggered risk snapshot recomputation orchestrator.
 * Acquires a distributed lock, syncs project inputs, preserves last-known-good snapshots on error,
 * and cleans up stale snapshots beyond the 30-day retention window.
 */
import { kvs } from '@forge/kvs';
import { computeRiskSnapshot } from '../../risk/engine';
import { getProjectMappings, getProjectRuleConfig } from '../../storage/riskConfig';
import {
  appendReadinessHistory,
  cleanupStaleSnapshots,
  getRiskSnapshot,
  setRiskSnapshot,
} from '../../storage/riskSnapshots';
import type { RiskSnapshot } from '../../types';
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
  JiraProjectVersion,
  TeamworkGraphContext,
} from '../../types/ingestion';
import {
  DEFAULT_SITE_URL,
  SITE_URL_STORAGE_KEY,
  discoverJiraProjects,
  syncProject,
  type ProjectSyncAvailability,
} from '../ingestion/scheduledFetch';
import { getCachedSource, normalizeProjectKey } from '../ingestion/shared';
import { emptyTeamworkGraphContext } from '../ingestion/teamworkGraph';

const RECOMPUTE_LOCK_KEY = 'lock:recompute';
const RECOMPUTE_LOCK_TTL_MS = 10 * 60 * 1000;

export interface RecomputeProjectOptions {
  forceFetch?: boolean;
  useUserContext?: boolean;
  cloudId?: string;
}

export interface RecomputeProjectResult {
  ok: boolean;
  projectKey: string;
  baseUrl: string;
  computedAt?: string;
  riskCount: number;
  verifiedReadBack: boolean;
  skippedOverwrite?: boolean;
  snapshot: RiskSnapshot | null;
  availability: ProjectSyncAvailability;
  errors: Record<string, string>;
}

export async function handler(): Promise<void> {
  const lockAcquired = await acquireLock();
  if (!lockAcquired) {
    console.warn('Skipping scheduled risk recomputation: another run is still active.');
    return;
  }

  try {
    console.log('Starting scheduled risk recomputation...');
    const projects = await discoverJiraProjects();
    let successCount = 0;
    let failureCount = 0;

    for (const projectKey of projects) {
      try {
        const result = await recomputeProject(projectKey, { forceFetch: true });
        if (result.ok) {
          successCount++;
          console.log(
            `Recompute succeeded for ${result.projectKey}: ${result.riskCount} risks at ${result.computedAt}`,
          );
        } else {
          failureCount++;
          console.error(`Recompute skipped/failed for ${result.projectKey}:`, result.errors);
        }
      } catch (error) {
        failureCount++;
        console.error(`Scheduled recompute failed for ${projectKey}:`, error);
      }
    }

    const cleaned = await cleanupStaleSnapshots(30);
    if (cleaned.length > 0) {
      console.log(`Cleaned up stale snapshots (>30d): ${cleaned.join(', ')}`);
    }

    console.log(`Scheduled risk recomputation completed: ${successCount} succeeded, ${failureCount} failed`);
  } finally {
    await releaseLock();
  }
}

export async function recomputeProject(
  projectKeyInput: string,
  options: RecomputeProjectOptions = {},
): Promise<RecomputeProjectResult> {
  const projectKey = normalizeProjectKey(projectKeyInput);
  const previousSnapshot = await getRiskSnapshot(projectKey);

  let epics = options.forceFetch ? null : await getCachedSource<JiraEpic[]>('jira-epics', projectKey);
  let pages = options.forceFetch ? null : await getCachedSource<ConfluencePage[]>('confluence-pages', projectKey);
  let deployments = options.forceFetch
    ? null
    : await getCachedSource<BitbucketDeployment[]>('bitbucket-deployments', projectKey);
  let graphEdges = options.forceFetch
    ? null
    : await getCachedSource<GraphDependencyEdge[]>('graph-edges', projectKey);
  let projectVersions = options.forceFetch
    ? null
    : await getCachedSource<JiraProjectVersion[]>('project-versions', projectKey);
  let teamworkGraph = options.forceFetch
    ? null
    : await getCachedSource<TeamworkGraphContext>('twg-context', projectKey);

  let baseUrl = ((await kvs.get(SITE_URL_STORAGE_KEY)) as string | undefined) || DEFAULT_SITE_URL;
  let availability: ProjectSyncAvailability = {
    jira: epics !== null,
    confluence: pages !== null,
    bitbucket: deployments !== null,
    graph: graphEdges !== null,
    teamworkGraph: Boolean(teamworkGraph?.available),
  };
  let errors: Record<string, string> = {};

  if (options.forceFetch || epics === null || graphEdges === null) {
    const syncResult = await syncProject(projectKey, {
      useUserContext: options.useUserContext,
      cloudId: options.cloudId,
    });
    baseUrl = syncResult.baseUrl;
    availability = syncResult.availability;
    errors = syncResult.errors;
    projectVersions = syncResult.projectVersions;
    teamworkGraph = syncResult.teamworkGraph;

    if (syncResult.availability.jira) {
      epics = syncResult.epics;
      graphEdges = syncResult.graphEdges;
    } else {
      return {
        ok: false,
        projectKey,
        baseUrl,
        computedAt: previousSnapshot?.computedAt,
        riskCount: previousSnapshot?.risks.length ?? 0,
        verifiedReadBack: Boolean(previousSnapshot),
        skippedOverwrite: Boolean(previousSnapshot),
        snapshot: previousSnapshot,
        availability,
        errors,
      };
    }

    pages = syncResult.availability.confluence
      ? syncResult.pages
      : (await getCachedSource<ConfluencePage[]>('confluence-pages', projectKey)) || [];
    deployments = syncResult.availability.bitbucket
      ? syncResult.deployments
      : (await getCachedSource<BitbucketDeployment[]>('bitbucket-deployments', projectKey)) || [];
  }

  const [ruleConfigs, mappings] = await Promise.all([
    getProjectRuleConfig(projectKey),
    getProjectMappings(),
  ]);

  const ruleConfigMap = new Map(ruleConfigs.map((c) => [c.ruleId, c]));
  const projectRepoMap: Record<string, string> = {};
  const projectSpaceMap: Record<string, string[]> = {};
  for (const mapping of mappings) {
    if (mapping.repository) projectRepoMap[mapping.projectKey] = mapping.repository;
    if (mapping.spaceKeys?.length) projectSpaceMap[mapping.projectKey] = mapping.spaceKeys;
  }

  const snapshot = await computeRiskSnapshot({
    projectKey,
    epics: epics || [],
    pages: pages || [],
    deployments: deployments || [],
    graphEdges: graphEdges || [],
    // Keep shared snapshot viewer-neutral; personal dismissals are applied per user on read.
    dismissedRiskIds: new Set(),
    ruleConfigs: ruleConfigMap,
    siteUrl: baseUrl,
    previousSnapshot,
    sourceAvailability: {
      confluence: availability.confluence,
      bitbucket: availability.bitbucket,
      graph: availability.graph,
    },
    projectRepoMap,
    projectSpaceMap,
    projectVersions: projectVersions || [],
    teamworkGraph: teamworkGraph || emptyTeamworkGraphContext(false),
  });

  await setRiskSnapshot(snapshot);
  if (snapshot.readiness) {
    await appendReadinessHistory(projectKey, {
      computedAt: snapshot.computedAt,
      readinessScore: snapshot.readiness.score,
      verdict: snapshot.readiness.verdict,
      total: snapshot.summary.total,
      critical: snapshot.summary.bySeverity.critical,
      high: snapshot.summary.bySeverity.high,
      medium: snapshot.summary.bySeverity.medium,
      low: snapshot.summary.bySeverity.low,
    }).catch((error) => console.warn(`Could not update readiness history for ${projectKey}:`, error));
  }
  const storedSnapshot = await getRiskSnapshot(projectKey);
  const verifiedReadBack = Boolean(
    storedSnapshot && storedSnapshot.computedAt === snapshot.computedAt,
  );
  const activeSnapshot = storedSnapshot ?? snapshot;

  console.info(
    `[RiskRadar] recompute ${JSON.stringify({
      projectKey,
      ok: availability.jira && verifiedReadBack,
      verifiedReadBack,
      computedAt: activeSnapshot.computedAt,
      riskCount: activeSnapshot.risks.length,
      fetchedCounts: {
        epics: (epics || []).length,
        pages: (pages || []).length,
        deployments: (deployments || []).length,
        graphEdges: (graphEdges || []).length,
      },
      availability,
      errors,
      summary: activeSnapshot.summary,
      topRisks: activeSnapshot.risks.slice(0, 3).map((risk) => ({
        id: risk.id,
        category: risk.category,
        severity: risk.severity,
        title: risk.title,
        sourceUrl: risk.evidence.find((e) => e.url && !e.url.includes('/ex/graphql'))?.url || risk.evidence[0]?.url || null,
      })),
    })}`,
  );

  return {
    ok: availability.jira && verifiedReadBack,
    projectKey,
    baseUrl,
    computedAt: snapshot.computedAt,
    riskCount: snapshot.risks.length,
    verifiedReadBack,
    snapshot: activeSnapshot,
    availability,
    errors,
  };
}

async function acquireLock(nowMs = Date.now()): Promise<boolean> {
  try {
    const existing = (await kvs.get(RECOMPUTE_LOCK_KEY)) as { expiresAt?: number } | undefined;
    if (existing && typeof existing.expiresAt === 'number' && existing.expiresAt > nowMs) {
      return false;
    }
    await kvs.set(RECOMPUTE_LOCK_KEY, {
      acquiredAt: new Date(nowMs).toISOString(),
      expiresAt: nowMs + RECOMPUTE_LOCK_TTL_MS,
    });
    return true;
  } catch (error) {
    console.error('Failed to acquire recompute lock:', error);
    return true;
  }
}

async function releaseLock(): Promise<void> {
  try {
    await kvs.delete(RECOMPUTE_LOCK_KEY);
  } catch (error) {
    console.error('Failed to release recompute lock:', error);
  }
}
