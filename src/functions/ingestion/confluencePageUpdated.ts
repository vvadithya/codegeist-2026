import { getConfiguredProjects, getProjectMappings } from '../../storage/riskConfig';
import type { ConfluencePageUpdatedPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
  isEventProcessed,
  markEventProcessed,
  normalizeProjectKey,
  requestEventRetry,
} from './shared';

export interface ForgeConfluenceEvent {
  eventType?: string;
  eventCreatedDate?: string;
  content?: {
    id?: string;
    title?: string;
    version?: { number?: number };
    space?: { key?: string };
  };
  page?: {
    id?: string;
    title?: string;
    version?: { number?: number };
    space?: { key?: string };
  };
  timestamp?: number | string;
}

export async function handler(payload: ConfluencePageUpdatedPayload | ForgeConfluenceEvent) {
  try {
    const page = 'page' in payload && payload.page ? payload.page : (payload as ForgeConfluenceEvent).content;
    const pageId = page?.id;
    const spaceKey = page?.space?.key;
    if (!pageId || !spaceKey) {
      return;
    }

    const version = page.version?.number ?? payload.timestamp ??
      ('eventCreatedDate' in payload ? payload.eventCreatedDate : undefined);
    const dedupeKey = version === undefined ? undefined : `webhook:confluence:${pageId}:${version}`;
    if (dedupeKey && await isEventProcessed(dedupeKey)) {
      return;
    }

    const affectedProjects = await resolveProjectsForSpace(spaceKey);
    for (const projectKey of affectedProjects) {
      const result = await recomputeProject(projectKey, { forceFetch: true });
      if (!result.ok || !result.availability.confluence) {
        throw new Error(result.errors.confluence || result.errors.jira || `Could not refresh Confluence for ${projectKey}.`);
      }
    }
    if (dedupeKey) await markEventProcessed(dedupeKey);

    console.log(
      `Processed Confluence update for page ${pageId} (space: ${spaceKey}) -> projects [${affectedProjects.join(', ')}]`,
    );
  } catch (error) {
    console.error('Confluence update handler failed:', error);
    return requestEventRetry();
  }
}

async function resolveProjectsForSpace(spaceKey: string): Promise<string[]> {
  const normalizedSpace = spaceKey.trim().toUpperCase();
  const mappings = await getProjectMappings();
  const matched = mappings
    .filter((m) => m.spaceKeys?.some((s) => s.trim().toUpperCase() === normalizedSpace))
    .map((m) => normalizeProjectKey(m.projectKey));

  if (matched.length > 0) return matched;

  const configured = await getConfiguredProjects();
  if (configured.includes(normalizedSpace)) return [normalizedSpace];
  return configured;
}
