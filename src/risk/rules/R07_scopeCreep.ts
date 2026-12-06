import type { JiraEpic, Risk, RiskEvidence } from '../../types';
import { DAY_MS, getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R07Context {
  epics: JiraEpic[];
  projectKey: string;
  growthThreshold?: number;
  windowDays?: number;
  siteUrl?: string;
  now?: Date;
}

const GROWTH_THRESHOLD_DEFAULT = 0.5;
const WINDOW_DAYS_DEFAULT = 14;

export function detectScopeCreep(context: R07Context): Risk[] {
  const risks: Risk[] = [];
  const {
    epics,
    projectKey,
    growthThreshold = GROWTH_THRESHOLD_DEFAULT,
    windowDays = WINDOW_DAYS_DEFAULT,
    siteUrl,
    now: nowOverride,
  } = context;

  const now = nowOverride ?? new Date();
  const timestamp = now.toISOString();
  const windowStartMs = now.getTime() - windowDays * DAY_MS;

  for (const epic of epics) {
    if (isEpicClosed(epic.status)) continue;

    const windowAnchor =
      typeof epic.customFields.windowUpdatedAt === 'string'
        ? epic.customFields.windowUpdatedAt
        : epic.updated;
    const updatedMs = Date.parse(windowAnchor);
    if (Number.isNaN(updatedMs) || updatedMs < windowStartMs || updatedMs > now.getTime()) {
      continue;
    }

    const recentUpdates = Number(epic.customFields.recentIssueCount ?? 0);
    const baselineCount = Number(epic.customFields.baselineIssueCount ?? 0);
    if (baselineCount <= 0 || recentUpdates <= baselineCount * (1 + growthThreshold)) {
      continue;
    }

    const addedAssignees = Number(epic.customFields.addedAssignees ?? 0);
    const baselineAssignees = Number(epic.customFields.baselineAssigneeCount ?? 0);
    const recentAssignees = Number(epic.customFields.recentAssigneeCount ?? 0);

    // If capacity grew at least proportionally (or assignees were added when no baseline count was provided), suppress.
    if (baselineAssignees > 0 && recentAssignees > 0) {
      const capacityRatio = recentAssignees / baselineAssignees;
      const scopeRatio = recentUpdates / baselineCount;
      if (capacityRatio >= scopeRatio) {
        continue;
      }
    } else if (addedAssignees > 0) {
      continue;
    }

    const growthPct = Math.round((recentUpdates / baselineCount - 1) * 100);

    const evidence: RiskEvidence[] = [
      {
        type: 'jira_issue',
        id: epic.key,
        title: epic.summary,
        url: resolveIssueUrl(epic, siteUrl),
        timestamp: epic.updated,
        excerpt: `Issue count grew ${growthPct}% (${baselineCount} → ${recentUpdates}) in ${windowDays}d without matching capacity increase`,
      },
    ];

    risks.push({
      id: `risk-scope-creep-${epic.key}`,
      projectKey,
      title: `Scope creep: ${epic.key} grew ${growthPct}% in ${windowDays} days`,
      description: `Epic ${epic.key} (${epic.summary}) grew from ${baselineCount} to ${recentUpdates} issues (+${growthPct}%) within the last ${windowDays} days without corresponding capacity increase.`,
      category: 'scope_creep',
      severity: 'medium',
      confidence: 65,
      evidence,
      affectedEpics: [epic.key],
      affectedProjects: [projectKey],
      owner: epic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
