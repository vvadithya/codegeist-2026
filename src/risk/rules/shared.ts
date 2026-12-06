import type { JiraEpic } from '../../types';

export const DEFAULT_SITE_URL = 'https://your-site.atlassian.net';
export const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_PROJECT_REPO_MAP: Record<string, string> = {
  plat: 'platform/api-gateway',
  mob: 'mobile/ios-app',
  mobl: 'mobile/ios-app',
  infra: 'infra/k8s-clusters',
};

export function toSafeHttpsUrl(rawUrl?: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function isEpicClosed(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return normalized === 'done' || normalized === 'closed';
}

export function extractProjectKey(issueKey: string): string {
  return issueKey.split('-')[0].trim().toUpperCase();
}

export function resolveIssueUrl(epic: Pick<JiraEpic, 'key' | 'url'>, siteUrl?: string): string {
  const safeEpicUrl = toSafeHttpsUrl(epic.url);
  if (safeEpicUrl) return safeEpicUrl;
  const safeBase = (toSafeHttpsUrl(siteUrl) || DEFAULT_SITE_URL).replace(/\/+$/, '');
  return `${safeBase}/browse/${encodeURIComponent(epic.key)}`;
}

export function resolveRepoForProject(
  projectKey: string,
  projectRepoMap?: Record<string, string>,
): string | null {
  const normalized = projectKey.trim().toLowerCase();
  if (projectRepoMap) {
    for (const [key, repo] of Object.entries(projectRepoMap)) {
      if (key.trim().toLowerCase() === normalized) {
        return repo;
      }
    }
  }
  return DEFAULT_PROJECT_REPO_MAP[normalized] || null;
}

export function getIsoNow(now?: Date): string {
  return (now ?? new Date()).toISOString();
}
