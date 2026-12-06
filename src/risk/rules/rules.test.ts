import { describe, expect, it } from 'vitest';
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
} from '../../types';
import {
  detectBlockedCriticalPath,
  detectDeploymentDrift,
  detectMissingRunbook,
  detectOrphanedDependency,
  detectScopeCreep,
  detectSinglePointOfFailure,
  detectStaleSpec,
  detectUntestedIntegration,
  versionsDiffer,
} from './index';

const NOW = new Date('2026-12-07T00:00:00.000Z');
const SITE_URL = 'https://one-atlas-glbw.atlassian.net';

function makeEpic(overrides: Partial<JiraEpic> & { key: string }): JiraEpic {
  return {
    summary: `Summary for ${overrides.key}`,
    status: 'In Progress',
    fixVersions: [],
    updated: '2026-12-06T00:00:00.000Z',
    customFields: {},
    ...overrides,
  };
}

function makePage(overrides: Partial<ConfluencePage> & { id: string }): ConfluencePage {
  return {
    title: `Page ${overrides.id}`,
    spaceKey: 'PLAT',
    version: 1,
    updatedAt: '2026-10-01T00:00:00.000Z',
    labels: [],
    excerpt: '',
    url: `${SITE_URL}/wiki/spaces/PLAT/pages/${overrides.id}`,
    ...overrides,
  };
}

function makeDeployment(overrides: Partial<BitbucketDeployment> & { id: string }): BitbucketDeployment {
  return {
    environment: 'PROD',
    version: 'v1.0.0',
    status: 'SUCCESSFUL',
    completedAt: '2026-12-06T00:00:00.000Z',
    repository: 'platform/api-gateway',
    commitHash: 'abc123',
    ...overrides,
  };
}

function makeEdge(
  sourceId: string,
  targetId: string,
  relationship: GraphDependencyEdge['relationship'],
  targetType: 'issue' | 'page' = 'issue',
): GraphDependencyEdge {
  return {
    source: { type: 'issue', id: sourceId, projectKey: sourceId.split('-')[0] },
    target: {
      type: targetType,
      id: targetId,
      projectKey: targetType === 'issue' ? targetId.split('-')[0] : 'ARCH',
    },
    relationship,
    createdAt: '2026-11-01T00:00:00.000Z',
  };
}

describe('R01 orphaned dependency', () => {
  it('flags cross-project depends_on and blocks edges when target dependency is unassigned and open', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-2', status: 'To Do', assignee: undefined }),
      makeEpic({ key: 'SECOPS-3', status: 'In Progress', assignee: undefined }),
    ];
    const risks = detectOrphanedDependency({
      projectKey: 'PLAT',
      epics,
      graphEdges: [
        makeEdge('PLAT-1', 'MOBL-2', 'depends_on'),
        makeEdge('SECOPS-3', 'PLAT-1', 'blocks'), // SECOPS-3 blocks PLAT-1, so PLAT-1 depends on unassigned SECOPS-3
      ],
      siteUrl: SITE_URL,
      now: NOW,
    });

    expect(risks).toHaveLength(2);
    expect(risks[0].category).toBe('orphaned_dependency');
    expect(risks[0].evidence[1].url).toBe(`${SITE_URL}/browse/PLAT-1`);
    expect(risks[0].affectedProjects).toEqual(['PLAT', 'MOBL']);
    expect(risks[1].affectedEpics).toEqual(['PLAT-1', 'SECOPS-3']);
  });

  it('ignores same-project dependencies, assigned targets, and closed targets', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'PLAT-2', assignee: undefined }),
      makeEpic({ key: 'MOBL-3', assignee: { accountId: 'u2', displayName: 'Bob' } }),
      makeEpic({ key: 'MOBL-4', status: 'Done', assignee: undefined }),
    ];
    const risks = detectOrphanedDependency({
      projectKey: 'PLAT',
      epics,
      graphEdges: [
        makeEdge('PLAT-1', 'PLAT-2', 'depends_on'),
        makeEdge('PLAT-1', 'MOBL-3', 'depends_on'),
        makeEdge('PLAT-1', 'MOBL-4', 'depends_on'),
      ],
      now: NOW,
    });
    expect(risks).toHaveLength(0);
  });
});

describe('R02 stale spec', () => {
  it('fires only when spec is older than threshold AND linked active epic was recently updated', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', updated: '2026-12-05T00:00:00.000Z' }),
      makeEpic({ key: 'PLAT-2', updated: '2026-11-01T00:00:00.000Z' }),
    ];
    const pages = [
      makePage({ id: '101', labels: ['adr'], updatedAt: '2026-10-01T00:00:00.000Z' }),
      makePage({ id: '102', labels: ['spec'], updatedAt: '2026-12-01T00:00:00.000Z' }),
    ];
    const graphEdges = [
      makeEdge('PLAT-1', '101', 'relates_to', 'page'),
      makeEdge('PLAT-2', '101', 'relates_to', 'page'),
      makeEdge('PLAT-1', '102', 'relates_to', 'page'),
    ];

    const risks = detectStaleSpec({
      projectKey: 'PLAT',
      epics,
      pages,
      graphEdges,
      staleDaysThreshold: 30,
      epicRecentDaysThreshold: 14,
      siteUrl: SITE_URL,
      now: NOW,
    });

    expect(risks).toHaveLength(1);
    expect(risks[0].affectedEpics).toEqual(['PLAT-1']);
  });
});

describe('R03 deployment drift', () => {
  it('detects version drift against latest successful PROD deployment and normalizes semver', () => {
    expect(versionsDiffer('v2.1', '2.1.0')).toBe(false);
    expect(versionsDiffer('v2.3', '2.1.0')).toBe(true);

    const epics = [
      makeEpic({ key: 'PLAT-1', status: 'In Progress', fixVersions: ['v2.3'] }),
      makeEpic({ key: 'PLAT-2', status: 'In Progress', fixVersions: ['2.1.0'] }),
      makeEpic({ key: 'PLAT-3', status: 'Done', fixVersions: ['v9.0'] }),
    ];
    const deployments = [
      makeDeployment({ id: 'd-old', version: 'v1.9', completedAt: '2026-11-01T00:00:00Z' }),
      makeDeployment({ id: 'd-prod', version: 'v2.1', completedAt: '2026-12-01T00:00:00Z' }),
      makeDeployment({ id: 'd-fail', version: 'v9.9', status: 'FAILED', completedAt: '2026-12-05T00:00:00Z' }),
      makeDeployment({ id: 'd-stg', environment: 'STAGING', version: 'v2.3', completedAt: '2026-12-06T00:00:00Z' }),
    ];

    const risks = detectDeploymentDrift({
      projectKey: 'PLAT',
      epics,
      deployments,
      siteUrl: SITE_URL,
      now: NOW,
    });

    expect(risks).toHaveLength(1);
    expect(risks[0].affectedEpics).toEqual(['PLAT-1']);
    expect(risks[0].evidence[0].id).toBe('d-prod');
  });
});

describe('R04 missing runbook', () => {
  it('flags deployed repo without runbook, suppresses when runbook exists, and skips when Confluence unavailable', () => {
    const epics = [makeEpic({ key: 'PLAT-1' })];
    const deployments = [makeDeployment({ id: 'd1', repository: 'platform/api-gateway' })];

    const missing = detectMissingRunbook({
      projectKey: 'PLAT',
      epics,
      deployments,
      pages: [makePage({ id: '1', spaceKey: 'PLAT', labels: ['adr'] })],
      now: NOW,
    });
    expect(missing).toHaveLength(1);

    const suppressed = detectMissingRunbook({
      projectKey: 'PLAT',
      epics,
      deployments,
      pages: [makePage({ id: '2', spaceKey: 'PLAT', labels: ['runbook'] })],
      now: NOW,
    });
    expect(suppressed).toHaveLength(0);

    const unavailable = detectMissingRunbook({
      projectKey: 'PLAT',
      epics,
      deployments,
      pages: [],
      confluenceAvailable: false,
      now: NOW,
    });
    expect(unavailable).toHaveLength(0);
  });
});

describe('R05 single point of failure', () => {
  it('detects high active-epic ownership concentration and honors commitOwnership when provided', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'a1', displayName: 'Alice' } }),
      makeEpic({ key: 'PLAT-2', assignee: { accountId: 'a1', displayName: 'Alice' } }),
      makeEpic({ key: 'PLAT-3', status: 'Done', assignee: { accountId: 'b1', displayName: 'Bob' } }),
    ];

    const proxyRisks = detectSinglePointOfFailure({ projectKey: 'PLAT', epics, now: NOW });
    expect(proxyRisks).toHaveLength(1);
    expect(proxyRisks[0].owner).toBe('a1');

    // Mixed issue types evaluate active Epics only when >= 2 active Epics exist
    const mixedIssues = [
      makeEpic({ key: 'PLAT-10', issueType: 'Epic', assignee: { accountId: 'a1', displayName: 'Alice' } }),
      makeEpic({ key: 'PLAT-11', issueType: 'Epic', assignee: { accountId: 'a1', displayName: 'Alice' } }),
      makeEpic({ key: 'PLAT-12', issueType: 'Task', assignee: { accountId: 'b1', displayName: 'Bob' } }),
      makeEpic({ key: 'PLAT-13', issueType: 'Story', assignee: { accountId: 'c1', displayName: 'Carol' } }),
    ];
    const epicOnlyRisks = detectSinglePointOfFailure({ projectKey: 'PLAT', epics: mixedIssues, now: NOW });
    expect(epicOnlyRisks).toHaveLength(1);
    expect(epicOnlyRisks[0].owner).toBe('a1');

    const commitRisks = detectSinglePointOfFailure({
      projectKey: 'PLAT',
      epics,
      commitOwnership: {
        a1: { displayName: 'Alice', share: 0.5, repository: 'platform/api-gateway' },
        b1: { displayName: 'Bob', share: 0.85, repository: 'platform/api-gateway' },
      },
      now: NOW,
    });
    expect(commitRisks).toHaveLength(1);
    expect(commitRisks[0].owner).toBe('b1');
  });
});

describe('R06 blocked critical path', () => {
  it('detects chains > 3 with directional blocks/depends_on, ignores resolved nodes, and handles cycles', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1' }),
      makeEpic({ key: 'PLAT-2' }),
      makeEpic({ key: 'PLAT-3' }),
      makeEpic({ key: 'PLAT-4' }),
      makeEpic({ key: 'PLAT-5' }),
      makeEpic({ key: 'PLAT-DONE', status: 'Done' }),
    ];

    const edges: GraphDependencyEdge[] = [
      makeEdge('PLAT-2', 'PLAT-1', 'blocks'), // PLAT-1 waits on PLAT-2
      makeEdge('PLAT-2', 'PLAT-3', 'depends_on'),
      makeEdge('PLAT-3', 'PLAT-4', 'depends_on'),
      makeEdge('PLAT-4', 'PLAT-5', 'depends_on'),
      // Cycle back edge should not infinite loop
      makeEdge('PLAT-5', 'PLAT-2', 'depends_on'),
      // Resolved branch should not trigger
      makeEdge('PLAT-DONE', 'PLAT-3', 'depends_on'),
    ];

    const risks = detectBlockedCriticalPath({
      projectKey: 'PLAT',
      epics,
      graphEdges: edges,
      maxChainLength: 3,
      now: NOW,
    });

    expect(risks).toHaveLength(1);
    expect(risks[0].affectedEpics).toContain('PLAT-1');
    expect(risks[0].severity).toBe('critical');
  });
});

describe('R07 scope creep', () => {
  it('enforces rolling time window and capacity increase checks', () => {
    const epics = [
      makeEpic({
        key: 'PLAT-1',
        updated: '2026-12-05T00:00:00Z',
        customFields: { recentIssueCount: 18, baselineIssueCount: 10, addedAssignees: 0 },
      }),
      makeEpic({
        key: 'PLAT-2',
        updated: '2026-12-05T00:00:00Z',
        customFields: { recentIssueCount: 18, baselineIssueCount: 10, addedAssignees: 2 },
      }),
      makeEpic({
        key: 'PLAT-3',
        updated: '2026-10-01T00:00:00Z', // Outside 14d window
        customFields: { recentIssueCount: 20, baselineIssueCount: 10, addedAssignees: 0 },
      }),
    ];

    const risks = detectScopeCreep({
      projectKey: 'PLAT',
      epics,
      windowDays: 14,
      growthThreshold: 0.5,
      now: NOW,
    });

    expect(risks).toHaveLength(1);
    expect(risks[0].affectedEpics).toEqual(['PLAT-1']);
  });
});

describe('R08 untested integration', () => {
  it('flags untested cross-project dependencies, respects test signals, and skips when unavailable', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-1', assignee: { accountId: 'u2', displayName: 'Bob' } }),
    ];
    const graphEdges = [makeEdge('PLAT-1', 'MOBL-1', 'depends_on')];

    expect(
      detectUntestedIntegration({ projectKey: 'PLAT', epics, graphEdges, now: NOW }),
    ).toHaveLength(1);

    expect(
      detectUntestedIntegration({
        projectKey: 'PLAT',
        epics,
        graphEdges: [makeEdge('MOBL-1', 'PLAT-1', 'blocks')],
        now: NOW,
      }),
    ).toHaveLength(1);

    expect(
      detectUntestedIntegration({
        projectKey: 'PLAT',
        epics,
        graphEdges,
        integrationTestSignals: { available: true, testedPairs: [['PLAT', 'MOBL']] },
        now: NOW,
      }),
    ).toHaveLength(0);

    expect(
      detectUntestedIntegration({
        projectKey: 'PLAT',
        epics,
        graphEdges,
        integrationTestSignals: { available: false },
        now: NOW,
      }),
    ).toHaveLength(0);
  });
});
