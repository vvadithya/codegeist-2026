import type { ConfluencePage, GraphDependencyEdge, JiraEpic, Risk, RiskEvidence } from '../../types';
import { getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface IntegrationTestSignals {
  available: boolean;
  testedPairs?: Array<[string, string]>;
}

export interface R08Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  pages?: ConfluencePage[];
  projectKey: string;
  integrationTestSignals?: IntegrationTestSignals;
  siteUrl?: string;
  now?: Date;
}

const TEST_LABELS = new Set(['integration-test', 'integration-tested', 'e2e-tested', 'contract-test']);

export function detectUntestedIntegration(context: R08Context): Risk[] {
  const { epics, graphEdges, pages = [], projectKey, integrationTestSignals, siteUrl, now } = context;

  // Distinguish absent test coverage from unavailable test signal sources.
  if (integrationTestSignals?.available === false) {
    return [];
  }

  const timestamp = getIsoNow(now);
  const risks: Risk[] = [];
  const seenPairs = new Set<string>();
  const epicByKey = new Map(epics.map((epic) => [epic.key, epic]));

  const crossProjectEdges = graphEdges.filter(
    (e) =>
      (e.relationship === 'depends_on' || e.relationship === 'blocks') &&
      e.source.type === 'issue' &&
      e.target.type === 'issue' &&
      e.source.projectKey.toUpperCase() !== e.target.projectKey.toUpperCase(),
  );

  for (const edge of crossProjectEdges) {
    const sourceEpic = epicByKey.get(edge.source.id);
    const targetEpic = epicByKey.get(edge.target.id);
    if (!sourceEpic || !targetEpic) continue;
    if (isEpicClosed(sourceEpic.status) || isEpicClosed(targetEpic.status)) continue;

    const sortedKeys = [sourceEpic.key, targetEpic.key].sort();
    const pairKey = `${sortedKeys[0]}<->${sortedKeys[1]}`;
    if (seenPairs.has(pairKey)) continue;

    if (
      hasSharedIntegrationTests(
        edge.source.projectKey,
        edge.target.projectKey,
        sourceEpic,
        targetEpic,
        pages,
        integrationTestSignals,
      )
    ) {
      continue;
    }

    seenPairs.add(pairKey);

    const evidence: RiskEvidence[] = [
      {
        type: 'graph_edge',
        id: `${edge.source.id}-${edge.target.id}`,
        title: `${edge.source.id} ${edge.relationship} ${edge.target.id} (cross-project)`,
        url: 'https://api.atlassian.com/ex/graphql',
        timestamp: edge.createdAt,
        excerpt: `Cross-project dependency: ${edge.source.projectKey}:${edge.source.id} → ${edge.target.projectKey}:${edge.target.id} (${edge.relationship})`,
      },
      {
        type: 'jira_issue',
        id: sourceEpic.key,
        title: sourceEpic.summary,
        url: resolveIssueUrl(sourceEpic, siteUrl),
        timestamp: sourceEpic.updated,
        excerpt: `project: ${edge.source.projectKey}`,
      },
      {
        type: 'jira_issue',
        id: targetEpic.key,
        title: targetEpic.summary,
        url: resolveIssueUrl(targetEpic, siteUrl),
        timestamp: targetEpic.updated,
        excerpt: `project: ${edge.target.projectKey}`,
      },
    ];

    risks.push({
      id: `risk-untested-${edge.source.id}-${edge.target.id}`,
      projectKey,
      title: `Untested integration: ${edge.source.projectKey}:${edge.source.id} → ${edge.target.projectKey}:${edge.target.id}`,
      description: `Cross-project dependency between ${edge.source.projectKey} (${sourceEpic.summary}) and ${edge.target.projectKey} (${targetEpic.summary}) lacks shared integration test evidence.`,
      category: 'untested_integration',
      severity: 'medium',
      confidence: 60,
      evidence,
      affectedEpics: [sourceEpic.key, targetEpic.key],
      affectedProjects: Array.from(new Set([projectKey, edge.source.projectKey, edge.target.projectKey])),
      owner: sourceEpic.assignee?.accountId || targetEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}

function hasSharedIntegrationTests(
  projectA: string,
  projectB: string,
  sourceEpic: JiraEpic,
  targetEpic: JiraEpic,
  pages: ConfluencePage[],
  signals?: IntegrationTestSignals,
): boolean {
  const a = projectA.trim().toUpperCase();
  const b = projectB.trim().toUpperCase();

  if (signals?.testedPairs?.some(([p1, p2]) => {
    const n1 = p1.trim().toUpperCase();
    const n2 = p2.trim().toUpperCase();
    return (n1 === a && n2 === b) || (n1 === b && n2 === a);
  })) {
    return true;
  }

  const epicHasTestLabel = [sourceEpic, targetEpic].some((epic) =>
    (epic.labels || []).some((label) => TEST_LABELS.has(label.toLowerCase())),
  );
  if (epicHasTestLabel) {
    return true;
  }

  const pageCoversPair = pages.some((page) => {
    const hasLabel = page.labels.some((label) => TEST_LABELS.has(label.toLowerCase()));
    if (!hasLabel) return false;
    const text = `${page.title} ${page.excerpt} ${page.labels.join(' ')}`.toUpperCase();
    return text.includes(a) && text.includes(b);
  });

  return pageCoversPair;
}
