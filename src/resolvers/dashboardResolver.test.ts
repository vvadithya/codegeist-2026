import { beforeEach, expect, it, vi } from 'vitest';
import deployments from '../../resources/mocks/bitbucket-deployments.json';
import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import epics from '../../resources/mocks/jira-epics.json';
import { computeRiskSnapshot } from '../risk/engine';
import type { BitbucketDeployment, RiskSnapshot } from '../types';
import { handler, type DashboardSnapshot } from './dashboardResolver';
import { applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

const { kvRecords, entityRecords, jiraMock, confluenceMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
  jiraMock: vi.fn(),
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
    storage: {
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
  confluenceMock.mockReset();
});

it('falls back to the sample snapshot when no live snapshots exist', async () => {
  const result = await loadSnapshot('one');
  expect(result).toEqual({ ...(sampleSnapshot as RiskSnapshot), source: 'sample' });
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
