import { beforeEach, expect, it, vi } from 'vitest';
import deployments from '../../fixtures/bitbucket-deployments.json';
import sampleSnapshot from '../../fixtures/expected-risks.json';
import epics from '../../fixtures/jira-epics.json';
import { computeRiskSnapshot } from '../risk/engine';
import type { BitbucketDeployment, RiskSnapshot } from '../types';
import { handler, type DashboardSnapshot } from './dashboardResolver';
import { applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

const { kvRecords, entityRecords, jiraMock, userJiraMock, userConfluenceMock, userTwgMock, confluenceMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
  jiraMock: vi.fn(),
  userJiraMock: vi.fn(),
  userConfluenceMock: vi.fn(),
  userTwgMock: vi.fn(),
  confluenceMock: vi.fn(),
}));

function getEntityMap(name: string) {
  let map = entityRecords.get(name);
  if (!map) {
    map = new Map<string, unknown>();
    entityRecords.set(name, map);
  }
  return map;
}

vi.mock('@forge/kvs', () => ({
  kvs: {
    entity: (name: string) => {
      const map = getEntityMap(name);
      return {
        get: async (key: string) => map.get(key),
        set: async (key: string, value: unknown) => {
          map.set(key, value);
        },
        delete: async (key: string) => {
          map.delete(key);
        },
        query: () => ({
          index: () => {
            const buildBuilder = (cursor?: string) => ({
              cursor: (next: string) => buildBuilder(next),
              getMany: async () => {
                const items = Array.from(map.entries()).map(([key, value]) => ({ key, value }));
                const start = cursor ? Number(cursor) : 0;
                return { results: items.slice(start), nextCursor: undefined };
              },
            });
            return buildBuilder();
          },
        }),
      };
    },
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
    },
    delete: async (key: string) => {
      kvRecords.delete(key);
    },
  },
}));

vi.mock('@forge/api', () => {
  const apiObj = {
    asApp: () => ({
      requestJira: jiraMock,
      requestConfluence: confluenceMock,
    }),
    asUser: () => ({
      requestJira: userJiraMock,
      requestConfluence: userConfluenceMock,
      requestTeamworkGraph: userTwgMock,
    }),
    fetch: vi.fn(),
  };
  return {
    default: apiObj,
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
  };
});

const sampleRisk = sampleSnapshot.risks[0];

function invoke(
  functionKey: string,
  accountId?: string,
  payload?: unknown,
  projectKey?: string,
) {
  return handler(
    {
      call: { functionKey, payload },
      context: {
        accountId: 'untrusted-context',
        ...(projectKey ? { extension: { project: { key: projectKey } } } : {}),
      },
    },
    { principal: { accountId } },
  );
}

async function loadSnapshot(accountId: string, projectKey?: string) {
  return (await invoke('getRiskSnapshot', accountId, undefined, projectKey)) as DashboardSnapshot;
}

function seedLiveSnapshot(snapshot: RiskSnapshot) {
  getEntityMap('risk-snapshots').set(snapshot.projectKey, snapshot);
}

beforeEach(() => {
  kvRecords.clear();
  entityRecords.clear();
  jiraMock.mockReset();
  userJiraMock.mockReset();
  userConfluenceMock.mockReset();
  userTwgMock.mockReset();
  confluenceMock.mockReset();
});

it('falls back to the sample snapshot when no live snapshots exist', async () => {
  const result = await loadSnapshot('one');
  expect(result).toEqual({ ...(sampleSnapshot as RiskSnapshot), source: 'sample' });
});

it('labels a missing project snapshot as unsynced and rejects settings writes from non-admins', async () => {
  expect(await loadSnapshot('one', 'UNSYNCED')).toMatchObject({ projectKey: 'UNSYNCED', source: 'unsynced' });
  userJiraMock.mockResolvedValue({
    ok: true,
    json: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }),
  });
  await expect(invoke('saveProjectSettings', 'one', {
    projectKey: 'UNSYNCED', ruleConfigs: [], gatePolicy: { enabled: false }, recompute: false,
  })).rejects.toThrow('Only Jira project administrators');
  expect(kvRecords.size).toBe(0);
});

it('reads live RiskSnapshot from storage for the Jira project context and supports personal dismiss/acknowledge', async () => {
  const liveSnapshot: RiskSnapshot = {
    ...(sampleSnapshot as RiskSnapshot),
    projectKey: 'MOBL',
    computedAt: '2026-12-06T20:38:15.991Z',
  };
  seedLiveSnapshot(liveSnapshot);

  const initial = await loadSnapshot('one', 'MOBL');
  expect(initial.source).toBe('live');
  expect(initial.projectKey).toBe('MOBL');
  expect(initial.risks).toHaveLength(7);

  await invoke('dismissRisk', 'one', { riskId: sampleRisk.id, accountId: 'two' }, 'MOBL');

  const afterDismiss = await loadSnapshot('one', 'MOBL');
  expect(afterDismiss.risks.map(({ id }) => id)).not.toContain(sampleRisk.id);
  expect(afterDismiss.summary.total).toBe(6);
  expect(afterDismiss.summary.bySeverity.high).toBe(2);
  expect(afterDismiss.summary.byCategory.deployment_drift).toBe(0);
  expect((await loadSnapshot('two', 'MOBL')).risks).toHaveLength(7);
});

it('persists acknowledgment for the signed-in user and lets dismissal take precedence', async () => {
  await invoke('acknowledgeRisk', 'one', { riskId: sampleRisk.id });

  expect((await loadSnapshot('one')).risks[0].status).toBe('acknowledged');
  expect((await loadSnapshot('two')).risks[0].status).toBe('open');

  await invoke('dismissRisk', 'one', { riskId: sampleRisk.id });
  expect((await loadSnapshot('one')).risks.map(({ id }) => id)).not.toContain(sampleRisk.id);
});

it('syncs a project on demand via syncProjectSnapshot and persists live results', async () => {
  jiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
    if (url.includes('/serverInfo')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ baseUrl: 'https://one-atlas-glbw.atlassian.net' }),
      };
    }
    if (url.includes('/search/jql')) {
      const parsed = init?.body ? (JSON.parse(init.body) as { jql?: string }) : {};
      if (parsed.jql?.includes('issuetype = Epic')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            issues: [
              {
                key: 'PLAT-1',
                fields: {
                  summary: 'Epic 1',
                  status: { name: 'In Progress' },
                  assignee: { accountId: 'u1', displayName: 'Mitch' },
                  updated: '2026-12-06T00:00:00Z',
                  issuetype: { name: 'Epic' },
                  issuelinks: [],
                },
              },
              {
                key: 'PLAT-2',
                fields: {
                  summary: 'Epic 2',
                  status: { name: 'In Progress' },
                  assignee: { accountId: 'u1', displayName: 'Mitch' },
                  updated: '2026-12-06T00:00:00Z',
                  issuetype: { name: 'Epic' },
                  issuelinks: [],
                },
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ issues: [] }) };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => [] };
  });
  confluenceMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ results: [] }),
  });

  const synced = (await invoke('syncProjectSnapshot', 'one', undefined, 'PLAT')) as DashboardSnapshot;
  expect(synced.source).toBe('live');
  expect(synced.projectKey).toBe('PLAT');
  expect(synced.risks.some((r) => r.category === 'single_point_of_failure')).toBe(true);
});

it('rejects unknown risks and calls without an authenticated account', async () => {
  await expect(invoke('dismissRisk', 'one', { riskId: 'missing' })).rejects.toThrow('Risk not found');
  await expect(invoke('acknowledgeRisk', 'one', {})).rejects.toThrow('Only open risks');
  await expect(invoke('dismissRisk', undefined, { riskId: sampleRisk.id })).rejects.toThrow('Sign in');
  expect(getEntityMap('user-dismissals').size).toBe(0);
  expect(kvRecords.size).toBe(0);
});

it('keeps a recomputed risk hidden for the user who dismissed its stable ID', async () => {
  const context = {
    projectKey: 'PLAT',
    epics: [{ ...epics[0], assignee: epics[0].assignee ?? undefined }],
    deployments: [deployments[0] as BitbucketDeployment],
    pages: [],
    graphEdges: [],
    dismissedRiskIds: new Set<string>(),
    ruleConfigs: new Map(),
  };

  const first = await computeRiskSnapshot(context);
  const [detectedRisk] = first.risks;
  expect(detectedRisk.category).toBe('deployment_drift');
  await dismissRisk('one', detectedRisk.id);

  const next = await computeRiskSnapshot(context);
  expect(next.risks[0].id).toBe(detectedRisk.id);
  const visible = await applyUserRiskActions(next, 'one');
  expect(visible.risks).toEqual(next.risks.filter(({ id }) => id !== detectedRisk.id));
  expect((await applyUserRiskActions(next, 'two')).risks).toEqual(next.risks);
});

it('serves 50-risk live snapshots with p95 latency well under 500ms', async () => {
  const typedSampleRisk = sampleRisk as RiskSnapshot['risks'][number];
  const fiftyRisks: RiskSnapshot['risks'] = Array.from({ length: 50 }, (_, index) => ({
    ...typedSampleRisk,
    id: `risk-perf-${index + 1}`,
    projectKey: 'MOBL',
  }));
  seedLiveSnapshot({
    ...(sampleSnapshot as RiskSnapshot),
    projectKey: 'MOBL',
    risks: fiftyRisks,
  });

  const durationsMs: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    const res = await loadSnapshot('one', 'MOBL');
    durationsMs.push(performance.now() - start);
    expect(res.risks).toHaveLength(50);
  }

  durationsMs.sort((a, b) => a - b);
  const p95 = durationsMs[Math.floor(durationsMs.length * 0.95) - 1];
  expect(p95).toBeLessThan(500);
});

it('serves dashboard extras, demo scenario, blast radius, settings CRUD, and Jira remediation writes', async () => {
  const extras = (await invoke('getDashboardExtras', 'one', undefined, 'PLATFORM')) as {
    projectKey: string;
    blastTargets: Array<{ rootKey: string; directDependents: string[] }>;
  };
  expect(extras.projectKey).toBe('PLATFORM');
  expect(extras.blastTargets.length).toBeGreaterThan(0);

  const demo = (await invoke('getDemoScenarioSnapshot', 'one')) as DashboardSnapshot;
  expect(demo.source).toBe('sample');
  expect(demo.readiness?.verdict).toBe('HOLD');

  const blast = (await invoke('getEpicBlastRadius', 'one', { issueKey: 'PLAT-123' })) as {
    directDependents: string[];
  };
  expect(blast.directDependents).toEqual(['MOB-201', 'MOB-203']);

  jiraMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ baseUrl: 'https://one-atlas-glbw.atlassian.net' }),
  });
  userJiraMock.mockImplementation(async (url: string) => {
    if (url.includes('/mypermissions')) {
      return { ok: true, json: async () => ({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }) };
    }
    if (url.includes('/comment')) {
      return { ok: true, status: 201, headers: { get: () => null }, json: async () => ({ id: 'c-10' }) };
    }
    if (url.includes('/issueLink')) {
      return { ok: true, status: 201, headers: { get: () => null }, text: async () => '' };
    }
    return { ok: true, status: 201, headers: { get: () => null }, json: async () => ({ key: 'PLAT-777' }) };
  });

  const task = (await invoke('createMitigationTask', 'one', {
    riskId: sampleRisk.id,
    projectKey: 'PLAT',
    summary: 'Fix PROD drift',
  })) as { ok: boolean; issueKey: string };
  expect(task.ok).toBe(true);
  expect(task.issueKey).toBe('PLAT-777');

  const comment = (await invoke('postRiskComment', 'one', {
    issueKey: 'PLAT-123',
    body: 'Risk Radar Alert',
  })) as { ok: boolean; commentId: string };
  expect(comment.ok).toBe(true);
  expect(comment.commentId).toBe('c-10');

  await expect(
    invoke('saveProjectSettings', 'one', {
      projectKey: 'PLAT',
      ruleConfigs: [{ ruleId: 'R01', enabled: false }],
      spaceKeys: ['PLAT', 'ARCH'],
      repository: '../bad',
      recompute: false,
    }),
  ).rejects.toThrow('Invalid Bitbucket repository format');

  const saved = (await invoke('saveProjectSettings', 'one', {
    projectKey: 'PLAT',
    ruleConfigs: [{ ruleId: 'R01', enabled: false }],
    spaceKeys: ['PLAT', 'ARCH'],
    recompute: false,
  })) as { ok: boolean };
  expect(saved.ok).toBe(true);

  const settings = (await invoke('getProjectSettings', 'one', undefined, 'PLAT')) as {
    ruleConfigs: Array<{ ruleId: string; enabled: boolean }>;
    mapping: { spaceKeys?: string[] } | null;
  };
  expect(settings.ruleConfigs).toEqual([{ ruleId: 'R01', enabled: false }]);
  expect(settings.mapping?.spaceKeys).toEqual(['PLAT', 'ARCH']);
});

it('serves Portfolio overview, syncAllProjects, Issue risk context, and Confluence spec byline context', async () => {
  jiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
    if (url.includes('/project/search')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ values: [{ key: 'PLAT', archived: false }, { key: 'MOBL', archived: false }] }),
      };
    }
    if (url.includes('/serverInfo')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ baseUrl: 'https://one-atlas-glbw.atlassian.net' }),
      };
    }
    if (url.includes('/search/jql')) {
      const parsed = init?.body ? (JSON.parse(init.body) as { jql?: string }) : {};
      if (parsed.jql?.includes('issuetype = Epic')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            issues: [
              {
                key: 'PLAT-1',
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
                key: 'PLAT-2',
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
          }),
        };
      }
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ issues: [] }) };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => [] };
  });
  confluenceMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ results: [] }),
  });

  // 1. Sample fallback portfolio overview
  const sampleOverview = (await invoke('getPortfolioOverview', 'one')) as {
    projects: Array<{ projectKey: string; source: string }>;
    discoveredUnsyncedProjects: string[];
  };
  expect(sampleOverview.projects[0].projectKey).toBe('PLATFORM');
  expect(sampleOverview.discoveredUnsyncedProjects).toContain('MOBL');

  // 2. Issue panel context on sample issue (PLAT-123)
  const issueCtx = (await invoke('getIssueRiskContext', 'one', { issueKey: 'PLAT-123', projectKey: 'PLATFORM' })) as {
    issueKey: string;
    relatedRisks: Array<{ id: string }>;
    blastRadius: { directDependents: string[] } | null;
  };
  expect(issueCtx.issueKey).toBe('PLAT-123');
  expect(issueCtx.relatedRisks.length).toBeGreaterThan(0);
  expect(issueCtx.blastRadius?.directDependents).toEqual(['MOB-201', 'MOB-203']);

  // 3. syncAllProjects syncs requested projects into live storage
  const syncAll = (await invoke('syncAllProjects', 'one', { projectKeys: ['PLAT'] })) as {
    syncedProjects: string[];
    overview: { projects: Array<{ projectKey: string; source: string }> };
  };
  expect(syncAll.syncedProjects).toEqual(['PLAT']);
  expect(syncAll.overview.projects[0]).toMatchObject({ projectKey: 'PLAT', source: 'live' });

  // 4. Confluence byline context against live snapshot with stale_spec evidence
  seedLiveSnapshot({
    ...(sampleSnapshot as RiskSnapshot),
    projectKey: 'PLATFORM',
  });
  const bylineAtRisk = (await invoke('getConfluencePageRiskContext', 'one', { contentId: '1001' })) as {
    status: string;
    relatedRisks: Array<{ id: string }>;
    linkedEpics: Array<{ key: string }>;
  };
  expect(bylineAtRisk.status).toBe('AT_RISK');
  expect(bylineAtRisk.relatedRisks).toHaveLength(1);
  expect(bylineAtRisk.linkedEpics[0].key).toBe('PLAT-123');

  const bylineHealthy = (await invoke('getConfluencePageRiskContext', 'one', { contentId: '99999' })) as {
    status: string;
  };
  expect(bylineHealthy.status).toBe('HEALTHY');
});

it('syncAllProjects prioritizes unsynced configured projects before other discovered projects', async () => {
  jiraMock.mockImplementation(async (url: string) => {
    if (url.includes('/rest/api/3/project/search')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          values: [
            { key: 'CLSD' },
            { key: 'DESIGN' },
            { key: 'EO' },
            { key: 'FAC' },
            { key: 'HAM' },
            { key: 'HR' },
            { key: 'MOBL' },
            { key: 'MPLAT' },
            { key: 'PLAT' },
            { key: 'SECOPS' },
          ],
        }),
      };
    }
    if (url.includes('/rest/api/3/serverInfo')) {
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ baseUrl: 'https://site.atlassian.net' }) };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ issues: [] }) };
  });
  confluenceMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ results: [] }),
  });

  const firstBatch = (await invoke('syncAllProjects', 'one')) as { syncedProjects: string[] };
  expect(firstBatch.syncedProjects).toEqual(['PLAT', 'MOBL', 'MPLAT', 'SECOPS']);

  const secondBatch = (await invoke('syncAllProjects', 'one')) as { syncedProjects: string[] };
  expect(secondBatch.syncedProjects).toEqual(['CLSD', 'DESIGN', 'EO', 'FAC']);
});

it('checks live Confluence REST page metadata & Teamwork Graph context when Confluence KVS has no Jira snapshots', async () => {
  const recentIso = new Date(Date.now() - 2 * 86_400_000).toISOString();
  userConfluenceMock.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({
      id: '4242',
      title: 'Mobile Checkout Architecture',
      spaceId: '9001',
      version: { createdAt: recentIso },
    }),
  });
  userTwgMock.mockImplementation(async (query: string) => {
    if (query.includes('confluencePageOwners')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            confluencePageOwners: {
              edges: [{ node: { __typename: 'AtlassianUser', accountId: 'u-1', name: 'Alice Chen' } }],
            },
          },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          atlassianTeamsBySpace: {
            edges: [{ node: { __typename: 'AtlassianTeam', id: 't-1', displayName: 'Mobile Core' } }],
          },
        },
      }),
    };
  });

  const healthyRes = (await handler(
    {
      call: { functionKey: 'getConfluencePageRiskContext', payload: { contentId: '4242' } },
      context: { accountId: 'one', cloudId: 'cloud-123' },
    },
    { principal: { accountId: 'one' } },
  )) as {
    status: string;
    source: string;
    pageTitle?: string;
    pageOwner?: { displayName: string };
    owningTeams?: string[];
    teamworkGraphConnected?: boolean;
  };

  expect(healthyRes.status).toBe('HEALTHY');
  expect(healthyRes.source).toBe('live');
  expect(healthyRes.pageTitle).toBe('Mobile Checkout Architecture');
  expect(healthyRes.pageOwner?.displayName).toBe('Alice Chen');
  expect(healthyRes.owningTeams).toEqual(['Mobile Core']);
  expect(healthyRes.teamworkGraphConnected).toBe(true);

  const staleIso = new Date(Date.now() - 45 * 86_400_000).toISOString();
  userConfluenceMock.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({
      id: '4243',
      title: 'Legacy Payment ADR',
      spaceId: '9001',
      version: { createdAt: staleIso },
    }),
  });

  const staleRes = (await handler(
    {
      call: { functionKey: 'getConfluencePageRiskContext', payload: { contentId: '4243' } },
      context: { accountId: 'one', cloudId: 'cloud-123' },
    },
    { principal: { accountId: 'one' } },
  )) as {
    status: string;
    source: string;
    daysSinceUpdate?: number;
    relatedRisks: Array<{ category: string; id: string }>;
  };

  expect(staleRes.status).toBe('AT_RISK');
  expect(staleRes.source).toBe('live');
  expect(staleRes.daysSinceUpdate).toBeGreaterThanOrEqual(45);
  expect(staleRes.relatedRisks[0].category).toBe('stale_spec');
});

it('simulates Path to Green, promotes Shadow Dependencies to Jira links, and computes cross-project issue leverage', async () => {
  const simRes = (await handler(
    {
      call: { functionKey: 'simulatePathToGreen', payload: { demoMode: true } },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { optimalPlan: { steps: Array<{ intervention: { id: string } }>; projectedScore: number; baselineScore: number }; candidates: Array<{ id: string }> };

  expect(simRes.candidates.length).toBeGreaterThan(0);
  expect(simRes.optimalPlan.steps.length).toBeGreaterThan(0);
  expect(simRes.optimalPlan.projectedScore).toBeGreaterThan(simRes.optimalPlan.baselineScore);

  const customSim = (await handler(
    {
      call: {
        functionKey: 'simulatePathToGreen',
        payload: { demoMode: true, interventions: [simRes.candidates[0]] },
      },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { simulation: { scoreDelta: number; appliedInterventions: unknown[] } | null };

  expect(customSim.simulation).not.toBeNull();
  expect(customSim.simulation?.appliedInterventions).toHaveLength(1);

  userJiraMock.mockImplementation(async (url: string) => {
    if (url.includes('/issueLinkType')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ issueLinkTypes: [{ name: 'Blocks', outward: 'blocks', inward: 'is blocked by' }] }),
      };
    }
    if (url.includes('/issueLink')) {
      return { ok: true, status: 201, json: async () => ({}) };
    }
    return { ok: false, status: 404, text: async () => 'Not Found' };
  });

  const promoteRes = (await handler(
    {
      call: {
        functionKey: 'promoteShadowDependency',
        payload: { sourceKey: 'MOBL-5', targetKey: 'LEO-9', relationship: 'blocks' },
      },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { ok: boolean; linkType: string; sourceKey: string; targetKey: string };

  expect(promoteRes.ok).toBe(true);
  expect(promoteRes.linkType).toBe('Blocks');

  const passportRes = (await handler(
    {
      call: {
        functionKey: 'recordReleasePassport',
        payload: { projectKey: 'PLATFORM', fixVersion: 'v2.4', justification: 'Ready for Go/No-Go' },
      },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { entry: { eventType: string; entryHash: string }; verification: { valid: boolean; checkedCount: number } };

  expect(passportRes.entry.eventType).toBe('RELEASE_PASSPORT');
  expect(passportRes.entry.entryHash).toHaveLength(64);
  expect(passportRes.verification.valid).toBe(true);
  expect(passportRes.verification.checkedCount).toBe(1);

  const preMortemRes = (await handler(
    {
      call: { functionKey: 'runReleasePreMortem', payload: { demoMode: true } },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { headline: string; failureModes: Array<{ title: string }> };
  expect(preMortemRes.failureModes.length).toBeGreaterThan(0);

  const macroRes = (await handler(
    {
      call: { functionKey: 'getMacroReadiness', payload: { projectKey: 'PLATFORM' } },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { projectKey: string; readiness: { score: number; verdict: string } };
  expect(macroRes.projectKey).toBe('PLATFORM');
  expect(['SHIP', 'CAUTION', 'HOLD']).toContain(macroRes.readiness.verdict);

  const topoRes = (await handler(
    {
      call: { functionKey: 'getTopologyData', payload: { demoMode: true } },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { projects: unknown[]; edges: unknown[] };
  expect(topoRes.projects.length).toBeGreaterThan(0);
  expect(topoRes.edges.length).toBeGreaterThan(0);
});

it('rejects self-links, aligns Jira Blocks direction in promoteShadowDependency, and prioritizes HOLD projects in getTopologyData', async () => {
  await expect(
    handler(
      {
        call: {
          functionKey: 'promoteShadowDependency',
          payload: { sourceKey: 'MOBL-5', targetKey: 'MOBL-5', relationship: 'blocks' },
        },
        context: { accountId: 'one' },
      },
      { principal: { accountId: 'one' } },
    ),
  ).rejects.toThrow('must differ');

  let lastLinkBody: { outwardIssue?: { key?: string }; inwardIssue?: { key?: string } } = {};
  userJiraMock.mockImplementation(async (url: string, init?: { body?: string }) => {
    if (url.includes('/issueLinkType')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ issueLinkTypes: [{ name: 'Blocks', outward: 'blocks', inward: 'is blocked by' }] }),
      };
    }
    if (url.includes('/issueLink')) {
      lastLinkBody = JSON.parse(init?.body || '{}') as typeof lastLinkBody;
      return { ok: true, status: 201, json: async () => ({}) };
    }
    return { ok: false, status: 404, text: async () => 'Not found' };
  });

  await handler(
    {
      call: {
        functionKey: 'promoteShadowDependency',
        payload: { sourceKey: 'MOBL-5', targetKey: 'LEO-9', relationship: 'depends_on' },
      },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  );
  // sourceKey depends_on targetKey => targetKey blocks sourceKey
  expect(lastLinkBody.outwardIssue?.key).toBe('LEO-9');
  expect(lastLinkBody.inwardIssue?.key).toBe('MOBL-5');

  // Seed 7 SHIP projects alphabetically ahead of 'ZRISK' (HOLD) -> getTopologyData must include ZRISK in optimalPlansByProject
  for (const key of ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG']) {
    seedLiveSnapshot({
      ...(sampleSnapshot as RiskSnapshot),
      projectKey: key,
      risks: [],
      readiness: { score: 100, verdict: 'SHIP', blockingCount: 0, deltaFromPrevious: 0, topReasons: [] },
    });
  }
  seedLiveSnapshot({
    ...(sampleSnapshot as RiskSnapshot),
    projectKey: 'ZRISK',
    readiness: { score: 25, verdict: 'HOLD', blockingCount: 3, deltaFromPrevious: -10, topReasons: ['Critical'] },
  });

  const topo = (await handler(
    {
      call: { functionKey: 'getTopologyData', payload: { demoMode: false } },
      context: { accountId: 'one' },
    },
    { principal: { accountId: 'one' } },
  )) as { optimalPlansByProject: Record<string, unknown> };
  expect(Object.keys(topo.optimalPlansByProject)).toContain('ZRISK');
});
