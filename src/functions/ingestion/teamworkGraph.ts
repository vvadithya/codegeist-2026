/**
 * @fileoverview Atlassian Teamwork Graph API client (`api.asUser().requestTeamworkGraph`).
 * Queries curated GraphQL fields for owning Atlassian Teams, related spaces, page owners,
 * and linked external deployments/PRs, with KV caching for background triggers.
 */
import api from '@forge/api';
import type {
  BitbucketDeployment,
  ConfluencePage,
  JiraEpic,
  TeamworkGraphContext,
  TeamworkGraphPullRequest,
  TeamworkGraphTeam,
} from '../../types';
import { getCachedSource, normalizeProjectKey, setCachedSource } from './shared';

export interface TeamworkGraphFetchParams {
  projectKey: string;
  cloudId?: string;
  jiraProjectId?: string;
  confluenceSpaceIds?: Record<string, string>;
  epics: JiraEpic[];
  pages: ConfluencePage[];
  useUserContext?: boolean;
}

const TEAMS_BY_SPACE_QUERY = `
  query RiskRadarTeamsBySpace($spaceAri: ID!) {
    atlassianTeamsBySpace(spaceAri: $spaceAri) {
      teamAri
      displayName
    }
  }
`;

const SPACES_BY_TEAM_QUERY = `
  query RiskRadarSpacesByTeam($teamAri: ID!) {
    spacesByAtlassianTeam(teamAri: $teamAri) {
      spaceAri
      spaceName
      spaceKey
      productType
    }
  }
`;

const PAGE_OWNERS_QUERY = `
  query RiskRadarPageOwners($id: ID!) {
    confluencePageOwners(id: $id) {
      accountId
      displayName
      name
    }
  }
`;

interface WorkItemLinksPayload {
  jiraWorkItemLinkedExternalDeployments?: Array<{
    id?: string;
    environment?: string;
    state?: string;
    version?: string;
    completedAt?: string;
    url?: string;
    repository?: string;
  }>;
  jiraWorkItemLinkedExternalPullRequests?: Array<{
    id?: string;
    title?: string;
    url?: string;
    status?: string;
    repository?: string;
  }>;
}

const WORK_ITEM_LINKS_QUERY = `
  query RiskRadarWorkItemLinks($workItemAri: ID!) {
    jiraWorkItemLinkedExternalDeployments(workItemAri: $workItemAri) {
      id
      environment
      state
      version
      completedAt
      url
      repository
    }
    jiraWorkItemLinkedExternalPullRequests(workItemAri: $workItemAri) {
      id
      title
      url
      status
      repository
    }
  }
`;

const WORK_ITEM_LINKS_BY_ID_QUERY = `
  query RiskRadarWorkItemLinksById($id: ID!) {
    jiraWorkItemLinkedExternalDeployments(id: $id) {
      id
      environment
      state
      version
      completedAt
      url
      repository
    }
    jiraWorkItemLinkedExternalPullRequests(id: $id) {
      id
      title
      url
      status
      repository
    }
  }
`;

export function emptyTeamworkGraphContext(available = false): TeamworkGraphContext {
  return {
    available,
    queriedAt: new Date().toISOString(),
    teamsBySpace: {},
    spacesByTeam: {},
    pageOwners: {},
    linkedDeployments: [],
    linkedPullRequests: [],
  };
}

/**
 * Fetches Teamwork Graph organizational context via `api.asUser().requestTeamworkGraph`,
 * falling back to cached KV context during background `asApp()` triggers.
 */
export async function fetchTeamworkGraphContext(
  params: TeamworkGraphFetchParams,
): Promise<TeamworkGraphContext> {
  const projectKey = normalizeProjectKey(params.projectKey);
  const cached = await getCachedSource<TeamworkGraphContext>('twg-context', projectKey);

  if (!params.useUserContext) {
    return cached ?? emptyTeamworkGraphContext(false);
  }

  const userApi = typeof api?.asUser === 'function' ? api.asUser() : undefined;
  const requester = userApi && 'requestTeamworkGraph' in userApi
    ? userApi.requestTeamworkGraph.bind(userApi)
    : undefined;

  if (!requester) {
    return cached ?? emptyTeamworkGraphContext(false);
  }

  const context = emptyTeamworkGraphContext(false);
  let anyQuerySucceeded = false;
  const discoveredTeamAris = new Map<string, TeamworkGraphTeam>();

  const spaceAris: Array<{ spaceKey: string; ari: string }> = [];
  if (params.cloudId && params.jiraProjectId) {
    spaceAris.push({
      spaceKey: projectKey,
      ari: `ari:cloud:jira:${params.cloudId}:project/${params.jiraProjectId}`,
    });
  }
  for (const [spaceKey, spaceId] of Object.entries(params.confluenceSpaceIds || {})) {
    if (params.cloudId && spaceId) {
      spaceAris.push({
        spaceKey: normalizeProjectKey(spaceKey),
        ari: `ari:cloud:confluence:${params.cloudId}:space/${spaceId}`,
      });
    }
  }

  // 1. Discover Atlassian Teams owning the Jira project and Confluence spaces.
  for (const { spaceKey, ari } of spaceAris.slice(0, 6)) {
    const res = await runTwgQuery<{
      atlassianTeamsBySpace?: Array<{ teamAri?: string; id?: string; displayName?: string }>;
    }>(requester, TEAMS_BY_SPACE_QUERY, { spaceAri: ari });
    if (res.ok) {
      anyQuerySucceeded = true;
      const teams = (res.data?.atlassianTeamsBySpace || [])
        .filter((t) => Boolean(t.teamAri || t.id))
        .map((t) => ({
          teamId: String(t.teamAri || t.id),
          displayName: t.displayName || String(t.teamAri || t.id),
          spaceKeys: [spaceKey],
        }));
      if (teams.length > 0) {
        context.teamsBySpace[spaceKey] = teams;
        for (const team of teams) {
          discoveredTeamAris.set(team.teamId, team);
        }
      }
    }
  }

  // 2. Discover related spaces owned by each team.
  for (const [teamAri] of Array.from(discoveredTeamAris.entries()).slice(0, 4)) {
    const res = await runTwgQuery<{
      spacesByAtlassianTeam?: Array<{ spaceKey?: string; spaceName?: string; spaceAri?: string }>;
    }>(requester, SPACES_BY_TEAM_QUERY, { teamAri });
    if (res.ok) {
      anyQuerySucceeded = true;
      const spaceKeys = (res.data?.spacesByAtlassianTeam || [])
        .map((s) => s.spaceKey || s.spaceName || '')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      if (spaceKeys.length > 0) {
        context.spacesByTeam[teamAri] = Array.from(new Set(spaceKeys));
      }
    }
  }

  // 3. Resolve Confluence spec/runbook page owners.
  if (params.cloudId) {
    for (const page of params.pages.slice(0, 8)) {
      const pageAri = `ari:cloud:confluence:${params.cloudId}:page/${page.id}`;
      const res = await runTwgQuery<{
        confluencePageOwners?: Array<{ accountId?: string; displayName?: string; name?: string }>;
      }>(requester, PAGE_OWNERS_QUERY, { id: pageAri });
      if (res.ok) {
        anyQuerySucceeded = true;
        const owner = res.data?.confluencePageOwners?.[0];
        if (owner && (owner.displayName || owner.name || owner.accountId)) {
          context.pageOwners[page.id] = {
            ...(owner.accountId ? { accountId: owner.accountId } : {}),
            displayName: owner.displayName || owner.name || owner.accountId || 'Owner',
          };
        }
      }
    }

    // 4. Fetch linked external deployments & pull requests on active epics.
    const activeEpics = params.epics.slice(0, 8);
    for (const epic of activeEpics) {
      const issueId = typeof epic.customFields.issueId === 'string' ? epic.customFields.issueId : '';
      if (!issueId) continue;
      const workItemAri = `ari:cloud:jira:${params.cloudId}:issue/${issueId}`;
      let res = await runTwgQuery<WorkItemLinksPayload>(requester, WORK_ITEM_LINKS_QUERY, { workItemAri });
      if (!res.ok) {
        res = await runTwgQuery<WorkItemLinksPayload>(requester, WORK_ITEM_LINKS_BY_ID_QUERY, { id: workItemAri });
      }

      if (res.ok) {
        anyQuerySucceeded = true;
        for (const dep of res.data?.jiraWorkItemLinkedExternalDeployments || []) {
          if (!dep.id) continue;
          const deployment: BitbucketDeployment = {
            id: dep.id,
            environment: dep.environment || 'PROD',
            version: dep.version || 'unknown',
            status: normalizeDepState(dep.state),
            completedAt: dep.completedAt || new Date().toISOString(),
            repository: dep.repository || `${projectKey.toLowerCase()}/service`,
            commitHash: '',
            ...(dep.url ? { url: dep.url } : {}),
          };
          context.linkedDeployments.push(deployment);
        }
        for (const pr of res.data?.jiraWorkItemLinkedExternalPullRequests || []) {
          if (!pr.id || !pr.url) continue;
          const pullRequest: TeamworkGraphPullRequest = {
            issueKey: epic.key,
            id: pr.id,
            title: pr.title || pr.id,
            url: pr.url,
            status: pr.status,
            repository: pr.repository,
          };
          context.linkedPullRequests.push(pullRequest);
        }
      }
    }
  }

  context.available = anyQuerySucceeded;
  console.info(
    `[RiskRadar] twg ${JSON.stringify({
      projectKey,
      hasCloudId: Boolean(params.cloudId),
      spaceArisCount: spaceAris.length,
      available: context.available,
      teamsCount: discoveredTeamAris.size,
      pageOwnersCount: Object.keys(context.pageOwners).length,
      linkedPrCount: context.linkedPullRequests.length,
      linkedDepCount: context.linkedDeployments.length,
    })}`,
  );
  if (anyQuerySucceeded) {
    await setCachedSource('twg-context', projectKey, context as unknown as Record<string, unknown>);
    return context;
  }

  return cached ?? context;
}

type TwgRequester = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<{ ok?: boolean; status?: number; json?: () => Promise<unknown>; data?: unknown; errors?: unknown[] }>;

async function runTwgQuery<T>(
  requester: TwgRequester,
  query: string,
  variables: Record<string, unknown>,
): Promise<{ ok: boolean; data?: T }> {
  try {
    const raw = await requester(query, variables);
    if (raw && typeof raw.json === 'function') {
      if (raw.ok === false) {
        console.warn(`[RiskRadar] TWG HTTP ${raw.status ?? 'error'} for ${query.slice(0, 60).trim()}`);
        return { ok: false };
      }
      const body = (await raw.json()) as { data?: T; errors?: unknown[] };
      if (!body || (Array.isArray(body.errors) && body.errors.length > 0 && !body.data)) {
        console.warn('[RiskRadar] TWG GraphQL error:', JSON.stringify(body?.errors?.slice(0, 2) || 'empty body'));
        return { ok: false };
      }
      return { ok: true, data: body.data };
    }
    if (raw && 'data' in raw) {
      if (Array.isArray(raw.errors) && raw.errors.length > 0 && !raw.data) {
        console.warn('[RiskRadar] TWG GraphQL error:', JSON.stringify(raw.errors.slice(0, 2)));
        return { ok: false };
      }
      return { ok: true, data: raw.data as T };
    }
    return { ok: false };
  } catch (error) {
    console.warn('[RiskRadar] TWG query exception:', error instanceof Error ? error.message : String(error));
    return { ok: false };
  }
}

function normalizeDepState(state?: string): BitbucketDeployment['status'] {
  const upper = (state || '').toUpperCase();
  if (upper.includes('SUCCESS') || upper.includes('COMPLET')) return 'SUCCESSFUL';
  if (upper.includes('FAIL') || upper.includes('STOP')) return 'FAILED';
  return 'IN_PROGRESS';
}
