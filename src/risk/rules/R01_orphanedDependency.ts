import { Risk, RiskEvidence, RiskCategory, RiskSeverity, JiraEpic, ConfluencePage, BitbucketDeployment, GraphDependencyEdge } from '../../types';

export interface R01Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
}

export function detectOrphanedDependency(context: R01Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, graphEdges, projectKey } = context;

  const dependsOnEdges = graphEdges.filter(
    (e) => e.relationship === 'depends_on' && e.source.type === 'issue'
  );

  for (const edge of dependsOnEdges) {
    const targetEpic = epics.find((epic) => epic.key === edge.target.id);
    if (targetEpic && !targetEpic.assignee) {
      const sourceEpic = epics.find((epic) => epic.key === edge.source.id);
      if (!sourceEpic) continue;

      const evidence: RiskEvidence[] = [
        {
          type: 'graph_edge',
          id: `${edge.source.id}-${edge.target.id}`,
          title: `${edge.source.id} depends_on ${edge.target.id}`,
          url: 'https://api.atlassian.com/ex/graphql',
          timestamp: edge.createdAt,
          excerpt: `Graph dependency: ${edge.source.id} → ${edge.target.id} (depends_on)`,
        },
        {
          type: 'jira_issue',
          id: sourceEpic.key,
          title: sourceEpic.summary,
          url: `https://company.atlassian.net/browse/${sourceEpic.key}`,
          timestamp: sourceEpic.updated,
          excerpt: `assignee: ${sourceEpic.assignee?.displayName || 'unassigned'}, status: ${sourceEpic.status}`,
        },
        {
          type: 'jira_issue',
          id: targetEpic.key,
          title: targetEpic.summary,
          url: `https://company.atlassian.net/browse/${targetEpic.key}`,
          timestamp: targetEpic.updated,
          excerpt: `assignee: unassigned, status: ${targetEpic.status}`,
        },
      ];

      risks.push({
        id: `risk-orphaned-${edge.source.id}-${edge.target.id}`,
        projectKey,
        title: `Orphaned dependency: ${sourceEpic.key} depends on ${targetEpic.key} (unassigned)`,
        description: `Epic ${sourceEpic.key} (${sourceEpic.summary}) depends on ${targetEpic.key} (${targetEpic.summary}) via Teamwork Graph. Target epic has no assignee, creating ownership gap.`,
        category: 'orphaned_dependency',
        severity: 'high',
        confidence: 85,
        evidence,
        affectedEpics: [sourceEpic.key, targetEpic.key],
        affectedProjects: [projectKey, edge.target.projectKey],
        owner: undefined,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return risks;
}