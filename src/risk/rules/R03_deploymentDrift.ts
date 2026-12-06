import type { BitbucketDeployment, JiraEpic, JiraProjectVersion, Risk, RiskEvidence } from '../../types';
import {
  extractProjectKey,
  getIsoNow,
  isEpicClosed,
  resolveIssueUrl,
  resolveRepoForProject,
} from './shared';

export interface R03Context {
  epics: JiraEpic[];
  deployments: BitbucketDeployment[];
  projectKey: string;
  projectRepoMap?: Record<string, string>;
  projectVersions?: JiraProjectVersion[];
  siteUrl?: string;
  now?: Date;
}

export function detectDeploymentDrift(context: R03Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, deployments, projectKey, projectRepoMap, projectVersions, siteUrl, now } = context;
  const timestamp = getIsoNow(now);
  const nowMs = (now ?? new Date()).getTime();

  const prodDeployments = deployments.filter(
    (d) => /^prod(uction)?$/i.test((d.environment || '').trim()) && d.status === 'SUCCESSFUL',
  );

  const eligibleEpics = epics.filter(
    (e) => !isEpicClosed(e.status) && e.fixVersions.length > 0,
  );

  const flaggedEpics = new Set<string>();

  for (const epic of eligibleEpics) {
    const epicProjectKey = extractProjectKey(epic.key);
    const repoName = resolveRepoForProject(epicProjectKey, projectRepoMap);
    if (!repoName) continue;

    const latestProdDeployment = prodDeployments
      .filter((d) => d.repository === repoName)
      .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))[0];

    if (!latestProdDeployment) continue;

    const jiraFixVersion = epic.fixVersions[0];
    const deployedVersion = latestProdDeployment.version;

    if (versionsDiffer(jiraFixVersion, deployedVersion)) {
      flaggedEpics.add(epic.key);
      const evidence: RiskEvidence[] = [
        {
          type: 'bitbucket_deployment',
          id: latestProdDeployment.id,
          title: `${repoName} PROD ${deployedVersion}`,
          url:
            latestProdDeployment.url ||
            `https://bitbucket.org/${repoName}/deployments/${latestProdDeployment.id}`,
          timestamp: latestProdDeployment.completedAt,
          excerpt: `Environment: ${latestProdDeployment.environment}, Version: ${deployedVersion}, Status: SUCCESSFUL`,
        },
        {
          type: 'jira_issue',
          id: epic.key,
          title: epic.summary,
          url: resolveIssueUrl(epic, siteUrl),
          timestamp: epic.updated,
          excerpt: `fixVersions: [${epic.fixVersions.map((v) => `"${v}"`).join(', ')}], status: ${epic.status}`,
        },
      ];

      risks.push({
        id: `risk-deployment-drift-${epic.key}-${latestProdDeployment.id}`,
        projectKey,
        title: `Deployment drift: ${repoName} PROD ${deployedVersion} ≠ Jira fixVersion ${jiraFixVersion}`,
        description: `Bitbucket shows ${repoName} deployed to PROD at ${deployedVersion}, while Jira epic ${epic.key} (${epic.summary}) targets fixVersion ${jiraFixVersion}.`,
        category: 'deployment_drift',
        severity: 'high',
        confidence: 92,
        evidence,
        affectedEpics: [epic.key],
        affectedProjects: [projectKey],
        owner: epic.assignee?.accountId,
        status: 'open',
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
  }

  // Fallback native Jira release drift when no external deployment matched the epic.
  if (projectVersions && projectVersions.length > 0) {
    const versionByName = new Map(projectVersions.map((v) => [normalizeVersion(v.name), v]));
    for (const epic of eligibleEpics) {
      if (flaggedEpics.has(epic.key)) continue;
      for (const fv of epic.fixVersions) {
        const version = versionByName.get(normalizeVersion(fv));
        if (!version) continue;
        const releaseMs = version.releaseDate ? Date.parse(version.releaseDate) : NaN;
        const isOverdueUnreleased = !version.released && (version.overdue === true || (!Number.isNaN(releaseMs) && releaseMs < nowMs));
        const isReleasedWhileOpen = version.released;
        if (!isOverdueUnreleased && !isReleasedWhileOpen) continue;

        const reason = isReleasedWhileOpen
          ? `Jira release ${version.name} is already marked Released while ${epic.key} remains ${epic.status}`
          : `Target release ${version.name} is overdue (${version.releaseDate || 'past due'}) and still unreleased`;

        risks.push({
          id: `risk-release-drift-${epic.key}-${version.id}`,
          projectKey,
          title: `Release version drift: ${epic.key} (${epic.status}) vs ${version.name}`,
          description: reason,
          category: 'deployment_drift',
          severity: 'high',
          confidence: 86,
          evidence: [
            {
              type: 'jira_issue',
              id: epic.key,
              title: epic.summary,
              url: resolveIssueUrl(epic, siteUrl),
              timestamp: epic.updated,
              excerpt: `fixVersion: ${version.name} · released: ${String(version.released)} · status: ${epic.status}`,
            },
          ],
          affectedEpics: [epic.key],
          affectedProjects: [projectKey],
          owner: epic.assignee?.accountId,
          status: 'open',
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        break;
      }
    }
  }

  return risks;
}

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v(?=\d)/i, '').toLowerCase();
}

export function versionsDiffer(v1: string, v2: string): boolean {
  const norm1 = normalizeVersion(v1);
  const norm2 = normalizeVersion(v2);
  if (norm1 === norm2) return false;

  const semverPattern = /^\d+(?:\.\d+)*$/;
  if (semverPattern.test(norm1) && semverPattern.test(norm2)) {
    const parts1 = norm1.split('.').map(Number);
    const parts2 = norm2.split('.').map(Number);
    const maxLen = Math.max(parts1.length, parts2.length);
    for (let i = 0; i < maxLen; i++) {
      if ((parts1[i] ?? 0) !== (parts2[i] ?? 0)) {
        return true;
      }
    }
    return false;
  }

  return true;
}
