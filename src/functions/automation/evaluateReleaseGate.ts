/**
 * @fileoverview Jira Automation Action Provider handlers (`automation:actionProvider`).
 * Exposes Release Readiness and Blast Radius Smart Values to company-managed and team-managed rules.
 */
import { analyzeBlastRadius } from '../../risk/blastRadius';
import { computeReleaseReadiness } from '../../risk/readiness';
import { computeOptimalPathToGreen } from '../../risk/simulator';
import {
  listLiveProjectKeys,
  resolveLiveOrSampleSnapshot,
} from '../../storage/liveSnapshots';
import { loadMergedOrgGraph, loadProjectSimulationContext } from '../../storage/orgGraph';
import { isValidIssueKey, normalizeProjectKey } from '../ingestion/shared';

export interface AutomationEvaluateReadinessResult {
  projectKey?: string;
  verdict?: string;
  score?: number;
  blockingCount?: number;
  topBlocker?: string;
  pathToGreenSummary?: string;
  errors?: Array<{ message: string }>;
}

export interface AutomationBlastRadiusResult {
  issueKey?: string;
  impactLevel?: string;
  directCount?: number;
  transitiveCount?: number;
  affectedProjects?: string;
  affectedTeams?: string;
  errors?: Array<{ message: string }>;
}

export async function evaluateReadinessHandler(payload: {
  projectKey?: string;
}): Promise<AutomationEvaluateReadinessResult> {
  const requested = typeof payload?.projectKey === 'string' ? payload.projectKey.trim() : '';
  const resolved = await resolveLiveOrSampleSnapshot(requested || undefined, {
    allowSampleFallback: true,
  });

  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const hint = liveKeys.length > 0 ? ` Available: ${liveKeys.join(', ')}.` : '';
    return {
      errors: [{ message: `No Risk Radar snapshot found for project "${requested}".${hint}` }],
    };
  }

  const { snapshot, source } = resolved;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const simCtx = await loadProjectSimulationContext(snapshot.projectKey, source);
  const plan = await computeOptimalPathToGreen(simCtx, 'SHIP', 3);

  const pathToGreenSummary =
    plan.steps.length > 0
      ? plan.steps.map((s) => `${s.intervention.label} (+${s.scoreDelta} pts)`).join('; ')
      : readiness.verdict === 'SHIP'
        ? 'Already SHIP ready'
        : 'Review active risks in Risk Radar';

  return {
    projectKey: snapshot.projectKey,
    verdict: readiness.verdict,
    score: readiness.score,
    blockingCount: readiness.blockingCount,
    topBlocker: readiness.topReasons[0] || 'None',
    pathToGreenSummary,
  };
}

export async function analyzeBlastRadiusHandler(payload: {
  issueKey?: string;
}): Promise<AutomationBlastRadiusResult> {
  const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
  if (!isValidIssueKey(issueKey)) {
    return {
      errors: [{ message: `Invalid Jira issue key "${payload?.issueKey || ''}".` }],
    };
  }

  const projectKey = normalizeProjectKey(issueKey.split('-')[0]);
  const [resolved, merged] = await Promise.all([
    resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true }),
    loadMergedOrgGraph(projectKey),
  ]);

  const result = analyzeBlastRadius({
    issueKey,
    epics: merged.epics,
    graphEdges: merged.graphEdges,
    risks: resolved?.snapshot.risks || [],
    teamworkGraph: merged.teamworkGraph,
  });

  return {
    issueKey: result.rootKey,
    impactLevel: result.impactLevel.toUpperCase(),
    directCount: result.directDependents.length,
    transitiveCount: result.transitiveDependents.length,
    affectedProjects: result.affectedProjects.join(', ') || projectKey,
    affectedTeams: result.affectedTeams.join(', ') || 'None mapped',
  };
}
