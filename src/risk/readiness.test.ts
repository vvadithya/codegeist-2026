import { describe, expect, it } from 'vitest';
import type { GraphDependencyEdge, JiraEpic, Risk, TeamworkGraphContext } from '../types';
import { analyzeBlastRadius } from './blastRadius';
import { computeReleaseReadiness } from './readiness';

function makeRisk(overrides: Partial<Risk> & { id: string }): Risk {
  return {
    projectKey: 'PLAT',
    title: `Risk ${overrides.id}`,
    description: 'Test risk',
    category: 'orphaned_dependency',
    severity: 'medium',
    confidence: 100,
    evidence: [],
    affectedEpics: ['PLAT-1'],
    affectedProjects: ['PLAT'],
    status: 'open',
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
    ...overrides,
  };
}

describe('computeReleaseReadiness', () => {
  it('returns SHIP (100) when no active risks exist and ignores dismissed/resolved risks', () => {
    const result = computeReleaseReadiness(
      [
        makeRisk({ id: 'r1', severity: 'critical', status: 'dismissed' }),
        makeRisk({ id: 'r2', severity: 'high', status: 'resolved' }),
      ],
      85,
    );

    expect(result.score).toBe(100);
    expect(result.verdict).toBe('SHIP');
    expect(result.blockingCount).toBe(0);
    expect(result.deltaFromPrevious).toBe(15);
  });

  it('enforces CAUTION when 1 critical exists or score is 50-79, and HOLD when score < 50', () => {
    const caution = computeReleaseReadiness([
      makeRisk({ id: 'r1', severity: 'critical', confidence: 100, category: 'blocked_critical_path' }),
    ]);
    expect(caution.score).toBe(75);
    expect(caution.verdict).toBe('CAUTION');
    expect(caution.blockingCount).toBe(1);

    const hold = computeReleaseReadiness([
      makeRisk({ id: 'r1', severity: 'critical', confidence: 100, category: 'blocked_critical_path' }),
      makeRisk({ id: 'r2', severity: 'critical', confidence: 100, category: 'orphaned_dependency' }),
      makeRisk({ id: 'r3', severity: 'high', confidence: 100, category: 'deployment_drift' }),
    ]);
    expect(hold.score).toBeLessThan(50);
    expect(hold.verdict).toBe('HOLD');
    expect(hold.blockingCount).toBe(3);
  });

  it('caps penalty per single category at 35 points', () => {
    const result = computeReleaseReadiness([
      makeRisk({ id: 'r1', severity: 'high', confidence: 100, category: 'untested_integration' }),
      makeRisk({ id: 'r2', severity: 'high', confidence: 100, category: 'untested_integration' }),
      makeRisk({ id: 'r3', severity: 'high', confidence: 100, category: 'untested_integration' }),
      makeRisk({ id: 'r4', severity: 'high', confidence: 100, category: 'untested_integration' }),
    ]);
    expect(result.score).toBe(65);
    expect(result.verdict).toBe('CAUTION');
  });
});

describe('analyzeBlastRadius', () => {
  it('computes cycle-safe transitive downstream dependents, projects, and Teamwork Graph teams', () => {
    const epics: JiraEpic[] = [
      { key: 'SEC-1', summary: 'Auth Token Rotation', status: 'In Progress', fixVersions: [], updated: '2026-12-06T00:00:00Z', customFields: {} },
      { key: 'PLAT-1', summary: 'API Gateway', status: 'In Progress', fixVersions: [], updated: '2026-12-06T00:00:00Z', customFields: {} },
      { key: 'MOBL-1', summary: 'iOS App', status: 'In Progress', fixVersions: [], updated: '2026-12-06T00:00:00Z', customFields: {} },
      { key: 'MOBL-2', summary: 'Android App', status: 'In Progress', fixVersions: [], updated: '2026-12-06T00:00:00Z', customFields: {} },
    ];
    const edges: GraphDependencyEdge[] = [
      { source: { type: 'issue', id: 'SEC-1', projectKey: 'SEC' }, target: { type: 'issue', id: 'PLAT-1', projectKey: 'PLAT' }, relationship: 'blocks', createdAt: '2026-12-01T00:00:00Z' },
      { source: { type: 'issue', id: 'MOBL-1', projectKey: 'MOBL' }, target: { type: 'issue', id: 'PLAT-1', projectKey: 'PLAT' }, relationship: 'depends_on', createdAt: '2026-12-01T00:00:00Z' },
      { source: { type: 'issue', id: 'MOBL-2', projectKey: 'MOBL' }, target: { type: 'issue', id: 'PLAT-1', projectKey: 'PLAT' }, relationship: 'depends_on', createdAt: '2026-12-01T00:00:00Z' },
      // Cycle back to SEC-1 should not cause infinite loop
      { source: { type: 'issue', id: 'MOBL-2', projectKey: 'MOBL' }, target: { type: 'issue', id: 'SEC-1', projectKey: 'SEC' }, relationship: 'blocks', createdAt: '2026-12-01T00:00:00Z' },
    ];
    const teamworkGraph: TeamworkGraphContext = {
      available: true,
      queriedAt: '2026-12-07T00:00:00Z',
      teamsBySpace: {
        SEC: [{ teamId: 't1', displayName: 'Security Core' }],
        PLAT: [{ teamId: 't2', displayName: 'Platform Core' }],
        MOBL: [{ teamId: 't3', displayName: 'Mobile Apps' }],
      },
      spacesByTeam: {},
      pageOwners: {},
      linkedDeployments: [],
      linkedPullRequests: [],
    };
    const risks = [makeRisk({ id: 'risk-sec', severity: 'high', affectedEpics: ['PLAT-1'] })];

    const blast = analyzeBlastRadius({
      issueKey: 'SEC-1',
      epics,
      graphEdges: edges,
      risks,
      teamworkGraph,
    });

    expect(blast.directDependents).toEqual(['PLAT-1']);
    expect(blast.transitiveDependents).toEqual(['PLAT-1', 'MOBL-1', 'MOBL-2']);
    expect(blast.hopLevels).toEqual([
      { depth: 1, issues: ['PLAT-1'] },
      { depth: 2, issues: ['MOBL-1', 'MOBL-2'] },
    ]);
    expect(blast.affectedProjects).toEqual(['SEC', 'PLAT', 'MOBL']);
    expect(blast.affectedTeams).toEqual(['Mobile Apps', 'Platform Core', 'Security Core']);
    expect(blast.relatedRiskIds).toEqual(['risk-sec']);
    expect(blast.maxDepth).toBe(2);
    expect(blast.impactLevel).toBe('critical');
  });

  it('returns low impact with empty dependents when graph is empty or root unknown', () => {
    const blast = analyzeBlastRadius({
      issueKey: 'UNKNOWN-42',
      epics: [],
      graphEdges: [],
      risks: [],
    });

    expect(blast.rootKey).toBe('UNKNOWN-42');
    expect(blast.directDependents).toEqual([]);
    expect(blast.transitiveDependents).toEqual([]);
    expect(blast.affectedProjects).toEqual(['UNKNOWN']);
    expect(blast.impactLevel).toBe('low');
    expect(blast.maxDepth).toBe(0);
  });

  it('assigns medium impact when 1 same-project non-critical dependent exists', () => {
    const edges: GraphDependencyEdge[] = [
      { source: { type: 'issue', id: 'PLAT-1', projectKey: 'PLAT' }, target: { type: 'issue', id: 'PLAT-2', projectKey: 'PLAT' }, relationship: 'blocks', createdAt: '2026-12-01T00:00:00Z' },
    ];
    const blast = analyzeBlastRadius({
      issueKey: 'PLAT-1',
      epics: [],
      graphEdges: edges,
      risks: [makeRisk({ id: 'r-med', severity: 'medium', affectedEpics: ['PLAT-2'] })],
    });

    expect(blast.directDependents).toEqual(['PLAT-2']);
    expect(blast.affectedProjects).toEqual(['PLAT']);
    expect(blast.impactLevel).toBe('medium');
    expect(blast.maxDepth).toBe(1);
  });
});

describe('computeReleaseReadiness edge cases', () => {
  it('clamps score at 0 under extreme multi-category critical penalties', () => {
    const result = computeReleaseReadiness([
      makeRisk({ id: 'r1', severity: 'critical', confidence: 100, category: 'orphaned_dependency' }),
      makeRisk({ id: 'r2', severity: 'critical', confidence: 100, category: 'deployment_drift' }),
      makeRisk({ id: 'r3', severity: 'critical', confidence: 100, category: 'blocked_critical_path' }),
      makeRisk({ id: 'r4', severity: 'critical', confidence: 100, category: 'single_point_of_failure' }),
      makeRisk({ id: 'r5', severity: 'critical', confidence: 100, category: 'scope_creep' }),
    ]);

    expect(result.score).toBe(0);
    expect(result.verdict).toBe('HOLD');
  });

  it('applies low (2) and info (0) penalties and stays SHIP above 80 with 0 critical/high', () => {
    const result = computeReleaseReadiness([
      makeRisk({ id: 'l1', severity: 'low', confidence: 100, category: 'stale_spec' }),
      makeRisk({ id: 'l2', severity: 'low', confidence: 100, category: 'missing_runbook' }),
      makeRisk({ id: 'i1', severity: 'info', confidence: 100, category: 'team_ownership_gap' }),
    ]);

    expect(result.score).toBe(96);
    expect(result.verdict).toBe('SHIP');
    expect(result.blockingCount).toBe(0);
  });

  it('computes negative, zero, and null deltaFromPrevious accurately', () => {
    expect(computeReleaseReadiness([makeRisk({ id: 'm1', severity: 'medium', confidence: 100 })], 98).deltaFromPrevious).toBe(-3);
    expect(computeReleaseReadiness([makeRisk({ id: 'm1', severity: 'medium', confidence: 100 })], 95).deltaFromPrevious).toBe(0);
    expect(computeReleaseReadiness([makeRisk({ id: 'm1', severity: 'medium', confidence: 100 })]).deltaFromPrevious).toBeNull();
  });

  it('caps topReasons to 3 critical/high blockers and falls back when none exist', () => {
    const blocked = computeReleaseReadiness([
      makeRisk({ id: 'm1', severity: 'medium', title: 'Ignored medium' }),
      makeRisk({ id: 'c1', severity: 'critical', title: 'Blocker 1' }),
      makeRisk({ id: 'h1', severity: 'high', title: 'Blocker 2' }),
      makeRisk({ id: 'h2', severity: 'high', title: 'Blocker 3' }),
      makeRisk({ id: 'h3', severity: 'high', title: 'Blocker 4' }),
    ]);
    expect(blocked.topReasons).toHaveLength(3);
    expect(blocked.topReasons.every((r) => r.startsWith('[CRITICAL]') || r.startsWith('[HIGH]'))).toBe(true);

    const clear = computeReleaseReadiness([makeRisk({ id: 'm1', severity: 'medium' })]);
    expect(clear.topReasons).toEqual(['No critical or high delivery blockers detected']);
  });
});
