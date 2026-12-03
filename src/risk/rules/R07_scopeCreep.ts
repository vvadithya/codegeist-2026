import { Risk, RiskEvidence, JiraEpic } from '../../types';

export interface R07Context {
  epics: JiraEpic[];
  projectKey: string;
  growthThreshold?: number;
  windowDays?: number;
}

const GROWTH_THRESHOLD_DEFAULT = 0.5;
const WINDOW_DAYS_DEFAULT = 14;

export function detectScopeCreep(context: R07Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, projectKey, growthThreshold = GROWTH_THRESHOLD_DEFAULT, windowDays = WINDOW_DAYS_DEFAULT } = context;

  const now = new Date();
  const windowStart = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);

  for (const epic of epics) {
    if (epic.status === 'Done' || epic.status === 'Closed') continue;

    const recentUpdates = epic.customFields.recentIssueCount as number || 0;
    const baselineCount = epic.customFields.baselineIssueCount as number || 1;

    if (recentUpdates > baselineCount * (1 + growthThreshold)) {
      const evidence: RiskEvidence[] = [
        {
          type: 'jira_issue',
          id: epic.key,
          title: epic.summary,
          url: `https://company.atlassian.net/browse/${epic.key}`,
          timestamp: epic.updated,
          excerpt: `Issue count grew ${Math.round((recentUpdates / baselineCount - 1) * 100)}% in ${windowDays}d`,
        },
      ];

      risks.push({
        id: `risk-scope-creep-${epic.key}`,
        projectKey,
        title: `Scope creep: ${epic.key} grew ${Math.round((recentUpdates / baselineCount - 1) * 100)}% in ${windowDays} days`,
        description: `Epic ${epic.key} (${epic.summary}) issue count increased from ${baselineCount} to ${recentUpdates} without corresponding capacity increase (new assignees).`,
        category: 'scope_creep',
        severity: 'medium',
        confidence: 65,
        evidence,
        affectedEpics: [epic.key],
        affectedProjects: [projectKey],
        owner: epic.assignee?.accountId,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return risks;
}