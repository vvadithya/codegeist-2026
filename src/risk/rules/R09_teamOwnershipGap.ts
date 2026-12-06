/**
 * @fileoverview Rule R09: Teamwork Graph ownership & cross-team handoff gap detector.
 * Surfaces spaces with no owning Atlassian Team and cross-team dependencies lacking spec/issue owners.
 */
import type {
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
  Risk,
  RiskEvidence,
  TeamworkGraphContext,
} from '../../types';
import { extractProjectKey, getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R09Context {
  epics: JiraEpic[];
  pages: ConfluencePage[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  teamworkGraph?: TeamworkGraphContext;
  siteUrl?: string;
  now?: Date;
}

/**
 * Detects missing Atlassian Team ownership or unowned cross-team handoffs via Teamwork Graph context.
 */
export function detectTeamOwnershipGap(context: R09Context): Risk[] {
  const { epics, pages, graphEdges, projectKey, teamworkGraph, siteUrl, now } = context;
  if (!teamworkGraph?.available) {
    return [];
  }

  const timestamp = getIsoNow(now);
  const risks: Risk[] = [];
  const normalizedProject = projectKey.trim().toUpperCase();
  const epicByKey = new Map(epics.map((epic) => [epic.key.toUpperCase(), epic]));
  const activeProjectEpics = epics.filter(
    (epic) => extractProjectKey(epic.key) === normalizedProject && !isEpicClosed(epic.status),
  );

  const projectTeams = teamworkGraph.teamsBySpace[normalizedProject] || [];
  const hasCrossProjectLinks = graphEdges.some(
    (edge) =>
      edge.source.type === 'issue' &&
      edge.target.type === 'issue' &&
      edge.source.projectKey.toUpperCase() !== edge.target.projectKey.toUpperCase(),
  );

  // 1. Flag active project with cross-project dependencies when no Atlassian Team owns the space in TWG.
  if (projectTeams.length === 0 && activeProjectEpics.length > 0 && hasCrossProjectLinks) {
    const primaryEpic = activeProjectEpics[0];
    const evidence: RiskEvidence[] = [
      {
        type: 'jira_issue',
        id: primaryEpic.key,
        title: primaryEpic.summary,
        url: resolveIssueUrl(primaryEpic, siteUrl),
        timestamp: primaryEpic.updated,
        excerpt: `Space ${normalizedProject} has ${activeProjectEpics.length} active items and cross-project links but 0 owning Atlassian Teams in Teamwork Graph`,
      },
    ];

    risks.push({
      id: `risk-team-ownership-unowned-${normalizedProject}`,
      projectKey: normalizedProject,
      title: `Team ownership gap: ${normalizedProject} has no owning Atlassian Team`,
      description: `Teamwork Graph shows no Atlassian Team mapped to ${normalizedProject}, even though ${activeProjectEpics.length} active work items carry cross-project dependencies.`,
      category: 'team_ownership_gap',
      severity: 'medium',
      confidence: 78,
      evidence,
      affectedEpics: activeProjectEpics.slice(0, 5).map((e) => e.key),
      affectedProjects: [normalizedProject],
      owner: primaryEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  // 2. Flag cross-project dependencies across disjoint teams when linked Confluence spec or target lacks an owner.
  const seenHandoffs = new Set<string>();
  const pageById = new Map(pages.map((page) => [page.id, page]));

  for (const edge of graphEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    if (edge.relationship !== 'depends_on' && edge.relationship !== 'blocks') continue;

    const sourceProject = edge.source.projectKey.toUpperCase();
    const targetProject = edge.target.projectKey.toUpperCase();
    if (sourceProject === targetProject) continue;

    const sourceTeams = teamworkGraph.teamsBySpace[sourceProject] || [];
    const targetTeams = teamworkGraph.teamsBySpace[targetProject] || [];
    if (sourceTeams.length === 0 || targetTeams.length === 0) continue;

    const targetTeamIds = new Set(targetTeams.map((t) => t.teamId));
    const sharesTeam = sourceTeams.some((t) => targetTeamIds.has(t.teamId));
    if (sharesTeam) continue;

    const sourceEpic = epicByKey.get(edge.source.id.toUpperCase());
    const targetEpic = epicByKey.get(edge.target.id.toUpperCase());
    if (!sourceEpic || !targetEpic) continue;
    if (isEpicClosed(sourceEpic.status) || isEpicClosed(targetEpic.status)) continue;

    const linkedPageEdge = graphEdges.find(
      (e) =>
        e.source.type === 'issue' &&
        e.target.type === 'page' &&
        (e.source.id.toUpperCase() === sourceEpic.key || e.source.id.toUpperCase() === targetEpic.key),
    );
    const linkedPage = linkedPageEdge ? pageById.get(linkedPageEdge.target.id) : undefined;
    const pageHasOwner = linkedPage ? Boolean(teamworkGraph.pageOwners[linkedPage.id]) : true;
    const targetUnassigned = !targetEpic.assignee;

    if (!targetUnassigned && pageHasOwner) continue;

    const handoffKey = `${sourceEpic.key}->${targetEpic.key}`;
    if (seenHandoffs.has(handoffKey)) continue;
    seenHandoffs.add(handoffKey);

    const evidence: RiskEvidence[] = [
      {
        type: 'jira_issue',
        id: sourceEpic.key,
        title: sourceEpic.summary,
        url: resolveIssueUrl(sourceEpic, siteUrl),
        timestamp: sourceEpic.updated,
        excerpt: `Owning team(s): ${sourceTeams.map((t) => t.displayName).join(', ')}`,
      },
      {
        type: 'jira_issue',
        id: targetEpic.key,
        title: targetEpic.summary,
        url: resolveIssueUrl(targetEpic, siteUrl),
        timestamp: targetEpic.updated,
        excerpt: `Owning team(s): ${targetTeams.map((t) => t.displayName).join(', ')} · assignee: ${targetEpic.assignee?.displayName || 'unassigned'}`,
      },
    ];
    if (linkedPage && !pageHasOwner) {
      evidence.push({
        type: 'confluence_page',
        id: linkedPage.id,
        title: linkedPage.title,
        url: linkedPage.url,
        timestamp: linkedPage.updatedAt,
        excerpt: 'Confluence spec has no resolved owner in Teamwork Graph',
      });
    }

    risks.push({
      id: `risk-team-ownership-handoff-${sourceEpic.key}-${targetEpic.key}`,
      projectKey: normalizedProject,
      title: `Cross-team handoff gap: ${sourceEpic.key} (${sourceTeams[0].displayName}) → ${targetEpic.key} (${targetTeams[0].displayName})`,
      description: `Disjoint Teamwork Graph teams (${sourceTeams[0].displayName} vs ${targetTeams[0].displayName}) share a critical dependency between ${sourceEpic.key} and ${targetEpic.key} without clear ownership.`,
      category: 'team_ownership_gap',
      severity: 'high',
      confidence: 82,
      evidence,
      affectedEpics: [sourceEpic.key, targetEpic.key],
      affectedProjects: Array.from(new Set([normalizedProject, sourceProject, targetProject])),
      owner: sourceEpic.assignee?.accountId || targetEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
