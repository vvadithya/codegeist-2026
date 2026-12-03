import { Risk, RiskEvidence, JiraEpic, GraphDependencyEdge } from '../../types';

export interface R08Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
}

export function detectUntestedIntegration(context: R08Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, graphEdges, projectKey } = context;

  const crossProjectDependsOn = graphEdges.filter(
    (e) =>
      e.relationship === 'depends_on' &&
      e.source.type === 'issue' &&
      e.target.type === 'issue' &&
      e.source.projectKey !== e.target.projectKey
  );

  for (const edge of crossProjectDependsOn) {
    const sourceEpic = epics.find((e) => e.key === edge.source.id);
    const targetEpic = epics.find((e) => e.key === edge.target.id);

    if (!sourceEpic || !targetEpic) continue;

    const hasIntegrationTests = checkIntegrationTests(edge.source.projectKey, edge.target.projectKey);
    if (hasIntegrationTests) continue;

    const evidence: RiskEvidence[] = [
      {
        type: 'graph_edge',
        id: `${edge.source.id}-${edge.target.id}`,
        title: `${edge.source.id} depends_on ${edge.target.id} (cross-project)`,
        url: 'https://api.atlassian.com/ex/graphql',
        timestamp: edge.createdAt,
        excerpt: `Cross-project dependency: ${edge.source.projectKey}:${edge.source.id} → ${edge.target.projectKey}:${edge.target.id}`,
      },
      {
        type: 'jira_issue',
        id: sourceEpic.key,
        title: sourceEpic.summary,
        url: `https://company.atlassian.net/browse/${sourceEpic.key}`,
        timestamp: sourceEpic.updated,
        excerpt: `project: ${edge.source.projectKey}`,
      },
      {
        type: 'jira_issue',
        id: targetEpic.key,
        title: targetEpic.summary,
        url: `https://company.atlassian.net/browse/${targetEpic.key}`,
        timestamp: targetEpic.updated,
        excerpt: `project: ${edge.target.projectKey}`,
      },
    ];

    risks.push({
      id: `risk-untested-${edge.source.id}-${edge.target.id}`,
      projectKey,
      title: `Untested integration: ${edge.source.projectKey}:${edge.source.id} → ${edge.target.projectKey}:${edge.target.id}`,
      description: `Cross-project dependency between ${edge.source.projectKey} (${sourceEpic.summary}) and ${edge.target.projectKey} (${targetEpic.summary}) lacks shared integration test pipeline or repository.`,
      category: 'untested_integration',
      severity: 'medium',
      confidence: 60,
      evidence,
      affectedEpics: [sourceEpic.key, targetEpic.key],
      affectedProjects: [edge.source.projectKey, edge.target.projectKey],
      owner: sourceEpic.assignee?.accountId || targetEpic.assignee?.accountId,
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  return risks;
}

function checkIntegrationTests(projectKeyA: string, projectKeyB: string): boolean {
  return false;
}