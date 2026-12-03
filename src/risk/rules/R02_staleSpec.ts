import { Risk, RiskEvidence, JiraEpic, ConfluencePage, GraphDependencyEdge } from '../../types';

export interface R02Context {
  epics: JiraEpic[];
  pages: ConfluencePage[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  staleDaysThreshold?: number;
}

const STALE_DAYS_DEFAULT = 30;

export function detectStaleSpec(context: R02Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, pages, graphEdges, projectKey, staleDaysThreshold = STALE_DAYS_DEFAULT } = context;

  const specPages = pages.filter(
    (p) => p.labels.some((l) => l === 'adr' || l === 'spec')
  );

  const activeEpics = epics.filter(
    (e) => e.status !== 'Done' && e.status !== 'Closed'
  );

  const relatesToEdges = graphEdges.filter(
    (e) => e.relationship === 'relates_to' && e.source.type === 'issue' && e.target.type === 'page'
  );

  const now = new Date();
  const staleCutoff = new Date(now.getTime() - staleDaysThreshold * 24 * 60 * 60 * 1000);

  for (const edge of relatesToEdges) {
    const epic = activeEpics.find((e) => e.key === edge.source.id);
    const page = specPages.find((p) => p.id === edge.target.id);

    if (!epic || !page) continue;

    const pageUpdated = new Date(page.updatedAt);
    if (pageUpdated > staleCutoff) continue;

    const epicUpdated = new Date(epic.updated);
    const daysSincePageUpdate = Math.floor((now.getTime() - pageUpdated.getTime()) / (24 * 60 * 60 * 1000));

    const evidence: RiskEvidence[] = [
      {
        type: 'confluence_page',
        id: page.id,
        title: page.title,
        url: page.url,
        timestamp: page.updatedAt,
        excerpt: page.excerpt,
      },
      {
        type: 'jira_issue',
        id: epic.key,
        title: epic.summary,
        url: `https://company.atlassian.net/browse/${epic.key}`,
        timestamp: epic.updated,
        excerpt: `status: ${epic.status}, updated recently`,
      },
      {
        type: 'graph_edge',
        id: `${edge.source.id}-${edge.target.id}`,
        title: `${edge.source.id} relates_to ${edge.target.id}`,
        url: 'https://api.atlassian.com/ex/graphql',
        timestamp: edge.createdAt,
        excerpt: `Graph dependency: ${edge.source.id} → ${edge.target.id} (relates_to)`,
      },
    ];

    risks.push({
      id: `risk-stale-spec-${edge.source.id}-${edge.target.id}`,
      projectKey,
      title: `Stale spec: ${page.title} not updated in ${daysSincePageUpdate} days while epic active`,
      description: `Confluence page ${page.title} (${page.id}) last updated ${daysSincePageUpdate} days ago, but linked epic ${epic.key} (${epic.summary}) is active (updated ${epic.updated}). Spec may not reflect current implementation.`,
      category: 'stale_spec',
      severity: 'medium',
      confidence: 75,
      evidence,
      affectedEpics: [epic.key],
      affectedProjects: [projectKey],
      owner: epic.assignee?.accountId,
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  return risks;
}