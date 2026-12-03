import { Risk, RiskEvidence, JiraEpic, GraphDependencyEdge } from '../../types';

export interface R06Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  maxChainLength?: number;
}

const MAX_CHAIN_DEFAULT = 3;

export function detectBlockedCriticalPath(context: R06Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, graphEdges, projectKey, maxChainLength = MAX_CHAIN_DEFAULT } = context;

  const blocksEdges = graphEdges.filter(
    (e) => e.relationship === 'blocks' && e.source.type === 'issue' && e.target.type === 'issue'
  );

  const dependsOnEdges = graphEdges.filter(
    (e) => e.relationship === 'depends_on' && e.source.type === 'issue' && e.target.type === 'issue'
  );

  const allBlockingEdges = [...blocksEdges, ...dependsOnEdges];

  for (const edge of allBlockingEdges) {
    const sourceEpic = epics.find((e) => e.key === edge.source.id);
    const targetEpic = epics.find((e) => e.key === edge.target.id);

    if (!sourceEpic || !targetEpic) continue;

    const sourceUnresolved = sourceEpic.status !== 'Done' && sourceEpic.status !== 'Closed';
    const targetUnresolved = targetEpic.status !== 'Done' && targetEpic.status !== 'Closed';

    if (!sourceUnresolved || !targetUnresolved) continue;

    const chainLength = findChainLength(edge.target.id, allBlockingEdges, epics, new Set());
    if (chainLength > maxChainLength) {
      const evidence: RiskEvidence[] = [
        {
          type: 'graph_edge',
          id: `${edge.source.id}-${edge.target.id}`,
          title: `${edge.source.id} ${edge.relationship} ${edge.target.id}`,
          url: 'https://api.atlassian.com/ex/graphql',
          timestamp: edge.createdAt,
          excerpt: `Graph dependency: ${edge.source.id} → ${edge.target.id} (${edge.relationship})`,
        },
        {
          type: 'jira_issue',
          id: sourceEpic.key,
          title: sourceEpic.summary,
          url: `https://company.atlassian.net/browse/${sourceEpic.key}`,
          timestamp: sourceEpic.updated,
          excerpt: `status: ${sourceEpic.status}`,
        },
        {
          type: 'jira_issue',
          id: targetEpic.key,
          title: targetEpic.summary,
          url: `https://company.atlassian.net/browse/${targetEpic.key}`,
          timestamp: targetEpic.updated,
          excerpt: `status: ${targetEpic.status}`,
        },
      ];

      risks.push({
        id: `risk-blocked-path-${edge.source.id}-${edge.target.id}`,
        projectKey,
        title: `Blocked critical path: ${sourceEpic.key} blocked by chain of ${chainLength} dependencies`,
        description: `Epic ${sourceEpic.key} (${sourceEpic.summary}) is blocked by ${targetEpic.key} (${targetEpic.summary}), which has a dependency chain of length ${chainLength}. Critical path at risk.`,
        category: 'blocked_critical_path',
        severity: 'critical',
        confidence: 95,
        evidence,
        affectedEpics: [sourceEpic.key, targetEpic.key],
        affectedProjects: [projectKey, edge.target.projectKey],
        owner: targetEpic.assignee?.accountId || sourceEpic.assignee?.accountId,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return risks;
}

function findChainLength(
  epicKey: string,
  edges: Array<{ source: { id: string }; target: { id: string } }>,
  epics: JiraEpic[],
  visited: Set<string>
): number {
  if (visited.has(epicKey)) return 0;
  visited.add(epicKey);

  const outgoing = edges.filter((e) => e.source.id === epicKey);
  if (outgoing.length === 0) return 1;

  let maxLen = 0;
  for (const edge of outgoing) {
    const targetEpic = epics.find((e) => e.key === edge.target.id);
    if (targetEpic && targetEpic.status !== 'Done' && targetEpic.status !== 'Closed') {
      const len = 1 + findChainLength(edge.target.id, edges, epics, new Set(visited));
      maxLen = Math.max(maxLen, len);
    }
  }

  return maxLen;
}