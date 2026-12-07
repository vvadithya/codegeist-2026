import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { setProjectMappings } from '../../storage/riskConfig';
import { getRiskSnapshot, setRiskSnapshot } from '../../storage/riskSnapshots';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import { handler as bitbucketHandler } from './bitbucketDeployment';
import { handler as confluenceHandler } from './confluencePageUpdated';
import { handler as jiraHandler } from './jiraIssueUpdated';
import { discoverJiraProjects, fetchBitbucketDeployments, fetchJiraProjectData, syncProject } from './scheduledFetch';
import { cacheKeyFor, isEventProcessed, markEventProcessed } from './shared';

const { kvRecords, entityRecords, jiraMock, confluenceMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
  jiraMock: vi.fn(),
  confluenceMock: vi.fn(),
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
    entity: (name: string) => {
      let map = entityRecords.get(name);
      if (!map) {
        map = new Map<string, unknown>();
        entityRecords.set(name, map);
      }
      return {
        get: async (key: string) => map!.get(key),
        set: async (key: string, value: unknown) => {
          map!.set(key, value);
        },
        delete: async (key: string) => {
          map!.delete(key);
        },
      };
    },
  },
}));

vi.mock('@forge/api', () => {
  const apiObj = {
    asApp: () => ({
      requestJira: jiraMock,
      requestConfluence: confluenceMock,
    }),
    fetch: vi.fn(),
  };
  return {
    default: apiObj,
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
  };
});

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'ERR',
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

beforeEach(() => {
  kvRecords.clear();
  entityRecords.clear();
  jiraMock.mockReset().mockResolvedValue(jsonResponse({ issues: [] }));
  confluenceMock.mockReset().mockResolvedValue(jsonResponse({ results: [] }));
});

describe('ingestion deduplication and cache refresh', () => {
  it('enforces a 24-hour deduplication window', async () => {
    const t0 = Date.parse('2026-12-07T00:00:00Z');
    await markEventProcessed('evt-1', 24 * 60 * 60 * 1000, t0);

    expect(await isEventProcessed('evt-1', t0 + 60_000)).toBe(true);
    expect(await isEventProcessed('evt-1', t0 + 24 * 60 * 60 * 1000 + 1)).toBe(false);
  });

  it('refreshes Jira and Confluence caches idempotently and retains cached deployments on failure', async () => {
    await setProjectMappings([{ projectKey: 'PLAT', spaceKeys: ['ARCH'], repository: 'org/api' }]);
    kvRecords.set(cacheKeyFor('jira-epics', 'PLAT'), [{ key: 'PLAT-1' }]);
    kvRecords.set(cacheKeyFor('confluence-pages', 'PLAT'), [{ id: '101' }]);
    kvRecords.set(cacheKeyFor('bitbucket-deployments', 'PLAT'), [{ id: 'd1' }]);

    await jiraHandler({
      webhookEvent: 'jira:issue_updated',
      timestamp: 100,
      issue: { id: '1', key: 'PLAT-1', fields: {} },
      changelog: { items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
    });
    expect(kvRecords.get(cacheKeyFor('jira-epics', 'PLAT'))).toEqual([]);

    // Duplicate event does not re-invalidate or re-sync
    kvRecords.set(cacheKeyFor('jira-epics', 'PLAT'), [{ key: 'PLAT-1' }]);
    await jiraHandler({
      webhookEvent: 'jira:issue_updated',
      timestamp: 100,
      issue: { id: '1', key: 'PLAT-1', fields: {} },
      changelog: { items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
    });
    expect(kvRecords.get(cacheKeyFor('jira-epics', 'PLAT'))).toEqual([{ key: 'PLAT-1' }]);

    await confluenceHandler({
      event: 'page_updated',
      timestamp: 200,
      page: { id: '101', title: 'ADR', version: { number: 2 }, space: { key: 'ARCH' } },
    });
    expect(kvRecords.get(cacheKeyFor('confluence-pages', 'PLAT'))).toEqual([]);

    await expect(bitbucketHandler({
      eventKey: 'deployment_updated',
      date: '2026-12-07T00:00:00Z',
      deployment: {
        id: 'd1',
        environment: { name: 'PROD', type: 'production' },
        version: { name: 'v1.0' },
        state: { name: 'SUCCESSFUL' },
        repository: { full_name: 'org/api' },
      },
    })).rejects.toThrow();
    expect(kvRecords.get(cacheKeyFor('bitbucket-deployments', 'PLAT'))).toEqual([{ id: 'd1' }]);
  });

  it('requests a Forge retry without writing an empty snapshot after a failed Jira fetch', async () => {
    const updated = '2026-12-07T04:00:00.000+0400';
    const event = { eventType: 'avi:jira:updated:issue', issue: { id: '2', key: 'NEW-1', fields: { updated } } };
    const dedupeKey = `webhook:jira:2:${Date.parse(updated)}`;
    jiraMock.mockResolvedValue(jsonResponse({}, 403));
    const result = await jiraHandler(event);
    expect(result).toMatchObject({ _retry: true, retryOptions: { retryReason: 'FUNCTION_RETRY_REQUEST' } });
    expect(await getRiskSnapshot('NEW')).toBeNull();
    expect(await isEventProcessed(dedupeKey)).toBe(false);

    jiraMock.mockResolvedValue(jsonResponse({ issues: [] }));
    await jiraHandler(event);
    expect(await getRiskSnapshot('NEW')).toMatchObject({ projectKey: 'NEW' });
    expect(await isEventProcessed(dedupeKey)).toBe(true);
  });
});

describe('live syncProject and recomputeProject', () => {
  it('fetches paginated Jira + Confluence data, writes snapshot, and preserves previous snapshot on Jira failure', async () => {
    jiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
      if (url.includes('/serverInfo')) {
        return jsonResponse({ baseUrl: 'https://one-atlas-glbw.atlassian.net' });
      }
      if (url.includes('/search/jql')) {
        const parsed = init?.body ? (JSON.parse(init.body) as { jql?: string }) : {};
        const jql = parsed.jql || '';
        if (jql.includes('key in')) {
          return jsonResponse({
            issues: [
              {
                key: 'MOBL-2',
                fields: {
                  summary: 'Unassigned Mobile Dependency',
                  status: { name: 'To Do' },
                  fixVersions: [],
                  assignee: null,
                  updated: '2026-12-05T00:00:00Z',
                  issuelinks: [],
                },
              },
            ],
          });
        }
        if (jql.includes('issuetype = Epic')) {
          return jsonResponse({
            issues: [
              {
                key: 'PLAT-1',
                fields: {
                  summary: 'Platform Core',
                  status: { name: 'In Progress' },
                  fixVersions: [],
                  assignee: { accountId: 'u1', displayName: 'Alice' },
                  updated: '2026-12-06T00:00:00Z',
                  issuelinks: [
                    {
                      type: { name: 'Depends', outward: 'depends on' },
                      outwardIssue: { key: 'MOBL-2' },
                    },
                  ],
                },
              },
              {
                key: 'PLAT-2',
                fields: {
                  summary: 'Platform Gateway',
                  status: { name: 'In Progress' },
                  fixVersions: [],
                  assignee: { accountId: 'u1', displayName: 'Alice' },
                  updated: '2026-12-06T00:00:00Z',
                  issuelinks: [],
                },
              },
            ],
          });
        }
        return jsonResponse({ issues: [] });
      }
      if (url.includes('/remotelink')) {
        return jsonResponse([]);
      }
      return jsonResponse({}, 404);
    });

    confluenceMock.mockResolvedValue(jsonResponse({ results: [] }, 403));

    const syncResult = await syncProject('PLAT');
    expect(syncResult.availability.jira).toBe(true);
    expect(syncResult.availability.confluence).toBe(false);
    expect(syncResult.epics).toHaveLength(3);

    const recomputeResult = await recomputeProject('PLAT', { forceFetch: true });
    expect(recomputeResult.ok).toBe(true);
    expect(recomputeResult.verifiedReadBack).toBe(true);
    expect(recomputeResult.riskCount).toBeGreaterThanOrEqual(2);

    const saved = await getRiskSnapshot('PLAT');
    expect(saved?.risks.some((r) => r.category === 'orphaned_dependency')).toBe(true);

    // If Jira subsequently fails, the existing good snapshot must NOT be overwritten
    jiraMock.mockImplementation(async (url: string) => {
      if (url.includes('/serverInfo')) return jsonResponse({ baseUrl: 'https://one-atlas-glbw.atlassian.net' });
      return jsonResponse({ errorMessages: ['Rate limited'] }, 403);
    });

    const failedRecompute = await recomputeProject('PLAT', { forceFetch: true });
    expect(failedRecompute.ok).toBe(false);
    expect(failedRecompute.skippedOverwrite).toBe(true);
    expect((await getRiskSnapshot('PLAT'))?.computedAt).toBe(saved?.computedAt);

    // Ensure explicit setRiskSnapshot works cleanly
    await setRiskSnapshot(saved!);
  });

  it('refreshes stored RiskSnapshot when a relevant Jira issue update arrives', async () => {
    jiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
      if (url.includes('/serverInfo')) {
        return jsonResponse({ baseUrl: 'https://one-atlas-glbw.atlassian.net' });
      }
      if (url.includes('/search/jql')) {
        const parsed = init?.body ? (JSON.parse(init.body) as { jql?: string }) : {};
        if (parsed.jql?.includes('issuetype = Epic')) {
          return jsonResponse({
            issues: [
              {
                key: 'PLAT-10',
                fields: {
                  summary: 'Gateway',
                  status: { name: 'In Progress' },
                  assignee: { accountId: 'u1', displayName: 'Mitch' },
                  updated: '2026-12-06T00:00:00Z',
                  issuetype: { name: 'Epic' },
                  issuelinks: [],
                },
              },
              {
                key: 'PLAT-11',
                fields: {
                  summary: 'Auth',
                  status: { name: 'In Progress' },
                  assignee: { accountId: 'u1', displayName: 'Mitch' },
                  updated: '2026-12-06T00:00:00Z',
                  issuetype: { name: 'Epic' },
                  issuelinks: [],
                },
              },
            ],
          });
        }
        return jsonResponse({ issues: [] });
      }
      return jsonResponse([]);
    });
    confluenceMock.mockResolvedValue(jsonResponse({ results: [] }));

    await jiraHandler({
      webhookEvent: 'jira:issue_updated',
      timestamp: 999,
      issue: { id: '10', key: 'PLAT-10', fields: {} },
      changelog: { items: [{ field: 'assignee', fromString: 'Unassigned', toString: 'Mitch' }] },
    });

    const refreshed = await getRiskSnapshot('PLAT');
    expect(refreshed?.risks.some((r) => r.category === 'single_point_of_failure')).toBe(true);
  });

  it('rejects JQL injection keys, Bitbucket path traversal repos, and unsafe URLs', async () => {
    const prevToken = process.env.BITBUCKET_ACCESS_TOKEN;
    process.env.BITBUCKET_ACCESS_TOKEN = 'test-token';
    try {
      const jiraRes = await fetchJiraProjectData('PLAT" OR project != "', 'https://example.atlassian.net');
      expect(jiraRes.available).toBe(false);
      expect(jiraRes.error).toContain('Invalid Jira project key');

      const bbRes = await fetchBitbucketDeployments({
        projectKey: 'PLAT',
        repository: '../admin/repo',
      });
      expect(bbRes.available).toBe(false);
      expect(bbRes.error).toContain('Invalid Bitbucket repository format');

      expect(toSafeHttpsUrl('javascript:alert(1)')).toBeNull();
      expect(toSafeHttpsUrl('http://example.com/browse/PLAT-1')).toBeNull();
      expect(toSafeHttpsUrl('https://example.atlassian.net/browse/PLAT-1')).toBe(
        'https://example.atlassian.net/browse/PLAT-1',
      );
    } finally {
      if (prevToken === undefined) delete process.env.BITBUCKET_ACCESS_TOKEN;
      else process.env.BITBUCKET_ACCESS_TOKEN = prevToken;
    }
  });

  it('discovers Jira projects, hydrates multi-hop blocking links, and computes live R07 scope-creep telemetry', async () => {
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString();

    jiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
      if (url.includes('/project/search')) {
        return jsonResponse({
          values: [
            { key: 'MOBL', archived: false },
            { key: 'OLD', archived: true },
          ],
        });
      }
      if (url.includes('/search/jql')) {
        const parsed = init?.body ? (JSON.parse(init.body) as { jql?: string }) : {};
        const jql = parsed.jql || '';
        if (jql.includes('issuetype = Epic')) {
          return jsonResponse({
            issues: [
              {
                id: '100',
                key: 'PLAT-1',
                fields: {
                  summary: 'Gateway Epic',
                  status: { name: 'In Progress' },
                  updated: nowIso,
                  issuetype: { name: 'Epic' },
                  issuelinks: [
                    { type: { name: 'Depends', outward: 'depends on' }, outwardIssue: { key: 'MOBL-1' } },
                  ],
                },
              },
            ],
          });
        }
        if (jql.includes('key in (MOBL-1)')) {
          return jsonResponse({
            issues: [
              {
                id: '200',
                key: 'MOBL-1',
                fields: {
                  summary: 'Mobile Hop 1',
                  status: { name: 'In Progress' },
                  updated: nowIso,
                  issuelinks: [
                    { type: { name: 'Depends', outward: 'depends on' }, outwardIssue: { key: 'SECOPS-1' } },
                  ],
                },
              },
            ],
          });
        }
        if (jql.includes('key in (SECOPS-1)')) {
          return jsonResponse({
            issues: [
              {
                id: '300',
                key: 'SECOPS-1',
                fields: {
                  summary: 'Security Hop 2',
                  status: { name: 'To Do' },
                  updated: nowIso,
                  issuelinks: [],
                },
              },
            ],
          });
        }
        if (jql.includes('parent in')) {
          return jsonResponse({
            issues: [
              { key: 'PLAT-10', fields: { parent: { key: 'PLAT-1' }, created: oldIso, assignee: { accountId: 'u1' } } },
              { key: 'PLAT-11', fields: { parent: { key: 'PLAT-1' }, created: nowIso, assignee: { accountId: 'u1' } } },
              { key: 'PLAT-12', fields: { parent: { key: 'PLAT-1' }, created: nowIso, assignee: { accountId: 'u1' } } },
            ],
          });
        }
        return jsonResponse({ issues: [] });
      }
      if (url.includes('/remotelink')) return jsonResponse([]);
      return jsonResponse({}, 404);
    });

    const discovered = await discoverJiraProjects();
    expect(discovered[0]).toBe('MOBL');
    expect(discovered).not.toContain('OLD');

    const jiraData = await fetchJiraProjectData('PLAT', 'https://one-atlas-glbw.atlassian.net');
    expect(jiraData.available).toBe(true);
    expect(jiraData.data.epics.map((e) => e.key)).toEqual(
      expect.arrayContaining(['PLAT-1', 'MOBL-1', 'SECOPS-1']),
    );
    const platEpic = jiraData.data.epics.find((e) => e.key === 'PLAT-1');
    expect(platEpic?.customFields.baselineIssueCount).toBe(1);
    expect(platEpic?.customFields.recentIssueCount).toBe(3);
    expect(platEpic?.customFields.addedAssignees).toBe(0);
  });

  it('fans out Jira issue updates to downstream dependent projects via the merged org graph', async () => {
    kvRecords.set(
      cacheKeyFor('graph-edges', 'MOBL'),
      [
        {
          source: { type: 'issue', id: 'MOBL-5', projectKey: 'MOBL' },
          target: { type: 'issue', id: 'LEO-9', projectKey: 'LEO' },
          relationship: 'depends_on',
          createdAt: '2026-12-01T00:00:00Z',
          origin: 'explicit',
        },
      ],
    );
    kvRecords.set(cacheKeyFor('jira-epics', 'MOBL'), [
      { key: 'MOBL-5', summary: 'Checkout', status: 'In Progress', fixVersions: [], updated: '2026-12-06T00:00:00Z', customFields: {} },
    ]);
    kvRecords.set('config:projects', ['LEO', 'MOBL']);

    await jiraHandler({
      webhookEvent: 'jira:issue_updated',
      timestamp: 999,
      issue: { id: '900', key: 'LEO-9', fields: {} },
      changelog: { items: [{ field: 'status', fromString: 'To Do', toString: 'Done' }] },
    });

    const searchedJqls = jiraMock.mock.calls
      .filter((call) => String(call[0]).includes('/search/jql'))
      .map((call) => String((call[1] as { body?: string })?.body || ''));
    expect(searchedJqls.some((body) => body.includes('LEO'))).toBe(true);
    expect(searchedJqls.some((body) => body.includes('MOBL'))).toBe(true);
  });
});
