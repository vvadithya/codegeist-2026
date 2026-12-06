import { beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../resources/mocks/expected-risks.json';
import type { RiskSnapshot } from '../../types';
import { handler as getRiskReport } from '../mcp/getRiskReport';
import { handler as askRiskRadar } from './agent';

const { snapshotMap } = vi.hoisted(() => ({
  snapshotMap: new Map<string, RiskSnapshot>(),
}));

vi.mock('@forge/api', () => ({
  storage: {
    entity: () => ({
      get: async (key: string) => snapshotMap.get(key),
      set: async (key: string, value: RiskSnapshot) => {
        snapshotMap.set(key, value);
      },
      delete: async (key: string) => {
        snapshotMap.delete(key);
      },
      query: () => ({
        index: () => {
          const buildBuilder = () => ({
            cursor: () => buildBuilder(),
            getMany: async () => ({
              results: Array.from(snapshotMap.entries()).map(([key, value]) => ({ key, value })),
              nextCursor: undefined,
            }),
          });
          return buildBuilder();
        },
      }),
    }),
  },
}));

const deploymentRisk = fixture.risks[0];

beforeEach(() => {
  snapshotMap.clear();
});

it('answers help without needing a project or returning risks', async () => {
  const result = await askRiskRadar({ query: 'What can you do?' });
  expect(result.text).toContain('Explain RISK-001');
  expect(result.text).toContain('Show critical risks');
  expect(result.citations).toBeUndefined();
});

it('looks up the exact risk ID regardless of case or trailing punctuation', async () => {
  const result = await askRiskRadar({ query: 'Can you help me explain RiSk-001?' });
  expect(result.text).toContain(deploymentRisk.title);
  expect(result.text).toContain(fixture.computedAt);
  expect(result.text).not.toContain('RISK-002');
  expect(result.citations).toEqual(deploymentRisk.evidence.map(({ title, url }) => ({ title, url })));
  for (const { id, url } of deploymentRisk.evidence) {
    expect(result.text).toContain(`[${id}](${url})`);
  }

  const noMatch = await askRiskRadar({ query: 'Explain RISK-0010.' });
  expect(noMatch.text).toContain('risk-0010 was not found');
  expect(noMatch.citations).toBeUndefined();
});

it('returns the same five risks in the same order with the same evidence URLs', async () => {
  const rovo = await askRiskRadar({ query: 'What is at risk in PLATFORM?' });
  const report = await getRiskReport({ projectKey: 'plat', limit: 5 });

  expect(report.source).toBe('sample');
  expect(report.projectKey).toBe('PLATFORM');
  expect(report.computedAt).toBe(fixture.computedAt);
  expect(report.summary.total).toBe(7);
  expect(report.risks).toHaveLength(5);
  expect(report.risks[0].severity).toBe('critical');
  expect(rovo.text.match(/\*\*RISK-\d+/g)).toEqual(report.risks.map(({ id }) => `**${id.toUpperCase()}`));
  expect(rovo.citations).toEqual(
    report.risks.flatMap(({ evidence }) => evidence.map(({ title, url }) => ({ title, url }))),
  );
});

it('reads live RiskSnapshot from storage consistently across Rovo and MCP', async () => {
  const liveMobl: RiskSnapshot = {
    projectKey: 'MOBL',
    computedAt: '2026-12-06T20:38:15.991Z',
    risks: [
      {
        id: 'risk-spof-60ad2eb506bf0c006a432a17',
        projectKey: 'MOBL',
        title: 'Single point of failure: Mitch Davis owns 86% of active epics',
        description: 'Mitch Davis owns 6 of 7 active epics.',
        category: 'single_point_of_failure',
        severity: 'high',
        confidence: 80,
        evidence: [
          {
            type: 'jira_issue',
            id: 'MOBL-2',
            title: 'Mobile Release',
            url: 'https://one-atlas-glbw.atlassian.net/browse/MOBL-2',
            timestamp: '2026-12-06T20:30:00Z',
          },
        ],
        affectedEpics: ['MOBL-2'],
        affectedProjects: ['MOBL'],
        status: 'open',
        createdAt: '2026-12-06T20:35:46.010Z',
        updatedAt: '2026-12-06T20:38:15.991Z',
      },
    ],
    summary: {
      total: 1,
      bySeverity: { critical: 0, high: 1, medium: 0, low: 0, info: 0 },
      byCategory: {
        orphaned_dependency: 0,
        stale_spec: 0,
        deployment_drift: 0,
        missing_runbook: 0,
        single_point_of_failure: 1,
        blocked_critical_path: 0,
        scope_creep: 0,
        untested_integration: 0,
      },
      trend: 'stable',
    },
  };
  snapshotMap.set('MOBL', liveMobl);

  const help = await askRiskRadar({ query: 'help' });
  expect(help.text).toContain('MOBL');

  const rovo = await askRiskRadar({ query: 'What is at risk in MOBL?' });
  const mcp = await getRiskReport({ projectKey: 'mobl' });

  expect(mcp.source).toBe('live');
  expect(mcp.computedAt).toBe(liveMobl.computedAt);
  expect(mcp.risks[0].id).toBe('risk-spof-60ad2eb506bf0c006a432a17');
  expect(rovo.text).toContain('Live data · Snapshot computed 2026-12-06T20:38:15.991Z');
  expect(rovo.text).toContain('[MOBL-2](https://one-atlas-glbw.atlassian.net/browse/MOBL-2)');
  expect(rovo.citations).toEqual([
    { title: 'Mobile Release', url: 'https://one-atlas-glbw.atlassian.net/browse/MOBL-2' },
  ]);
});

it('filters Rovo by severity and category, including critical path as a category', async () => {
  const critical = await askRiskRadar({ query: 'Show critical risks' });
  expect(critical.text).toContain('RISK-006');
  expect(critical.text).not.toContain('RISK-001');

  const drift = await askRiskRadar({ query: 'Any deployment drift?' });
  expect(drift.text).toContain('RISK-001');
  expect(drift.text).not.toContain('RISK-006');

  const path = await askRiskRadar({ query: 'Show blocked critical path risks' });
  expect(path.text).toContain('RISK-006');
  expect((await askRiskRadar({ query: 'Show info risks' })).text).toContain('No matching risks');
});

it('filters the MCP response by category, severity and timeframe and preserves the selected evidence', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-06T10:00:00Z'));
  try {
    const filters = { projectKey: ' PLATFORM ', severity: 'high', category: 'deployment_drift' } as const;
    const report = await getRiskReport({ ...filters, timeframe: 'P7D' });
    expect(report.risks).toEqual([
      expect.objectContaining({
        id: deploymentRisk.id,
        title: deploymentRisk.title,
        evidence: deploymentRisk.evidence.map(({ type, id, title, url }) => ({ type, id, title, url })),
      }),
    ]);
    expect((await getRiskReport({ ...filters, timeframe: 'P2D' })).risks).toEqual([]);
  } finally {
    clock.mockRestore();
  }
});

it('rejects invalid MCP inputs and tells both clients when a project is unavailable', async () => {
  await expect(getRiskReport({ projectKey: 'PLATFORM', limit: -1 })).rejects.toThrow();
  await expect(getRiskReport({ projectKey: 'PLATFORM', timeframe: 'last week' })).rejects.toThrow();
  await expect(getRiskReport({ projectKey: 'MOBILE' })).rejects.toThrow('INVALID_PROJECT');
  const rovo = await askRiskRadar({ query: 'Show critical risks in PLATFORM', projectKey: 'MOBILE' });
  expect(rovo.text).toContain('No risk data is available for MOBILE');
});
