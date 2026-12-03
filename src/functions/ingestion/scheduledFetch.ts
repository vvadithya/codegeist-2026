import { storage, fetch } from '@forge/api';
import { JiraEpic, ConfluencePage, BitbucketDeployment, GraphDependencyEdge } from '../../types/ingestion';

const JIRA_BASE = 'https://api.atlassian.com/ex/jira';
const CONFLUENCE_BASE = 'https://api.atlassian.com/ex/confluence';
const BITBUCKET_BASE = 'https://api.atlassian.com/ex/bitbucket';
const GRAPH_ENDPOINT = 'https://api.atlassian.com/ex/graphql';

export async function handler(): Promise<void> {
  try {
    console.log('Starting scheduled full sync...');

    const projects = await getConfiguredProjects();
    for (const projectKey of projects) {
      try {
        await syncProject(projectKey);
      } catch (error) {
        console.error(`Sync failed for project ${projectKey}:`, error);
      }
    }

    console.log('Scheduled full sync completed');
  } catch (error) {
    console.error('Scheduled fetch handler failed:', error);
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

async function syncProject(projectKey: string): Promise<void> {
  const [epics, pages, deployments, graphEdges] = await Promise.all([
    fetchJiraEpics(projectKey),
    fetchConfluencePages(projectKey),
    fetchBitbucketDeployments(projectKey),
    fetchGraphEdges(projectKey),
  ]);

  await Promise.all([
    storage.set(`cache:jira-epics:${projectKey}`, epics, { expiration: 86400 }),
    storage.set(`cache:confluence-pages:${projectKey}`, pages, { expiration: 86400 }),
    storage.set(`cache:bitbucket-deployments:${projectKey}`, deployments, { expiration: 86400 }),
    storage.set(`cache:graph-edges:${projectKey}`, graphEdges, { expiration: 86400 }),
  ]);
}

async function fetchJiraEpics(projectKey: string): Promise<JiraEpic[]> {
  const jql = `project=${projectKey} AND type=Epic ORDER BY updated DESC`;
  const url = `${JIRA_BASE}/rest/api/3/search?jql=${encodeURIComponent(jql)}&fields=summary,status,fixVersions,assignee,updated,customfield_*`;

  const response = await fetch.asApp(url);
  const data = await response.json();

  return (data.issues || []).map((issue: any) => ({
    key: issue.key,
    summary: issue.fields.summary,
    status: issue.fields.status.name,
    fixVersions: issue.fields.fixVersions?.map((v: any) => v.name) || [],
    assignee: issue.fields.assignee
      ? { accountId: issue.fields.assignee.accountId, displayName: issue.fields.assignee.displayName }
      : undefined,
    updated: issue.fields.updated,
    customFields: {},
  }));
}

async function fetchConfluencePages(projectKey: string): Promise<ConfluencePage[]> {
  const spaceKeyMap: Record<string, string> = { PLAT: 'PLAT', MOB: 'MOB', INFRA: 'INFRA' };
  const spaceKey = spaceKeyMap[projectKey] || projectKey;

  const url = `${CONFLUENCE_BASE}/wiki/rest/api/v2/pages?space-key=${spaceKey}&label=adr,spec,runbook&limit=100`;
  const response = await fetch.asApp(url);
  const data = await response.json();

  return (data.results || []).map((page: any) => ({
    id: page.id,
    title: page.title,
    spaceKey: page.space?.key || spaceKey,
    version: page.version?.number || 1,
    updatedAt: page.version?.when || page.updatedAt,
    labels: page.labels?.map((l: any) => l.name) || [],
    excerpt: page.excerpt || '',
    url: `https://company.atlassian.net/wiki${page._links?.webui || ''}`,
  }));
}

async function fetchBitbucketDeployments(projectKey: string): Promise<BitbucketDeployment[]> {
  const repoMap: Record<string, string> = {
    PLAT: 'platform/api-gateway',
    MOB: 'mobile/ios-app',
    INFRA: 'infra/k8s-clusters',
  };
  const repo = repoMap[projectKey];
  if (!repo) return [];

  const [workspace, repoSlug] = repo.split('/');
  const url = `${BITBUCKET_BASE}/2.0/repositories/${workspace}/${repoSlug}/deployments?pagelen=50`;
  const response = await fetch.asApp(url);
  const data = await response.json();

  return (data.values || []).map((d: any) => ({
    id: d.uuid,
    environment: d.environment.name,
    version: d.version?.name || 'unknown',
    status: d.state.name,
    completedAt: d.completed_on || d.created_on,
    repository: repo,
    commitHash: d.commit?.hash || '',
  }));
}

async function fetchGraphEdges(projectKey: string): Promise<GraphDependencyEdge[]> {
  const query = `
    query GetDependencies($projectKeys: [String!]!) {
      dependencyEdges(filter: { projectKeys: $projectKeys }) {
        edges {
          source { type id projectKey }
          target { type id projectKey }
          relationship
          createdAt
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;

  const response = await fetch.asApp(GRAPH_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      variables: { projectKeys: [projectKey] },
    }),
  });

  const data = await response.json();
  return data.data?.dependencyEdges?.edges?.map((e: any) => ({
    source: { type: e.source.type, id: e.source.id, projectKey: e.source.projectKey },
    target: { type: e.target.type, id: e.target.id, projectKey: e.target.projectKey },
    relationship: e.relationship,
    createdAt: e.createdAt,
  })) || [];
}