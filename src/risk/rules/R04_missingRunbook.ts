import type { BitbucketDeployment, ConfluencePage, JiraEpic, Risk, RiskEvidence } from '../../types';
import { extractProjectKey, getIsoNow, resolveRepoForProject } from './shared';

export interface R04Context {
  epics: JiraEpic[];
  deployments: BitbucketDeployment[];
  pages: ConfluencePage[];
  projectKey: string;
  projectRepoMap?: Record<string, string>;
  projectSpaceMap?: Record<string, string[]>;
  confluenceAvailable?: boolean;
  now?: Date;
}

export function detectMissingRunbook(context: R04Context): Risk[] {
  const {
    epics,
    deployments,
    pages,
    projectKey,
    projectRepoMap,
    projectSpaceMap,
    confluenceAvailable = true,
    now,
  } = context;

  // Distinguish absent runbooks from unavailable Confluence data.
  if (!confluenceAvailable) {
    return [];
  }

  const timestamp = getIsoNow(now);
  const risks: Risk[] = [];

  const runbookPages = pages.filter((p) => (p.labels || []).some((l) => l.toLowerCase() === 'runbook'));

  const prodDeployments = deployments.filter(
    (d) => /^prod(uction)?$/i.test((d.environment || '').trim()) && d.status === 'SUCCESSFUL',
  );

  const deployedRepos = Array.from(new Set(prodDeployments.map((d) => d.repository)));

  for (const repo of deployedRepos) {
    const relevantEpics = epics.filter(
      (e) => resolveRepoForProject(extractProjectKey(e.key), projectRepoMap) === repo,
    );
    if (relevantEpics.length === 0) continue;

    if (hasRunbookForRepo(repo, runbookPages, projectRepoMap, projectSpaceMap)) {
      continue;
    }

    const latestDeployment = prodDeployments
      .filter((d) => d.repository === repo)
      .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))[0];

    const evidence: RiskEvidence[] = [
      {
        type: 'bitbucket_deployment',
        id: latestDeployment.id,
        title: `${repo} PROD ${latestDeployment.version}`,
        url:
          latestDeployment.url ||
          `https://bitbucket.org/${repo}/deployments/${latestDeployment.id}`,
        timestamp: latestDeployment.completedAt,
        excerpt: `Repository: ${repo}, Environment: ${latestDeployment.environment}`,
      },
    ];

    risks.push({
      id: `risk-missing-runbook-${repo.replace(/\//g, '-')}`,
      projectKey,
      title: `Missing runbook: ${repo} has no runbook`,
      description: `Repository ${repo} has production deployments but no Confluence page labeled 'runbook' was found in mapped spaces.`,
      category: 'missing_runbook',
      severity: 'medium',
      confidence: 70,
      evidence,
      affectedEpics: relevantEpics.map((e) => e.key),
      affectedProjects: [projectKey],
      owner: relevantEpics[0]?.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}

function hasRunbookForRepo(
  repo: string,
  runbookPages: ConfluencePage[],
  projectRepoMap?: Record<string, string>,
  projectSpaceMap?: Record<string, string[]>,
): boolean {
  const repoSlug = repo.split('/').pop()?.toLowerCase() || repo.toLowerCase();

  for (const page of runbookPages) {
    if (inferRepoFromPage(page, projectRepoMap, projectSpaceMap) === repo) {
      return true;
    }
    const haystack = `${page.title} ${page.excerpt} ${page.labels.join(' ')}`.toLowerCase();
    if (haystack.includes(repo.toLowerCase()) || haystack.includes(repoSlug)) {
      return true;
    }
  }

  return false;
}

function inferRepoFromPage(
  page: ConfluencePage,
  projectRepoMap?: Record<string, string>,
  projectSpaceMap?: Record<string, string[]>,
): string | null {
  const space = page.spaceKey.trim().toUpperCase();
  if (projectSpaceMap) {
    for (const [proj, spaces] of Object.entries(projectSpaceMap)) {
      if (spaces.some((s) => s.trim().toUpperCase() === space)) {
        const mapped = resolveRepoForProject(proj, projectRepoMap);
        if (mapped) return mapped;
      }
    }
  }

  if (space === 'INFRA') return 'infra/k8s-clusters';
  if (space === 'ARCH' || space === 'PLAT') return 'platform/api-gateway';
  if (space === 'MOB' || space === 'MOBL') return 'mobile/ios-app';
  return null;
}
