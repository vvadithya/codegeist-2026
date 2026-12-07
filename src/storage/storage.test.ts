import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RiskSnapshot } from '../types';
import {
  DEFAULT_CONFIGURED_PROJECTS,
  getConfiguredProjects,
  getGlobalSettings,
  getProjectMappings,
  getProjectRuleConfig,
  setConfiguredProjects,
  setGlobalSettings,
  setProjectMappings,
  setProjectRuleConfig,
} from './riskConfig';
import {
  appendReadinessHistory,
  cleanupStaleSnapshots,
  deleteRiskSnapshot,
  getAllRiskSnapshots,
  getReadinessHistory,
  getRiskSnapshot,
  setRiskSnapshot,
} from './riskSnapshots';
import {
  deleteUserDismissal,
  getDismissedRiskIds,
  getUserDismissal,
  makeDismissalKey,
  setUserDismissal,
} from './userDismissals';

const { kvRecords, entityRecords } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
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
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
    },
    delete: async (key: string) => {
      kvRecords.delete(key);
    },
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
          index: (_indexName: string, indexOptions?: { partition?: string[] }) => {
            const buildPage = (cursor?: string) => {
              const allEntries = Array.from(map.entries())
                .filter(([, value]) => {
                  if (!indexOptions?.partition?.length) return true;
                  const record = value as { userAccountId?: string };
                  return record.userAccountId === indexOptions.partition[0];
                })
                .map(([key, value]) => ({ key, value }));
              const start = cursor ? Number(cursor) : 0;
              const pageSize = 1;
              const slice = allEntries.slice(start, start + pageSize);
              const nextCursor = start + pageSize < allEntries.length ? String(start + pageSize) : undefined;
              return { results: slice, nextCursor };
            };
            const makeBuilder = (cursor?: string) => ({
              cursor: (next: string) => makeBuilder(next),
              getMany: async () => buildPage(cursor),
            });
            return makeBuilder();
          },
        }),
      };
    },
  },
}));

function makeSnapshot(projectKey: string, total = 1): RiskSnapshot {
  return {
    projectKey,
    computedAt: '2026-12-07T00:00:00.000Z',
    risks: [],
    summary: {
      total,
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

beforeEach(() => {
  kvRecords.clear();
  entityRecords.clear();
});

describe('riskSnapshots storage', () => {
  it('round-trips, lists across pages, and deletes snapshots by normalized project key', async () => {
    await setRiskSnapshot(makeSnapshot('plat', 3));
    await setRiskSnapshot(makeSnapshot('mobl', 2));

    const plat = await getRiskSnapshot('PLAT');
    expect(plat?.projectKey).toBe('PLAT');
    expect(plat?.summary.total).toBe(3);

    const all = await getAllRiskSnapshots();
    expect(all.map((s) => s.projectKey)).toEqual(['PLAT', 'MOBL']);

    await deleteRiskSnapshot('plat');
    expect(await getRiskSnapshot('PLAT')).toBeNull();
  });

  it('cleans up snapshots older than 30 days while retaining recent snapshots', async () => {
    const stale = { ...makeSnapshot('OLD', 1), computedAt: '2026-10-01T00:00:00.000Z' };
    const fresh = { ...makeSnapshot('NEW', 2), computedAt: '2026-12-05T00:00:00.000Z' };
    await setRiskSnapshot(stale);
    await setRiskSnapshot(fresh);

    const deleted = await cleanupStaleSnapshots(30, Date.parse('2026-12-07T00:00:00.000Z'));
    expect(deleted).toEqual(['OLD']);
    expect(await getRiskSnapshot('OLD')).toBeNull();
    expect(await getRiskSnapshot('NEW')).not.toBeNull();
  });

  it('persists rolling 14-point readiness history chronologically', async () => {
    for (let day = 1; day <= 16; day++) {
      const iso = `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`;
      await appendReadinessHistory('plat', {
        computedAt: iso,
        readinessScore: 50 + day,
        verdict: day >= 10 ? 'CAUTION' : 'HOLD',
        total: 3,
        critical: 0,
        high: 1,
        medium: 2,
        low: 0,
      });
    }
    const history = await getReadinessHistory('PLAT');
    expect(history).toHaveLength(14);
    expect(history[0].computedAt).toBe('2026-12-03T00:00:00.000Z');
    expect(history[13].computedAt).toBe('2026-12-16T00:00:00.000Z');
  });
});

describe('riskConfig storage', () => {
  it('returns defaults and round-trips rule configs, global settings, and project mappings', async () => {
    expect(await getConfiguredProjects()).toEqual(DEFAULT_CONFIGURED_PROJECTS);
    expect((await getGlobalSettings()).defaultStaleDays).toBe(30);

    await setConfiguredProjects(['plat', 'mobl', 'PLAT']);
    expect(await getConfiguredProjects()).toEqual(['PLAT', 'MOBL']);

    await setProjectRuleConfig('plat', [{ ruleId: 'R01', enabled: false }]);
    expect(await getProjectRuleConfig('PLAT')).toEqual([{ ruleId: 'R01', enabled: false }]);

    await setGlobalSettings({
      defaultStaleDays: 21,
      defaultScopeCreepThreshold: 0.4,
      defaultCommitOwnershipThreshold: 0.75,
    });
    expect((await getGlobalSettings()).defaultStaleDays).toBe(21);

    await setProjectMappings([{ projectKey: 'plat', spaceKeys: ['PLAT', 'ARCH'], repository: 'org/api' }]);
    expect(await getProjectMappings()).toEqual([
      { projectKey: 'PLAT', spaceKeys: ['PLAT', 'ARCH'], repository: 'org/api' },
    ]);
  });
});

describe('userDismissals storage', () => {
  it('writes, queries across pages, and deletes composite user dismissal keys', async () => {
    const id1 = makeDismissalKey('user-1', 'risk-1');
    const id2 = makeDismissalKey('user-1', 'risk-2');
    await setUserDismissal({
      id: id1,
      userAccountId: 'user-1',
      riskId: 'risk-1',
      dismissedAt: '2026-12-07T00:00:00.000Z',
    });
    await setUserDismissal({
      id: id2,
      userAccountId: 'user-1',
      riskId: 'risk-2',
      dismissedAt: '2026-12-07T00:01:00.000Z',
    });
    await setUserDismissal({
      id: makeDismissalKey('user-2', 'risk-3'),
      userAccountId: 'user-2',
      riskId: 'risk-3',
      dismissedAt: '2026-12-07T00:02:00.000Z',
    });

    expect((await getUserDismissal('user-1', 'risk-1'))?.riskId).toBe('risk-1');
    expect(await getDismissedRiskIds('user-1')).toEqual(new Set(['risk-1', 'risk-2']));

    await deleteUserDismissal('user-1', 'risk-1');
    expect(await getUserDismissal('user-1', 'risk-1')).toBeNull();
  });
});
