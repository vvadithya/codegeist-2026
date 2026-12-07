/**
 * @fileoverview Forge UI Kit resolver for the Jira Project Page Risk Radar dashboard.
 * Serves viewer-scoped risk snapshots, on-demand sync, and per-user acknowledge/dismiss actions.
 */
import api, { route } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import mockEdges from '../../fixtures/graph-edges.json';
import mockEpics from '../../fixtures/jira-epics.json';
import { generateReleasePreMortem, type ReleasePreMortemResult, type SemanticSpecDriftResult } from '../functions/ai/forgeLlmClient';
import {
  appendSpecSyncPatch,
  auditConfluencePageDrift,
  publishRunbookDraft,
  publishSignedReleasePassport,
} from '../functions/confluence/publishArtifacts';
import { discoverJiraProjects } from '../functions/ingestion/scheduledFetch';
import { getCachedSource, isValidBitbucketRepo, isValidIssueKey, isValidProjectKey, normalizeProjectKey } from '../functions/ingestion/shared';
import { fetchSingleConfluencePageContext } from '../functions/ingestion/teamworkGraph';
import { handler as createMitigationTaskAction } from '../functions/rovo/createMitigationTask';
import { recomputeProject } from '../functions/triggers/nightlyRiskRecompute';
import { analyzeBlastRadius } from '../risk/blastRadius';
import { demoSnapshot } from '../risk/demoSnapshot';
import { computeReleaseForecast } from '../risk/forecast';
import { computeReleaseReadiness } from '../risk/readiness';
import {
  computeIssueLeverage,
  computeOptimalPathToGreen,
  extractCandidateInterventions,
  simulateScenario,
} from '../risk/simulator';
import {
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../storage/liveSnapshots';
import {
  computeOrgBottlenecks,
  loadMergedOrgGraph,
  loadProjectSimulationContext,
} from '../storage/orgGraph';
import {
  appendLedgerEntry,
  getProjectLedger,
  verifyLedgerChain,
} from '../storage/releaseLedger';
import {
  getConfiguredProjects,
  getGlobalSettings,
  getProjectGatePolicy,
  getProjectMappings,
  getProjectRuleConfig,
  setProjectGatePolicy,
  setProjectMappings,
  setProjectRuleConfig,
  type ProjectMapping,
} from '../storage/riskConfig';
import { getAllRiskSnapshots, getReadinessHistory } from '../storage/riskSnapshots';
import type {
  BlastRadiusResult,
  GatePolicy,
  GlobalSettings,
  GraphDependencyEdge,
  JiraEpic,
  LedgerVerificationResult,
  OrgBottleneckEntry,
  PathToGreenPlan,
  ReadinessHistoryPoint,
  ReleaseForecast,
  ReleaseLedgerEntry,
  ReleaseReadiness,
  Risk,
  RiskSnapshot,
  RuleConfig,
  SimulationIntervention,
  SimulationResult,
  TeamworkGraphContext,
  TeamworkGraphPullRequest,
} from '../types';
import { acknowledgeRisk, applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

export type DashboardSnapshot = RiskSnapshot & { source: SnapshotSource | 'unsynced' };

export interface DashboardExtras {
  projectKey: string;
  history: ReadinessHistoryPoint[];
  blastTargets: BlastRadiusResult[];
  ruleConfigs: RuleConfig[];
  mapping: ProjectMapping | null;
  globalSettings: GlobalSettings;
  optimalPlan?: PathToGreenPlan;
  candidates?: SimulationIntervention[];
  forecast?: ReleaseForecast;
  shadowEdges?: GraphDependencyEdge[];
  gatePolicy?: GatePolicy;
  ledgerEntries?: ReleaseLedgerEntry[];
  ledgerVerification?: LedgerVerificationResult;
}

export interface SimulatePathToGreenPayload {
  projectKey?: string;
  interventions?: SimulationIntervention[];
  demoMode?: boolean;
}

export interface SimulatePathToGreenResponse {
  optimalPlan: PathToGreenPlan;
  candidates: SimulationIntervention[];
  simulation: SimulationResult | null;
}

export interface PromoteShadowDependencyResponse {
  ok: boolean;
  sourceKey: string;
  targetKey: string;
  linkType: string;
}

export interface MacroReadinessPayload {
  projectKey: string;
  source: SnapshotSource;
  readiness: ReleaseReadiness;
  optimalPlan?: PathToGreenPlan;
  teams: string[];
}

export interface TopologyProjectNode {
  projectKey: string;
  score: number;
  verdict: ReleaseReadiness['verdict'];
  blockingCount: number;
  teams: string[];
  goals: string[];
  topBlocker?: string;
}

export interface TopologyEdgeItem {
  id: string;
  sourceIssue: string;
  targetIssue: string;
  sourceProject: string;
  targetProject: string;
  relationship: GraphDependencyEdge['relationship'];
  origin: 'explicit' | 'shadow';
  evidenceExcerpt?: string;
}

export interface TopologyDataPayload {
  source: SnapshotSource;
  projects: TopologyProjectNode[];
  edges: TopologyEdgeItem[];
  bottlenecks: OrgBottleneckEntry[];
  optimalPlansByProject: Record<string, PathToGreenPlan>;
}

export interface ProjectSettingsPayload {
  projectKey: string;
  ruleConfigs: RuleConfig[];
  mapping: ProjectMapping | null;
  globalSettings: GlobalSettings;
  gatePolicy?: GatePolicy;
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
  bottlenecks?: OrgBottleneckEntry[];
  shadowDependenciesCount?: number;
  siteUrl?: string;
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

async function requireProjectAdmin(projectKey: string): Promise<void> {
  if (!isValidProjectKey(projectKey)) throw new Error('Invalid Jira project key.');
  const response = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error('Could not verify Jira project administrator access.');
  const data = (await response.json()) as { permissions?: { ADMINISTER_PROJECTS?: { havePermission?: boolean } } };
  if (data.permissions?.ADMINISTER_PROJECTS?.havePermission !== true) {
    throw new Error('Only Jira project administrators can change Risk Radar settings.');
  }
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
  getDashboardExtras: (payload?: { projectKey?: string; demoMode?: boolean }) => DashboardExtras;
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
    gatePolicy?: Partial<GatePolicy>;
    recompute?: boolean;
  }) => { ok: boolean; snapshot?: DashboardSnapshot; refreshError?: string };
  recordReleasePassport: (payload: {
    projectKey?: string;
    fixVersion?: string;
    justification?: string;
  }) => { entry: ReleaseLedgerEntry; verification: LedgerVerificationResult };
  getEpicBlastRadius: (payload: { issueKey: string; projectKey?: string }) => BlastRadiusResult;
  getPortfolioOverview: () => PortfolioOverview;
  syncAllProjects: () => SyncAllProjectsResult;
  getIssueRiskContext: () => IssueRiskContext;
  getConfluencePageRiskContext: () => ConfluencePageRiskContext;
  simulatePathToGreen: (payload: SimulatePathToGreenPayload) => SimulatePathToGreenResponse;
  promoteShadowDependency: (payload: {
    sourceKey: string;
    targetKey: string;
    relationship?: string;
  }) => PromoteShadowDependencyResponse;
  runReleasePreMortem: (payload?: { projectKey?: string; demoMode?: boolean }) => ReleasePreMortemResult;
  auditConfluenceSpecDrift: (payload: { contentId: string; projectKey?: string }) => {
    pageId: string;
    pageTitle: string;
    versionNumber: number;
    daysSinceUpdate?: number;
    audit: SemanticSpecDriftResult;
  };
  appendConfluenceSpecSync: (payload: {
    contentId: string;
    summary: string;
    patchLines: string[];
  }) => { ok: boolean; pageId: string; newVersion: number };
  publishConfluenceRunbook: (payload: { projectKey: string; spaceKey?: string }) => {
    ok: boolean;
    pageId: string;
    title: string;
    url: string;
    aiPowered: boolean;
  };
  publishConfluencePassport: (payload: {
    projectKey: string;
    fixVersion?: string;
    justification?: string;
    spaceKey?: string;
  }) => {
    ok: boolean;
    pageId: string;
    title: string;
    url: string;
    ledgerEntry: ReleaseLedgerEntry;
    verification: LedgerVerificationResult;
    aiPowered: boolean;
  };
  getMacroReadiness: (payload?: { projectKey?: string }) => MacroReadinessPayload;
  getTopologyData: (payload?: { demoMode?: boolean }) => TopologyDataPayload;
};

function parseHttpsOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

function resolveOverviewSiteUrl(
  contextSiteUrl: unknown,
  snapshots: RiskSnapshot[],
): string | undefined {
  const fromContext = parseHttpsOrigin(contextSiteUrl);
  if (fromContext) return fromContext;

  for (const snapshot of snapshots) {
    for (const risk of snapshot.risks) {
      for (const ev of risk.evidence || []) {
        const origin = parseHttpsOrigin(ev.url);
        if (origin) return origin;
      }
    }
  }
  return undefined;
}

async function buildPortfolioOverview(contextSiteUrl?: unknown): Promise<PortfolioOverview> {
  const [liveSnapshots, discovered, mergedOrg] = await Promise.all([
    getAllRiskSnapshots(),
    discoverJiraProjects().catch(() => []),
    loadMergedOrgGraph().catch(() => ({
      projectKeys: [],
      epics: [],
      graphEdges: mockEdges as GraphDependencyEdge[],
      source: 'sample' as const,
    })),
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
  const bottlenecks =
    liveSnapshots.length > 0
      ? await computeOrgBottlenecks(liveSnapshots, mergedOrg.graphEdges).catch(() => [])
      : [];
  const shadowDependenciesCount = mergedOrg.graphEdges.filter((e) => e.origin === 'shadow').length;
  const siteUrl = resolveOverviewSiteUrl(contextSiteUrl, liveSnapshots);

  return {
    projects,
    discoveredUnsyncedProjects,
    averageReadiness,
    holdCount: projects.filter((p) => p.readiness.verdict === 'HOLD').length,
    cautionCount: projects.filter((p) => p.readiness.verdict === 'CAUTION').length,
    shipCount: projects.filter((p) => p.readiness.verdict === 'SHIP').length,
    bottlenecks,
    shadowDependenciesCount,
    siteUrl,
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
    return {
      epics: epics ?? [],
      graphEdges: graphEdges ?? [],
      teamworkGraph: teamworkGraph ?? undefined,
    };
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
    const source = resolved?.source ?? 'unsynced';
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
    const resolved = payload?.demoMode
      ? { snapshot: demoSnapshot, source: 'sample' as const }
      : await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    const activeProject = resolved?.snapshot.projectKey ?? projectKey;
    const source: SnapshotSource = resolved?.source ?? 'live';

    const [history, ruleConfigs, mappings, globalSettings, graphCtx, simCtx, mergedOrg, gatePolicy, ledgerEntries] =
      await Promise.all([
        getReadinessHistory(activeProject),
        getProjectRuleConfig(activeProject),
        getProjectMappings(),
        getGlobalSettings(),
        loadProjectGraphContext(activeProject, source),
        loadProjectSimulationContext(activeProject, source),
        resolved?.source === 'live' ? loadMergedOrgGraph(activeProject).catch(() => null) : null,
        getProjectGatePolicy(activeProject),
        getProjectLedger(activeProject, 25),
      ]);
    const ledgerVerification = verifyLedgerChain(ledgerEntries);

    const liveGraph = mergedOrg?.source === 'live' ? mergedOrg : null;
    const effectiveEpics = liveGraph?.epics.length ? liveGraph.epics : graphCtx.epics;
    const effectiveEdges = liveGraph?.graphEdges.length ? liveGraph.graphEdges : graphCtx.graphEdges;
    const effectiveTwg = liveGraph?.teamworkGraph ?? graphCtx.teamworkGraph;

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
          epics: effectiveEpics,
          graphEdges: effectiveEdges,
          risks: resolved?.snapshot.risks || [],
          teamworkGraph: effectiveTwg,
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
    const readiness =
      resolved?.snapshot.readiness ?? computeReleaseReadiness(resolved?.snapshot.risks || []);
    const candidates = extractCandidateInterventions(
      simCtx,
      resolved?.snapshot ?? makeEmptySnapshot(activeProject),
    );
    const optimalPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 4);
    const forecast = computeReleaseForecast({
      projectKey: activeProject,
      readiness,
      history,
      projectVersions: simCtx.projectVersions,
    });
    const shadowEdges = effectiveEdges.filter(
      (e) =>
        e.origin === 'shadow' &&
        (e.source.projectKey.toUpperCase() === activeProject ||
          e.target.projectKey.toUpperCase() === activeProject),
    );

    return {
      projectKey: activeProject,
      history,
      blastTargets,
      ruleConfigs,
      mapping,
      globalSettings,
      optimalPlan,
      candidates,
      forecast,
      shadowEdges,
      gatePolicy,
      ledgerEntries,
      ledgerVerification,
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
    const [ruleConfigs, mappings, globalSettings, gatePolicy] = await Promise.all([
      getProjectRuleConfig(projectKey),
      getProjectMappings(),
      getGlobalSettings(),
      getProjectGatePolicy(projectKey),
    ]);
    const mapping = mappings.find((m) => normalizeProjectKey(m.projectKey) === projectKey) ?? null;
    return { projectKey, ruleConfigs, mapping, globalSettings, gatePolicy };
  },
  saveProjectSettings: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const repository = payload.repository?.trim() || undefined;
    if (repository && !isValidBitbucketRepo(repository)) {
      throw new Error(`Invalid Bitbucket repository format: ${repository}`);
    }
    const spaceKeys = Array.from(new Set((payload.spaceKeys || []).map((s) => s.trim().toUpperCase()).filter(Boolean)));
    await requireProjectAdmin(projectKey);

    await setProjectRuleConfig(projectKey, payload.ruleConfigs || []);
    if (payload.gatePolicy) {
      await setProjectGatePolicy(projectKey, {
        ...payload.gatePolicy,
        overrideLabel: typeof payload.gatePolicy.overrideLabel === 'string'
          ? payload.gatePolicy.overrideLabel.trim().slice(0, 64)
          : undefined,
      });
    }

    const existing = await getProjectMappings();
    const filtered = existing.filter((m) => normalizeProjectKey(m.projectKey) !== projectKey);
    if (spaceKeys.length > 0 || repository) {
      filtered.push({
        projectKey,
        ...(spaceKeys.length > 0 ? { spaceKeys } : {}),
        ...(repository ? { repository } : {}),
      });
    }
    await setProjectMappings(filtered);

    if (payload.recompute !== false) {
      const cloudId = await extractCloudId(context);
      const outcome = await recomputeProject(projectKey, {
        forceFetch: true,
        useUserContext: true,
        cloudId,
      }).catch((error) => {
        console.warn(`Could not refresh ${projectKey} after saving settings:`, error);
        return null;
      });
      if (outcome?.ok && outcome.snapshot) {
        const userScoped = await applyUserRiskActions(outcome.snapshot, accountId);
        return { ok: true, snapshot: { ...userScoped, source: 'live' } };
      }
      return { ok: true, refreshError: outcome?.errors.jira || `Could not refresh project ${projectKey}.` };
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
    const contextSiteUrl = (context as { siteUrl?: string } | undefined)?.siteUrl;
    return buildPortfolioOverview(contextSiteUrl);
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

    const overview = await buildPortfolioOverview((context as { siteUrl?: string } | undefined)?.siteUrl);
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
    const [graphCtx, mergedOrg, allLiveSnapshots] = await Promise.all([
      loadProjectGraphContext(userScoped.projectKey, source),
      loadMergedOrgGraph(userScoped.projectKey).catch(() => null),
      getAllRiskSnapshots().catch(() => []),
    ]);

    const effectiveEpics = mergedOrg && mergedOrg.epics.length > 0 ? mergedOrg.epics : graphCtx.epics;
    const effectiveEdges =
      mergedOrg && mergedOrg.graphEdges.length > 0 ? mergedOrg.graphEdges : graphCtx.graphEdges;
    const effectiveTwg = mergedOrg?.teamworkGraph ?? graphCtx.teamworkGraph;

    const allMonitoredRisks =
      allLiveSnapshots.length > 0
        ? allLiveSnapshots.flatMap((s) => s.risks)
        : userScoped.risks;

    const relatedRisks = issueKey
      ? allMonitoredRisks.filter(
          (risk) =>
            risk.affectedEpics.some((k) => k.toUpperCase() === issueKey) ||
            risk.evidence.some((e) => e.id.toUpperCase() === issueKey),
        )
      : userScoped.risks;

    let blastRadius =
      issueKey && isValidIssueKey(issueKey)
        ? analyzeBlastRadius({
            issueKey,
            epics: effectiveEpics,
            graphEdges: effectiveEdges,
            risks: allMonitoredRisks,
            teamworkGraph: effectiveTwg,
          })
        : null;

    if (blastRadius && issueKey) {
      const targetSnapshots =
        allLiveSnapshots.length > 0
          ? allLiveSnapshots.filter((s) =>
              blastRadius!.affectedProjects.includes(s.projectKey.toUpperCase()) ||
              s.projectKey.toUpperCase() === userScoped.projectKey.toUpperCase(),
            )
          : [snapshot];
      const projectContexts = await Promise.all(
        targetSnapshots.slice(0, 6).map(async (snap) => ({
          projectKey: snap.projectKey,
          context: await loadProjectSimulationContext(snap.projectKey, source),
          baselineSnapshot: snap,
        })),
      );
      const leverage = await computeIssueLeverage(issueKey, projectContexts).catch(() => []);
      if (leverage.length > 0) {
        blastRadius = { ...blastRadius, crossProjectLeverage: leverage };
      }
    }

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

    if (/^\d+$/.test(contentId)) {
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
  simulatePathToGreen: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const resolved = payload?.demoMode
      ? { snapshot: demoSnapshot, source: 'sample' as const }
      : await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    if (!resolved) throw new Error(`Sync project ${projectKey} before simulating release readiness.`);
    const { snapshot: baseSnapshot, source } = resolved;
    const simCtx = await loadProjectSimulationContext(baseSnapshot.projectKey, source);
    const candidates = extractCandidateInterventions(simCtx, baseSnapshot);
    const optimalPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 4);
    const selected = Array.isArray(payload?.interventions) ? payload.interventions : [];
    const simulation =
      selected.length > 0 ? await simulateScenario(simCtx, selected, baseSnapshot) : null;

    return {
      optimalPlan,
      candidates,
      simulation,
    };
  },
  promoteShadowDependency: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const sourceKey = typeof payload?.sourceKey === 'string' ? payload.sourceKey.trim().toUpperCase() : '';
    const targetKey = typeof payload?.targetKey === 'string' ? payload.targetKey.trim().toUpperCase() : '';
    if (!isValidIssueKey(sourceKey) || !isValidIssueKey(targetKey)) {
      throw new Error('Invalid source or target Jira issue key.');
    }
    if (sourceKey === targetKey) {
      throw new Error('Source and target Jira issue keys must differ.');
    }

    const typesResponse = await api.asUser().requestJira(route`/rest/api/3/issueLinkType`, {
      headers: { Accept: 'application/json' },
    });
    if (!typesResponse.ok) {
      throw new Error(`Failed to fetch Jira link types (HTTP ${typesResponse.status}).`);
    }
    const typesData = (await typesResponse.json()) as {
      issueLinkTypes?: Array<{ name?: string; inward?: string; outward?: string }>;
    };
    const linkTypes = typesData.issueLinkTypes || [];
    const desired = (payload?.relationship || 'blocks').toLowerCase();
    const chosen =
      linkTypes.find((t) => (t.name || '').toLowerCase().includes(desired)) ||
      linkTypes.find((t) => (t.name || '').toLowerCase().includes('block')) ||
      linkTypes.find((t) => (t.name || '').toLowerCase().includes('depend')) ||
      linkTypes.find((t) => (t.name || '').toLowerCase().includes('relat')) ||
      linkTypes[0];

    if (!chosen?.name) {
      throw new Error('No Jira issue link types available on this site.');
    }

    // Jira's "Blocks" link: outwardIssue ("blocks") -> inwardIssue ("is blocked by").
    // For "sourceKey depends_on targetKey", targetKey is the blocker (outward) and sourceKey is blocked (inward).
    const isBlockerSource = desired === 'blocks';
    const linkRes = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: chosen.name },
        outwardIssue: { key: isBlockerSource ? sourceKey : targetKey },
        inwardIssue: { key: isBlockerSource ? targetKey : sourceKey },
      }),
    });

    if (!linkRes.ok) {
      const text = await linkRes.text();
      throw new Error(`Failed to create Jira link (HTTP ${linkRes.status}): ${text}`);
    }

    return {
      ok: true,
      sourceKey,
      targetKey,
      linkType: chosen.name,
    };
  },
  recordReleasePassport: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    if (!resolved) throw new Error(`Sync project ${projectKey} before recording a release passport.`);
    const { snapshot, source } = resolved;
    const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
    const blockingRiskIds = snapshot.risks
      .filter((r) => r.severity === 'critical' || r.severity === 'high')
      .slice(0, 10)
      .map((r) => r.id);

    const entry = await appendLedgerEntry({
      projectKey: snapshot.projectKey,
      eventType: 'RELEASE_PASSPORT',
      score: readiness.score,
      verdict: readiness.verdict,
      actorAccountId: accountId,
      fixVersion: payload?.fixVersion || 'current',
      justification:
        payload?.justification?.trim() ||
        `Release Passport recorded at ${readiness.verdict} (${readiness.score}/100) using ${source} data.`,
      blockingRiskIds,
    });
    const allEntries = await getProjectLedger(snapshot.projectKey, 25);
    const verification = verifyLedgerChain(allEntries);
    return { entry, verification };
  },
  runReleasePreMortem: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    const resolved = payload?.demoMode
      ? { snapshot: demoSnapshot, source: 'sample' as const }
      : await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    if (!resolved) throw new Error(`Sync project ${projectKey} before running a release pre-mortem.`);
    const { snapshot, source } = resolved;
    const [simCtx, merged] = await Promise.all([
      loadProjectSimulationContext(snapshot.projectKey, source),
      source === 'live' ? loadMergedOrgGraph(snapshot.projectKey).catch(() => null) : null,
    ]);
    const optimalPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 4);
    const shadowEdges = (merged?.source === 'live' ? merged.graphEdges : simCtx.graphEdges).filter((e) => e.origin === 'shadow');
    return generateReleasePreMortem({
      projectKey: snapshot.projectKey,
      snapshot,
      shadowEdges,
      optimalPlan,
    });
  },
  auditConfluenceSpecDrift: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const contentId = String(payload?.contentId || '').trim();
    if (!/^\d+$/.test(contentId)) {
      throw new Error('Valid numeric Confluence contentId is required.');
    }
    return auditConfluencePageDrift({
      contentId,
      projectKey: payload?.projectKey,
    });
  },
  appendConfluenceSpecSync: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const contentId = String(payload?.contentId || '').trim();
    if (!/^\d+$/.test(contentId)) {
      throw new Error('Valid numeric Confluence contentId is required.');
    }
    return appendSpecSyncPatch({
      contentId,
      summary: payload.summary,
      patchLines: payload.patchLines || [],
    });
  },
  publishConfluenceRunbook: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    return publishRunbookDraft({ projectKey, spaceKey: payload?.spaceKey });
  },
  publishConfluencePassport: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload) ?? 'PLAT';
    return publishSignedReleasePassport({
      projectKey,
      fixVersion: payload?.fixVersion,
      justification: payload?.justification,
      spaceKey: payload?.spaceKey,
      actorAccountId: accountId,
    });
  },
  getMacroReadiness: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const requested = typeof payload?.projectKey === 'string' ? payload.projectKey.trim() : '';
    const resolved = await resolveLiveOrSampleSnapshot(requested || undefined, {
      allowSampleFallback: true,
    });
    if (!resolved) throw new Error(`No Risk Radar snapshot found for ${requested}. Sync the project in Jira first.`);
    const { snapshot, source } = resolved;
    const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
    const simCtx = await loadProjectSimulationContext(snapshot.projectKey, source);
    const optimalPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 3);
    return {
      projectKey: snapshot.projectKey,
      source,
      readiness,
      optimalPlan,
      teams: (snapshot.teamworkGraph?.teams || []).map((t) => t.displayName),
    };
  },
  getTopologyData: async ({ context, payload }) => {
    requireAccountId(context.accountId);
    const useDemo = Boolean(payload?.demoMode);
    const liveSnapshots = useDemo ? [] : await getAllRiskSnapshots().catch(() => []);
    const merged = liveSnapshots.length === 0
      ? {
          projectKeys: ['PLATFORM', 'MOBILE', 'PAYMENTS'],
          epics: [],
          graphEdges: mockEdges as GraphDependencyEdge[],
          teamworkGraph: undefined,
          source: 'sample' as const,
        }
      : await loadMergedOrgGraph();

    const snapshots = liveSnapshots.length > 0 ? liveSnapshots : [demoSnapshot];
    const source: SnapshotSource = liveSnapshots.length > 0 && !useDemo ? 'live' : 'sample';

    const projectsMap = new Map<string, TopologyProjectNode>();
    for (const snap of snapshots) {
      const readiness = snap.readiness ?? computeReleaseReadiness(snap.risks);
      projectsMap.set(snap.projectKey.toUpperCase(), {
        projectKey: snap.projectKey.toUpperCase(),
        score: readiness.score,
        verdict: readiness.verdict,
        blockingCount: readiness.blockingCount,
        teams: (snap.teamworkGraph?.teams || []).map((t) => t.displayName),
        goals: merged.teamworkGraph?.projectGoals?.[snap.projectKey.toUpperCase()] || [],
        topBlocker: readiness.topReasons[0],
      });
    }

    const edges: TopologyEdgeItem[] = [];
    const graphEdges = merged.source === source ? merged.graphEdges : [];
    for (const edge of graphEdges) {
      if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
      const sourceProject = edge.source.projectKey.toUpperCase();
      const targetProject = edge.target.projectKey.toUpperCase();
      for (const proj of [sourceProject, targetProject]) {
        if (!projectsMap.has(proj)) {
          projectsMap.set(proj, {
            projectKey: proj,
            score: 75,
            verdict: 'CAUTION',
            blockingCount: 1,
            teams: (merged.teamworkGraph?.teamsBySpace?.[proj] || []).map((t) => t.displayName),
            goals: merged.teamworkGraph?.projectGoals?.[proj] || [],
          });
        }
      }
      edges.push({
        id: `${edge.source.id}->${edge.target.id}:${edge.relationship}`,
        sourceIssue: edge.source.id.toUpperCase(),
        targetIssue: edge.target.id.toUpperCase(),
        sourceProject,
        targetProject,
        relationship: edge.relationship,
        origin: edge.origin === 'shadow' ? 'shadow' : 'explicit',
        ...(edge.evidenceExcerpt ? { evidenceExcerpt: edge.evidenceExcerpt } : {}),
      });
    }

    const prioritizedSnapshots = [...snapshots].sort((a, b) => {
      const scoreA = (a.readiness ?? computeReleaseReadiness(a.risks)).score;
      const scoreB = (b.readiness ?? computeReleaseReadiness(b.risks)).score;
      return scoreA - scoreB || a.projectKey.localeCompare(b.projectKey);
    });

    const optimalPlansByProject: Record<string, PathToGreenPlan> = {};
    await Promise.all(
      prioritizedSnapshots.slice(0, 6).map(async (snap) => {
        try {
          const simCtx = await loadProjectSimulationContext(snap.projectKey, source);
          optimalPlansByProject[snap.projectKey.toUpperCase()] = await computeOptimalPathToGreen(
            simCtx,
            'SHIP',
            3,
          );
        } catch (err) {
          console.warn(
            `Skipped Path-to-Green calculation for ${snap.projectKey}:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      }),
    );

    const bottlenecks =
      liveSnapshots.length > 0 && !useDemo
        ? await computeOrgBottlenecks(liveSnapshots, graphEdges).catch(() => [])
        : [];

    return {
      source,
      projects: Array.from(projectsMap.values()).sort((a, b) => a.score - b.score),
      edges,
      bottlenecks,
      optimalPlansByProject,
    };
  },
});
