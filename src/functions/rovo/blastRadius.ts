/**
 * @fileoverview Shared Rovo & MCP action (`analyze_blast_radius`).
 * Computes transitive downstream epics, affected projects, and impacted Teamwork Graph teams if an issue slips.
 */
import { z } from 'zod';
import mockEdges from '../../../fixtures/graph-edges.json';
import mockEpics from '../../../fixtures/jira-epics.json';
import { analyzeBlastRadius } from '../../risk/blastRadius';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { resolveLiveOrSampleSnapshot, type SnapshotSource } from '../../storage/liveSnapshots';
import type {
  BlastRadiusResult,
  GraphDependencyEdge,
  JiraEpic,
  TeamworkGraphContext,
} from '../../types';
import { getCachedSource, isValidIssueKey, normalizeProjectKey } from '../ingestion/shared';

const inputs = z.object({
  issueKey: z.string().trim().min(2),
  projectKey: z.string().trim().min(1).optional(),
});

export type BlastRadiusActionParams = z.input<typeof inputs>;

export interface BlastRadiusActionResult extends BlastRadiusResult {
  source: SnapshotSource;
  citations: Array<{ title: string; url: string }>;
  summaryText: string;
}

export async function handler(params: BlastRadiusActionParams): Promise<BlastRadiusActionResult> {
  const { issueKey, projectKey } = inputs.parse(params);
  const normalizedIssueKey = issueKey.toUpperCase();
  if (!isValidIssueKey(normalizedIssueKey)) {
    throw new Error(`INVALID_ISSUE_KEY: "${issueKey}" is not a valid Jira issue key.`);
  }

  const inferredProject = projectKey
    ? normalizeProjectKey(projectKey)
    : normalizedIssueKey.split('-')[0];

  const resolved = await resolveLiveOrSampleSnapshot(inferredProject, { allowSampleFallback: true });
  const snapshot = resolved?.snapshot;
  const source: SnapshotSource = resolved?.source ?? 'sample';

  let epics: JiraEpic[] = [];
  let graphEdges: GraphDependencyEdge[] = [];
  let teamworkGraph: TeamworkGraphContext | undefined;

  if (source === 'live') {
    epics = (await getCachedSource<JiraEpic[]>('jira-epics', inferredProject)) || [];
    graphEdges = (await getCachedSource<GraphDependencyEdge[]>('graph-edges', inferredProject)) || [];
    teamworkGraph = (await getCachedSource<TeamworkGraphContext>('twg-context', inferredProject)) || undefined;
  }

  if (epics.length === 0 && graphEdges.length === 0) {
    epics = (mockEpics as Array<Omit<JiraEpic, 'assignee'> & { assignee: JiraEpic['assignee'] | null }>).map(
      (epic) => ({ ...epic, assignee: epic.assignee ?? undefined }),
    );
    graphEdges = mockEdges as GraphDependencyEdge[];
  }

  const result = analyzeBlastRadius({
    issueKey: normalizedIssueKey,
    epics,
    graphEdges,
    risks: snapshot?.risks || [],
    teamworkGraph,
  });

  const relatedRisks = (snapshot?.risks || []).filter((r) => result.relatedRiskIds.includes(r.id));
  const citations = relatedRisks.flatMap((r) =>
    r.evidence
      .map((e) => {
        const safeUrl = toSafeHttpsUrl(e.url);
        return safeUrl ? { title: e.title, url: safeUrl } : null;
      })
      .filter((entry): entry is { title: string; url: string } => entry !== null),
  );

  const summaryLines = [
    `**Blast Radius for ${result.rootKey}${result.rootSummary ? ` (${result.rootSummary})` : ''} — ${result.impactLevel.toUpperCase()} impact**`,
    `Direct dependents: ${result.directDependents.length > 0 ? result.directDependents.join(', ') : 'None'}`,
    `Transitive dependents (${result.transitiveDependents.length}, max depth ${result.maxDepth}): ${
      result.transitiveDependents.length > 0 ? result.transitiveDependents.join(', ') : 'None'
    }`,
    `Affected projects: ${result.affectedProjects.join(', ')}`,
    ...(result.affectedTeams.length > 0 ? [`Affected Teamwork Graph teams: ${result.affectedTeams.join(', ')}`] : []),
    `Related open risks: ${result.relatedRiskIds.length}`,
  ];

  return {
    ...result,
    source,
    citations,
    summaryText: summaryLines.join('\n'),
  };
}
