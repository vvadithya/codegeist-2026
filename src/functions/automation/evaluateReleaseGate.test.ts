import { beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../fixtures/expected-risks.json';
import type { RiskSnapshot } from '../../types';
import {
  analyzeBlastRadiusHandler,
  evaluateReadinessHandler,
} from './evaluateReleaseGate';

const { kvRecords, snapshotMap } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  snapshotMap: new Map<string, RiskSnapshot>(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
    },
    entity: () => ({
      get: async (key: string) => snapshotMap.get(key),
      set: async (key: string, value: RiskSnapshot) => {
        snapshotMap.set(key, value);
      },
      query: () => ({
        index: () => ({
          getMany: async () => ({
            results: Array.from(snapshotMap.entries()).map(([key, value]) => ({ key, value })),
            nextCursor: undefined,
          }),
        }),
      }),
    }),
  },
}));

beforeEach(() => {
  kvRecords.clear();
  snapshotMap.clear();
});

describe('Jira Automation actionProvider handlers', () => {
  it('returns Smart Value fields for evaluateReadinessHandler', async () => {
    const res = await evaluateReadinessHandler({ projectKey: 'PLATFORM' });
    expect(res.errors).toBeUndefined();
    expect(res.projectKey).toBe('PLATFORM');
    expect(['SHIP', 'CAUTION', 'HOLD']).toContain(res.verdict);
    expect(typeof res.score).toBe('number');
    expect(typeof res.pathToGreenSummary).toBe('string');
  });

  it('returns structured errors for unknown projects or invalid issue keys', async () => {
    snapshotMap.set('MOBL', { ...(fixture as RiskSnapshot), projectKey: 'MOBL' });
    const badProject = await evaluateReadinessHandler({ projectKey: 'NOPE' });
    expect(badProject.errors?.[0]?.message).toContain('NOPE');

    const badIssue = await analyzeBlastRadiusHandler({ issueKey: 'bad-key' });
    expect(badIssue.errors?.[0]?.message).toContain('Invalid Jira issue key');
  });

  it('returns Smart Value blast radius outputs for analyzeBlastRadiusHandler', async () => {
    const res = await analyzeBlastRadiusHandler({ issueKey: 'PLAT-123' });
    expect(res.errors).toBeUndefined();
    expect(res.issueKey).toBe('PLAT-123');
    expect(typeof res.transitiveCount).toBe('number');
    expect(res.affectedProjects).toContain('PLAT');
  });
});
