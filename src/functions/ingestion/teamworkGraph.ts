/**
 * @fileoverview Atlassian Teamwork Graph API client (`api.asUser().requestTeamworkGraph`).
 * Queries curated GraphQL Relay-connection fields for owning Atlassian Teams, related spaces,
 * page owners, and linked external deployments/PRs, with KV caching for background triggers.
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
  query riskradar_teamsBySpace($spaceAri: ID!) {
    atlassianTeamsBySpace(spaceAri: $spaceAri) {
      edges {
        node {
          __typename
          ... on AtlassianTeam {
            id
            displayName
          }
        }
      }
    }
  }
`;

const TEAMS_BY_SPACE_MINIMAL_QUERY = `
  query riskradar_teamsBySpaceMinimal($spaceAri: ID!) {
    atlassianTeamsBySpace(spaceAri: $spaceAri) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const SPACES_BY_TEAM_QUERY = `
  query riskradar_spacesByTeam($teamAri: ID!) {
    spacesByAtlassianTeam(teamAri: $teamAri) {
      edges {
        node {
          __typename
          ... on JiraProject {
            id
            key
            name
          }
          ... on ConfluenceSpace {
            id
            key
            name
          }
        }
      }
    }
  }
`;

const SPACES_BY_TEAM_MINIMAL_QUERY = `
  query riskradar_spacesByTeamMinimal($teamAri: ID!) {
    spacesByAtlassianTeam(teamAri: $teamAri) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const PAGE_OWNERS_QUERY = `
  query riskradar_pageOwners($id: ID!) {
    confluencePageOwners(id: $id) {
      edges {
        node {
          __typename
          ... on AtlassianUser {
            id
            accountId
            name
          }
        }
      }
    }
  }
`;

const PAGE_OWNERS_MINIMAL_QUERY = `
  query riskradar_pageOwnersMinimal($id: ID!) {
    confluencePageOwners(id: $id) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const WORK_ITEM_DEPLOYMENTS_QUERY = `
  query riskradar_workItemDeployments($id: ID!) {
    jiraWorkItemLinkedExternalDeployments(id: $id) {
      edges {
        node {
          __typename
          ... on ExternalDeployment {
            id
            displayName
            url
          }
        }
      }
    }
  }
`;

const WORK_ITEM_DEPLOYMENTS_MINIMAL_QUERY = `
  query riskradar_workItemDeploymentsMinimal($id: ID!) {
    jiraWorkItemLinkedExternalDeployments(id: $id) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const WORK_ITEM_PRS_QUERY = `
  query riskradar_workItemPrs($id: ID!) {
    jiraWorkItemLinkedExternalPullRequests(id: $id) {
      edges {
        node {
          __typename
          ... on ExternalPullRequest {
            id
            displayName
            url
          }
        }
      }
    }
  }
`;

const WORK_ITEM_PRS_MINIMAL_QUERY = `
  query riskradar_workItemPrsMinimal($id: ID!) {
    jiraWorkItemLinkedExternalPullRequests(id: $id) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const USER_IN_TEAMS_QUERY = `
  query riskradar_userTeams($userId: ID!) {
    atlassianUserInTeams(userId: $userId) {
      edges {
        node {
          __typename
          ... on AtlassianTeam {
            id
            displayName
          }
        }
      }
    }
  }
`;

const USER_IN_TEAMS_MINIMAL_QUERY = `
  query riskradar_userTeamsMinimal($userId: ID!) {
    atlassianUserInTeams(userId: $userId) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const USER_WORK_ITEMS_QUERY = `
  query riskradar_userWorkItems($userId: ID!) {
    atlassianUserAssignedJiraWorkItems(userId: $userId) {
      edges {
        node {
          __typename
          ... on JiraIssue {
            id
            key
          }
        }
      }
    }
  }
`;

const USER_WORK_ITEMS_MINIMAL_QUERY = `
  query riskradar_userWorkItemsMinimal($userId: ID!) {
    atlassianUserAssignedJiraWorkItems(userId: $userId) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const USER_PRS_QUERY = `
  query riskradar_userPrs($userId: ID!) {
    atlassianUserPullRequests(userId: $userId) {
      edges {
        node {
          __typename
          ... on ExternalPullRequest {
            id
            displayName
          }
        }
      }
    }
  }
`;

const USER_PRS_MINIMAL_QUERY = `
  query riskradar_userPrsMinimal($userId: ID!) {
    atlassianUserPullRequests(userId: $userId) {
      edges {
        node {
          __typename
        }
      }
    }
  }
`;

const USER_GOALS_QUERY = `
  query riskradar_userGoals($userId: ID!) {
    atlassianUserGoalsAndProjects(userId: $userId) {
      edges {
        node {
          __typename
          ... on AtlassianGoal {
            id
            name
          }
        }
      }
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
    userWorkload: {},
    projectGoals: {},
    teamMembersByTeam: {},
  };
}

/**
 * Unwraps Relay-style connections (`{ edges: [{ node }] }` / `{ nodes }`) or flat arrays.
 */
function unwrapNodes<T>(fieldValue: unknown): T[] {
  if (!fieldValue) return [];
  if (Array.isArray(fieldValue)) return fieldValue as T[];
  if (typeof fieldValue === 'object') {
    const conn = fieldValue as {
      edges?: Array<{ node?: T } | null>;
      nodes?: Array<T | null>;
    };
    if (Array.isArray(conn.edges)) {
      return conn.edges.map((e) => e?.node).filter((n): n is T => Boolean(n));
    }
    if (Array.isArray(conn.nodes)) {
      return conn.nodes.filter((n): n is T => Boolean(n));
    }
  }
  return [];
}

function getUserTwgRequester(): TwgRequester | undefined {
  const userApi = typeof api?.asUser === 'function' ? api.asUser() : undefined;
  return userApi && 'requestTeamworkGraph' in userApi
    ? userApi.requestTeamworkGraph.bind(userApi)
    : undefined;
}

/**
 * Fetches Teamwork Graph owner & owning-team context for a single Confluence page.
 */
export async function fetchSingleConfluencePageContext(params: {
  contentId: string;
  spaceId?: string;
  cloudId?: string;
}): Promise<{
  available: boolean;
  pageOwner?: { accountId?: string; displayName: string };
  owningTeams: string[];
}> {
  if (!params.cloudId || !params.contentId) {
    return { available: false, owningTeams: [] };
  }
  const requester = getUserTwgRequester();
  if (!requester) {
    return { available: false, owningTeams: [] };
  }

  let available = false;
  let pageOwner: { accountId?: string; displayName: string } | undefined;
  const owningTeams: string[] = [];

  const ownerPromise = (async () => {
    const pageAri = `ari:cloud:confluence:${params.cloudId}:page/${params.contentId}`;
    let res = await runTwgQuery<{ confluencePageOwners?: unknown }>(
      requester,
      PAGE_OWNERS_QUERY,
      { id: pageAri },
    );
    if (!res.ok) {
      res = await runTwgQuery<{ confluencePageOwners?: unknown }>(
        requester,
        PAGE_OWNERS_MINIMAL_QUERY,
        { id: pageAri },
      );
    }
    if (!res.ok) return;
    available = true;
    const owner = unwrapNodes<{
      id?: string;
      accountId?: string;
      displayName?: string;
      name?: string;
    }>(res.data?.confluencePageOwners)[0];
    if (owner && (owner.displayName || owner.name || owner.accountId || owner.id)) {
      const accountId = owner.accountId || owner.id;
      pageOwner = {
        ...(accountId ? { accountId } : {}),
        displayName: owner.displayName || owner.name || formatAriLabel(String(accountId || 'Owner')),
      };
    }
  })();

  const teamsPromise = (async () => {
    if (!params.spaceId) return;
    const spaceAri = `ari:cloud:confluence:${params.cloudId}:space/${params.spaceId}`;
    let res = await runTwgQuery<{ atlassianTeamsBySpace?: unknown }>(
      requester,
      TEAMS_BY_SPACE_QUERY,
      { spaceAri },
    );
    if (!res.ok) {
      res = await runTwgQuery<{ atlassianTeamsBySpace?: unknown }>(
        requester,
        TEAMS_BY_SPACE_MINIMAL_QUERY,
        { spaceAri },
      );
    }
    if (!res.ok) return;
    available = true;
    const rawTeams = unwrapNodes<{
      teamAri?: string;
      id?: string;
      displayName?: string;
      name?: string;
    }>(res.data?.atlassianTeamsBySpace);
    for (const team of rawTeams) {
      const label = team.displayName || team.name || formatAriLabel(String(team.teamAri || team.id || ''));
      if (label && !owningTeams.includes(label)) {
        owningTeams.push(label);
      }
    }
  })();

  await Promise.all([ownerPromise, teamsPromise]);
  return {
    available,
    ...(pageOwner ? { pageOwner } : {}),
    owningTeams,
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

  const requester = getUserTwgRequester();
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

  // 1. Discover Atlassian Teams owning the Jira project and Confluence spaces (parallel).
  await Promise.all(
    spaceAris.slice(0, 4).map(async ({ spaceKey, ari }) => {
      let res = await runTwgQuery<{ atlassianTeamsBySpace?: unknown }>(
        requester,
        TEAMS_BY_SPACE_QUERY,
        { spaceAri: ari },
      );
      if (!res.ok) {
        res = await runTwgQuery<{ atlassianTeamsBySpace?: unknown }>(
          requester,
          TEAMS_BY_SPACE_MINIMAL_QUERY,
          { spaceAri: ari },
        );
      }
      if (!res.ok) return;

      anyQuerySucceeded = true;
      const rawTeams = unwrapNodes<{
        teamAri?: string;
        id?: string;
        displayName?: string;
        name?: string;
      }>(res.data?.atlassianTeamsBySpace);

      const teams = rawTeams
        .filter((t) => Boolean(t.teamAri || t.id))
        .map((t) => {
          const teamId = String(t.teamAri || t.id);
          return {
            teamId,
            displayName: t.displayName || t.name || formatAriLabel(teamId),
            spaceKeys: [spaceKey],
          };
        });
      if (teams.length > 0) {
        context.teamsBySpace[spaceKey] = teams;
        for (const team of teams) {
          discoveredTeamAris.set(team.teamId, team);
        }
      }
    }),
  );

  // 2. Discover related spaces owned by each team (parallel).
  await Promise.all(
    Array.from(discoveredTeamAris.entries())
      .slice(0, 4)
      .map(async ([teamAri]) => {
        let res = await runTwgQuery<{ spacesByAtlassianTeam?: unknown }>(
          requester,
          SPACES_BY_TEAM_QUERY,
          { teamAri },
        );
        if (!res.ok) {
          res = await runTwgQuery<{ spacesByAtlassianTeam?: unknown }>(
            requester,
            SPACES_BY_TEAM_MINIMAL_QUERY,
            { teamAri },
          );
        }
        if (!res.ok) return;

        anyQuerySucceeded = true;
        const rawSpaces = unwrapNodes<{
          id?: string;
          key?: string;
          name?: string;
          spaceKey?: string;
          spaceName?: string;
          spaceAri?: string;
        }>(res.data?.spacesByAtlassianTeam);

        const spaceKeys = rawSpaces
          .map((s) => s.spaceKey || s.key || s.spaceName || s.name || formatAriLabel(s.spaceAri || s.id || ''))
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        if (spaceKeys.length > 0) {
          context.spacesByTeam[teamAri] = Array.from(new Set(spaceKeys));
        }
      }),
  );

  // 3 & 4. Resolve Confluence spec/runbook page owners AND linked external deploys/PRs in parallel.
  if (params.cloudId) {
    const ownerTasks = params.pages.slice(0, 4).map(async (page) => {
      const pageAri = `ari:cloud:confluence:${params.cloudId}:page/${page.id}`;
      let res = await runTwgQuery<{ confluencePageOwners?: unknown }>(
        requester,
        PAGE_OWNERS_QUERY,
        { id: pageAri },
      );
      if (!res.ok) {
        res = await runTwgQuery<{ confluencePageOwners?: unknown }>(
          requester,
          PAGE_OWNERS_MINIMAL_QUERY,
          { id: pageAri },
        );
      }
      if (!res.ok) return;

      anyQuerySucceeded = true;
      const owners = unwrapNodes<{
        id?: string;
        accountId?: string;
        displayName?: string;
        name?: string;
      }>(res.data?.confluencePageOwners);
      const owner = owners[0];
      if (owner && (owner.displayName || owner.name || owner.accountId || owner.id)) {
        const accountId = owner.accountId || owner.id;
        context.pageOwners[page.id] = {
          ...(accountId ? { accountId } : {}),
          displayName: owner.displayName || owner.name || formatAriLabel(String(accountId || 'Owner')),
        };
      }
    });

    const activeEpics = params.epics.filter(
      (e) => typeof e.customFields.issueId === 'string' && e.customFields.issueId.length > 0,
    ).slice(0, 4);

    const workItemTasks = activeEpics.flatMap((epic) => {
      const workItemAri = `ari:cloud:jira:${params.cloudId}:issue/${String(epic.customFields.issueId)}`;

      const depTask = (async () => {
        let res = await runTwgQuery<{ jiraWorkItemLinkedExternalDeployments?: unknown }>(
          requester,
          WORK_ITEM_DEPLOYMENTS_QUERY,
          { id: workItemAri },
        );
        if (!res.ok) {
          res = await runTwgQuery<{ jiraWorkItemLinkedExternalDeployments?: unknown }>(
            requester,
            WORK_ITEM_DEPLOYMENTS_MINIMAL_QUERY,
            { id: workItemAri },
          );
        }
        if (!res.ok) return;
        anyQuerySucceeded = true;
        const deps = unwrapNodes<{
          id?: string;
          displayName?: string;
          environment?: string;
          state?: string;
          version?: string;
          completedAt?: string;
          url?: string;
          repository?: string;
        }>(res.data?.jiraWorkItemLinkedExternalDeployments);

        for (const dep of deps) {
          if (!dep.id) continue;
          const deployment: BitbucketDeployment = {
            id: dep.id,
            environment: dep.environment || 'PROD',
            version: dep.version || dep.displayName || 'unknown',
            status: normalizeDepState(dep.state),
            completedAt: dep.completedAt || new Date().toISOString(),
            repository: dep.repository || `${projectKey.toLowerCase()}/service`,
            commitHash: '',
            ...(dep.url ? { url: dep.url } : {}),
          };
          context.linkedDeployments.push(deployment);
        }
      })();

      const prTask = (async () => {
        let res = await runTwgQuery<{ jiraWorkItemLinkedExternalPullRequests?: unknown }>(
          requester,
          WORK_ITEM_PRS_QUERY,
          { id: workItemAri },
        );
        if (!res.ok) {
          res = await runTwgQuery<{ jiraWorkItemLinkedExternalPullRequests?: unknown }>(
            requester,
            WORK_ITEM_PRS_MINIMAL_QUERY,
            { id: workItemAri },
          );
        }
        if (!res.ok) return;
        anyQuerySucceeded = true;
        const prs = unwrapNodes<{
          id?: string;
          title?: string;
          displayName?: string;
          url?: string;
          status?: string;
          repository?: string;
        }>(res.data?.jiraWorkItemLinkedExternalPullRequests);

        for (const pr of prs) {
          if (!pr.id) continue;
          const safePrUrl = pr.url || (pr.id.startsWith('https://') ? pr.id : '');
          if (!safePrUrl) continue;
          const pullRequest: TeamworkGraphPullRequest = {
            issueKey: epic.key,
            id: pr.id,
            title: pr.displayName || pr.title || formatAriLabel(pr.id),
            url: safePrUrl,
            status: pr.status,
            repository: pr.repository,
          };
          context.linkedPullRequests.push(pullRequest);
        }
      })();

      return [depTask, prTask];
    });

    await Promise.all([...ownerTasks, ...workItemTasks]);

    // 5. Enrich active epic assignees with cross-project workload, team memberships & linked Atlassian Goals (max 3 users).
    const seenAssignees = new Map<string, string>();
    for (const epic of params.epics) {
      if (epic.assignee?.accountId && !seenAssignees.has(epic.assignee.accountId)) {
        seenAssignees.set(epic.assignee.accountId, epic.assignee.displayName);
      }
      if (seenAssignees.size >= 3) break;
    }

    const userWorkload: NonNullable<TeamworkGraphContext['userWorkload']> = {};
    const projectGoalsSet = new Set<string>();
    const teamMembersByTeam: NonNullable<TeamworkGraphContext['teamMembersByTeam']> = {};

    await Promise.all(
      Array.from(seenAssignees.entries()).map(async ([accountId, displayName]) => {
        const userAri = accountId.startsWith('ari:')
          ? accountId
          : `ari:cloud:identity::user/${accountId}`;
        const teamNames: string[] = [];
        const assignedProjects = new Set<string>();
        let assignedIssuesCount = 0;
        let activePrCount = 0;

        await Promise.all([
          (async () => {
            let res = await runTwgQuery<{ atlassianUserInTeams?: unknown }>(
              requester,
              USER_IN_TEAMS_QUERY,
              { userId: userAri },
            );
            if (!res.ok) {
              res = await runTwgQuery<{ atlassianUserInTeams?: unknown }>(
                requester,
                USER_IN_TEAMS_MINIMAL_QUERY,
                { userId: userAri },
              );
            }
            if (!res.ok) return;
            anyQuerySucceeded = true;
            const teams = unwrapNodes<{ id?: string; teamAri?: string; displayName?: string; name?: string }>(
              res.data?.atlassianUserInTeams,
            );
            for (const team of teams) {
              const tName = team.displayName || team.name || formatAriLabel(String(team.teamAri || team.id || ''));
              if (!tName) continue;
              if (!teamNames.includes(tName)) teamNames.push(tName);
              const existingMembers = teamMembersByTeam[tName] ?? [];
              if (!existingMembers.some((m) => m.accountId === accountId)) {
                existingMembers.push({ displayName, accountId });
                teamMembersByTeam[tName] = existingMembers;
              }
            }
          })(),
          (async () => {
            let res = await runTwgQuery<{ atlassianUserAssignedJiraWorkItems?: unknown }>(
              requester,
              USER_WORK_ITEMS_QUERY,
              { userId: userAri },
            );
            if (!res.ok) {
              res = await runTwgQuery<{ atlassianUserAssignedJiraWorkItems?: unknown }>(
                requester,
                USER_WORK_ITEMS_MINIMAL_QUERY,
                { userId: userAri },
              );
            }
            if (!res.ok) return;
            anyQuerySucceeded = true;
            const items = unwrapNodes<{ id?: string; key?: string }>(
              res.data?.atlassianUserAssignedJiraWorkItems,
            );
            assignedIssuesCount = items.length;
            for (const item of items) {
              const keyPrefix = item.key?.split('-')[0]?.trim().toUpperCase();
              if (keyPrefix) assignedProjects.add(keyPrefix);
            }
          })(),
          (async () => {
            let res = await runTwgQuery<{ atlassianUserPullRequests?: unknown }>(
              requester,
              USER_PRS_QUERY,
              { userId: userAri },
            );
            if (!res.ok) {
              res = await runTwgQuery<{ atlassianUserPullRequests?: unknown }>(
                requester,
                USER_PRS_MINIMAL_QUERY,
                { userId: userAri },
              );
            }
            if (!res.ok) return;
            anyQuerySucceeded = true;
            const prs = unwrapNodes<{ id?: string }>(res.data?.atlassianUserPullRequests);
            activePrCount = prs.length;
          })(),
          (async () => {
            // Optional graceful probe for Atlassian Goals linked to project contributors.
            const res = await runTwgQuery<{ atlassianUserGoalsAndProjects?: unknown }>(
              requester,
              USER_GOALS_QUERY,
              { userId: userAri },
            );
            if (!res.ok) return;
            anyQuerySucceeded = true;
            const goals = unwrapNodes<{ id?: string; name?: string; displayName?: string }>(
              res.data?.atlassianUserGoalsAndProjects,
            );
            for (const g of goals) {
              const label = g.name || g.displayName;
              if (label && label.trim()) {
                projectGoalsSet.add(label.trim());
              }
            }
          })(),
        ]);

        if (assignedIssuesCount > 0 || activePrCount > 0 || teamNames.length > 0) {
          userWorkload[accountId] = {
            displayName,
            accountId,
            assignedIssuesCount,
            activePrCount,
            projects: Array.from(assignedProjects).sort(),
            teams: teamNames,
          };
        }
      }),
    );

    if (Object.keys(userWorkload).length > 0) {
      context.userWorkload = userWorkload;
    }
    if (Object.keys(teamMembersByTeam).length > 0) {
      context.teamMembersByTeam = teamMembersByTeam;
    }
    if (projectGoalsSet.size > 0) {
      context.projectGoals = {
        ...(context.projectGoals || {}),
        [projectKey]: Array.from(projectGoalsSet).slice(0, 5),
      };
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
  operationName?: string,
) => Promise<{ ok?: boolean; status?: number; json?: () => Promise<unknown>; data?: unknown; errors?: unknown[] }>;

async function runTwgQuery<T>(
  requester: TwgRequester,
  query: string,
  variables: Record<string, unknown>,
): Promise<{ ok: boolean; data?: T }> {
  try {
    const operationName = query.match(/query\s+([a-zA-Z0-9_]+)/)?.[1];
    const raw = await requester(query, variables, operationName);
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

function formatAriLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const slashIdx = trimmed.lastIndexOf('/');
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}

function normalizeDepState(state?: string): BitbucketDeployment['status'] {
  const upper = (state || '').toUpperCase();
  if (upper.includes('SUCCESS') || upper.includes('COMPLET')) return 'SUCCESSFUL';
  if (upper.includes('FAIL') || upper.includes('STOP')) return 'FAILED';
  return 'IN_PROGRESS';
}
