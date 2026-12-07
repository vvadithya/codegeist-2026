import { describe, expect, it } from 'vitest';
import type { RiskContext } from './engine';
import { computeReleaseForecast } from './forecast';
import {
  computeIssueLeverage,
  computeOptimalPathToGreen,
  simulateScenario,
} from './simulator';
import type { GraphDependencyEdge, JiraEpic, ConfluencePage } from '../types';

function makeContext(): RiskContext {
  const epics: JiraEpic[] = [
    {
      key: 'MOBL-5',
      summary: 'Mobile Checkout v2.4',
      status: 'In Progress',
      fixVersions: ['v2.4'],
      assignee: { accountId: 'u1', displayName: 'Alex' },
      updated: '2026-12-06T00:00:00Z',
      customFields: {},
    },
    {
      key: 'LEO-10',
      summary: 'Gateway Contract',
      status: 'In Progress',
      fixVersions: ['v2.4'],
      assignee: { accountId: 'u2', displayName: 'Sam' },
      updated: '2026-12-06T00:00:00Z',
      customFields: {},
    },
    {
      key: 'LEO-9',
      summary: 'Token Signing Service',
      status: 'To Do',
      fixVersions: ['v2.4'],
      assignee: undefined,
      updated: '2026-12-06T00:00:00Z',
      customFields: {},
    },
  ];

  const graphEdges: GraphDependencyEdge[] = [
    {
      source: { type: 'issue', id: 'MOBL-5', projectKey: 'MOBL' },
      target: { type: 'issue', id: 'LEO-10', projectKey: 'LEO' },
      relationship: 'depends_on',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      source: { type: 'issue', id: 'LEO-10', projectKey: 'LEO' },
      target: { type: 'issue', id: 'LEO-9', projectKey: 'LEO' },
      relationship: 'depends_on',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  const pages: ConfluencePage[] = [
    {
      id: '100',
      title: 'ADR-004 Mobile Checkout',
      spaceKey: 'MOBL',
      version: 1,
      updatedAt: '2026-10-01T00:00:00Z',
      labels: ['adr'],
      excerpt: 'MOBL-5 architecture spec',
      url: 'https://site.atlassian.net/wiki/spaces/MOBL/pages/100',
    },
  ];

  return {
    projectKey: 'MOBL',
    epics,
    pages,
    deployments: [],
    graphEdges,
    ruleConfigs: new Map(),
    projectVersions: [
      { id: '1', name: 'v2.4', released: false, overdue: true, releaseDate: '2026-12-01' },
    ],
    now: new Date('2026-12-07T00:00:00Z'),
  };
}

describe('Path-to-Green simulator & issue leverage', () => {
  it('simulates cascading resolution when resolving root blocker LEO-9', async () => {
    const ctx = makeContext();
    const sim = await simulateScenario(ctx, [
      {
        id: 'resolve_issue:LEO-9',
        type: 'resolve_issue',
        targetId: 'LEO-9',
        label: 'Resolve LEO-9',
      },
    ]);

    expect(sim.scoreDelta).toBeGreaterThan(0);
    expect(sim.clearedRiskIds.some((id) => id.includes('critical-path') || id.includes('orphaned'))).toBe(true);
  });

  it('computes a minimal ordered Path to Green toward SHIP', async () => {
    const ctx = makeContext();
    const plan = await computeOptimalPathToGreen(ctx, 'SHIP', 4);

    expect(plan.steps.length).toBeGreaterThan(0);
    expect(plan.projectedScore).toBeGreaterThan(plan.baselineScore);
    expect(plan.totalScoreDelta).toBe(plan.projectedScore - plan.baselineScore);
  });

  it('quantifies cross-project leverage for an upstream blocker issue', async () => {
    const moblCtx = makeContext();
    const impacts = await computeIssueLeverage('LEO-9', [
      { projectKey: 'MOBL', context: moblCtx },
    ]);

    expect(impacts).toHaveLength(1);
    expect(impacts[0].projectKey).toBe('MOBL');
    expect(impacts[0].scoreDelta).toBeGreaterThan(0);
  });
});

describe('computeReleaseForecast', () => {
  it('flags at-risk upcoming fixVersion when slope is negative', () => {
    const forecast = computeReleaseForecast({
      projectKey: 'MOBL',
      readiness: {
        score: 54,
        verdict: 'CAUTION',
        blockingCount: 2,
        deltaFromPrevious: -4,
        topReasons: ['[HIGH] Overdue release'],
      },
      history: [
        { computedAt: '2026-12-04T00:00:00Z', readinessScore: 62, verdict: 'CAUTION', total: 4, critical: 0, high: 2, medium: 2, low: 0 },
        { computedAt: '2026-12-05T00:00:00Z', readinessScore: 58, verdict: 'CAUTION', total: 4, critical: 0, high: 2, medium: 2, low: 0 },
        { computedAt: '2026-12-06T00:00:00Z', readinessScore: 54, verdict: 'CAUTION', total: 5, critical: 0, high: 2, medium: 3, low: 0 },
      ],
      projectVersions: [
        { id: '1', name: 'v2.4', released: false, releaseDate: '2026-12-10' },
      ],
      now: new Date('2026-12-07T00:00:00Z'),
    });

    expect(forecast.status).toBe('at_risk');
    expect(forecast.slopePerSync).toBe(-4);
    expect(forecast.nearestVersionName).toBe('v2.4');
    expect(forecast.projectedVerdictAtRelease).toBe('HOLD');
  });
});
