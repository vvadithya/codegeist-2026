import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKeyFor } from './shared';
import { fetchTeamworkGraphContext } from './teamworkGraph';

const { kvRecords, twgMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  twgMock: vi.fn(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
    },
    delete: async (key: string) => {
      kvRecords.delete(key);
    },
  },
}));

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestTeamworkGraph: twgMock,
    }),
  },
}));

beforeEach(() => {
  kvRecords.clear();
  twgMock.mockReset();
});

describe('fetchTeamworkGraphContext', () => {
  it('queries curated Teamwork Graph fields asUser, extracts teams/owners/PRs/deployments, and caches in KV', async () => {
    twgMock.mockImplementation(async (query: string) => {
      if (query.includes('atlassianTeamsBySpace')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianTeamsBySpace: [{ teamAri: 'ari:team/1', displayName: 'Mobile Platform' }],
            },
          }),
        };
      }
      if (query.includes('spacesByAtlassianTeam')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              spacesByAtlassianTeam: [{ spaceKey: 'ARCH' }, { spaceKey: 'MOBL' }],
            },
          }),
        };
      }
      if (query.includes('confluencePageOwners')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              confluencePageOwners: [{ accountId: 'acc-1', displayName: 'Alice Chen' }],
            },
          }),
        };
      }
      if (
        query.includes('jiraWorkItemLinkedExternalDeployments') ||
        query.includes('jiraWorkItemLinkedExternalPullRequests')
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              jiraWorkItemLinkedExternalDeployments: [
                {
                  id: 'dep-1',
                  environment: 'production',
                  state: 'SUCCESSFUL',
                  version: 'v2.4.0',
                  repository: 'mobile/ios-app',
                  url: 'https://bitbucket.org/mobile/ios-app/deployments/dep-1',
                },
              ],
              jiraWorkItemLinkedExternalPullRequests: [
                {
                  id: 'pr-42',
                  title: 'Release v2.4',
                  url: 'https://github.com/org/repo/pull/42',
                  status: 'OPEN',
                },
              ],
            },
          }),
        };
      }
      return { ok: false };
    });

    const ctx = await fetchTeamworkGraphContext({
      projectKey: 'MOBL',
      cloudId: 'cloud-123',
      jiraProjectId: '10001',
      confluenceSpaceIds: { ARCH: '20001' },
      epics: [
        {
          key: 'MOBL-1',
          summary: 'Release v2.4',
          status: 'In Progress',
          fixVersions: ['v2.4'],
          updated: '2026-12-06T00:00:00Z',
          customFields: { issueId: '50001' },
        },
      ],
      pages: [
        {
          id: '9001',
          title: 'ADR-001',
          spaceKey: 'ARCH',
          version: 1,
          updatedAt: '2026-10-01T00:00:00Z',
          labels: ['adr'],
          excerpt: '',
          url: 'https://site.atlassian.net/wiki/spaces/ARCH/pages/9001',
        },
      ],
      useUserContext: true,
    });

    expect(ctx.available).toBe(true);
    expect(ctx.teamsBySpace.MOBL[0].displayName).toBe('Mobile Platform');
    expect(ctx.spacesByTeam['ari:team/1']).toEqual(['ARCH', 'MOBL']);
    expect(ctx.pageOwners['9001']?.displayName).toBe('Alice Chen');
    expect(ctx.linkedDeployments).toHaveLength(1);
    expect(ctx.linkedPullRequests).toHaveLength(1);
    expect(kvRecords.has(cacheKeyFor('twg-context', 'MOBL'))).toBe(true);

    // Background trigger without user context reuses cached Teamwork Graph context cleanly
    const cachedCtx = await fetchTeamworkGraphContext({
      projectKey: 'MOBL',
      epics: [],
      pages: [],
      useUserContext: false,
    });
    expect(cachedCtx.available).toBe(true);
    expect(cachedCtx.teamsBySpace.MOBL[0].displayName).toBe('Mobile Platform');
  });

  it('handles partial GraphQL errors alongside partial data without crashing', async () => {
    twgMock.mockImplementation(async (query: string) => {
      if (query.includes('atlassianTeamsBySpace')) {
        return {
          ok: true,
          json: async () => ({
            data: { atlassianTeamsBySpace: [{ teamAri: 'ari:team/9', displayName: 'Infra Guild' }] },
            errors: [{ message: 'partial warning' }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: null,
          errors: [{ message: 'field unavailable' }],
        }),
      };
    });

    const ctx = await fetchTeamworkGraphContext({
      projectKey: 'INFRA',
      cloudId: 'cloud-123',
      jiraProjectId: '10002',
      epics: [],
      pages: [],
      useUserContext: true,
    });

    expect(ctx.available).toBe(true);
    expect(ctx.teamsBySpace.INFRA[0].displayName).toBe('Infra Guild');
  });

  it('falls back to cached KV context or empty context when requestTeamworkGraph rejects or returns HTTP error', async () => {
    twgMock.mockResolvedValue({ ok: false });
    const failedCtx = await fetchTeamworkGraphContext({
      projectKey: 'SECOPS',
      cloudId: 'cloud-123',
      jiraProjectId: '10003',
      epics: [],
      pages: [],
      useUserContext: true,
    });
    expect(failedCtx.available).toBe(false);

    kvRecords.set(cacheKeyFor('twg-context', 'SECOPS'), {
      available: true,
      queriedAt: '2026-12-06T00:00:00Z',
      teamsBySpace: { SECOPS: [{ teamId: 't-sec', displayName: 'SecOps Team' }] },
      spacesByTeam: {},
      pageOwners: {},
      linkedDeployments: [],
      linkedPullRequests: [],
    });

    twgMock.mockRejectedValue(new Error('network timeout'));
    const recoveredFromCache = await fetchTeamworkGraphContext({
      projectKey: 'SECOPS',
      cloudId: 'cloud-123',
      jiraProjectId: '10003',
      epics: [],
      pages: [],
      useUserContext: true,
    });
    expect(recoveredFromCache.available).toBe(true);
    expect(recoveredFromCache.teamsBySpace.SECOPS[0].displayName).toBe('SecOps Team');
  });

  it('normalizes COMPLETED, STOPPED, and IN_PROGRESS Teamwork Graph deployment states', async () => {
    twgMock.mockImplementation(async (query: string) => {
      if (
        query.includes('jiraWorkItemLinkedExternalDeployments') ||
        query.includes('jiraWorkItemLinkedExternalPullRequests')
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              jiraWorkItemLinkedExternalDeployments: [
                { id: 'd1', state: 'COMPLETED', version: 'v1' },
                { id: 'd2', state: 'STOPPED', version: 'v2' },
                { id: 'd3', state: 'RUNNING', version: 'v3' },
              ],
              jiraWorkItemLinkedExternalPullRequests: [],
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: {} }) };
    });

    const ctx = await fetchTeamworkGraphContext({
      projectKey: 'PLAT',
      cloudId: 'cloud-123',
      epics: [
        {
          key: 'PLAT-1',
          summary: 'Deploy states',
          status: 'In Progress',
          fixVersions: [],
          updated: '2026-12-06T00:00:00Z',
          customFields: { issueId: '50099' },
        },
      ],
      pages: [],
      useUserContext: true,
    });

    expect(ctx.linkedDeployments.map((d) => d.status)).toEqual(['SUCCESSFUL', 'FAILED', 'IN_PROGRESS']);
  });

  it('unwraps Relay GraphQL connection objects (edges.node) seamlessly', async () => {
    twgMock.mockImplementation(async (query: string) => {
      if (query.includes('atlassianTeamsBySpace')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianTeamsBySpace: {
                edges: [{ node: { id: 'ari:cloud:teams::team/42', displayName: 'Core Platform' } }],
              },
            },
          }),
        };
      }
      if (query.includes('spacesByAtlassianTeam')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              spacesByAtlassianTeam: {
                edges: [{ node: { id: 'ari:cloud:confluence:cloud-1:space/PLAT' } }],
              },
            },
          }),
        };
      }
      if (query.includes('confluencePageOwners')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              confluencePageOwners: {
                edges: [{ node: { id: 'acc-9', name: 'Bob Builder' } }],
              },
            },
          }),
        };
      }
      if (query.includes('jiraWorkItemLinkedExternalPullRequests')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              jiraWorkItemLinkedExternalPullRequests: {
                edges: [{ node: { id: 'https://github.com/org/repo/pull/77' } }],
              },
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: {} }) };
    });

    const ctx = await fetchTeamworkGraphContext({
      projectKey: 'PLAT',
      cloudId: 'cloud-1',
      jiraProjectId: '10010',
      epics: [
        {
          key: 'PLAT-1',
          summary: 'Relay TWG',
          status: 'In Progress',
          fixVersions: [],
          updated: '2026-12-06T00:00:00Z',
          customFields: { issueId: '50100' },
        },
      ],
      pages: [
        {
          id: '9010',
          title: 'ADR',
          spaceKey: 'PLAT',
          version: 1,
          updatedAt: '2026-12-01T00:00:00Z',
          labels: [],
          excerpt: '',
          url: 'https://site.atlassian.net/wiki/spaces/PLAT/pages/9010',
        },
      ],
      useUserContext: true,
    });

    expect(ctx.available).toBe(true);
    expect(ctx.teamsBySpace.PLAT[0].displayName).toBe('Core Platform');
    expect(ctx.spacesByTeam['ari:cloud:teams::team/42']).toEqual(['PLAT']);
    expect(ctx.pageOwners['9010']?.displayName).toBe('Bob Builder');
    expect(ctx.linkedPullRequests[0]?.url).toBe('https://github.com/org/repo/pull/77');
  });

  it('enriches active epic assignees with multi-project workload, team members, and Atlassian Goals', async () => {
    twgMock.mockImplementation(async (query: string) => {
      if (query.includes('atlassianUserInTeams')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianUserInTeams: {
                edges: [{ node: { id: 'ari:team/1', displayName: 'Core Platform' } }],
              },
            },
          }),
        };
      }
      if (query.includes('atlassianUserAssignedJiraWorkItems')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianUserAssignedJiraWorkItems: {
                edges: [
                  { node: { id: '1', key: 'MOBL-1' } },
                  { node: { id: '2', key: 'PLAT-4' } },
                  { node: { id: '3', key: 'LEO-9' } },
                ],
              },
            },
          }),
        };
      }
      if (query.includes('atlassianUserPullRequests')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianUserPullRequests: {
                edges: [{ node: { id: 'pr-1', displayName: 'Fix auth' } }],
              },
            },
          }),
        };
      }
      if (query.includes('atlassianUserGoalsAndProjects')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              atlassianUserGoalsAndProjects: {
                edges: [{ node: { id: 'goal-1', name: 'Q4 Zero-Downtime Checkout' } }],
              },
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ data: {} }) };
    });

    const ctx = await fetchTeamworkGraphContext({
      projectKey: 'MOBL',
      cloudId: 'cloud-1',
      epics: [
        {
          key: 'MOBL-1',
          summary: 'Checkout',
          status: 'In Progress',
          fixVersions: [],
          assignee: { accountId: 'acc-1', displayName: 'Alice Chen' },
          updated: '2026-12-06T00:00:00Z',
          customFields: { issueId: '50100' },
        },
      ],
      pages: [],
      useUserContext: true,
    });

    expect(ctx.available).toBe(true);
    expect(ctx.userWorkload?.['acc-1']?.assignedIssuesCount).toBe(3);
    expect(ctx.userWorkload?.['acc-1']?.activePrCount).toBe(1);
    expect(ctx.userWorkload?.['acc-1']?.projects).toEqual(['LEO', 'MOBL', 'PLAT']);
    expect(ctx.projectGoals?.MOBL).toEqual(['Q4 Zero-Downtime Checkout']);
    expect(ctx.teamMembersByTeam?.['Core Platform']?.[0]?.displayName).toBe('Alice Chen');
  });
});
