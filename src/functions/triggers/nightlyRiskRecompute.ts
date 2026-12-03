import { computeRiskSnapshot } from '../../risk/engine';
import { getRiskSnapshot, setRiskSnapshot, getAllRiskSnapshots } from '../../storage/riskSnapshots';
import { getDismissedRiskIds } from '../../storage/userDismissals';
import { getProjectRuleConfig } from '../../storage/riskConfig';
import { JiraEpic, ConfluencePage, BitbucketDeployment, GraphDependencyEdge } from '../../types/ingestion';
import { storage } from '@forge/api';

export async function handler(): Promise<void> {
  try {
    console.log('Starting nightly risk recomputation...');

    const projects = await getConfiguredProjects();
    let successCount = 0;
    let failureCount = 0;

    for (const projectKey of projects) {
      try {
        await recomputeProject(projectKey);
        successCount++;
      } catch (error) {
        console.error(`Nightly recompute failed for ${projectKey}:`, error);
        failureCount++;
      }
    }

    console.log(`Nightly risk recomputation completed: ${successCount} succeeded, ${failureCount} failed`);
  } catch (error) {
    console.error('Nightly risk recomputation handler failed:', error);
  }
}

async function getConfiguredProjects(): Promise<string[]> {
  try {
    const config = await storage.get<string[]>('config:projects');
    return config || ['PLAT', 'MOB', 'INFRA'];
  } catch {
    return ['PLAT', 'MOB', 'INFRA'];
  }
}

async function recomputeProject(projectKey: string): Promise<void> {
  const [epics, pages, deployments, graphEdges, dismissedRiskIds, ruleConfigs] = await Promise.all([
    getCachedEpics(projectKey),
    getCachedPages(projectKey),
    getCachedDeployments(projectKey),
    getCachedGraphEdges(projectKey),
    getDismissedRiskIds('system'), // System dismissals (none for now)
    getProjectRuleConfig(projectKey),
  ]);

  const ruleConfigMap = new Map(ruleConfigs.map((c) => [c.ruleId, { enabled: c.enabled }]));

  const snapshot = await computeRiskSnapshot({
    projectKey,
    epics: epics || [],
    pages: pages || [],
    deployments: deployments || [],
    graphEdges: graphEdges || [],
    dismissedRiskIds,
    ruleConfigs: ruleConfigMap,
  });

  await setRiskSnapshot(snapshot);
}

async function getCachedEpics(projectKey: string): Promise<JiraEpic[] | null> {
  try {
    return await storage.get<JiraEpic[]>(`cache:jira-epics:${projectKey}`);
  } catch {
    return null;
  }
}

async function getCachedPages(projectKey: string): Promise<ConfluencePage[] | null> {
  try {
    return await storage.get<ConfluencePage[]>(`cache:confluence-pages:${projectKey}`);
  } catch {
    return null;
  }
}

async function getCachedDeployments(projectKey: string): Promise<BitbucketDeployment[] | null> {
  try {
    return await storage.get<BitbucketDeployment[]>(`cache:bitbucket-deployments:${projectKey}`);
  } catch {
    return null;
  }
}

async function getCachedGraphEdges(projectKey: string): Promise<GraphDependencyEdge[] | null> {
  try {
    return await storage.get<GraphDependencyEdge[]>(`cache:graph-edges:${projectKey}`);
  } catch {
    return null;
  }
}