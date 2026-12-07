/**
 * @fileoverview Rule R10: Teamwork Graph Cross-Team Bottleneck & Atlassian Goal Risk detector.
 * Flags overloaded multi-project contributors and critical blockers threatening linked Atlassian Goals.
 */
import type {
  GraphDependencyEdge,
  JiraEpic,
  Risk,
  RiskEvidence,
  TeamworkGraphContext,
} from '../../types';
import { extractProjectKey, getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R10Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  teamworkGraph?: TeamworkGraphContext;
  siteUrl?: string;
  now?: Date;
}

/**
 * Detects multi-project engineer overload and goal-impacting bottlenecks from Teamwork Graph context.
 */
export function detectCrossTeamBottleneck(context: R10Context): Risk[] {
  const { epics, graphEdges, projectKey, teamworkGraph, siteUrl, now } = context;
  if (!teamworkGraph?.available) {
    return [];
  }

  const normalizedProject = projectKey.trim().toUpperCase();
  const timestamp = getIsoNow(now);
  const risks: Risk[] = [];
  const activeProjectEpics = epics.filter(
    (epic) => extractProjectKey(epic.key) === normalizedProject && !isEpicClosed(epic.status),
  );

  // 1. Cross-project contributor overload from Teamwork Graph workload signals.
  for (const [accountId, workload] of Object.entries(teamworkGraph.userWorkload || {})) {
    const ownedEpics = activeProjectEpics.filter((epic) => epic.assignee?.accountId === accountId);
    if (ownedEpics.length === 0) continue;

    const totalLoad = workload.assignedIssuesCount + workload.activePrCount;
    const distinctProjects = new Set([normalizedProject, ...workload.projects.map((p) => p.toUpperCase())]);
    if (distinctProjects.size < 2 || totalLoad < 4) continue;

    const primaryEpic = ownedEpics[0];
    const slug = accountId.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'owner';
    const evidence: RiskEvidence[] = ownedEpics.slice(0, 3).map((epic) => ({
      type: 'jira_issue',
      id: epic.key,
      title: epic.summary,
      url: resolveIssueUrl(epic, siteUrl),
      timestamp: epic.updated,
      excerpt: `${workload.displayName} carries ${workload.assignedIssuesCount} assigned issues and ${workload.activePrCount} PRs across ${Array.from(distinctProjects).join(', ')}`,
    }));

    risks.push({
      id: `risk-bottleneck-${normalizedProject.toLowerCase()}-${slug}`,
      projectKey: normalizedProject,
      title: `Cross-team bottleneck: ${workload.displayName} (${distinctProjects.size} projects, ${totalLoad} active items)`,
      description: `Teamwork Graph shows ${workload.displayName} owns ${ownedEpics.map((e) => e.key).join(', ')} in ${normalizedProject} while carrying ${workload.assignedIssuesCount} Jira items and ${workload.activePrCount} open PRs across ${Array.from(distinctProjects).join(', ')}. Rebalance or assign a backup reviewer.`,
      category: 'cross_team_bottleneck',
      severity: 'high',
      confidence: 82,
      evidence,
      affectedEpics: ownedEpics.map((e) => e.key),
      affectedProjects: Array.from(distinctProjects),
      owner: primaryEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  // 2. Unresolved cross-project blockers touching this project and threatening linked Atlassian Goals.
  const goals = teamworkGraph.projectGoals?.[normalizedProject] || [];
  const closedIssueKeys = new Set(epics.filter((epic) => isEpicClosed(epic.status)).map((epic) => epic.key.toUpperCase()));
  const blockingEdges = graphEdges.filter((edge) => {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') return false;
    if (edge.relationship !== 'blocks' && edge.relationship !== 'depends_on') return false;
    if (closedIssueKeys.has(edge.source.id.toUpperCase()) || closedIssueKeys.has(edge.target.id.toUpperCase())) return false;
    const srcProj = edge.source.projectKey.toUpperCase();
    const tgtProj = edge.target.projectKey.toUpperCase();
    return srcProj !== tgtProj && (srcProj === normalizedProject || tgtProj === normalizedProject);
  });

  if (goals.length > 0 && blockingEdges.length > 0 && activeProjectEpics.length > 0) {
    const primaryEpic = activeProjectEpics[0];
    const impactedProjects = Array.from(
      new Set([
        normalizedProject,
        ...blockingEdges.flatMap((e) => [e.source.projectKey.toUpperCase(), e.target.projectKey.toUpperCase()]),
      ]),
    );

    risks.push({
      id: `risk-goal-impact-${normalizedProject.toLowerCase()}`,
      projectKey: normalizedProject,
      title: `Atlassian Goal at risk: ${goals[0]} (${blockingEdges.length} cross-project blockers)`,
      description: `Cross-project dependencies (${blockingEdges.slice(0, 3).map((e) => `${e.source.id}→${e.target.id}`).join(', ')}) threaten linked Atlassian Goal(s): ${goals.join(', ')}.`,
      category: 'cross_team_bottleneck',
      severity: 'high',
      confidence: 80,
      evidence: [
        {
          type: 'jira_issue',
          id: primaryEpic.key,
          title: primaryEpic.summary,
          url: resolveIssueUrl(primaryEpic, siteUrl),
          timestamp: primaryEpic.updated,
          excerpt: `Impacts Atlassian Goal(s): ${goals.join(', ')}`,
        },
      ],
      affectedEpics: activeProjectEpics.slice(0, 3).map((e) => e.key),
      affectedProjects: impactedProjects,
      owner: primaryEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
