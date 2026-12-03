import { Risk, RiskEvidence, JiraEpic } from '../../types';

export interface R05Context {
  epics: JiraEpic[];
  projectKey: string;
  commitOwnershipThreshold?: number;
}

const OWNERSHIP_THRESHOLD_DEFAULT = 0.8;

export function detectSinglePointOfFailure(context: R05Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, projectKey, commitOwnershipThreshold = OWNERSHIP_THRESHOLD_DEFAULT } = context;

  const assigneeEpicCount = new Map<string, JiraEpic[]>();
  for (const epic of epics) {
    if (epic.assignee) {
      const existing = assigneeEpicCount.get(epic.assignee.accountId) || [];
      existing.push(epic);
      assigneeEpicCount.set(epic.assignee.accountId, existing);
    }
  }

  for (const [accountId, assigneeEpics] of assigneeEpicCount) {
    if (assigneeEpics.length < 2) continue;

    const totalEpics = epics.length;
    const ownershipRatio = assigneeEpics.length / totalEpics;

    if (ownershipRatio >= commitOwnershipThreshold) {
      const displayName = assigneeEpics[0].assignee?.displayName || 'Unknown';
      const evidence: RiskEvidence[] = assigneeEpics.map((epic) => ({
        type: 'jira_issue' as const,
        id: epic.key,
        title: epic.summary,
        url: `https://company.atlassian.net/browse/${epic.key}`,
        timestamp: epic.updated,
        excerpt: `assignee: ${displayName}`,
      }));

      risks.push({
        id: `risk-spof-${accountId}`,
        projectKey,
        title: `Single point of failure: ${displayName} owns ${Math.round(ownershipRatio * 100)}% of active epics`,
        description: `Assignee ${displayName} (${accountId}) is assigned to ${assigneeEpics.length} of ${totalEpics} active epics (${Math.round(ownershipRatio * 100)}%). High bus factor risk.`,
        category: 'single_point_of_failure',
        severity: 'high',
        confidence: 80,
        evidence,
        affectedEpics: assigneeEpics.map((e) => e.key),
        affectedProjects: [projectKey],
        owner: accountId,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return risks;
}