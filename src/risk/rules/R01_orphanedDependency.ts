import type { GraphDependencyEdge, JiraEpic, Risk, RiskEvidence } from '../../types';
import { getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R01Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  siteUrl?: string;
  now?: Date;
}

export function detectOrphanedDependency(context: R01Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, graphEdges, projectKey, siteUrl, now } = context;
  const timestamp = getIsoNow(now);
  const epicByKey = new Map(epics.map((epic) => [epic.key, epic]));

  const seen = new Set<string>();

  for (const edge of graphEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    if (edge.source.projectKey.toUpperCase() === edge.target.projectKey.toUpperCase()) continue;

    // depends_on: source depends on target; blocks: source blocks target (so target depends on source).
    let dependent = edge.source;
    let dependency = edge.target;
    if (edge.relationship === 'blocks') {
      dependent = edge.target;
      dependency = edge.source;
    } else if (edge.relationship !== 'depends_on') {
      continue;
    }

    const dedupeId = `${dependent.id}-${dependency.id}`;
    if (seen.has(dedupeId)) continue;

    const dependentEpic = epicByKey.get(dependent.id);
    const dependencyEpic = epicByKey.get(dependency.id);
    if (!dependentEpic || !dependencyEpic) continue;
    if (isEpicClosed(dependencyEpic.status) || dependencyEpic.assignee) continue;

    seen.add(dedupeId);

    const evidence: RiskEvidence[] = [
      {
        type: 'graph_edge',
        id: `${edge.source.id}-${edge.target.id}`,
        title: `${edge.source.id} ${edge.relationship} ${edge.target.id}`,
        url: resolveIssueUrl(dependentEpic, siteUrl),
        timestamp: edge.createdAt,
        excerpt: `Cross-project dependency: ${dependent.id} → ${dependency.id} (${edge.relationship})`,
      },
      {
        type: 'jira_issue',
        id: dependentEpic.key,
        title: dependentEpic.summary,
        url: resolveIssueUrl(dependentEpic, siteUrl),
        timestamp: dependentEpic.updated,
        excerpt: `assignee: ${dependentEpic.assignee?.displayName || 'unassigned'}, status: ${dependentEpic.status}`,
      },
      {
        type: 'jira_issue',
        id: dependencyEpic.key,
        title: dependencyEpic.summary,
        url: resolveIssueUrl(dependencyEpic, siteUrl),
        timestamp: dependencyEpic.updated,
        excerpt: `assignee: unassigned, status: ${dependencyEpic.status}`,
      },
    ];

    risks.push({
      id: `risk-orphaned-${dependentEpic.key}-${dependencyEpic.key}`,
      projectKey,
      title: `Orphaned dependency: ${dependentEpic.key} depends on ${dependencyEpic.key} (unassigned)`,
      description: `Work item ${dependentEpic.key} (${dependentEpic.summary}) depends on ${dependencyEpic.key} (${dependencyEpic.summary}) in ${dependency.projectKey}. Target issue has no assignee, creating an ownership gap.`,
      category: 'orphaned_dependency',
      severity: 'high',
      confidence: 85,
      evidence,
      affectedEpics: [dependentEpic.key, dependencyEpic.key],
      affectedProjects: Array.from(new Set([projectKey, dependent.projectKey, dependency.projectKey])),
      owner: undefined,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
