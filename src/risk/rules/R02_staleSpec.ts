import type { ConfluencePage, GraphDependencyEdge, JiraEpic, Risk, RiskEvidence } from '../../types';
import { DAY_MS, getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R02Context {
  epics: JiraEpic[];
  pages: ConfluencePage[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  staleDaysThreshold?: number;
  epicRecentDaysThreshold?: number;
  siteUrl?: string;
  now?: Date;
}

const STALE_DAYS_DEFAULT = 30;
const EPIC_RECENT_DAYS_DEFAULT = 14;

const SPEC_LABELS = new Set(['adr', 'spec', 'prd', 'rfc', 'architecture', 'design']);
const SPEC_TITLE_PATTERN = /\b(adr|spec|rfc|prd|architecture|design)\b/i;

export function detectStaleSpec(context: R02Context): Risk[] {
  const risks: Risk[] = [];
  const {
    epics,
    pages,
    graphEdges,
    projectKey,
    staleDaysThreshold = STALE_DAYS_DEFAULT,
    epicRecentDaysThreshold = EPIC_RECENT_DAYS_DEFAULT,
    siteUrl,
    now: nowOverride,
  } = context;

  const now = nowOverride ?? new Date();
  const timestamp = now.toISOString();
  const staleCutoff = now.getTime() - staleDaysThreshold * DAY_MS;
  const epicRecentCutoff = now.getTime() - epicRecentDaysThreshold * DAY_MS;

  const specPages = pages.filter(
    (p) =>
      (p.labels || []).some((l) => SPEC_LABELS.has(l.trim().toLowerCase())) ||
      SPEC_TITLE_PATTERN.test(p.title || ''),
  );
  const activeEpics = epics.filter((e) => !isEpicClosed(e.status));
  const relatesToEdges = graphEdges.filter(
    (e) => e.relationship === 'relates_to' && e.source.type === 'issue' && e.target.type === 'page',
  );

  for (const edge of relatesToEdges) {
    const epic = activeEpics.find((e) => e.key === edge.source.id);
    const page = specPages.find((p) => p.id === edge.target.id);
    if (!epic || !page) continue;

    const pageUpdatedMs = Date.parse(page.updatedAt);
    const epicUpdatedMs = Date.parse(epic.updated);
    if (Number.isNaN(pageUpdatedMs) || Number.isNaN(epicUpdatedMs)) continue;

    // Enforce both time windows: page must be stale AND active epic recently updated.
    if (pageUpdatedMs > staleCutoff) continue;
    if (epicUpdatedMs < epicRecentCutoff) continue;

    const daysSincePageUpdate = Math.floor((now.getTime() - pageUpdatedMs) / DAY_MS);

    const evidence: RiskEvidence[] = [
      {
        type: 'confluence_page',
        id: page.id,
        title: page.title,
        url: page.url,
        timestamp: page.updatedAt,
        excerpt: page.excerpt,
      },
      {
        type: 'jira_issue',
        id: epic.key,
        title: epic.summary,
        url: resolveIssueUrl(epic, siteUrl),
        timestamp: epic.updated,
        excerpt: `status: ${epic.status}, updated within ${epicRecentDaysThreshold}d`,
      },
      {
        type: 'graph_edge',
        id: `${edge.source.id}-${edge.target.id}`,
        title: `${edge.source.id} relates_to ${edge.target.id}`,
        url: 'https://api.atlassian.com/ex/graphql',
        timestamp: edge.createdAt,
        excerpt: `Graph dependency: ${edge.source.id} → ${edge.target.id} (relates_to)`,
      },
    ];

    risks.push({
      id: `risk-stale-spec-${edge.source.id}-${edge.target.id}`,
      projectKey,
      title: `Stale spec: ${page.title} not updated in ${daysSincePageUpdate} days while epic active`,
      description: `Confluence page ${page.title} (${page.id}) was last updated ${daysSincePageUpdate} days ago, while linked active epic ${epic.key} (${epic.summary}) was updated ${epic.updated}.`,
      category: 'stale_spec',
      severity: 'medium',
      confidence: 75,
      evidence,
      affectedEpics: [epic.key],
      affectedProjects: [projectKey],
      owner: epic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}
