import { BitbucketDeploymentPayload } from '../../types/ingestion';
import { storage } from '@forge/api';

const DEPLOYMENT_CACHE_KEY = 'cache:bitbucket-deployments';
const CACHE_TTL = 3600;

function makeCacheKey(workspace: string): string {
  return `${DEPLOYMENT_CACHE_KEY}:${workspace}`;
}

export async function handler(payload: BitbucketDeploymentPayload): Promise<void> {
  try {
    const deployment = payload.deployment;
    const workspace = deployment.repository.full_name.split('/')[0];

    const dedupeKey = `webhook:bitbucket:${payload.date}:${deployment.id}`;
    const seen = await storage.get(dedupeKey);
    if (seen) return;

    await storage.set(dedupeKey, '1', { expiration: 86400 });

    await invalidateDeploymentCache(workspace);

    console.log(`Processed Bitbucket webhook for deployment ${deployment.id} (repo: ${deployment.repository.full_name})`);
  } catch (error) {
    console.error('Bitbucket webhook handler failed:', error);
  }
}

async function invalidateDeploymentCache(workspace: string): Promise<void> {
  await storage.delete(makeCacheKey(workspace));
}

export async function getCachedDeployments(workspace: string): Promise<any[] | null> {
  try {
    const cached = await storage.get<any[]>(makeCacheKey(workspace));
    return cached || null;
  } catch {
    return null;
  }
}

export async function setCachedDeployments(workspace: string, deployments: any[]): Promise<void> {
  await storage.set(makeCacheKey(workspace), deployments, { expiration: CACHE_TTL });
}