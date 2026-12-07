/**
 * @fileoverview Bidirectional Merged Cross-Project Org Graph & Simulation Context Loader.
 * Unifies cached Jira, Confluence, Bitbucket, and Teamwork Graph contexts across synced projects
 * so upstream blockers see downstream leverage and webhook updates propagate across project boundaries.
 */
import mockDeployments from '../../fixtures/bitbucket-deployments.json';
import mockPages from '../../fixtures/confluence-pages.json';
import mockEdges from '../../fixtures/graph-edges.json';
import mockEpics from '../../fixtures/jira-epics.json';
import { getCachedSource, normalizeProjectKey } from '../functions/ingestion/shared';
import { emptyTeamworkGraphContext } from '../functions/ingestion/teamworkGraph';
import type { RiskContext } from '../risk/engine';
import { computeIssueLeverage } from '../risk/simulator';
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
  JiraProjectVersion,
  OrgBottleneckEntry,
  RiskSnapshot,
  TeamworkGraphContext,
} from '../types';
import { listLiveProjectKeys, type SnapshotSource } from './liveSnapshots';
import { getConfiguredProjects, getProjectMappings, getProjectRuleConfig } from './riskConfig';
import { getAllRiskSnapshots, getRiskSnapshot } from './riskSnapshots';

const MAX_MERGED_PROJECTS = 12;

function normalizeMockEpics(): JiraEpic[] {
  return (
    mockEpics as Array<Omit<JiraEpic, 'assignee'> & { assignee: JiraEpic['assignee'] | null }>
  ).map((epic) => ({ ...epic, assignee: epic.assignee ?? undefined }));
}

function mergeTeamworkGraphs(contexts: TeamworkGraphContext[]): TeamworkGraphContext | undefined {
  const valid = contexts.filter((ctx) => ctx && ctx.available);
  if (valid.length === 0) return undefined;

  const merged = emptyTeamworkGraphContext(true);
  for (const ctx of valid) {
    for (const [spaceKey, teams] of Object.entries(ctx.teamsBySpace || {})) {
      const existing = merged.teamsBySpace[spaceKey] || [];
      const seen = new Set(existing.map((t) => t.teamId));
      merged.teamsBySpace[spaceKey] = [
        ...existing,
        ...teams.filter((t) => !seen.has(t.teamId)),
      ];
    }
    for (const [teamAri, spaces] of Object.entries(ctx.spacesByTeam || {})) {
      merged.spacesByTeam[teamAri] = Array.from(
        new Set([...(merged.spacesByTeam[teamAri] || []), ...spaces]),
      );
    }
    Object.assign(merged.pageOwners, ctx.pageOwners || {});
    Object.assign(merged.userWorkload || {}, ctx.userWorkload || {});
    Object.assign(merged.projectGoals || {}, ctx.projectGoals || {});
    Object.assign(merged.teamMembersByTeam || {}, ctx.teamMembersByTeam || {});

    const seenPrIds = new Set(merged.linkedPullRequests.map((p) => `${p.issueKey}:${p.id}`));
    for (const pr of ctx.linkedPullRequests || []) {
      const k = `${pr.issueKey}:${pr.id}`;
      if (!seenPrIds.has(k)) {
        seenPrIds.add(k);
        merged.linkedPullRequests.push(pr);
      }
    }
  }
  return merged;
}

/**
 * Loads a ready-to-run `RiskContext` for counterfactual Path-to-Green simulations.
 */
export async function loadProjectSimulationContext(
  projectKeyInput: string,
  source: SnapshotSource,
): Promise<RiskContext> {
  const projectKey = normalizeProjectKey(projectKeyInput);
  const [ruleConfigs, mappings, previousSnapshot] = await Promise.all([
    getProjectRuleConfig(projectKey),
    getProjectMappings(),
    source === 'live' ? getRiskSnapshot(projectKey) : Promise.resolve(null),
  ]);

  const ruleConfigMap = new Map(ruleConfigs.map((c) => [c.ruleId, c]));
  const projectRepoMap: Record<string, string> = {};
  const projectSpaceMap: Record<string, string[]> = {};
  for (const mapping of mappings) {
    if (mapping.repository) projectRepoMap[mapping.projectKey] = mapping.repository;
    if (mapping.spaceKeys?.length) projectSpaceMap[mapping.projectKey] = mapping.spaceKeys;
  }

  if (source === 'live') {
    const [epics, pages, deployments, graphEdges, projectVersions, teamworkGraph] =
      await Promise.all([
        getCachedSource<JiraEpic[]>('jira-epics', projectKey),
        getCachedSource<ConfluencePage[]>('confluence-pages', projectKey),
        getCachedSource<BitbucketDeployment[]>('bitbucket-deployments', projectKey),
        getCachedSource<GraphDependencyEdge[]>('graph-edges', projectKey),
        getCachedSource<JiraProjectVersion[]>('project-versions', projectKey),
        getCachedSource<TeamworkGraphContext>('twg-context', projectKey),
      ]);

    if (epics || graphEdges) {
      return {
        projectKey,
        epics: epics || [],
        pages: pages || [],
        deployments: deployments || [],
        graphEdges: graphEdges || [],
        ruleConfigs: ruleConfigMap,
        projectRepoMap,
        projectSpaceMap,
        projectVersions: projectVersions || [],
        teamworkGraph: teamworkGraph || emptyTeamworkGraphContext(false),
        previousSnapshot,
      };
    }
  }

  return {
    projectKey,
    epics: normalizeMockEpics(),
    pages: mockPages as ConfluencePage[],
    deployments: mockDeployments as BitbucketDeployment[],
    graphEdges: mockEdges as GraphDependencyEdge[],
    ruleConfigs: ruleConfigMap,
    projectRepoMap,
    projectSpaceMap,
    projectVersions: [],
  };
}

export interface MergedOrgGraph {
  projectKeys: string[];
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  teamworkGraph?: TeamworkGraphContext;
  source: SnapshotSource;
}

/**
 * Merges cached Jira epics, dependency edges (explicit + shadow), and TWG contexts across synced projects.
 */
export async function loadMergedOrgGraph(preferredProjectKey?: string): Promise<MergedOrgGraph> {
  const [liveKeys, configuredKeys] = await Promise.all([
    listLiveProjectKeys().catch(() => []),
    getConfiguredProjects().catch(() => []),
  ]);

  const candidateProjects = Array.from(
    new Set(
      [
        ...(preferredProjectKey ? [normalizeProjectKey(preferredProjectKey)] : []),
        ...liveKeys,
        ...configuredKeys,
      ].filter(Boolean),
    ),
  ).slice(0, MAX_MERGED_PROJECTS);

  if (candidateProjects.length === 0) {
    return {
      projectKeys: ['PLATFORM'],
      epics: normalizeMockEpics(),
      graphEdges: mockEdges as GraphDependencyEdge[],
      source: 'sample',
    };
  }

  const perProject = await Promise.all(
    candidateProjects.map(async (key) => {
      const [epics, edges, twg] = await Promise.all([
        getCachedSource<JiraEpic[]>('jira-epics', key),
        getCachedSource<GraphDependencyEdge[]>('graph-edges', key),
        getCachedSource<TeamworkGraphContext>('twg-context', key),
      ]);
      return { key, epics: epics || [], edges: edges || [], twg };
    }),
  );

  const epicMap = new Map<string, JiraEpic>();
  const edgeMap = new Map<string, GraphDependencyEdge>();
  const twgList: TeamworkGraphContext[] = [];
  const activeProjects: string[] = [];

  for (const entry of perProject) {
    if (entry.epics.length > 0 || entry.edges.length > 0) {
      activeProjects.push(entry.key);
    }
    for (const epic of entry.epics) {
      if (!epicMap.has(epic.key.toUpperCase())) {
        epicMap.set(epic.key.toUpperCase(), epic);
      }
    }
    for (const edge of entry.edges) {
      const edgeId = `${edge.source.id.toUpperCase()}->${edge.target.id.toUpperCase()}:${edge.relationship}`;
      const existing = edgeMap.get(edgeId);
      if (!existing || (existing.origin === 'shadow' && edge.origin !== 'shadow')) {
        edgeMap.set(edgeId, edge);
      }
    }
    if (entry.twg) {
      twgList.push(entry.twg);
    }
  }

  if (epicMap.size === 0 && edgeMap.size === 0) {
    return {
      projectKeys: ['PLATFORM'],
      epics: normalizeMockEpics(),
      graphEdges: mockEdges as GraphDependencyEdge[],
      source: 'sample',
    };
  }

  return {
    projectKeys: activeProjects,
    epics: Array.from(epicMap.values()),
    graphEdges: Array.from(edgeMap.values()),
    teamworkGraph: mergeTeamworkGraphs(twgList),
    source: 'live',
  };
}

/**
 * Finds other monitored projects impacted downstream by `issueKey` for cross-project webhook fan-out.
 */
export async function findProjectsImpactedByIssue(issueKeyInput: string): Promise<string[]> {
  const issueKey = issueKeyInput.trim().toUpperCase();
  const sourceProject = issueKey.split('-')[0];
  if (!issueKey || !sourceProject) return [];

  const merged = await loadMergedOrgGraph(sourceProject);
  const impacted = new Set<string>();

  for (const edge of merged.graphEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    const src = edge.source.id.toUpperCase();
    const tgt = edge.target.id.toUpperCase();

    if (edge.relationship === 'blocks' && src === issueKey) {
      const tgtProj = tgt.split('-')[0];
      if (tgtProj && tgtProj !== sourceProject) impacted.add(tgtProj);
    } else if (edge.relationship === 'depends_on' && tgt === issueKey) {
      const srcProj = src.split('-')[0];
      if (srcProj && srcProj !== sourceProject) impacted.add(srcProj);
    }
  }

  return Array.from(impacted).slice(0, 3);
}

/**
 * Ranks blocking projects across the org portfolio with explicit/shadow chain counts and top blocker leverage.
 */
export async function computeOrgBottlenecks(
  snapshots: RiskSnapshot[],
  mergedEdges: GraphDependencyEdge[],
): Promise<OrgBottleneckEntry[]> {
  const blockedByBlockerProject = new Map<
    string,
    { blockedProjects: Set<string>; explicitChains: number; shadowChains: number; blockerCounts: Map<string, number> }
  >();

  for (const edge of mergedEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    let blockerId = '';
    let waiterId = '';
    if (edge.relationship === 'blocks') {
      blockerId = edge.source.id.toUpperCase();
      waiterId = edge.target.id.toUpperCase();
    } else if (edge.relationship === 'depends_on') {
      blockerId = edge.target.id.toUpperCase();
      waiterId = edge.source.id.toUpperCase();
    } else {
      continue;
    }

    const blockerProject = blockerId.split('-')[0];
    const waiterProject = waiterId.split('-')[0];
    if (!blockerProject || !waiterProject || blockerProject === waiterProject) continue;

    const entry = blockedByBlockerProject.get(blockerProject) ?? {
      blockedProjects: new Set<string>(),
      explicitChains: 0,
      shadowChains: 0,
      blockerCounts: new Map<string, number>(),
    };
    entry.blockedProjects.add(waiterProject);
    if (edge.origin === 'shadow') entry.shadowChains++;
    else entry.explicitChains++;
    entry.blockerCounts.set(blockerId, (entry.blockerCounts.get(blockerId) ?? 0) + 1);
    blockedByBlockerProject.set(blockerProject, entry);
  }

  const snapshotProjects = snapshots.slice(0, 6);
  const contextsByProject = await Promise.all(
    snapshotProjects.map(async (snap) => ({
      projectKey: snap.projectKey,
      context: await loadProjectSimulationContext(snap.projectKey, 'live'),
      baselineSnapshot: snap,
    })),
  );

  const ranked = Array.from(blockedByBlockerProject.entries())
    .map(([projectKey, data]) => {
      const topBlockerKey = Array.from(data.blockerCounts.entries()).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      )[0]?.[0];
      return {
        projectKey,
        blockedProjects: Array.from(data.blockedProjects).sort(),
        explicitChains: data.explicitChains,
        shadowChains: data.shadowChains,
        topBlockerKey,
      };
    })
    .sort(
      (a, b) =>
        b.blockedProjects.length - a.blockedProjects.length ||
        b.explicitChains + b.shadowChains - (a.explicitChains + a.shadowChains),
    )
    .slice(0, 5);

  const results: OrgBottleneckEntry[] = [];
  for (const item of ranked) {
    let topBlockerLeveragePts: number | undefined;
    if (item.topBlockerKey && contextsByProject.length > 0) {
      const impacts = await computeIssueLeverage(item.topBlockerKey, contextsByProject);
      const totalGain = impacts.reduce((sum, imp) => sum + imp.scoreDelta, 0);
      if (totalGain > 0) topBlockerLeveragePts = totalGain;
    }
    results.push({
      ...item,
      ...(topBlockerLeveragePts !== undefined ? { topBlockerLeveragePts } : {}),
    });
  }

  return results;
}

export async function getAllSnapshotsSafe(): Promise<RiskSnapshot[]> {
  return getAllRiskSnapshots().catch(() => []);
}
