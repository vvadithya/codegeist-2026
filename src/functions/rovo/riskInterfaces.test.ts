import { beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../fixtures/expected-risks.json';
import type { RiskSnapshot } from '../../types';
import { handler as evaluateChangeRisk } from '../mcp/evaluateChangeRisk';
import { handler as getRiskReport } from '../mcp/getRiskReport';
import { handler as listMonitoredProjects } from '../mcp/listMonitoredProjects';
import { handler as askRiskRadar } from './agent';
import { handler as analyzeBlastRadiusAction } from './blastRadius';
import { handler as auditSpecDrift } from './auditSpecDrift';
import { handler as createMitigationTask } from './createMitigationTask';
import { handler as getReleaseReadiness } from './releaseReadiness';
import { handler as publishReleasePassport } from './publishReleasePassport';
import { handler as simulatePathToGreen } from './simulatePathToGreen';

vi.mock('@forge/llm', () => ({
  chat: vi.fn().mockRejectedValue(new Error('offline test fallback')),
}));

const { kvRecords, snapshotMap, userJiraMock, userConfluenceMock, appJiraMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  snapshotMap: new Map<string, RiskSnapshot>(),
  userJiraMock: vi.fn(),
  userConfluenceMock: vi.fn(),
  appJiraMock: vi.fn(),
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

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestJira: userJiraMock, requestConfluence: userConfluenceMock }),
    asApp: () => ({ requestJira: appJiraMock }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
}));

const deploymentRisk = fixture.risks[0];

beforeEach(() => {
  kvRecords.clear();
  snapshotMap.clear();
  userJiraMock.mockReset();
  appJiraMock.mockReset();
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
        team_ownership_gap: 0,
        cross_team_bottleneck: 0,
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

it('serves get_release_readiness, analyze_blast_radius, list_monitored_projects, and create_mitigation_task', async () => {
  const readiness = await getReleaseReadiness({ projectKey: 'PLATFORM' });
  expect(readiness.readiness.verdict).toBe('HOLD');
  expect(readiness.readiness.score).toBe(34);
  expect(readiness.topBlockers.length).toBeGreaterThan(0);

  const blast = await analyzeBlastRadiusAction({ issueKey: 'PLAT-123' });
  expect(blast.directDependents).toEqual(['MOB-201', 'MOB-203']);
  expect(blast.affectedProjects).toEqual(['PLAT', 'MOB', 'INFRA']);

  const projects = await listMonitoredProjects();
  expect(projects.projects).toHaveLength(1);
  expect(projects.projects[0].verdict).toBe('HOLD');

  const portfolio = await askRiskRadar({ query: 'Show risks across all projects' });
  expect(portfolio.text).toContain('Portfolio Release Readiness');

  appJiraMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ baseUrl: 'https://one-atlas-glbw.atlassian.net' }),
  });
  userJiraMock.mockImplementation(async (url: string) => {
    if (url.includes('/rest/api/3/issueLink')) {
      return { ok: true, status: 201, headers: { get: () => null }, text: async () => '' };
    }
    return {
      ok: true,
      status: 201,
      headers: { get: () => null },
      json: async () => ({ key: 'PLAT-999' }),
    };
  });

  const created = await createMitigationTask({ riskId: 'risk-001', projectKey: 'PLAT' });
  expect(created.ok).toBe(true);
  expect(created.issueKey).toBe('PLAT-999');
  expect(created.linkedEpic).toBe('PLAT-123');
  expect(created.issueUrl).toBe('https://one-atlas-glbw.atlassian.net/browse/PLAT-999');
});

it('validates inputs and propagates clean errors across createMitigationTask, analyzeBlastRadius, and getReleaseReadiness', async () => {
  await expect(createMitigationTask({ riskId: 'risk-nonexistent', projectKey: 'PLAT' })).rejects.toThrow(
    'RISK_NOT_FOUND',
  );
  await expect(analyzeBlastRadiusAction({ issueKey: 'not-an-issue' })).rejects.toThrow('INVALID_ISSUE_KEY');
  await expect(getReleaseReadiness({ projectKey: 'UNKNOWN' })).rejects.toThrow('INVALID_PROJECT');

  userJiraMock.mockResolvedValue({
    ok: false,
    status: 403,
    headers: { get: () => null },
    text: async () => 'Forbidden',
  });
  await expect(createMitigationTask({ riskId: 'risk-001', projectKey: 'PLAT' })).rejects.toThrow(
    'JIRA_CREATE_FAILED: HTTP 403',
  );
});

it('filters team_ownership_gap in Rovo and aggregates multi-project live portfolio readiness', async () => {
  snapshotMap.set('PLAT', {
    ...(fixture as RiskSnapshot),
    projectKey: 'PLAT',
    readiness: { score: 62, verdict: 'CAUTION', blockingCount: 1, deltaFromPrevious: 0, topReasons: [] },
    risks: [
      {
        id: 'risk-team-ownership-unowned-PLAT',
        projectKey: 'PLAT',
        title: 'Team ownership gap: PLAT has no owning Atlassian Team',
        description: 'Missing team mapping in Teamwork Graph.',
        category: 'team_ownership_gap',
        severity: 'medium',
        confidence: 78,
        evidence: [],
        affectedEpics: ['PLAT-1'],
        affectedProjects: ['PLAT'],
        status: 'open',
        createdAt: '2026-12-07T00:00:00Z',
        updatedAt: '2026-12-07T00:00:00Z',
      },
    ],
  });
  snapshotMap.set('MOBL', {
    ...(fixture as RiskSnapshot),
    projectKey: 'MOBL',
    readiness: { score: 92, verdict: 'SHIP', blockingCount: 0, deltaFromPrevious: 4, topReasons: [] },
    risks: [],
    summary: { ...(fixture as RiskSnapshot).summary, total: 0 },
  });

  const ownership = await askRiskRadar({ query: 'Show team ownership risks in PLAT' });
  expect(ownership.text).toContain('RISK-TEAM-OWNERSHIP-UNOWNED-PLAT');

  const portfolio = await askRiskRadar({ query: 'Show portfolio readiness across all projects' });
  expect(portfolio.text).toContain('Portfolio Release Readiness (Live data)');
  expect(portfolio.text).toContain('**PLAT**: CAUTION (62/100)');
  expect(portfolio.text).toContain('**MOBL**: SHIP (92/100)');
});

it('runs simulate_path_to_green and evaluate_change_risk MCP pre-merge gate', async () => {
  const sim = await simulatePathToGreen({ projectKey: 'PLATFORM', targetVerdict: 'SHIP' });
  expect(sim.projectKey).toBe('PLATFORM');
  expect(sim.steps.length).toBeGreaterThan(0);
  expect(sim.projectedScore).toBeGreaterThan(sim.baselineScore);
  expect(sim.summaryText).toContain('Path to SHIP');

  const changeGate = await evaluateChangeRisk({
    projectKey: 'PLATFORM',
    branchName: 'feat/PLAT-123-auth',
    changedPaths: ['src/auth/oauth.ts'],
    targetVersion: 'v2.4',
  });
  expect(changeGate.projectKey).toBe('PLATFORM');
  expect(['ALLOW', 'WARN', 'BLOCK']).toContain(changeGate.gateVerdict);
  expect(changeGate.evaluatedIssues).toContain('PLAT-123');
  expect(changeGate.prRiskMarkdown).toContain('Risk Radar Pre-Merge Gate');
  expect(changeGate.prRiskMarkdown).toContain('feat/PLAT-123-auth');

  const drift = await auditSpecDrift({ projectKey: 'PLATFORM' });
  expect(drift.summaryText).toContain('Semantic Spec Drift Audit');
  expect(drift.mismatches.length).toBeGreaterThan(0);

  userConfluenceMock.mockImplementation(async (url: string) => {
    if (url.includes('/wiki/api/v2/spaces')) {
      return { ok: true, status: 200, json: async () => ({ results: [{ id: '9001', key: 'PLATFORM' }] }) };
    }
    if (url.includes('/wiki/api/v2/pages')) {
      return { ok: true, status: 200, json: async () => ({ id: '888', _links: { webui: '/spaces/PLATFORM/pages/888' } }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });

  const passport = await publishReleasePassport({ projectKey: 'PLATFORM', mode: 'passport', fixVersion: 'v2.4' });
  expect(passport.ok).toBe(true);
  expect(passport.entryHash).toHaveLength(64);
  expect(passport.summaryText).toContain('Published signed Release Passport');
});
