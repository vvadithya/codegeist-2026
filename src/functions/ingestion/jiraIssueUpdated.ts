import { JiraIssueUpdatedPayload, JiraEpic } from '../../types/ingestion';
import { storage } from '@forge/api';

const EPIC_CACHE_KEY = 'cache:jira-epics';
const CACHE_TTL = 3600;

function makeCacheKey(projectKey: string): string {
  return `${EPIC_CACHE_KEY}:${projectKey}`;
}

export async function handler(payload: JiraIssueUpdatedPayload): Promise<void> {
  try {
    const issueKey = payload.issue.key;
    const projectKey = issueKey.split('-')[0];

    if (!isRelevantChange(payload)) {
      return;
    }

    await invalidateEpicCache(projectKey);

    const dedupeKey = `webhook:jira:${payload.timestamp}:${payload.issue.id}`;
    const seen = await storage.get(dedupeKey);
    if (seen) return;

    await storage.set(dedupeKey, '1', { expiration: 86400 });

    console.log(`Processed Jira webhook for ${issueKey} (project: ${projectKey})`);
  } catch (error) {
    console.error('Jira webhook handler failed:', error);
  }
}

function isRelevantChange(payload: JiraIssueUpdatedPayload): boolean {
  if (!payload.changelog?.items) return false;

  const relevantFields = ['status', 'fixVersions', 'assignee', 'customfield_'];
  return payload.changelog.items.some((item) =>
    relevantFields.some((field) => item.field === field || item.field.startsWith(field))
  );
}

async function invalidateEpicCache(projectKey: string): Promise<void> {
  await storage.delete(makeCacheKey(projectKey));
}

export async function getCachedEpics(projectKey: string): Promise<JiraEpic[] | null> {
  try {
    const cached = await storage.get<JiraEpic[]>(makeCacheKey(projectKey));
    return cached || null;
  } catch {
    return null;
  }
}

export async function setCachedEpics(projectKey: string, epics: JiraEpic[]): Promise<void> {
  await storage.set(makeCacheKey(projectKey), epics, { expiration: CACHE_TTL });
}