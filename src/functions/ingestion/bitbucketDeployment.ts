import { createHash } from 'node:crypto';
import { getProjectMappings } from '../../storage/riskConfig';
import type { BitbucketDeploymentPayload } from '../../types/ingestion';
import { recomputeProject } from '../triggers/nightlyRiskRecompute';
import {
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

    const eventId = JSON.stringify([deployment.repository.full_name, deployment.id, deployment.state?.name || payload.date]);
    const dedupeKey = `webhook:bitbucket:${createHash('sha256').update(eventId).digest('hex')}`;
    if (await isEventProcessed(dedupeKey)) {
      return;
    }

    const affectedProjects = await resolveProjectsForRepository(deployment.repository.full_name);
    for (const projectKey of affectedProjects) {
      const result = await recomputeProject(projectKey, { forceFetch: true });
      if (!result.ok || !result.availability.bitbucket) {
        throw new Error(result.errors.bitbucket || result.errors.jira || `Could not refresh Bitbucket for ${projectKey}.`);
      }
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
  return mappings
    .filter((m) => m.repository?.trim().toLowerCase() === normalizedRepo)
    .map((m) => normalizeProjectKey(m.projectKey));
}
