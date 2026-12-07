import { findProjectsImpactedByIssue } from '../../storage/orgGraph';
import type { JiraIssueUpdatedPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
  invalidateProjectCaches,
  isEventProcessed,
  markEventProcessed,
  normalizeProjectKey,
} from './shared';

export interface ForgeJiraEvent {
  eventType?: string;
  issue?: {
    id?: string;
    key?: string;
    fields?: Record<string, unknown>;
  };
  changelog?: {
    items?: Array<{
      field?: string;
      fromString?: string;
      toString?: string;
    }>;
  };
  timestamp?: number | string;
}

const RELEVANT_FIELDS = new Set(['status', 'fixVersions', 'assignee', 'issuelinks', 'labels', 'summary']);

export async function handler(payload: JiraIssueUpdatedPayload | ForgeJiraEvent): Promise<void> {
  try {
    const issueKey = payload.issue?.key;
    const issueId = payload.issue?.id || issueKey;
    if (!issueKey || !issueId) {
      return;
    }

    if (!isRelevantChange(payload)) {
      return;
    }

    const projectKey = normalizeProjectKey(issueKey.split('-')[0]);
    const timestamp = payload.timestamp ?? Date.now();
    const dedupeKey = `webhook:jira:${issueId}:${timestamp}`;

    if (await isEventProcessed(dedupeKey)) {
      return;
    }

    await invalidateProjectCaches(projectKey, ['jira-epics', 'graph-edges']);
    await recomputeProject(projectKey, { forceFetch: true });

    // Cross-project webhook fan-out: recompute downstream projects waiting on this issue.
    const impactedProjects = await findProjectsImpactedByIssue(issueKey).catch(() => []);
    for (const downstreamProject of impactedProjects) {
      try {
        await invalidateProjectCaches(downstreamProject, ['jira-epics', 'graph-edges']);
        await recomputeProject(downstreamProject, { forceFetch: true });
      } catch (err) {
        console.warn(`Downstream fan-out recompute failed for ${downstreamProject}:`, err);
      }
    }

    await markEventProcessed(dedupeKey);

    console.log(`Processed Jira update for ${issueKey} (project: ${projectKey})`);
  } catch (error) {
    console.error('Jira update handler failed:', error);
    throw error;
  }
}

function isRelevantChange(payload: JiraIssueUpdatedPayload | ForgeJiraEvent): boolean {
  const items = payload.changelog?.items;
  if (!items || items.length === 0) return true;

  return items.some((item) => {
    const field = item.field || '';
    return RELEVANT_FIELDS.has(field) || field.startsWith('customfield_');
  });
}
