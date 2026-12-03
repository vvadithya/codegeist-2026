import { Risk, RiskEvidence, JiraEpic, BitbucketDeployment, ConfluencePage } from '../../types';

export interface R04Context {
  epics: JiraEpic[];
  deployments: BitbucketDeployment[];
  pages: ConfluencePage[];
  projectKey: string;
}

export function detectMissingRunbook(context: R04Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, deployments, pages, projectKey } = context;

  const runbookPages = pages.filter((p) => p.labels.includes('runbook'));
  const runbookRepos = new Set(runbookPages.map((p) => inferRepoFromPage(p)));

  const prodDeployments = deployments.filter(
    (d) => d.environment.toUpperCase() === 'PROD' && d.status === 'SUCCESSFUL'
  );

  const deployedRepos = new Set(prodDeployments.map((d) => d.repository));

  for (const repo of deployedRepos) {
    if (runbookRepos.has(repo)) continue;

    const relevantEpics = epics.filter((e) => inferRepoFromEpic(e) === repo);
    if (relevantEpics.length === 0) continue;

    const latestDeployment = prodDeployments
      .filter((d) => d.repository === repo)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime())[0];

    const evidence: RiskEvidence[] = [
      {
        type: 'bitbucket_deployment',
        id: latestDeployment.id,
        title: `${repo} PROD ${latestDeployment.version}`,
        url: `https://bitbucket.org/workspace/${repo}/deployments/${latestDeployment.id}`,
        timestamp: latestDeployment.completedAt,
        excerpt: `Repository: ${repo}, Environment: PROD`,
      },
    ];

    risks.push({
      id: `risk-missing-runbook-${repo.replace(/\//g, '-')}`,
      projectKey,
      title: `Missing runbook: ${repo} has no runbook`,
      description: `Repository ${repo} has production deployments but no Confluence page with label 'runbook' found in INFRA or ARCH spaces.`,
      category: 'missing_runbook',
      severity: 'medium',
      confidence: 70,
      evidence,
      affectedEpics: relevantEpics.map((e) => e.key),
      affectedProjects: [projectKey],
      owner: relevantEpics[0]?.assignee?.accountId,
      status: 'open',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  return risks;
}

function inferRepoFromEpic(epic: JiraEpic): string | null {
  const projectKey = epic.key.split('-')[0].toLowerCase();
  const repoMap: Record<string, string> = {
    plat: 'platform/api-gateway',
    mob: 'mobile/ios-app',
    infra: 'infra/k8s-clusters',
  };
  return repoMap[projectKey] || null;
}

function inferRepoFromPage(page: ConfluencePage): string | null {
  if (page.spaceKey === 'INFRA') return 'infra/k8s-clusters';
  if (page.spaceKey === 'ARCH') return 'platform/api-gateway';
  if (page.spaceKey === 'MOB') return 'mobile/ios-app';
  return null;
}