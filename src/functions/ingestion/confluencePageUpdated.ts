import { getConfiguredProjects, getProjectMappings } from '../../storage/riskConfig';
import type { ConfluencePageUpdatedPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
  invalidateProjectCaches,
  isEventProcessed,
  markEventProcessed,
  normalizeProjectKey,
} from './shared';

export interface ForgeConfluenceEvent {
  eventType?: string;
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

export async function handler(payload: ConfluencePageUpdatedPayload | ForgeConfluenceEvent): Promise<void> {
  try {
    const page = 'page' in payload && payload.page ? payload.page : (payload as ForgeConfluenceEvent).content;
    const pageId = page?.id;
    const spaceKey = page?.space?.key;
    if (!pageId || !spaceKey) {
      return;
    }

    const version = page.version?.number ?? payload.timestamp ?? 'latest';
    const dedupeKey = `webhook:confluence:${pageId}:${version}`;
    if (await isEventProcessed(dedupeKey)) {
      return;
    }

    const affectedProjects = await resolveProjectsForSpace(spaceKey);
    await Promise.all(
      affectedProjects.map((projectKey) => invalidateProjectCaches(projectKey, ['confluence-pages'])),
    );
    for (const projectKey of affectedProjects) {
      await recomputeProject(projectKey, { forceFetch: true });
    }
    await markEventProcessed(dedupeKey);

    console.log(
      `Processed Confluence update for page ${pageId} (space: ${spaceKey}) -> projects [${affectedProjects.join(', ')}]`,
    );
  } catch (error) {
    console.error('Confluence update handler failed:', error);
    throw error;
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
