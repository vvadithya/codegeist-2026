import type { APIResponse } from '@forge/api';
import { kvs } from '@forge/kvs';

export type CacheSource =
  | 'jira-epics'
  | 'confluence-pages'
  | 'bitbucket-deployments'
  | 'graph-edges'
  | 'twg-context'
  | 'project-versions';

export interface SourceFetchResult<T> {
  available: boolean;
  data: T;
  error?: string;
}

interface DedupeRecord {
  processedAt: string;
  expiresAt: number;
}

const DEFAULT_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,19}$/;
const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,19}-\d+$/;
const BITBUCKET_REPO_PATTERN = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;

export function isValidProjectKey(projectKey: string): boolean {
  return PROJECT_KEY_PATTERN.test(projectKey.trim().toUpperCase());
}

export function isValidIssueKey(issueKey: string): boolean {
  return ISSUE_KEY_PATTERN.test(issueKey.trim().toUpperCase());
}

export function isValidBitbucketRepo(repository: string): boolean {
  const trimmed = repository.trim();
  if (!BITBUCKET_REPO_PATTERN.test(trimmed)) return false;
  const [workspace, slug] = trimmed.split('/');
  return workspace !== '.' && workspace !== '..' && slug !== '.' && slug !== '..';
}

export function normalizeProjectKey(projectKey: string): string {
  return projectKey.trim().toUpperCase();
}

export function cacheKeyFor(source: CacheSource, projectKey: string): string {
  return `cache:${source}:${normalizeProjectKey(projectKey)}`;
}

export async function getCachedSource<T>(source: CacheSource, projectKey: string): Promise<T | null> {
  try {
    const value = (await kvs.get(cacheKeyFor(source, projectKey))) as T | undefined;
    return value ?? null;
  } catch (error) {
    console.error(`Failed to read cache ${source} for ${projectKey}:`, error);
    return null;
  }
}

export async function setCachedSource<T extends string | number | boolean | Record<string, unknown> | unknown[]>(
  source: CacheSource,
  projectKey: string,
  value: T,
): Promise<void> {
  await kvs.set(cacheKeyFor(source, projectKey), value);
}

export async function invalidateProjectCaches(
  projectKey: string,
  sources: CacheSource[] = ['jira-epics', 'confluence-pages', 'bitbucket-deployments', 'graph-edges'],
): Promise<void> {
  const normalized = normalizeProjectKey(projectKey);
  await Promise.all(sources.map((source) => kvs.delete(cacheKeyFor(source, normalized))));
}

export async function isEventProcessed(dedupeKey: string, nowMs = Date.now()): Promise<boolean> {
  try {
    const record = (await kvs.get(dedupeKey)) as DedupeRecord | string | undefined;
    if (!record) return false;
    if (typeof record === 'string') return true;
    return typeof record.expiresAt === 'number' && record.expiresAt > nowMs;
  } catch (error) {
    console.error(`Failed to check dedupe key ${dedupeKey}:`, error);
    return false;
  }
}

export async function markEventProcessed(
  dedupeKey: string,
  ttlMs = DEFAULT_DEDUPE_TTL_MS,
  nowMs = Date.now(),
): Promise<void> {
  const record: DedupeRecord = {
    processedAt: new Date(nowMs).toISOString(),
    expiresAt: nowMs + ttlMs,
  };
  await kvs.set(dedupeKey, record as unknown as Record<string, unknown>);
}

export async function fetchWithRetry(
  requestFn: () => Promise<APIResponse>,
  label: string,
  maxRetries = 2,
  baseDelayMs = 250,
): Promise<APIResponse> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    try {
      const response = await requestFn();
      if (response.ok || (response.status !== 429 && response.status < 500) || attempt === maxRetries) {
        return response;
      }

      const retryAfterHeader = response.headers?.get?.('retry-after');
      const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const delayMs =
        Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
          ? Math.min(retryAfterSeconds * 1000, 3000)
          : baseDelayMs * Math.pow(2, attempt);
      await sleep(delayMs);
    } catch (error) {
      lastError = error;
      if (attempt === maxRetries) {
        throw new Error(`${label} failed after ${maxRetries + 1} attempts: ${formatError(error)}`);
      }
      await sleep(baseDelayMs * Math.pow(2, attempt));
    }
    attempt++;
  }

  throw new Error(`${label} failed: ${formatError(lastError)}`);
}

export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
