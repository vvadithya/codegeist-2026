/**
 * @fileoverview Forge UI Kit resolver for the Jira Project Page Risk Radar dashboard.
 * Serves viewer-scoped risk snapshots, on-demand sync, and per-user acknowledge/dismiss actions.
 */
import api, { route } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import mockEdges from '../../fixtures/graph-edges.json';
import mockEpics from '../../fixtures/jira-epics.json';
import { discoverJiraProjects } from '../functions/ingestion/scheduledFetch';
import { getCachedSource, isValidBitbucketRepo, isValidIssueKey, normalizeProjectKey } from '../functions/ingestion/shared';
import { fetchSingleConfluencePageContext } from '../functions/ingestion/teamworkGraph';
import { handler as createMitigationTaskAction } from '../functions/rovo/createMitigationTask';
import { recomputeProject } from '../functions/triggers/nightlyRiskRecompute';
import { analyzeBlastRadius } from '../risk/blastRadius';
import { demoSnapshot } from '../risk/demoSnapshot';
import { computeReleaseReadiness } from '../risk/readiness';
import {
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../storage/liveSnapshots';
import {
  getConfiguredProjects,
  getGlobalSettings,
  getProjectMappings,
  getProjectRuleConfig,
  setProjectMappings,
  setProjectRuleConfig,
  type ProjectMapping,
} from '../storage/riskConfig';
import { getAllRiskSnapshots, getReadinessHistory } from '../storage/riskSnapshots';
import type {
  BlastRadiusResult,
  GlobalSettings,
  GraphDependencyEdge,
  JiraEpic,
  ReadinessHistoryPoint,
  ReleaseReadiness,
  Risk,
  RiskSnapshot,
  RuleConfig,
  TeamworkGraphContext,
  TeamworkGraphPullRequest,
} from '../types';
import { acknowledgeRisk, applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

export type DashboardSnapshot = RiskSnapshot & { source: SnapshotSource };

export interface DashboardExtras {
  projectKey: string;
  history: ReadinessHistoryPoint[];
  blastTargets: BlastRadiusResult[];
  ruleConfigs: RuleConfig[];
  mapping: ProjectMapping | null;
  globalSettings: GlobalSettings;
}

export interface ProjectSettingsPayload {
  projectKey: string;
  ruleConfigs: RuleConfig[];
  mapping: ProjectMapping | null;
  globalSettings: GlobalSettings;
}

export interface PortfolioProjectRow {
  projectKey: string;
  source: SnapshotSource;
  computedAt: string;
  readiness: ReleaseReadiness;
  totalRisks: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  crossProjectCount: number;
  trend: 'improving' | 'stable' | 'worsening';
  teamworkGraphConnected: boolean;
  teams: string[];
}

export interface PortfolioOverview {
  projects: PortfolioProjectRow[];
  discoveredUnsyncedProjects: string[];
  averageReadiness: number;
  holdCount: number;
  cautionCount: number;
  shipCount: number;
}

export interface SyncAllProjectsResult {
  syncedProjects: string[];
  failedProjects: Array<{ projectKey: string; error: string }>;
  overview: PortfolioOverview;
}

export interface IssueRiskContext {
  issueKey: string;
  projectKey: string;
  source: SnapshotSource;
  readiness: ReleaseReadiness;
  relatedRisks: Risk[];
  blastRadius: BlastRadiusResult | null;
  linkedPullRequests: TeamworkGraphPullRequest[];
}

export interface ConfluencePageRiskContext {
  contentId: string;
  status: 'AT_RISK' | 'HEALTHY' | 'UNSYNCED';
  source: SnapshotSource;
  pageTitle?: string;
  lastUpdatedAt?: string;
  daysSinceUpdate?: number;
  pageOwner?: { accountId?: string; displayName: string };
  owningTeams?: string[];
  teamworkGraphConnected?: boolean;
  relatedRisks: Risk[];
  linkedEpics: Array<{ key: string; url?: string }>;
  monitoredProjectCount: number;
}

function requireAccountId(accountId: unknown): string {
  if (typeof accountId !== 'string' || accountId.length === 0) {
    throw new Error('Sign in to manage dashboard risks.');
  }
  return accountId;
}

function extractProjectKey(context: unknown, payload?: { projectKey?: string }): string | undefined {
  const ext = (context as { extension?: { project?: { key?: unknown } } } | undefined)?.extension;
  if (typeof ext?.project?.key === 'string' && ext.project.key.trim().length > 0) {
    return ext.project.key.trim().toUpperCase();
  }
  if (typeof payload?.projectKey === 'string' && payload.projectKey.trim().length > 0) {
    return payload.projectKey.trim().toUpperCase();
  }
  return undefined;
}

async function extractCloudId(context: unknown): Promise<string | undefined> {
  const ctx = context as { cloudId?: unknown; installContext?: unknown } | undefined;
  if (typeof ctx?.cloudId === 'string' && ctx.cloudId.trim().length > 0) {
    return ctx.cloudId.trim();
  }
  if (typeof ctx?.installContext === 'string') {
    const match = ctx.installContext.match(/\/([0-9a-fA-F-]+)$/);
    if (match?.[1]) return match[1];
  }
  try {
    const apiMod = (await import('@forge/api')) as {
      getAppContext?: () => { installation?: { contexts?: Array<{ cloudId?: string }> } };
    };
    const appCtx = typeof apiMod.getAppContext === 'function' ? apiMod.getAppContext() : undefined;
    const found = appCtx?.installation?.contexts?.find((c) => c.cloudId)?.cloudId;
    return typeof found === 'string' && found.trim().length > 0 ? found.trim() : undefined;
  } catch {
    return undefined;
  }
}

function makeEmptySnapshot(projectKey: string): RiskSnapshot {
  return {
    projectKey,
    computedAt: new Date().toISOString(),
    risks: [],
    summary: {
      total: 0,
      bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      byCategory: {
        orphaned_dependency: 0,
        stale_spec: 0,
        deployment_drift: 0,
        missing_runbook: 0,
        single_point_of_failure: 0,
        blocked_critical_path: 0,
        scope_creep: 0,
        untested_integration: 0,
        team_ownership_gap: 0,
        cross_team_bottleneck: 0,
      },
      trend: 'stable',
    },
  };
}

async function findRiskInSnapshots(
  riskId: string,
  projectKey?: string,
): Promise<{ id: string; status: string } | undefined> {
  if (projectKey) {
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    return resolved?.snapshot.risks.find((risk) => risk.id === riskId);
  }

  const allLive = await getAllRiskSnapshots();
  for (const snap of allLive) {
    const found = snap.risks.find((risk) => risk.id === riskId);
    if (found) return found;
  }

  return demoSnapshot.risks.find((risk) => risk.id === riskId);
}

export type DashboardFunctions = {
  getRiskSnapshot: () => DashboardSnapshot;
  syncProjectSnapshot: () => DashboardSnapshot;
  dismissRisk: (payload: { riskId: string; projectKey?: string }) => void;
  acknowledgeRisk: (payload: { riskId: string; projectKey?: string }) => void;
  getDashboardExtras: (payload?: { projectKey?: string }) => DashboardExtras;
  getDemoScenarioSnapshot: () => DashboardSnapshot;
  createMitigationTask: (payload: { riskId: string; projectKey?: string; summary?: string }) => {
    ok: boolean;
    issueKey: string;
    issueUrl: string;
    linkedEpic?: string;
    riskId: string;
    summary: string;
  };
  postRiskComment: (payload: { issueKey: string; body: string }) => {
    ok: boolean;
    issueKey: string;
    commentId?: string;
  };
  getProjectSettings: (payload?: { projectKey?: string }) => ProjectSettingsPayload;
  saveProjectSettings: (payload: {
    projectKey?: string;
    ruleConfigs: RuleConfig[];
    spaceKeys?: string[];
    repository?: string;
    recompute?: boolean;
  }) => { ok: boolean; snapshot?: DashboardSnapshot };
  getEpicBlastRadius: (payload: { issueKey: string; projectKey?: string }) => BlastRadiusResult;
  getPortfolioOverview: () => PortfolioOverview;
  syncAllProjects: () => SyncAllProjectsResult;
  getIssueRiskContext: () => IssueRiskContext;
  getConfluencePageRiskContext: () => ConfluencePageRiskContext;
};

async function buildPortfolioOverview(): Promise<PortfolioOverview> {
  const [liveSnapshots, discovered] = await Promise.all([
    getAllRiskSnapshots(),
    discoverJiraProjects().catch(() => []),
  ]);

  const entries: Array<{ snapshot: RiskSnapshot; source: SnapshotSource }> =
    liveSnapshots.length > 0
      ? liveSnapshots.map((snapshot) => ({ snapshot, source: 'live' }))
      : [{ snapshot: demoSnapshot, source: 'sample' }];

  const projects: PortfolioProjectRow[] = entries
    .map(({ snapshot, source }) => {
      const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
      const crossProjectCount = new Set(
        snapshot.risks
          .flatMap((r) => r.affectedProjects)
          .filter((p) => p.toUpperCase() !== snapshot.projectKey.toUpperCase()),
      ).size;

      return {
        projectKey: snapshot.projectKey,
        source,
        computedAt: snapshot.computedAt,
        readiness,
        totalRisks: snapshot.summary.total,
        criticalCount: snapshot.summary.bySeverity.critical,
        highCount: snapshot.summary.bySeverity.high,
        mediumCount: snapshot.summary.bySeverity.medium,
        crossProjectCount,
        trend: snapshot.summary.trend,
        teamworkGraphConnected: Boolean(snapshot.teamworkGraph?.available),
        teams: (snapshot.teamworkGraph?.teams || []).map((t) => t.displayName),
      };
    })
    .sort((a, b) => a.readiness.score - b.readiness.score || a.projectKey.localeCompare(b.projectKey));

  const liveKeySet = new Set(liveSnapshots.map((s) => s.projectKey.toUpperCase()));
  const discoveredUnsyncedProjects = discovered.filter((k) => !liveKeySet.has(k.toUpperCase()));

  const totalScore = projects.reduce((sum, p) => sum + p.readiness.score, 0);
  const averageReadiness = projects.length > 0 ? Math.round(totalScore / projects.length) : 100;

  return {
    projects,
    discoveredUnsyncedProjects,
    averageReadiness,
    holdCount: projects.filter((p) => p.readiness.verdict === 'HOLD').length,
    cautionCount: projects.filter((p) => p.readiness.verdict === 'CAUTION').length,
    shipCount: projects.filter((p) => p.readiness.verdict === 'SHIP').length,
  };
}

async function loadProjectGraphContext(projectKey: string, source: SnapshotSource): Promise<{
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  teamworkGraph?: TeamworkGraphContext;
}> {
  if (source === 'live') {
    const [epics, graphEdges, teamworkGraph] = await Promise.all([
      getCachedSource<JiraEpic[]>('jira-epics', projectKey),
      getCachedSource<GraphDependencyEdge[]>('graph-edges', projectKey),
      getCachedSource<TeamworkGraphContext>('twg-context', projectKey),
    ]);
    if ((epics && epics.length > 0) || (graphEdges && graphEdges.length > 0)) {
      return {
        epics: epics || [],
        graphEdges: graphEdges || [],
        teamworkGraph: teamworkGraph || undefined,
      };
    }
  }

  const fallbackEpics = (
    mockEpics as Array<Omit<JiraEpic, 'assignee'> & { assignee: JiraEpic['assignee'] | null }>
  ).map((epic) => ({ ...epic, assignee: epic.assignee ?? undefined }));
  return {
    epics: fallbackEpics,
    graphEdges: mockEdges as GraphDependencyEdge[],
  };
}

export const handler = makeResolver<DashboardFunctions>({
  getRiskSnapshot: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });

    const snapshot = resolved?.snapshot ?? makeEmptySnapshot(projectKey || 'PLAT');
    const source: SnapshotSource = resolved ? resolved.source : 'live';
    const userScoped = await applyUserRiskActions(snapshot, accountId);

    return { ...userScoped, source };
  },
  syncProjectSnapshot: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const cloudId = await extractCloudId(context);
    const outcome = await recomputeProject(projectKey, {
      forceFetch: true,
      useUserContext: true,
      cloudId,
    });

    if (!outcome.ok || !outcome.snapshot) {
      throw new Error(outcome.errors.jira || `Failed to sync project ${projectKey}.`);
    }

    const userScoped = await applyUserRiskActions(outcome.snapshot, accountId);
    return { ...userScoped, source: 'live' };
  },
  dismissRisk: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    const target = await findRiskInSnapshots(payload.riskId, projectKey);
    if (!target) {
      throw new Error('Risk not found.');
    }
    return dismissRisk(accountId, payload.riskId);
  },
  acknowledgeRisk: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    const target = await findRiskInSnapshots(payload.riskId, projectKey);
    if (!target || target.status !== 'open') {
      throw new Error('Only open risks can be acknowledged.');
    }
    return acknowledgeRisk(accountId, payload.riskId);
  },
  getDashboardExtras: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    const activeProject = resolved?.snapshot.projectKey ?? projectKey;
    const source: SnapshotSource = resolved?.source ?? 'sample';

    const [history, ruleConfigs, mappings, globalSettings, graphCtx] = await Promise.all([
      getReadinessHistory(activeProject),
      getProjectRuleConfig(activeProject),
      getProjectMappings(),
      getGlobalSettings(),
      loadProjectGraphContext(activeProject, source),
    ]);

    const candidateKeys = Array.from(
      new Set([
        ...(resolved?.snapshot.risks.flatMap((r) => r.affectedEpics) || []),
        ...graphCtx.epics.map((e) => e.key),
      ]),
    ).slice(0, 12);

    const blastTargets = candidateKeys
      .map((issueKey) =>
        analyzeBlastRadius({
          issueKey,
          epics: graphCtx.epics,
          graphEdges: graphCtx.graphEdges,
          risks: resolved?.snapshot.risks || [],
          teamworkGraph: graphCtx.teamworkGraph,
        }),
      )
      .sort(
        (a, b) =>
          b.transitiveDependents.length - a.transitiveDependents.length ||
          b.affectedProjects.length - a.affectedProjects.length ||
          a.rootKey.localeCompare(b.rootKey),
      )
      .slice(0, 8);

    const mapping = mappings.find((m) => normalizeProjectKey(m.projectKey) === activeProject) ?? null;

    return {
      projectKey: activeProject,
      history,
      blastTargets,
      ruleConfigs,
      mapping,
      globalSettings,
    };
  },
  getDemoScenarioSnapshot: async ({ context }) => {
    const accountId = requireAccountId(context.accountId);
    const userScoped = await applyUserRiskActions(demoSnapshot, accountId);
    return { ...userScoped, source: 'sample' };
  },
  createMitigationTask: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    return createMitigationTaskAction({
      riskId: payload.riskId,
      projectKey,
      summary: payload.summary,
    });
  },
  postRiskComment: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
    const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
    if (!isValidIssueKey(issueKey)) {
      throw new Error(`Invalid Jira issue key: ${payload?.issueKey || ''}`);
    }
    if (!body || body.length > 4000) {
      throw new Error('Comment body must be between 1 and 4000 characters.');
    }

    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: body }] }],
        },
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Failed to post Jira comment (HTTP ${response.status}): ${text}`);
    }
    const created = (await response.json()) as { id?: string };
    return { ok: true, issueKey, ...(created.id ? { commentId: created.id } : {}) };
  },
  getProjectSettings: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const [ruleConfigs, mappings, globalSettings] = await Promise.all([
      getProjectRuleConfig(projectKey),
      getProjectMappings(),
      getGlobalSettings(),
    ]);
    const mapping = mappings.find((m) => normalizeProjectKey(m.projectKey) === projectKey) ?? null;
    return { projectKey, ruleConfigs, mapping, globalSettings };
  },
  saveProjectSettings: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const repository = payload.repository?.trim() || undefined;
    if (repository && !isValidBitbucketRepo(repository)) {
      throw new Error(`Invalid Bitbucket repository format: ${repository}`);
    }

    await setProjectRuleConfig(projectKey, payload.ruleConfigs || []);

    const existing = await getProjectMappings();
    const filtered = existing.filter((m) => normalizeProjectKey(m.projectKey) !== projectKey);
    const spaceKeys = (payload.spaceKeys || []).map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (spaceKeys.length > 0 || repository) {
      filtered.push({
        projectKey,
        ...(spaceKeys.length > 0 ? { spaceKeys } : {}),
        ...(repository ? { repository } : {}),
      });
    }
    await setProjectMappings(filtered);

    if (payload.recompute !== false) {
      const cloudId = (context as { cloudId?: string } | undefined)?.cloudId;
      const outcome = await recomputeProject(projectKey, {
        forceFetch: false,
        useUserContext: true,
        cloudId,
      });
      if (outcome.snapshot) {
        const userScoped = await applyUserRiskActions(outcome.snapshot, accountId);
        return { ok: true, snapshot: { ...userScoped, source: 'live' } };
      }
    }
    return { ok: true };
  },
  getEpicBlastRadius: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
    if (!isValidIssueKey(issueKey)) {
      throw new Error(`Invalid Jira issue key: ${payload?.issueKey || ''}`);
    }
    const projectKey = extractProjectKey(context, payload) ?? issueKey.split('-')[0];
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    const graphCtx = await loadProjectGraphContext(projectKey, resolved?.source ?? 'sample');
    return analyzeBlastRadius({
      issueKey,
      epics: graphCtx.epics,
      graphEdges: graphCtx.graphEdges,
      risks: resolved?.snapshot.risks || [],
      teamworkGraph: graphCtx.teamworkGraph,
    });
  },
  getPortfolioOverview: async ({ context }) => {
    requireAccountId(context.accountId);
    return buildPortfolioOverview();
  },
  syncAllProjects: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const cloudId = await extractCloudId(context);
    const reqPayload = payload as { projectKeys?: string[] } | undefined;

    let targets: string[];
    if (Array.isArray(reqPayload?.projectKeys) && reqPayload.projectKeys.length > 0) {
      targets = Array.from(new Set(reqPayload.projectKeys.map((key) => normalizeProjectKey(key)))).slice(0, 4);
    } else {
      const [discovered, configured, existing] = await Promise.all([
        discoverJiraProjects(),
        getConfiguredProjects(),
        getAllRiskSnapshots(),
      ]);
      const discoveredSet = new Set(discovered.map((k) => k.toUpperCase()));
      const syncedSet = new Set(existing.map((s) => s.projectKey.toUpperCase()));

      const priorityUnsynced = configured.filter((k) => discoveredSet.has(k) && !syncedSet.has(k));
      const otherUnsynced = discovered.filter((k) => !syncedSet.has(k) && !priorityUnsynced.includes(k));
      const unsynced = [...priorityUnsynced, ...otherUnsynced];

      if (unsynced.length > 0) {
        targets = unsynced.slice(0, 4);
      } else {
        const priorityExisting = configured.filter((k) => discoveredSet.has(k));
        targets = Array.from(new Set([...priorityExisting, ...discovered])).slice(0, 4);
      }
    }

    const syncedProjects: string[] = [];
    const failedProjects: Array<{ projectKey: string; error: string }> = [];
    const startedAt = Date.now();

    for (let i = 0; i < targets.length; i++) {
      // Stop cleanly before Forge's 25-second resolver limit so synced projects return intact.
      if (i > 0 && Date.now() - startedAt > 15_000) {
        break;
      }
      const key = targets[i];
      try {
        const outcome = await recomputeProject(key, {
          forceFetch: true,
          useUserContext: true,
          cloudId,
        });
        if (outcome.ok) {
          syncedProjects.push(key);
        } else {
          failedProjects.push({
            projectKey: key,
            error: outcome.errors.jira || 'Sync failed',
          });
        }
      } catch (error) {
        failedProjects.push({
          projectKey: key,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const overview = await buildPortfolioOverview();
    return { syncedProjects, failedProjects, overview };
  },
  getIssueRiskContext: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const ext = (context as { extension?: { issue?: { key?: unknown } } } | undefined)?.extension;
    const reqPayload = payload as { issueKey?: string; projectKey?: string } | undefined;
    const rawIssueKey =
      typeof ext?.issue?.key === 'string' && ext.issue.key.trim().length > 0
        ? ext.issue.key
        : typeof reqPayload?.issueKey === 'string'
          ? reqPayload.issueKey
          : '';
    const issueKey = rawIssueKey.trim().toUpperCase();

    const inferredProject =
      extractProjectKey(context, reqPayload) ??
      (issueKey.includes('-') ? issueKey.split('-')[0] : undefined) ??
      'PLAT';

    const resolved = await resolveLiveOrSampleSnapshot(inferredProject, { allowSampleFallback: true });
    const snapshot = resolved?.snapshot ?? makeEmptySnapshot(inferredProject);
    const source: SnapshotSource = resolved?.source ?? 'live';
    const userScoped = await applyUserRiskActions(snapshot, accountId);
    const readiness = userScoped.readiness ?? computeReleaseReadiness(userScoped.risks);
    const graphCtx = await loadProjectGraphContext(userScoped.projectKey, source);

    const relatedRisks = issueKey
      ? userScoped.risks.filter(
          (risk) =>
            risk.affectedEpics.some((k) => k.toUpperCase() === issueKey) ||
            risk.evidence.some((e) => e.id.toUpperCase() === issueKey),
        )
      : userScoped.risks;

    const blastRadius = issueKey && isValidIssueKey(issueKey)
      ? analyzeBlastRadius({
          issueKey,
          epics: graphCtx.epics,
          graphEdges: graphCtx.graphEdges,
          risks: userScoped.risks,
          teamworkGraph: graphCtx.teamworkGraph,
        })
      : null;

    const linkedPullRequests = (graphCtx.teamworkGraph?.linkedPullRequests || []).filter(
      (pr) => !issueKey || pr.issueKey.toUpperCase() === issueKey,
    );

    return {
      issueKey,
      projectKey: userScoped.projectKey,
      source,
      readiness,
      relatedRisks,
      blastRadius,
      linkedPullRequests,
    };
  },
  getConfluencePageRiskContext: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const ext = (context as { extension?: { content?: { id?: unknown } } } | undefined)?.extension;
    const reqPayload = payload as { contentId?: string } | undefined;
    const rawId = ext?.content?.id ?? reqPayload?.contentId ?? '';
    const contentId = String(rawId).trim();

    const liveSnapshots = await getAllRiskSnapshots();
    const hasLive = liveSnapshots.length > 0;
    const snapshotsToScan = hasLive ? liveSnapshots : [demoSnapshot];

    const relatedRisks: Risk[] = [];
    const seenRiskIds = new Set<string>();
    const linkedEpicMap = new Map<string, string | undefined>();
    let pageOwner: { accountId?: string; displayName: string } | undefined;

    for (const snap of snapshotsToScan) {
      if (hasLive && !pageOwner && contentId) {
        const twg = await getCachedSource<TeamworkGraphContext>('twg-context', snap.projectKey);
        if (twg?.pageOwners?.[contentId]) {
          pageOwner = twg.pageOwners[contentId];
        }
      }

      for (const risk of snap.risks) {
        if (seenRiskIds.has(risk.id)) continue;
        const matchesPage =
          Boolean(contentId) &&
          risk.evidence.some(
            (e) =>
              e.type === 'confluence_page' &&
              (String(e.id) === contentId || e.url.includes(`/pages/${contentId}`)),
          );
        if (!matchesPage) continue;

        seenRiskIds.add(risk.id);
        relatedRisks.push(risk);

        for (const epicKey of risk.affectedEpics) {
          const matchingEvidence = risk.evidence.find(
            (e) => e.type === 'jira_issue' && e.id.toUpperCase() === epicKey.toUpperCase(),
          );
          if (!linkedEpicMap.has(epicKey)) {
            linkedEpicMap.set(epicKey, matchingEvidence?.url);
          }
        }
      }
    }

    let pageTitle: string | undefined;
    let spaceId: string | undefined;
    let lastUpdatedAt: string | undefined;
    let daysSinceUpdate: number | undefined;
    let hasLivePageData = false;

    if (contentId) {
      try {
        const userApi = typeof api?.asUser === 'function' ? api.asUser() : undefined;
        const confluenceRequester =
          userApi && 'requestConfluence' in userApi
            ? (userApi as { requestConfluence?: typeof userApi.requestJira }).requestConfluence
            : undefined;
        if (typeof confluenceRequester === 'function') {
          const res = await confluenceRequester.call(
            userApi,
            route`/wiki/api/v2/pages/${contentId}`,
            { headers: { Accept: 'application/json' } },
          );
          if (res.ok) {
            const page = (await res.json()) as {
              title?: string;
              spaceId?: string | number;
              version?: { createdAt?: string };
            };
            hasLivePageData = true;
            if (typeof page.title === 'string' && page.title.trim()) {
              pageTitle = page.title.trim();
            }
            if (page.spaceId !== undefined && page.spaceId !== null) {
              spaceId = String(page.spaceId).trim() || undefined;
            }
            const createdAt = page.version?.createdAt;
            if (typeof createdAt === 'string' && Number.isFinite(Date.parse(createdAt))) {
              lastUpdatedAt = createdAt;
              daysSinceUpdate = Math.max(
                0,
                Math.floor((Date.now() - Date.parse(createdAt)) / 86_400_000),
              );
            }
          }
        }
      } catch (err) {
        console.warn('Confluence live page check failed:', err instanceof Error ? err.message : String(err));
      }
    }

    let owningTeams: string[] = [];
    let teamworkGraphConnected = false;
    if (contentId && hasLivePageData) {
      try {
        const cloudId = await extractCloudId(context);
        const twg = await fetchSingleConfluencePageContext({ contentId, spaceId, cloudId });
        teamworkGraphConnected = twg.available;
        if (!pageOwner && twg.pageOwner) {
          pageOwner = twg.pageOwner;
        }
        owningTeams = twg.owningTeams;
      } catch (err) {
        console.warn('Confluence TWG context lookup failed:', err instanceof Error ? err.message : String(err));
      }
    }

    if (!hasLive && hasLivePageData && daysSinceUpdate !== undefined && daysSinceUpdate >= 30) {
      const staleId = `risk-confluence-stale-${contentId}`;
      if (!seenRiskIds.has(staleId)) {
        seenRiskIds.add(staleId);
        const nowIso = new Date().toISOString();
        relatedRisks.push({
          id: staleId,
          projectKey: 'CONF',
          title: `Stale Confluence spec (${daysSinceUpdate}d without update)`,
          description: `"${pageTitle || `Page ${contentId}`}" has not been updated in ${daysSinceUpdate} days. Review ownership and sync with active Jira delivery epics.`,
          category: 'stale_spec',
          severity: 'medium',
          confidence: 85,
          evidence: [],
          affectedEpics: [],
          affectedProjects: [],
          status: 'open',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    const isLive = hasLive || hasLivePageData;
    const status: ConfluencePageRiskContext['status'] =
      relatedRisks.length > 0 ? 'AT_RISK' : isLive ? 'HEALTHY' : 'UNSYNCED';

    return {
      contentId,
      status,
      source: isLive ? 'live' : 'sample',
      ...(pageTitle ? { pageTitle } : {}),
      ...(lastUpdatedAt ? { lastUpdatedAt } : {}),
      ...(daysSinceUpdate !== undefined ? { daysSinceUpdate } : {}),
      ...(pageOwner ? { pageOwner } : {}),
      ...(owningTeams.length > 0 ? { owningTeams } : {}),
      ...(teamworkGraphConnected ? { teamworkGraphConnected } : {}),
      relatedRisks,
      linkedEpics: Array.from(linkedEpicMap.entries()).map(([key, url]) => ({
        key,
        ...(url ? { url } : {}),
      })),
      monitoredProjectCount: hasLive ? liveSnapshots.length : 0,
    };
  },
});
