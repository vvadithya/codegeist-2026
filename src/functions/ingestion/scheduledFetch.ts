/**
 * @fileoverview Authenticated Jira, Confluence, and optional Bitbucket ingestion pipeline.
 * Discovers the active tenant base URL dynamically and normalizes source payloads for the risk engine.
 */
import api, { route, storage } from '@forge/api';
import { getConfiguredProjects, getProjectMappings, type ProjectMapping } from '../../storage/riskConfig';
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
} from '../../types/ingestion';
import {
  fetchWithRetry,
  formatError,
  isValidBitbucketRepo,
  isValidIssueKey,
  isValidProjectKey,
  normalizeProjectKey,
  setCachedSource,
  type SourceFetchResult,
} from './shared';

export const DEFAULT_SITE_URL = 'https://your-site.atlassian.net';
export const SITE_URL_STORAGE_KEY = 'config:site-url';

export interface ProjectSyncAvailability {
  jira: boolean;
  confluence: boolean;
  bitbucket: boolean;
  graph: boolean;
}

export interface ProjectSyncResult {
  projectKey: string;
  baseUrl: string;
  epics: JiraEpic[];
  pages: ConfluencePage[];
  deployments: BitbucketDeployment[];
  graphEdges: GraphDependencyEdge[];
  availability: ProjectSyncAvailability;
  errors: Record<string, string>;
}

interface RawJiraIssue {
  key: string;
  fields?: {
    summary?: string;
    status?: { name?: string };
    fixVersions?: Array<{ name?: string }>;
    assignee?: { accountId?: string; displayName?: string } | null;
    updated?: string;
    created?: string;
    labels?: string[];
    issuetype?: { name?: string };
    issuelinks?: Array<{
      type?: { name?: string; inward?: string; outward?: string };
      inwardIssue?: { key?: string };
      outwardIssue?: { key?: string };
    }>;
  };
}

interface RawConfluenceSpace {
  id: string;
  key: string;
  name?: string;
}

interface RawConfluencePage {
  id: string;
  title: string;
  spaceId?: string;
  version?: { number?: number; createdAt?: string; when?: string };
  createdAt?: string;
  _links?: { webui?: string };
}

export async function handler(): Promise<void> {
  try {
    console.log('Starting scheduled full sync...');
    const projects = await getConfiguredProjects();
    for (const projectKey of projects) {
      try {
        const result = await syncProject(projectKey);
        console.log(
          `Synced ${result.projectKey}: ${result.epics.length} issues, ${result.pages.length} pages, ${result.deployments.length} deployments, ${result.graphEdges.length} edges`,
        );
      } catch (error) {
        console.error(`Sync failed for project ${projectKey}:`, error);
      }
    }
    console.log('Scheduled full sync completed');
  } catch (error) {
    console.error('Scheduled fetch handler failed:', error);
  }
}

export async function syncProject(projectKeyInput: string): Promise<ProjectSyncResult> {
  const projectKey = normalizeProjectKey(projectKeyInput);
  const mappings = await getProjectMappings();
  const projectMapping = mappings.find((m) => normalizeProjectKey(m.projectKey) === projectKey);

  const baseUrl = await fetchSiteBaseUrl();
  await storage.set(SITE_URL_STORAGE_KEY, baseUrl);

  const errors: Record<string, string> = {};
  const jiraResult = await fetchJiraProjectData(projectKey, baseUrl);
  if (!jiraResult.available && jiraResult.error) {
    errors.jira = jiraResult.error;
  }

  const [confluenceResult, bitbucketResult] = await Promise.all([
    fetchConfluencePages(projectKey, baseUrl, projectMapping),
    fetchBitbucketDeployments(projectMapping),
  ]);

  if (!confluenceResult.available && confluenceResult.error) {
    errors.confluence = confluenceResult.error;
  }
  if (!bitbucketResult.available && bitbucketResult.error) {
    errors.bitbucket = bitbucketResult.error;
  }

  const allGraphEdges = [...jiraResult.data.graphEdges];
  const writes: Array<Promise<void>> = [];

  if (jiraResult.available) {
    writes.push(setCachedSource('jira-epics', projectKey, jiraResult.data.epics));
    writes.push(setCachedSource('graph-edges', projectKey, allGraphEdges));
  }
  if (confluenceResult.available) {
    writes.push(setCachedSource('confluence-pages', projectKey, confluenceResult.data));
  }
  if (bitbucketResult.available) {
    writes.push(setCachedSource('bitbucket-deployments', projectKey, bitbucketResult.data));
  }
  await Promise.all(writes);

  const result: ProjectSyncResult = {
    projectKey,
    baseUrl,
    epics: jiraResult.data.epics,
    pages: confluenceResult.data,
    deployments: bitbucketResult.data,
    graphEdges: allGraphEdges,
    availability: {
      jira: jiraResult.available,
      confluence: confluenceResult.available,
      bitbucket: bitbucketResult.available,
      graph: jiraResult.available,
    },
    errors,
  };

  const edgeRelationships: Record<string, number> = {};
  let crossProjectEdges = 0;
  for (const edge of result.graphEdges) {
    edgeRelationships[edge.relationship] = (edgeRelationships[edge.relationship] || 0) + 1;
    if (edge.source.projectKey.toUpperCase() !== edge.target.projectKey.toUpperCase()) {
      crossProjectEdges++;
    }
  }
  const epicCount = result.epics.filter((e) => e.issueType?.toLowerCase() === 'epic').length;

  console.info(
    `[RiskRadar] sync ${JSON.stringify({
      projectKey: result.projectKey,
      epicCount,
      totalIssues: result.epics.length,
      pages: result.pages.length,
      deployments: result.deployments.length,
      graphEdges: result.graphEdges.length,
      edgeRelationships,
      crossProjectEdges,
      availability: result.availability,
      errors: result.errors,
    })}`,
  );

  return result;
}

export async function fetchSiteBaseUrl(): Promise<string> {
  try {
    const response = await fetchWithRetry(
      () => api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } }),
      'Jira serverInfo',
      1,
    );
    if (!response.ok) return DEFAULT_SITE_URL;
    const data = (await response.json()) as { baseUrl?: string };
    return data.baseUrl ? data.baseUrl.replace(/\/+$/, '') : DEFAULT_SITE_URL;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export async function fetchJiraProjectData(
  projectKey: string,
  baseUrl: string,
): Promise<SourceFetchResult<{ epics: JiraEpic[]; graphEdges: GraphDependencyEdge[] }>> {
  if (!isValidProjectKey(projectKey)) {
    return {
      available: false,
      data: { epics: [], graphEdges: [] },
      error: `Invalid Jira project key: ${projectKey}`,
    };
  }

  try {
    const epicJql = `project = "${projectKey}" AND issuetype = Epic ORDER BY updated DESC`;
    const issues = await searchJiraIssues(epicJql, 100);
    const seenKeys = new Set(issues.map((issue) => issue.key));

    // If fewer than 10 Epics exist in the target project, merge recent project issues for broader signal coverage.
    if (issues.length < 10) {
      const recentJql = `project = "${projectKey}" ORDER BY updated DESC`;
      const recentIssues = await searchJiraIssues(recentJql, 50);
      for (const item of recentIssues) {
        if (!seenKeys.has(item.key)) {
          issues.push(item);
          seenKeys.add(item.key);
        }
      }
    }

    const issueKeys = seenKeys;
    const linkedKeysToHydrate = new Set<string>();
    const graphEdges: GraphDependencyEdge[] = [];
    const seenEdgeIds = new Set<string>();

    for (const issue of issues) {
      for (const link of issue.fields?.issuelinks || []) {
        const edge = mapIssueLinkToEdge(issue.key, link, issue.fields?.updated);
        if (!edge) continue;

        const edgeId = `${edge.source.id}->${edge.target.id}:${edge.relationship}`;
        if (!seenEdgeIds.has(edgeId)) {
          seenEdgeIds.add(edgeId);
          graphEdges.push(edge);
        }

        if (!issueKeys.has(edge.source.id) && isValidIssueKey(edge.source.id)) {
          linkedKeysToHydrate.add(edge.source.id);
        }
        if (!issueKeys.has(edge.target.id) && isValidIssueKey(edge.target.id)) {
          linkedKeysToHydrate.add(edge.target.id);
        }
      }
    }

    if (linkedKeysToHydrate.size > 0) {
      const keysList = Array.from(linkedKeysToHydrate).slice(0, 50).join(', ');
      const hydrated = await searchJiraIssues(`key in (${keysList})`, 50);
      for (const item of hydrated) {
        if (!issueKeys.has(item.key)) {
          issues.push(item);
          issueKeys.add(item.key);
        }
      }
    }

    // Check Jira remote links for Confluence pages linked to project issues (capped to limit API calls).
    const projectIssues = issues.filter((i) => i.key.startsWith(`${projectKey}-`)).slice(0, 15);
    await Promise.all(
      projectIssues.map(async (issue) => {
        const pageEdges = await fetchRemoteConfluenceEdges(issue.key, issue.fields?.updated);
        for (const edge of pageEdges) {
          const edgeId = `${edge.source.id}->${edge.target.id}:${edge.relationship}`;
          if (!seenEdgeIds.has(edgeId)) {
            seenEdgeIds.add(edgeId);
            graphEdges.push(edge);
          }
        }
      }),
    );

    const epics = issues.map((issue) => normalizeJiraIssue(issue, baseUrl));
    return { available: true, data: { epics, graphEdges } };
  } catch (error) {
    return {
      available: false,
      data: { epics: [], graphEdges: [] },
      error: formatError(error),
    };
  }
}

async function searchJiraIssues(jql: string, maxTotal = 100): Promise<RawJiraIssue[]> {
  const issues: RawJiraIssue[] = [];
  let nextPageToken: string | undefined;
  const fields = [
    'summary',
    'status',
    'fixVersions',
    'assignee',
    'updated',
    'created',
    'labels',
    'issuetype',
    'issuelinks',
  ];

  do {
    const body: Record<string, unknown> = {
      jql,
      maxResults: Math.min(50, maxTotal - issues.length),
      fields,
      ...(nextPageToken ? { nextPageToken } : {}),
    };

    const response = await fetchWithRetry(
      () =>
        api.asApp().requestJira(route`/rest/api/3/search/jql`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      `Jira JQL search (${jql})`,
    );

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Jira search HTTP ${response.status}: ${text}`);
    }

    const data = (await response.json()) as {
      issues?: RawJiraIssue[];
      nextPageToken?: string;
    };
    issues.push(...(data.issues || []));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && issues.length < maxTotal);

  return issues;
}

async function fetchRemoteConfluenceEdges(
  issueKey: string,
  fallbackTimestamp?: string,
): Promise<GraphDependencyEdge[]> {
  try {
    const response = await fetchWithRetry(
      () =>
        api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
          headers: { Accept: 'application/json' },
        }),
      `Jira remotelink ${issueKey}`,
      1,
    );
    if (!response.ok) return [];

    const links = (await response.json()) as Array<{ object?: { url?: string } }>;
    const edges: GraphDependencyEdge[] = [];
    const sourceProject = issueKey.split('-')[0].toUpperCase();

    for (const link of links) {
      const url = link.object?.url || '';
      const pageIdMatch = url.match(/\/pages\/(\d+)/) || url.match(/[?&]pageId=(\d+)/);
      const spaceMatch = url.match(/\/spaces\/([^/]+)/);
      if (pageIdMatch) {
        edges.push({
          source: { type: 'issue', id: issueKey, projectKey: sourceProject },
          target: {
            type: 'page',
            id: pageIdMatch[1],
            projectKey: spaceMatch ? spaceMatch[1].toUpperCase() : sourceProject,
          },
          relationship: 'relates_to',
          createdAt: fallbackTimestamp || new Date().toISOString(),
        });
      }
    }
    return edges;
  } catch {
    return [];
  }
}

export async function fetchConfluencePages(
  projectKey: string,
  baseUrl: string,
  mapping?: ProjectMapping,
): Promise<SourceFetchResult<ConfluencePage[]>> {
  try {
    const spacesResponse = await fetchWithRetry(
      () =>
        api.asApp().requestConfluence(route`/wiki/api/v2/spaces?limit=50`, {
          headers: { Accept: 'application/json' },
        }),
      'Confluence spaces',
    );

    if (!spacesResponse.ok) {
      const body = await spacesResponse.text();
      return {
        available: false,
        data: [],
        error: `Confluence spaces HTTP ${spacesResponse.status}: ${body}`,
      };
    }

    const spacesData = (await spacesResponse.json()) as { results?: RawConfluenceSpace[] };
    const spaces = spacesData.results || [];
    if (spaces.length === 0) {
      return { available: true, data: [] };
    }

    const desiredKeys = new Set(
      (mapping?.spaceKeys?.length ? mapping.spaceKeys : [projectKey, 'ARCH', 'INFRA']).map((k) =>
        k.toUpperCase(),
      ),
    );
    let targetSpaces = spaces.filter((space) => desiredKeys.has(space.key.toUpperCase()));
    if (targetSpaces.length === 0) {
      targetSpaces = spaces.slice(0, 3);
    }

    const pages: ConfluencePage[] = [];
    for (const space of targetSpaces) {
      const pagesResponse = await fetchWithRetry(
        () =>
          api.asApp().requestConfluence(route`/wiki/api/v2/spaces/${space.id}/pages?limit=50`, {
            headers: { Accept: 'application/json' },
          }),
        `Confluence pages for ${space.key}`,
      );
      if (!pagesResponse.ok) continue;

      const pagesData = (await pagesResponse.json()) as { results?: RawConfluencePage[] };
      for (const page of pagesData.results || []) {
        const labels = await fetchConfluencePageLabels(page.id);
        const webui = page._links?.webui || `/spaces/${space.key}/pages/${page.id}`;
        pages.push({
          id: String(page.id),
          title: page.title,
          spaceKey: space.key,
          version: page.version?.number || 1,
          updatedAt: page.version?.createdAt || page.version?.when || page.createdAt || new Date().toISOString(),
          labels,
          excerpt: '',
          url: `${baseUrl}/wiki${webui.startsWith('/') ? webui : `/${webui}`}`,
        });
        if (pages.length >= 50) break;
      }
      if (pages.length >= 50) break;
    }

    return { available: true, data: pages };
  } catch (error) {
    return {
      available: false,
      data: [],
      error: formatError(error),
    };
  }
}

async function fetchConfluencePageLabels(pageId: string): Promise<string[]> {
  try {
    const response = await fetchWithRetry(
      () =>
        api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}/labels?limit=25`, {
          headers: { Accept: 'application/json' },
        }),
      `Confluence labels ${pageId}`,
      1,
    );
    if (!response.ok) return [];
    const data = (await response.json()) as { results?: Array<{ name?: string }> };
    return (data.results || []).map((item) => item.name).filter((name): name is string => Boolean(name));
  } catch {
    return [];
  }
}

export async function fetchBitbucketDeployments(
  mapping?: ProjectMapping,
): Promise<SourceFetchResult<BitbucketDeployment[]>> {
  const repository = mapping?.repository;
  const token = process.env.BITBUCKET_ACCESS_TOKEN;

  if (!repository) {
    return {
      available: false,
      data: [],
      error: 'Bitbucket repository not configured for project',
    };
  }

  if (!token) {
    return {
      available: false,
      data: [],
      error: 'BITBUCKET_ACCESS_TOKEN environment variable not set',
    };
  }

  if (!isValidBitbucketRepo(repository)) {
    return {
      available: false,
      data: [],
      error: `Invalid Bitbucket repository format: ${repository}`,
    };
  }

  try {
    const [workspace, repoSlug] = repository.trim().split('/');
    const url = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}/deployments?pagelen=50`;
    const response = await fetchWithRetry(
      () =>
        api.fetch(url, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
        }),
      `Bitbucket deployments ${repository}`,
    );

    if (!response.ok) {
      return {
        available: false,
        data: [],
        error: `Bitbucket API HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as {
      values?: Array<{
        uuid: string;
        environment?: { name?: string };
        release?: { name?: string };
        version?: { name?: string };
        state?: { name?: string };
        completed_on?: string;
        created_on?: string;
        commit?: { hash?: string };
      }>;
    };

    const deployments: BitbucketDeployment[] = (data.values || []).map((d) => ({
      id: d.uuid,
      environment: d.environment?.name || 'UNKNOWN',
      version: d.release?.name || d.version?.name || 'unknown',
      status: normalizeDeploymentStatus(d.state?.name),
      completedAt: d.completed_on || d.created_on || new Date().toISOString(),
      repository,
      commitHash: d.commit?.hash || '',
      url: `https://bitbucket.org/${repository}/deployments/${d.uuid}`,
    }));

    return { available: true, data: deployments };
  } catch (error) {
    return {
      available: false,
      data: [],
      error: formatError(error),
    };
  }
}

function normalizeDeploymentStatus(status?: string): BitbucketDeployment['status'] {
  const upper = (status || '').toUpperCase();
  if (upper === 'SUCCESSFUL' || upper === 'COMPLETED') return 'SUCCESSFUL';
  if (upper === 'FAILED' || upper === 'STOPPED') return 'FAILED';
  return 'IN_PROGRESS';
}

function normalizeJiraIssue(issue: RawJiraIssue, baseUrl: string): JiraEpic {
  const fields = issue.fields || {};
  return {
    key: issue.key,
    summary: fields.summary || issue.key,
    status: fields.status?.name || 'Open',
    fixVersions: (fields.fixVersions || []).map((v) => v.name).filter((n): n is string => Boolean(n)),
    assignee: fields.assignee?.accountId
      ? {
          accountId: fields.assignee.accountId,
          displayName: fields.assignee.displayName || fields.assignee.accountId,
        }
      : undefined,
    updated: fields.updated || new Date().toISOString(),
    created: fields.created,
    labels: fields.labels || [],
    issueType: fields.issuetype?.name,
    url: `${baseUrl}/browse/${issue.key}`,
    customFields: {},
  };
}

function mapIssueLinkToEdge(
  issueKey: string,
  link: NonNullable<NonNullable<RawJiraIssue['fields']>['issuelinks']>[number],
  updated?: string,
): GraphDependencyEdge | null {
  const linkLabel = `${link.type?.name || ''} ${link.type?.outward || ''} ${link.type?.inward || ''}`.toLowerCase();
  let relationship: GraphDependencyEdge['relationship'] = 'relates_to';
  if (linkLabel.includes('block')) relationship = 'blocks';
  else if (linkLabel.includes('depend')) relationship = 'depends_on';
  else if (linkLabel.includes('duplicat')) relationship = 'duplicates';

  const sourceProject = issueKey.split('-')[0].toUpperCase();
  const createdAt = updated || new Date().toISOString();

  if (link.outwardIssue?.key) {
    const targetKey = link.outwardIssue.key;
    return {
      source: { type: 'issue', id: issueKey, projectKey: sourceProject },
      target: { type: 'issue', id: targetKey, projectKey: targetKey.split('-')[0].toUpperCase() },
      relationship,
      createdAt,
    };
  }

  if (link.inwardIssue?.key) {
    const otherKey = link.inwardIssue.key;
    return {
      source: { type: 'issue', id: otherKey, projectKey: otherKey.split('-')[0].toUpperCase() },
      target: { type: 'issue', id: issueKey, projectKey: sourceProject },
      relationship,
      createdAt,
    };
  }

  return null;
}
