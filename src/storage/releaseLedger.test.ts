import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GENESIS_HASH,
  appendLedgerEntry,
  getProjectLedger,
  persistLedgerEntry,
  prepareLedgerEntry,
  verifyLedgerChain,
} from './releaseLedger';

const { entityRecords } = vi.hoisted(() => ({
  entityRecords: new Map<string, Map<string, unknown>>(),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    entity: (name: string) => {
      let map = entityRecords.get(name);
      if (!map) {
        map = new Map<string, unknown>();
        entityRecords.set(name, map);
      }
      return {
        get: async (key: string) => map!.get(key),
        set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
          if (options?.keyPolicy === 'FAIL_IF_EXISTS' && map!.has(key)) throw new Error('Key already exists');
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

beforeEach(() => {
  entityRecords.clear();
});

describe('SHA-256 releaseLedger', () => {
  it('appends concurrent events without forking and keeps a backdated event in chain order', async () => {
    const input = { projectKey: 'PLAT', eventType: 'BREAK_GLASS_OVERRIDE', score: 35, verdict: 'HOLD' } as const;
    await Promise.all([
      appendLedgerEntry({ ...input, timestamp: '2026-12-07T10:00:00.000Z' }),
      appendLedgerEntry({ ...input, timestamp: '2026-12-07T10:00:00.000Z' }),
    ]);
    await appendLedgerEntry({ ...input, timestamp: '2026-12-06T09:00:00.000Z' });
    const ledger = await getProjectLedger('PLAT');
    expect(ledger).toHaveLength(3);
    expect(verifyLedgerChain(ledger)).toEqual({ valid: true, checkedCount: 3 });
    expect(ledger[2].timestamp > ledger[1].timestamp).toBe(true);
  });
  it('chains entries with SHA-256 digests and verifies intact chains', async () => {
    const first = await appendLedgerEntry({
      projectKey: 'MOBL',
      eventType: 'BREAK_GLASS_OVERRIDE',
      score: 35,
      verdict: 'HOLD',
      actorAccountId: 'acc-1',
      issueKey: 'MOBL-5',
      justification: 'P0 hotfix override',
      blockingRiskIds: ['risk-001'],
      timestamp: '2026-12-07T10:00:00.000Z',
    });

    const second = await appendLedgerEntry({
      projectKey: 'MOBL',
      eventType: 'RELEASE_PASSPORT',
      score: 88,
      verdict: 'SHIP',
      actorAccountId: 'acc-2',
      fixVersion: 'v2.4',
      justification: 'Signed Go/No-Go sign-off',
      confluencePageUrl: 'https://site.atlassian.net/wiki/pages/101',
      blockingRiskIds: [],
      timestamp: '2026-12-07T11:00:00.000Z',
    });

    expect(first.prevHash).toBe(GENESIS_HASH);
    expect(second.prevHash).toBe(first.entryHash);

    const ledger = await getProjectLedger('MOBL');
    expect(ledger).toHaveLength(2);
    expect(verifyLedgerChain(ledger)).toEqual({ valid: true, checkedCount: 2 });
  });

  it('detects tampering if any ledger entry field is altered', async () => {
    await appendLedgerEntry({
      projectKey: 'PLAT',
      eventType: 'BREAK_GLASS_OVERRIDE',
      score: 40,
      verdict: 'HOLD',
      actorAccountId: 'acc-1',
      issueKey: 'PLAT-1',
      justification: 'Original justification',
      timestamp: '2026-12-07T10:00:00.000Z',
    });

    const ledger = await getProjectLedger('PLAT');
    const tampered = [{ ...ledger[0], score: 95 }];
    const verification = verifyLedgerChain(tampered);

    expect(verification.valid).toBe(false);
    expect(verification.brokenAtId).toBe(ledger[0].id);
  });

  it('maintains strictly monotonic ordering on rapid back-to-back writes and two-phase prepare/persist', async () => {
    const prepared = await prepareLedgerEntry({
      projectKey: 'RAPID',
      eventType: 'RELEASE_PASSPORT',
      score: 90,
      verdict: 'SHIP',
      actorAccountId: 'acc-1',
    });
    expect(await getProjectLedger('RAPID')).toHaveLength(0);

    await persistLedgerEntry(prepared);
    const second = await appendLedgerEntry({
      projectKey: 'RAPID',
      eventType: 'BREAK_GLASS_OVERRIDE',
      score: 45,
      verdict: 'HOLD',
      actorAccountId: 'acc-2',
      issueKey: 'RAPID-9',
    });

    const ledger = await getProjectLedger('RAPID');
    expect(ledger).toHaveLength(2);
    expect(Date.parse(second.timestamp)).toBeGreaterThan(Date.parse(prepared.timestamp));
    expect(second.prevHash).toBe(prepared.entryHash);
    expect(verifyLedgerChain(ledger)).toEqual({ valid: true, checkedCount: 2 });
  });
});
