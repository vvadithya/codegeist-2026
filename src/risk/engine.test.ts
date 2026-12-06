import { describe, expect, it } from 'vitest';
import bitbucketDeployments from '../../resources/mocks/bitbucket-deployments.json';
import confluencePages from '../../resources/mocks/confluence-pages.json';
import graphEdges from '../../resources/mocks/graph-edges.json';
import jiraEpics from '../../resources/mocks/jira-epics.json';
import type { BitbucketDeployment, ConfluencePage, GraphDependencyEdge, JiraEpic } from '../types';
import { computeRiskSnapshot } from './engine';

const MOCK_NOW = new Date('2026-12-03T10:00:00.000Z');

function loadMockInputs() {
  const epics = (jiraEpics as Array<Omit<JiraEpic, 'assignee'> & { assignee: JiraEpic['assignee'] | null }>).map(
    (epic) => ({
      ...epic,
      assignee: epic.assignee ?? undefined,
    }),
  );
  return {
    epics,
    pages: confluencePages as ConfluencePage[],
    deployments: (bitbucketDeployments as Array<Omit<BitbucketDeployment, 'completedAt'> & { completedAt: string | null }>)
      .map((deployment) => ({
        ...deployment,
        completedAt: deployment.completedAt ?? '',
      })),
    graphEdges: graphEdges as GraphDependencyEdge[],
  };
}

describe('computeRiskSnapshot', () => {
  it('runs deterministically across the full mock fixture set', async () => {
    const inputs = loadMockInputs();
    const snapshot = await computeRiskSnapshot({
      projectKey: 'PLAT',
      ...inputs,
      ruleConfigs: new Map(),
      now: MOCK_NOW,
      siteUrl: 'https://one-atlas-glbw.atlassian.net',
    });

    expect(snapshot.projectKey).toBe('PLAT');
    expect(snapshot.computedAt).toBe(MOCK_NOW.toISOString());
    expect(snapshot.summary.total).toBe(snapshot.risks.length);
    expect(snapshot.risks.length).toBeGreaterThan(0);

    const repeat = await computeRiskSnapshot({
      projectKey: 'PLAT',
      ...inputs,
      ruleConfigs: new Map(),
      now: MOCK_NOW,
      siteUrl: 'https://one-atlas-glbw.atlassian.net',
    });
    expect(repeat.risks.map((r) => r.id)).toEqual(snapshot.risks.map((r) => r.id));
  });

  it('preserves createdAt, applies rule overrides/thresholds, and computes trend', async () => {
    const inputs = loadMockInputs();
    const firstTime = new Date('2026-12-02T10:00:00.000Z');
    const secondTime = new Date('2026-12-03T10:00:00.000Z');

    const first = await computeRiskSnapshot({
      projectKey: 'PLAT',
      ...inputs,
      ruleConfigs: new Map(),
      now: firstTime,
    });

    const second = await computeRiskSnapshot({
      projectKey: 'PLAT',
      ...inputs,
      ruleConfigs: new Map([
        ['R03', { ruleId: 'R03', enabled: true, severityOverride: 'critical' }],
      ]),
      previousSnapshot: first,
      now: secondTime,
    });

    const r03 = second.risks.find((r) => r.category === 'deployment_drift');
    expect(r03?.severity).toBe('critical');
    expect(r03?.createdAt).toBe(firstTime.toISOString());
    expect(r03?.updatedAt).toBe(secondTime.toISOString());
    expect(second.summary.previousComputedAt).toBe(firstTime.toISOString());
    expect(second.summary.trend).toBe('worsening');

    const third = await computeRiskSnapshot({
      projectKey: 'PLAT',
      ...inputs,
      ruleConfigs: new Map([
        ['R08', { ruleId: 'R08', enabled: false }],
        ['R04', { ruleId: 'R04', enabled: true, confidenceThreshold: 99 }],
      ]),
      previousSnapshot: first,
      now: secondTime,
    });
    expect(third.risks.some((r) => r.category === 'untested_integration')).toBe(false);
    expect(third.risks.some((r) => r.category === 'missing_runbook')).toBe(false);
    expect(third.summary.trend).toBe('improving');
  });

  it('completes within 5s for 50 epics and 200 graph edges', async () => {
    const epics: JiraEpic[] = Array.from({ length: 50 }, (_, index) => ({
      key: `PLAT-${index + 1}`,
      summary: `Epic ${index + 1}`,
      status: 'In Progress',
      fixVersions: ['v3.0'],
      assignee: index % 5 === 0 ? undefined : { accountId: `user-${index % 4}`, displayName: `User ${index % 4}` },
      updated: '2026-12-06T00:00:00.000Z',
      customFields: {},
    }));

    const edges: GraphDependencyEdge[] = Array.from({ length: 200 }, (_, index) => ({
      source: { type: 'issue', id: `PLAT-${(index % 50) + 1}`, projectKey: 'PLAT' },
      target: { type: 'issue', id: `PLAT-${((index + 1) % 50) + 1}`, projectKey: 'PLAT' },
      relationship: 'depends_on',
      createdAt: '2026-11-01T00:00:00.000Z',
    }));

    const start = performance.now();
    const snapshot = await computeRiskSnapshot({
      projectKey: 'PLAT',
      epics,
      pages: [],
      deployments: [],
      graphEdges: edges,
      ruleConfigs: new Map(),
      now: MOCK_NOW,
    });
    const elapsedMs = performance.now() - start;

    expect(snapshot.projectKey).toBe('PLAT');
    expect(elapsedMs).toBeLessThan(5000);
  });
});
