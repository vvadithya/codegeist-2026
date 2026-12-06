import type { JiraEpic, Risk, RiskEvidence } from '../../types';
import { getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface CommitOwnershipSignal {
  displayName: string;
  share: number;
  repository?: string;
}

export interface R05Context {
  epics: JiraEpic[];
  projectKey: string;
  commitOwnershipThreshold?: number;
  /** Optional 90-day repo commit share by accountId; falls back to active-epic assignee share when absent. */
  commitOwnership?: Record<string, CommitOwnershipSignal>;
  siteUrl?: string;
  now?: Date;
}

const OWNERSHIP_THRESHOLD_DEFAULT = 0.8;

/**
 * Detects single-point-of-failure ownership concentration.
 * Uses 90-day commit ownership shares when provided; otherwise uses active-epic assignee share as proxy.
 */
export function detectSinglePointOfFailure(context: R05Context): Risk[] {
  const risks: Risk[] = [];
  const {
    epics,
    projectKey,
    commitOwnershipThreshold = OWNERSHIP_THRESHOLD_DEFAULT,
    commitOwnership,
    siteUrl,
    now,
  } = context;
  const timestamp = getIsoNow(now);

  const allActive = epics.filter((e) => !isEpicClosed(e.status));
  const activeTypedEpics = allActive.filter((e) => e.issueType?.trim().toLowerCase() === 'epic');
  const activeEpics =
    epics.some((e) => Boolean(e.issueType)) && activeTypedEpics.length >= 2
      ? activeTypedEpics
      : allActive;

  if (activeEpics.length < 2) {
    return risks;
  }

  const assigneeEpicsMap = new Map<string, JiraEpic[]>();
  for (const epic of activeEpics) {
    if (!epic.assignee) continue;
    const existing = assigneeEpicsMap.get(epic.assignee.accountId) || [];
    existing.push(epic);
    assigneeEpicsMap.set(epic.assignee.accountId, existing);
  }

  if (commitOwnership && Object.keys(commitOwnership).length > 0) {
    for (const [accountId, signal] of Object.entries(commitOwnership)) {
      if (signal.share < commitOwnershipThreshold) continue;
      const ownedEpics = assigneeEpicsMap.get(accountId) || activeEpics;
      const evidence: RiskEvidence[] = ownedEpics.map((epic) => ({
        type: 'jira_issue' as const,
        id: epic.key,
        title: epic.summary,
        url: resolveIssueUrl(epic, siteUrl),
        timestamp: epic.updated,
        excerpt: `assignee: ${epic.assignee?.displayName || signal.displayName}`,
      }));

      risks.push({
        id: `risk-spof-${accountId}`,
        projectKey,
        title: `Single point of failure: ${signal.displayName} authors ${Math.round(signal.share * 100)}% of commits`,
        description: `${signal.displayName} (${accountId}) accounts for ${Math.round(signal.share * 100)}% of recent commits${signal.repository ? ` in ${signal.repository}` : ''}, creating high bus-factor risk across ${ownedEpics.length} active items.`,
        category: 'single_point_of_failure',
        severity: 'high',
        confidence: 82,
        evidence,
        affectedEpics: ownedEpics.map((e) => e.key),
        affectedProjects: [projectKey],
        owner: accountId,
        status: 'open',
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
    return risks;
  }

  for (const [accountId, assigneeEpics] of assigneeEpicsMap) {
    if (assigneeEpics.length < 2) continue;

    const ownershipRatio = assigneeEpics.length / activeEpics.length;
    if (ownershipRatio < commitOwnershipThreshold) continue;

    const displayName = assigneeEpics[0].assignee?.displayName || 'Unknown';
    const evidence: RiskEvidence[] = assigneeEpics.map((epic) => ({
      type: 'jira_issue' as const,
      id: epic.key,
      title: epic.summary,
      url: resolveIssueUrl(epic, siteUrl),
      timestamp: epic.updated,
      excerpt: `assignee: ${displayName}`,
    }));

    risks.push({
      id: `risk-spof-${accountId}`,
      projectKey,
      title: `Single point of failure: ${displayName} owns ${Math.round(ownershipRatio * 100)}% of active epics`,
      description: `Assignee ${displayName} (${accountId}) owns ${assigneeEpics.length} of ${activeEpics.length} active items (${Math.round(ownershipRatio * 100)}% active-epic ownership proxy). High bus-factor risk.`,
      category: 'single_point_of_failure',
      severity: 'high',
      confidence: 80,
      evidence,
      affectedEpics: assigneeEpics.map((e) => e.key),
      affectedProjects: [projectKey],
      owner: accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
