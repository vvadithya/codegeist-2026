import { findProjectsImpactedByIssue } from '../../storage/orgGraph';
import type { JiraIssueUpdatedPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
  isEventProcessed,
  markEventProcessed,
  normalizeProjectKey,
  requestEventRetry,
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

const RELEVANT_FIELDS = new Set([
  'status', 'fixversions', 'assignee', 'issuelinks', 'labels', 'summary', 'description', 'parent',
  'issueparentassociation', 'issuetype', 'project',
]);

export async function handler(payload: JiraIssueUpdatedPayload | ForgeJiraEvent) {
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
    const updated = payload.issue?.fields?.updated;
    const updatedMs = typeof updated === 'string' ? Date.parse(updated) : NaN;
    const eventTime = payload.timestamp ?? (Number.isFinite(updatedMs) ? updatedMs : undefined);
    const dedupeKey = eventTime === undefined ? undefined : `webhook:jira:${issueId}:${eventTime}`;

    if (dedupeKey && await isEventProcessed(dedupeKey)) {
      return;
    }

    const result = await recomputeProject(projectKey, { forceFetch: true });
    if (!result.ok) throw new Error(result.errors.jira || `Could not refresh ${projectKey}.`);

    // Cross-project webhook fan-out: recompute downstream projects waiting on this issue.
    const impactedProjects = await findProjectsImpactedByIssue(issueKey).catch(() => []);
    const failedProjects: string[] = [];
    for (const downstreamProject of impactedProjects) {
      try {
        const downstream = await recomputeProject(downstreamProject, { forceFetch: true });
        if (!downstream.ok) throw new Error(downstream.errors.jira || `Could not refresh ${downstreamProject}.`);
      } catch (err) {
        console.warn(`Downstream fan-out recompute failed for ${downstreamProject}:`, err);
        failedProjects.push(downstreamProject);
      }
    }
    if (failedProjects.length) throw new Error(`Could not refresh downstream projects: ${failedProjects.join(', ')}.`);

    if (dedupeKey) await markEventProcessed(dedupeKey);

    console.log(`Processed Jira update for ${issueKey} (project: ${projectKey})`);
  } catch (error) {
    console.error('Jira update handler failed:', error);
    return requestEventRetry();
  }
}

function isRelevantChange(payload: JiraIssueUpdatedPayload | ForgeJiraEvent): boolean {
  const items = payload.changelog?.items;
  if (!items || items.length === 0) return true;

  return items.some((item) => {
    const field = item.field?.toLowerCase() ?? '';
    return RELEVANT_FIELDS.has(field) || field.startsWith('customfield_');
  });
}
