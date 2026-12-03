import { Risk, RiskEvidence, RiskCategory, RiskSeverity, JiraEpic, BitbucketDeployment } from '../../types';

export interface R03Context {
  epics: JiraEpic[];
  deployments: BitbucketDeployment[];
  projectKey: string;
}

export function detectDeploymentDrift(context: R03Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, deployments, projectKey } = context;

  const prodDeployments = deployments.filter(
    (d) => d.environment.toUpperCase() === 'PROD' && d.status === 'SUCCESSFUL'
  );

  const inProgressEpics = epics.filter(
    (e) => e.status !== 'Done' && e.status !== 'Closed' && e.fixVersions.length > 0
  );

  for (const epic of inProgressEpics) {
    const repoName = inferRepoFromEpic(epic);
    if (!repoName) continue;

    const latestProdDeployment = prodDeployments
      .filter((d) => d.repository === repoName)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime())[0];

    if (!latestProdDeployment) continue;

    const jiraFixVersion = epic.fixVersions[0];
    const deployedVersion = latestProdDeployment.version;

    if (versionsDiffer(jiraFixVersion, deployedVersion)) {
      const evidence: RiskEvidence[] = [
        {
          type: 'bitbucket_deployment',
          id: latestProdDeployment.id,
          title: `${repoName} PROD ${deployedVersion}`,
          url: `https://bitbucket.org/workspace/${repoName}/deployments/${latestProdDeployment.id}`,
          timestamp: latestProdDeployment.completedAt,
          excerpt: `Environment: PROD, Version: ${deployedVersion}, Status: SUCCESSFUL`,
        },
        {
          type: 'jira_issue',
          id: epic.key,
          title: epic.summary,
          url: `https://company.atlassian.net/browse/${epic.key}`,
          timestamp: epic.updated,
          excerpt: `fixVersions: [${epic.fixVersions.map((v) => `"${v}"`).join(', ')}], status: ${epic.status}`,
        },
      ];

      const risk: Risk = {
        id: `risk-deployment-drift-${epic.key}-${latestProdDeployment.id}`,
        projectKey,
        title: `Deployment drift: ${repoName} PROD ${deployedVersion} ≠ Jira fixVersion ${jiraFixVersion}`,
        description: `Bitbucket shows ${repoName} deployed to PROD at ${deployedVersion}, but Jira epic ${epic.key} (${epic.summary}) has fixVersion ${jiraFixVersion}. Deployment is behind.`,
        category: 'deployment_drift',
        severity: 'high',
        confidence: 92,
        evidence,
        affectedEpics: [epic.key],
        affectedProjects: [projectKey],
        owner: epic.assignee?.accountId,
        status: 'open',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      risks.push(risk);
    }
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

function versionsDiffer(v1: string, v2: string): boolean {
  const normalize = (v: string) => v.replace(/^v/, '').split('.').map(Number);
  const n1 = normalize(v1);
  const n2 = normalize(v2);
  return n1.some((num, i) => num !== n2[i]);
}