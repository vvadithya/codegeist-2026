/**
 * @fileoverview IDE-First Atlassian MCP tool (`evaluate_change_risk`).
 * Evaluates a developer's active branch, changed paths, or Jira keys pre-merge and returns
 * ALLOW/WARN/BLOCK, cross-project blast radius (including Shadow Dependencies), stale ADRs,
 * Teamwork Graph review teams, and a copy-ready PR Risk Assessment Markdown block.
 */
import { z } from 'zod';
import { analyzeBlastRadius } from '../../risk/blastRadius';
import { computeReleaseReadiness } from '../../risk/readiness';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { computeOptimalPathToGreen } from '../../risk/simulator';
import {
  listLiveProjectKeys,
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../../storage/liveSnapshots';
import { loadMergedOrgGraph, loadProjectSimulationContext } from '../../storage/orgGraph';
import type { BlastRadiusResult, ReleaseReadiness } from '../../types';

const stringOrList = z
  .union([z.array(z.string()), z.string()])
  .optional()
  .transform((val) => {
    if (!val) return undefined;
    if (Array.isArray(val)) return val.map((s) => s.trim()).filter(Boolean);
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  });

const inputs = z.object({
  projectKey: z.string().trim().min(1).optional(),
  issueKeys: stringOrList,
  changedPaths: stringOrList,
  branchName: z.string().trim().optional(),
  targetVersion: z.string().trim().optional(),
});

export type EvaluateChangeRiskParams = z.input<typeof inputs>;

export type ChangeGateVerdict = 'ALLOW' | 'WARN' | 'BLOCK';

export interface EvaluateChangeRiskResult {
  projectKey: string;
  source: SnapshotSource;
  gateVerdict: ChangeGateVerdict;
  readiness: ReleaseReadiness;
  evaluatedIssues: string[];
  blastRadii: BlastRadiusResult[];
  shadowDependenciesCount: number;
  staleSpecsToUpdate: Array<{ id: string; title: string; url?: string }>;
  spofWarnings: string[];
  reviewTeamsToNotify: string[];
  recommendedUnblockSteps: string[];
  prRiskMarkdown: string;
}

const ISSUE_KEY_RE = /\b([A-Z][A-Z0-9_]{1,9}-\d+)\b/gi;

function collectIssueKeys(issueKeys?: string[], branchName?: string): string[] {
  const keys = new Set<string>();
  for (const raw of issueKeys || []) {
    const upper = raw.trim().toUpperCase();
    if (/^[A-Z][A-Z0-9_]{1,9}-\d+$/.test(upper)) keys.add(upper);
  }
  if (branchName) {
    ISSUE_KEY_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ISSUE_KEY_RE.exec(branchName)) !== null) {
      keys.add(match[1].toUpperCase());
    }
  }
  return Array.from(keys);
}

export async function handler(
  params: EvaluateChangeRiskParams = {},
): Promise<EvaluateChangeRiskResult> {
  const parsed = inputs.parse(params);
  const evaluatedIssues = collectIssueKeys(parsed.issueKeys, parsed.branchName);
  const inferredProject =
    parsed.projectKey?.toUpperCase() ||
    (evaluatedIssues[0]?.includes('-') ? evaluatedIssues[0].split('-')[0] : undefined);

  const resolved = await resolveLiveOrSampleSnapshot(inferredProject, { allowSampleFallback: true });
  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const hint = liveKeys.length > 0 ? `Available live projects: ${liveKeys.join(', ')}.` : 'Try PLATFORM.';
    throw new Error(`INVALID_PROJECT: No risk data for ${inferredProject || 'unknown'}. ${hint}`);
  }

  const { snapshot, source } = resolved;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const merged = await loadMergedOrgGraph(snapshot.projectKey);

  const targetKeys =
    evaluatedIssues.length > 0
      ? evaluatedIssues
      : Array.from(new Set(snapshot.risks.flatMap((r) => r.affectedEpics))).slice(0, 3);

  const blastRadii = targetKeys.map((issueKey) =>
    analyzeBlastRadius({
      issueKey,
      epics: merged.epics,
      graphEdges: merged.graphEdges,
      risks: snapshot.risks,
      teamworkGraph: merged.teamworkGraph,
    }),
  );

  const shadowDependenciesCount = merged.graphEdges.filter(
    (e) =>
      e.origin === 'shadow' &&
      (e.source.projectKey.toUpperCase() === snapshot.projectKey.toUpperCase() ||
        e.target.projectKey.toUpperCase() === snapshot.projectKey.toUpperCase()),
  ).length;

  const targetSet = new Set(targetKeys.map((k) => k.toUpperCase()));
  const relevantRisks = snapshot.risks.filter(
    (r) =>
      targetSet.size === 0 ||
      r.affectedEpics.some((k) => targetSet.has(k.toUpperCase())) ||
      r.severity === 'critical',
  );

  const staleSpecsToUpdate = relevantRisks
    .filter((r) => r.category === 'stale_spec')
    .flatMap((r) =>
      r.evidence
        .filter((e) => e.type === 'confluence_page')
        .map((e) => ({
          id: e.id,
          title: e.title,
          ...(toSafeHttpsUrl(e.url) ? { url: toSafeHttpsUrl(e.url)! } : {}),
        })),
    );

  const spofWarnings = relevantRisks
    .filter((r) => r.category === 'single_point_of_failure' || r.category === 'cross_team_bottleneck')
    .map((r) => r.title);

  const reviewTeamsToNotify = Array.from(
    new Set([
      ...blastRadii.flatMap((b) => b.affectedTeams),
      ...(snapshot.teamworkGraph?.teams.map((t) => t.displayName) || []),
    ]),
  ).sort();

  const hasCriticalBlast = blastRadii.some((b) => b.impactLevel === 'critical');
  let gateVerdict: ChangeGateVerdict = 'ALLOW';
  if (readiness.verdict === 'HOLD' || hasCriticalBlast) {
    gateVerdict = 'BLOCK';
  } else if (
    readiness.verdict === 'CAUTION' ||
    staleSpecsToUpdate.length > 0 ||
    spofWarnings.length > 0 ||
    shadowDependenciesCount > 0
  ) {
    gateVerdict = 'WARN';
  }

  const simCtx = await loadProjectSimulationContext(snapshot.projectKey, source);
  const pathPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 3);
  const recommendedUnblockSteps = pathPlan.steps.map(
    (s) => `${s.intervention.label} (+${s.scoreDelta} pts → ${s.projectedVerdict} ${s.projectedScore}/100)`,
  );

  const mdLines: string[] = [
    `### Risk Radar Pre-Merge Gate: \`${gateVerdict}\` (${snapshot.projectKey}: ${readiness.verdict} ${readiness.score}/100)`,
    '',
    `- **Evaluated Issues:** ${targetKeys.length > 0 ? targetKeys.join(', ') : 'Project-wide'}`,
    ...(parsed.branchName ? [`- **Branch:** \`${parsed.branchName}\``] : []),
    ...(parsed.changedPaths?.length ? [`- **Changed Paths:** ${parsed.changedPaths.slice(0, 5).join(', ')}`] : []),
    ...(parsed.targetVersion ? [`- **Target Version:** \`${parsed.targetVersion}\``] : []),
    `- **Downstream Blast Radius:** ${blastRadii.map((b) => `${b.rootKey} (${b.impactLevel.toUpperCase()}, ${b.transitiveDependents.length} downstream)`).join(' · ') || 'None'}`,
    `- **Shadow Dependencies Detected:** ${shadowDependenciesCount}`,
    ...(reviewTeamsToNotify.length > 0 ? [`- **Teams to Notify for Review:** ${reviewTeamsToNotify.join(', ')}`] : []),
    ...(staleSpecsToUpdate.length > 0
      ? [`- **Stale Specs Needing Sync:** ${staleSpecsToUpdate.map((s) => s.title).join(', ')}`]
      : []),
    ...(recommendedUnblockSteps.length > 0
      ? ['', '**Shortest Path to SHIP:**', ...recommendedUnblockSteps.map((s, i) => `${i + 1}. ${s}`)]
      : []),
  ];

  return {
    projectKey: snapshot.projectKey,
    source,
    gateVerdict,
    readiness,
    evaluatedIssues: targetKeys,
    blastRadii,
    shadowDependenciesCount,
    staleSpecsToUpdate,
    spofWarnings,
    reviewTeamsToNotify,
    recommendedUnblockSteps,
    prRiskMarkdown: mdLines.join('\n'),
  };
}
