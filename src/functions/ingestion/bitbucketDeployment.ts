import { getConfiguredProjects, getProjectMappings } from '../../storage/riskConfig';
import type { BitbucketDeploymentPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
  invalidateProjectCaches,
  isEventProcessed,
  markEventProcessed,
  normalizeProjectKey,
} from './shared';

export async function handler(payload: BitbucketDeploymentPayload): Promise<void> {
  try {
    const deployment = payload.deployment;
    if (!deployment?.id || !deployment.repository?.full_name) {
      return;
    }

    const dedupeKey = `webhook:bitbucket:${deployment.id}:${deployment.state?.name || payload.date}`;
    if (await isEventProcessed(dedupeKey)) {
      return;
    }

    const affectedProjects = await resolveProjectsForRepository(deployment.repository.full_name);
    await Promise.all(
      affectedProjects.map((projectKey) =>
        invalidateProjectCaches(projectKey, ['bitbucket-deployments']),
      ),
    );
    for (const projectKey of affectedProjects) {
      await recomputeProject(projectKey, { forceFetch: true });
    }
    await markEventProcessed(dedupeKey);

    console.log(
      `Processed Bitbucket deployment ${deployment.id} (${deployment.repository.full_name}) -> projects [${affectedProjects.join(', ')}]`,
    );
  } catch (error) {
    console.error('Bitbucket deployment handler failed:', error);
    throw error;
  }
}

async function resolveProjectsForRepository(repository: string): Promise<string[]> {
  const normalizedRepo = repository.trim().toLowerCase();
  const mappings = await getProjectMappings();
  const matched = mappings
    .filter((m) => m.repository?.trim().toLowerCase() === normalizedRepo)
    .map((m) => normalizeProjectKey(m.projectKey));

  if (matched.length > 0) return matched;
  return getConfiguredProjects();
}
