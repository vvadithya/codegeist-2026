import { ConfluencePageUpdatedPayload } from '../../types/ingestion';
import { storage } from '@forge/api';

const PAGE_CACHE_KEY = 'cache:confluence-pages';
const CACHE_TTL = 3600;

function makeCacheKey(spaceKey: string): string {
  return `${PAGE_CACHE_KEY}:${spaceKey}`;
}

export async function handler(payload: ConfluencePageUpdatedPayload): Promise<void> {
  try {
    const pageId = payload.page.id;
    const spaceKey = payload.page.space.key;

    const dedupeKey = `webhook:confluence:${payload.timestamp}:${pageId}`;
    const seen = await storage.get(dedupeKey);
    if (seen) return;

    await storage.set(dedupeKey, '1', { expiration: 86400 });

    await invalidatePageCache(spaceKey);

    console.log(`Processed Confluence webhook for page ${pageId} (space: ${spaceKey})`);
  } catch (error) {
    console.error('Confluence webhook handler failed:', error);
  }
}

async function invalidatePageCache(spaceKey: string): Promise<void> {
  await storage.delete(makeCacheKey(spaceKey));
}

export async function getCachedPages(spaceKey: string): Promise<any[] | null> {
  try {
    const cached = await storage.get<any[]>(makeCacheKey(spaceKey));
    return cached || null;
  } catch {
    return null;
  }
}

export async function setCachedPages(spaceKey: string, pages: any[]): Promise<void> {
  await storage.set(makeCacheKey(spaceKey), pages, { expiration: CACHE_TTL });
}