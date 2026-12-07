import { beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../fixtures/expected-risks.json';
import { getProjectLedger, verifyLedgerChain } from '../../storage/releaseLedger';
import { setProjectGatePolicy } from '../../storage/riskConfig';
import type { RiskSnapshot } from '../../types';
import { handler as validateTransition } from './releaseGateValidator';

const { kvRecords, entityRecords, jiraMock, storageState } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
  jiraMock: vi.fn(),
  storageState: { failLedgerWrite: false },
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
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
          if (name === 'release-ledger' && storageState.failLedgerWrite) throw new Error('Storage unavailable');
          map!.set(key, value);
        },
        query: () => ({
          index: (_indexName: string, opts?: { partition?: string[] }) => ({
            getMany: async () => {
              const partitionKey = opts?.partition?.[0];
              const results = Array.from(map!.entries())
                .filter(([, value]) => {
                  const rec = value as { projectKey?: string };
                  return !partitionKey || rec.projectKey === partitionKey;
                })
                .map(([key, value]) => ({ key, value }));
              return { results, nextCursor: undefined };
            },
          }),
        }),
      };
    },
  },
}));

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({
      requestJira: jiraMock,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
}));

beforeEach(() => {
  kvRecords.clear();
  entityRecords.clear();
  storageState.failLedgerWrite = false;
  jiraMock.mockReset().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ fields: { labels: [] } }),
  });
});

describe('releaseGateValidator', () => {
  it('blocks an override removed during the transition or when its audit write fails', async () => {
    entityRecords.set('risk-snapshots', new Map<string, unknown>([['MOBL', {
      ...fixture,
      projectKey: 'MOBL',
      readiness: { score: 23, verdict: 'HOLD', blockingCount: 3, topReasons: ['Pending blocker'] },
    }]]));
    jiraMock.mockResolvedValue({ ok: true, json: async () => ({ fields: { labels: ['risk-radar-override'] } }) });
    const removed = await validateTransition({ issue: { key: 'MOBL-5' }, modifiedFields: { labels: null } });
    expect(removed.result).toBe(false);
    expect(jiraMock).not.toHaveBeenCalled();

    storageState.failLedgerWrite = true;
    const failedAudit = await validateTransition({ issue: { key: 'MOBL-5' } });
    expect(failedAudit).toMatchObject({ result: false, errorMessage: expect.stringContaining('could not record') });
    expect(await getProjectLedger('MOBL')).toEqual([]);
  });
  it('fails open when project has no synced snapshot', async () => {
    const res = await validateTransition({
      issue: { id: '1', key: 'NEWPROJ-1' },
      transition: { from: { name: 'In Progress' }, to: { name: 'Done' } },
    });
    expect(res.result).toBe(true);
  });

  it('blocks transition when project is HOLD and no Break-Glass override label is present', async () => {
    const snap: RiskSnapshot = {
      ...(fixture as RiskSnapshot),
      projectKey: 'MOBL',
      readiness: {
        score: 23,
        verdict: 'HOLD',
        blockingCount: 3,
        deltaFromPrevious: -4,
        topReasons: ['[CRITICAL] Blocked path LEO-9 → MOBL-5'],
      },
    };
    const snapMap = new Map<string, unknown>([['MOBL', snap]]);
    entityRecords.set('risk-snapshots', snapMap);

    const res = await validateTransition({
      issue: { id: '2', key: 'MOBL-5' },
      transition: { from: { name: 'In Progress' }, to: { name: 'Ready for Release' } },
      user: { accountId: 'acc-1' },
    });

    expect(res.result).toBe(false);
    expect(res.errorMessage).toContain('Blocked by Risk Radar Gate');
    expect(res.errorMessage).toContain('HOLD (23/100)');
    expect(res.errorMessage).toContain('risk-radar-override');
  });

  it('allows transition with Break-Glass override label and records SHA-256 audit entry', async () => {
    const snap: RiskSnapshot = {
      ...(fixture as RiskSnapshot),
      projectKey: 'MOBL',
      readiness: {
        score: 23,
        verdict: 'HOLD',
        blockingCount: 3,
        deltaFromPrevious: -4,
        topReasons: ['[CRITICAL] Blocked path LEO-9 → MOBL-5'],
      },
    };
    entityRecords.set('risk-snapshots', new Map<string, unknown>([['MOBL', snap]]));

    // Override via modifiedFields on transition screen
    const res1 = await validateTransition({
      issue: { id: '2', key: 'MOBL-5' },
      transition: { from: { name: 'In Progress' }, to: { name: 'Ready for Release' } },
      user: { accountId: 'acc-em' },
      modifiedFields: { labels: ['risk-radar-override'] },
    });
    expect(res1.result).toBe(true);

    // Override via existing Jira REST label
    jiraMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ fields: { labels: ['hotfix', 'risk-radar-override'] } }),
    });
    const res2 = await validateTransition({
      issue: { id: '3', key: 'MOBL-6' },
      transition: { from: { name: 'In Progress' }, to: { name: 'Done' } },
      user: { accountId: 'acc-lead' },
    });
    expect(res2.result).toBe(true);

    const ledger = await getProjectLedger('MOBL');
    expect(ledger).toHaveLength(2);
    expect(ledger[0].eventType).toBe('BREAK_GLASS_OVERRIDE');
    expect(verifyLedgerChain(ledger)).toEqual({ valid: true, checkedCount: 2 });
  });

  it('allows transition when gate policy is disabled or project is SHIP', async () => {
    const snap: RiskSnapshot = {
      ...(fixture as RiskSnapshot),
      projectKey: 'PLAT',
      readiness: {
        score: 90,
        verdict: 'SHIP',
        blockingCount: 0,
        deltaFromPrevious: 5,
        topReasons: ['No critical or high delivery blockers detected'],
      },
    };
    entityRecords.set('risk-snapshots', new Map<string, unknown>([['PLAT', snap]]));

    expect((await validateTransition({ issue: { key: 'PLAT-1' } })).result).toBe(true);

    await setProjectGatePolicy('PLAT', { enabled: false });
    expect((await validateTransition({ issue: { key: 'PLAT-1' } })).result).toBe(true);
  });

  it('does not bypass HOLD gate when overrideLabel is empty or whitespace', async () => {
    const snap: RiskSnapshot = {
      ...(fixture as RiskSnapshot),
      projectKey: 'SECOPS',
      readiness: {
        score: 30,
        verdict: 'HOLD',
        blockingCount: 2,
        deltaFromPrevious: -5,
        topReasons: ['[CRITICAL] Unassigned blocker'],
      },
    };
    entityRecords.set('risk-snapshots', new Map<string, unknown>([['SECOPS', snap]]));
    await setProjectGatePolicy('SECOPS', { enabled: true, overrideLabel: '   ' });

    const res = await validateTransition({
      issue: { key: 'SECOPS-4' },
      modifiedFields: { labels: [''] },
    });
    expect(res.result).toBe(false);
  });
});
