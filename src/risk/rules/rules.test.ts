import { describe, expect, it } from 'vitest';
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
} from '../../types';
import {
  detectBlockedCriticalPath,
  detectCrossTeamBottleneck,
  detectDeploymentDrift,
  detectMissingRunbook,
  detectOrphanedDependency,
  detectScopeCreep,
  detectSinglePointOfFailure,
  detectStaleSpec,
  detectTeamOwnershipGap,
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

    const crossProjectChain = detectBlockedCriticalPath({
      projectKey: 'PLAT',
      epics: [
        makeEpic({ key: 'PLAT-1' }),
        makeEpic({ key: 'MOBL-1' }),
        makeEpic({ key: 'SECOPS-1' }),
      ],
      graphEdges: [
        makeEdge('PLAT-1', 'MOBL-1', 'depends_on'),
        makeEdge('MOBL-1', 'SECOPS-1', 'depends_on'),
      ],
      maxChainLength: 3,
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(crossProjectChain).toHaveLength(1);
    expect(crossProjectChain[0].severity).toBe('high');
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

describe('R09 team ownership gap & native fallbacks', () => {
  it('flags unowned spaces and disjoint cross-team handoffs via Teamwork Graph', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-2', assignee: undefined }),
    ];
    const edges = [makeEdge('PLAT-1', 'MOBL-2', 'depends_on')];

    const unownedRisks = detectTeamOwnershipGap({
      projectKey: 'PLAT',
      epics,
      pages: [],
      graphEdges: edges,
      teamworkGraph: {
        available: true,
        queriedAt: NOW.toISOString(),
        teamsBySpace: {},
        spacesByTeam: {},
        pageOwners: {},
        linkedDeployments: [],
        linkedPullRequests: [],
      },
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(unownedRisks.some((r) => r.id === 'risk-team-ownership-unowned-PLAT')).toBe(true);

    const handoffRisks = detectTeamOwnershipGap({
      projectKey: 'PLAT',
      epics,
      pages: [],
      graphEdges: edges,
      teamworkGraph: {
        available: true,
        queriedAt: NOW.toISOString(),
        teamsBySpace: {
          PLAT: [{ teamId: 't1', displayName: 'Platform Team' }],
          MOBL: [{ teamId: 't2', displayName: 'Mobile Team' }],
        },
        spacesByTeam: {},
        pageOwners: {},
        linkedDeployments: [],
        linkedPullRequests: [],
      },
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(handoffRisks.some((r) => r.id === 'risk-team-ownership-handoff-PLAT-1-MOBL-2')).toBe(true);
  });

  it('ignores unrelated dependencies and non-blocking issue links for team ownership', () => {
    const risks = detectTeamOwnershipGap({
      projectKey: 'PLAT',
      epics: [makeEpic({ key: 'PLAT-1' }), makeEpic({ key: 'MOBL-2' }), makeEpic({ key: 'SEC-3' })],
      pages: [],
      graphEdges: [makeEdge('MOBL-2', 'SEC-3', 'blocks'), makeEdge('PLAT-1', 'MOBL-2', 'relates_to')],
      teamworkGraph: {
        available: true,
        queriedAt: NOW.toISOString(),
        teamsBySpace: {
          MOBL: [{ teamId: 't1', displayName: 'Mobile' }],
          SEC: [{ teamId: 't2', displayName: 'Security' }],
        },
        spacesByTeam: {},
        pageOwners: {},
        linkedDeployments: [],
        linkedPullRequests: [],
      },
      now: NOW,
    });

    expect(risks).toEqual([]);
  });

  it('matches stale specs by epic key mention, detects native release drift & missing runbook, and never emits ex/graphql URLs', () => {
    const staleByMention = detectStaleSpec({
      projectKey: 'PLAT',
      epics: [makeEpic({ key: 'PLAT-99', updated: '2026-12-05T00:00:00Z' })],
      pages: [makePage({ id: '201', title: 'ADR: PLAT-99 Architecture', labels: ['adr'], updatedAt: '2026-10-01T00:00:00Z' })],
      graphEdges: [],
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(staleByMention).toHaveLength(1);
    expect(staleByMention[0].evidence.every((e) => !e.url.includes('/ex/graphql'))).toBe(true);

    const releaseDrift = detectDeploymentDrift({
      projectKey: 'PLAT',
      epics: [makeEpic({ key: 'PLAT-1', status: 'In Progress', fixVersions: ['v2.0'] })],
      deployments: [],
      projectVersions: [{ id: 'ver-1', name: 'v2.0', released: false, overdue: true, releaseDate: '2026-11-30' }],
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(releaseDrift).toHaveLength(1);
    expect(releaseDrift[0].category).toBe('deployment_drift');

    const nativeMissingRunbook = detectMissingRunbook({
      projectKey: 'PLAT',
      epics: [makeEpic({ key: 'PLAT-1', status: 'In Progress', fixVersions: ['v2.0'] })],
      deployments: [],
      pages: [makePage({ id: '1', spaceKey: 'PLAT', labels: ['adr'] })],
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(nativeMissingRunbook).toHaveLength(1);
    expect(nativeMissingRunbook[0].category).toBe('missing_runbook');
  });
});

describe('Additional R01-R09 edge cases', () => {
  it('R01 deduplicates repeated cross-project dependency edges for the same epic pair', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-2', status: 'In Progress', assignee: undefined }),
    ];
    const risks = detectOrphanedDependency({
      projectKey: 'PLAT',
      epics,
      graphEdges: [
        makeEdge('PLAT-1', 'MOBL-2', 'depends_on'),
        makeEdge('MOBL-2', 'PLAT-1', 'blocks'),
      ],
      now: NOW,
    });
    expect(risks).toHaveLength(1);
  });

  it('R02 detects stale spec via excerpt mention and suppresses fresh specs within threshold', () => {
    const epics = [makeEpic({ key: 'PLAT-88', updated: '2026-12-06T00:00:00.000Z' })];
    const staleViaExcerpt = detectStaleSpec({
      projectKey: 'PLAT',
      epics,
      pages: [
        makePage({
          id: '301',
          title: 'Gateway Architecture Spec',
          labels: [],
          excerpt: 'Tracks changes for PLAT-88 rollout.',
          updatedAt: '2026-10-01T00:00:00.000Z',
        }),
      ],
      graphEdges: [],
      now: NOW,
    });
    expect(staleViaExcerpt).toHaveLength(1);

    const freshSpec = detectStaleSpec({
      projectKey: 'PLAT',
      epics,
      pages: [
        makePage({
          id: '302',
          title: 'Gateway Architecture Spec',
          labels: ['spec'],
          excerpt: 'Tracks PLAT-88.',
          updatedAt: '2026-11-25T00:00:00.000Z',
        }),
      ],
      graphEdges: [],
      staleDaysThreshold: 30,
      now: NOW,
    });
    expect(freshSpec).toHaveLength(0);
  });

  it('R03 normalizes semver variations and detects released-while-open fixVersion drift', () => {
    expect(versionsDiffer('v2.4', '2.4.0')).toBe(false);
    expect(versionsDiffer('v2.4.1', '2.4.0')).toBe(true);

    const risks = detectDeploymentDrift({
      projectKey: 'PLAT',
      epics: [makeEpic({ key: 'PLAT-7', status: 'In Progress', fixVersions: ['v3.0'] })],
      deployments: [],
      projectVersions: [{ id: 'ver-30', name: '3.0', released: true }],
      siteUrl: SITE_URL,
      now: NOW,
    });
    expect(risks).toHaveLength(1);
    expect(risks[0].description).toContain('already marked Released');
  });

  it('R04 recognizes runbook keywords in page title and honors projectSpaceMap', () => {
    const risks = detectMissingRunbook({
      projectKey: 'SECOPS',
      epics: [makeEpic({ key: 'SECOPS-1', fixVersions: ['v1.0'] })],
      deployments: [makeDeployment({ id: 'd9', repository: 'sec/vault' })],
      projectRepoMap: { SECOPS: 'sec/vault' },
      projectSpaceMap: { SECOPS: ['SEC'] },
      pages: [makePage({ id: '77', title: 'Vault Production Runbook', spaceKey: 'SEC', labels: [] })],
      now: NOW,
    });
    expect(risks).toHaveLength(0);
  });

  it('R05 returns no SPOF risk when fewer than 2 active epics exist', () => {
    const risks = detectSinglePointOfFailure({
      projectKey: 'PLAT',
      epics: [
        makeEpic({ key: 'PLAT-1', status: 'In Progress', assignee: { accountId: 'a1', displayName: 'Alice' } }),
        makeEpic({ key: 'PLAT-2', status: 'Done', assignee: { accountId: 'b1', displayName: 'Bob' } }),
      ],
      now: NOW,
    });
    expect(risks).toHaveLength(0);
  });

  it('R06 terminates cleanly on a pure short dependency cycle below threshold', () => {
    const epics = [makeEpic({ key: 'PLAT-1' }), makeEpic({ key: 'PLAT-2' })];
    const risks = detectBlockedCriticalPath({
      projectKey: 'PLAT',
      epics,
      graphEdges: [
        makeEdge('PLAT-1', 'PLAT-2', 'depends_on'),
        makeEdge('PLAT-2', 'PLAT-1', 'depends_on'),
      ],
      maxChainLength: 3,
      now: NOW,
    });
    expect(risks).toHaveLength(0);
  });

  it('R07 suppresses scope creep when added assignee capacity matches growth', () => {
    const risks = detectScopeCreep({
      projectKey: 'PLAT',
      epics: [
        makeEpic({
          key: 'PLAT-9',
          updated: '2026-12-06T00:00:00Z',
          customFields: {
            recentIssueCount: 16,
            baselineIssueCount: 10,
            baselineAssigneeCount: 2,
            recentAssigneeCount: 4,
            addedAssignees: 2,
          },
        }),
      ],
      now: NOW,
    });
    expect(risks).toHaveLength(0);
  });

  it('R08 suppresses untested integration via epic label or Confluence contract-test page', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', labels: ['e2e-tested'], assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-1', assignee: { accountId: 'u2', displayName: 'Bob' } }),
    ];
    const edges = [makeEdge('PLAT-1', 'MOBL-1', 'depends_on')];
    expect(detectUntestedIntegration({ projectKey: 'PLAT', epics, graphEdges: edges, now: NOW })).toHaveLength(0);

    const unlabeledEpics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-1', assignee: { accountId: 'u2', displayName: 'Bob' } }),
    ];
    const testPage = makePage({
      id: '800',
      title: 'PLAT to MOBL Contract Suite',
      labels: ['contract-test'],
    });
    expect(
      detectUntestedIntegration({
        projectKey: 'PLAT',
        epics: unlabeledEpics,
        graphEdges: edges,
        pages: [testPage],
        now: NOW,
      }),
    ).toHaveLength(0);
  });

  it('R09 suppresses handoff gap for shared Teamwork Graph teams and skips when TWG unavailable', () => {
    const epics = [
      makeEpic({ key: 'PLAT-1', assignee: { accountId: 'u1', displayName: 'Alice' } }),
      makeEpic({ key: 'MOBL-2', assignee: undefined }),
    ];
    const edges = [makeEdge('PLAT-1', 'MOBL-2', 'depends_on')];

    expect(
      detectTeamOwnershipGap({
        projectKey: 'PLAT',
        epics,
        pages: [],
        graphEdges: edges,
        teamworkGraph: {
          available: false,
          queriedAt: NOW.toISOString(),
          teamsBySpace: {},
          spacesByTeam: {},
          pageOwners: {},
          linkedDeployments: [],
          linkedPullRequests: [],
        },
        now: NOW,
      }),
    ).toHaveLength(0);

    expect(
      detectTeamOwnershipGap({
        projectKey: 'PLAT',
        epics,
        pages: [],
        graphEdges: edges,
        teamworkGraph: {
          available: true,
          queriedAt: NOW.toISOString(),
          teamsBySpace: {
            PLAT: [{ teamId: 'shared-team', displayName: 'Core Delivery' }],
            MOBL: [{ teamId: 'shared-team', displayName: 'Core Delivery' }],
          },
          spacesByTeam: {},
          pageOwners: {},
          linkedDeployments: [],
          linkedPullRequests: [],
        },
        now: NOW,
      }),
    ).toHaveLength(0);
  });

  it('R10 detects multi-project contributor overload and threatened Atlassian Goals via Teamwork Graph', () => {
    const epics = [
      makeEpic({ key: 'MOBL-1', assignee: { accountId: 'acc-1', displayName: 'Alice Chen' } }),
    ];
    const edges = [makeEdge('MOBL-1', 'PLAT-2', 'depends_on')];
    const risks = detectCrossTeamBottleneck({
      projectKey: 'MOBL',
      epics,
      graphEdges: edges,
      teamworkGraph: {
        available: true,
        queriedAt: NOW.toISOString(),
        teamsBySpace: {},
        spacesByTeam: {},
        pageOwners: {},
        linkedDeployments: [],
        linkedPullRequests: [],
        userWorkload: {
          'acc-1': {
            displayName: 'Alice Chen',
            accountId: 'acc-1',
            assignedIssuesCount: 4,
            activePrCount: 2,
            projects: ['MOBL', 'PLAT', 'LEO'],
            teams: ['Core Platform'],
          },
        },
        projectGoals: {
          MOBL: ['Q4 Mobile Checkout Launch'],
        },
      },
      now: NOW,
    });

    expect(risks).toHaveLength(2);
    expect(risks.every((r) => r.category === 'cross_team_bottleneck')).toBe(true);
    expect(risks.some((r) => r.title.includes('Alice Chen'))).toBe(true);
    expect(risks.some((r) => r.title.includes('Q4 Mobile Checkout Launch'))).toBe(true);
  });

  it('R10 ignores unrelated and resolved blockers when evaluating goals', () => {
    const risks = detectCrossTeamBottleneck({
      projectKey: 'MOBL',
      epics: [makeEpic({ key: 'MOBL-1' }), makeEpic({ key: 'OTHER-2', status: 'Done' })],
      graphEdges: [makeEdge('OTHER-1', 'UNRELATED-2', 'blocks'), makeEdge('OTHER-2', 'MOBL-1', 'blocks')],
      teamworkGraph: {
        available: true,
        queriedAt: NOW.toISOString(),
        teamsBySpace: {},
        spacesByTeam: {},
        pageOwners: {},
        linkedDeployments: [],
        linkedPullRequests: [],
        projectGoals: { MOBL: ['Q4 Mobile Launch'] },
      },
      now: NOW,
    });

    expect(risks).toHaveLength(0);
  });
});
