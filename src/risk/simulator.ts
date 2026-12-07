/**
 * @fileoverview Pure-TypeScript Counterfactual Path-to-Green Simulator.
 * Re-runs the real deterministic rule engine over virtual interventions so teams can see
 * exact score jumps, cascading unblocks, and cross-project issue leverage before acting.
 */
import type {
  IssueLeverageImpact,
  PathToGreenPlan,
  PathToGreenStep,
  ReleaseVerdict,
  RiskSnapshot,
  SimulationIntervention,
  SimulationResult,
} from '../types';
import { computeRiskSnapshot, type RiskContext } from './engine';
import { computeReleaseReadiness } from './readiness';
import { extractProjectKey, isEpicClosed } from './rules/shared';

function cloneContext(context: RiskContext): RiskContext {
  return {
    ...context,
    epics: context.epics.map((epic) => ({
      ...epic,
      fixVersions: [...epic.fixVersions],
      ...(epic.labels ? { labels: [...epic.labels] } : {}),
      ...(epic.assignee ? { assignee: { ...epic.assignee } } : {}),
      customFields: { ...epic.customFields },
    })),
    pages: context.pages.map((page) => ({
      ...page,
      labels: [...page.labels],
    })),
    deployments: context.deployments.map((dep) => ({ ...dep })),
    graphEdges: context.graphEdges.map((edge) => ({
      ...edge,
      source: { ...edge.source },
      target: { ...edge.target },
    })),
    projectVersions: context.projectVersions?.map((v) => ({ ...v })),
    dismissedRiskIds: new Set(context.dismissedRiskIds ?? []),
    ruleConfigs: new Map(context.ruleConfigs),
  };
}

function applyIntervention(context: RiskContext, intervention: SimulationIntervention): void {
  const targetUpper = intervention.targetId.trim().toUpperCase();
  const nowIso = (context.now ?? new Date()).toISOString();

  switch (intervention.type) {
    case 'resolve_issue': {
      context.epics = context.epics.map((epic) =>
        epic.key.toUpperCase() === targetUpper ? { ...epic, status: 'Done' } : epic,
      );
      context.graphEdges = context.graphEdges.filter((edge) => {
        if (edge.source.type !== 'issue' || edge.target.type !== 'issue') return true;
        if (edge.relationship === 'blocks' && edge.source.id.toUpperCase() === targetUpper) return false;
        if (edge.relationship === 'depends_on' && edge.target.id.toUpperCase() === targetUpper) return false;
        return true;
      });
      break;
    }
    case 'assign_issue': {
      context.epics = context.epics.map((epic) =>
        epic.key.toUpperCase() === targetUpper
          ? {
              ...epic,
              assignee: {
                accountId: 'sim-owner',
                displayName: intervention.ownerName || 'Assigned Backup Owner',
              },
            }
          : epic,
      );
      break;
    }
    case 'descope_epic': {
      context.epics = context.epics.filter((epic) => epic.key.toUpperCase() !== targetUpper);
      context.graphEdges = context.graphEdges.filter(
        (edge) =>
          edge.source.id.toUpperCase() !== targetUpper &&
          edge.target.id.toUpperCase() !== targetUpper,
      );
      break;
    }
    case 'publish_runbook': {
      const spaceKey =
        context.projectSpaceMap?.[context.projectKey]?.[0] || context.projectKey.toUpperCase();
      context.pages.push({
        id: `sim-runbook-${context.projectKey.toLowerCase()}`,
        title: `${context.projectKey} Production Runbook`,
        spaceKey,
        version: 1,
        updatedAt: nowIso,
        labels: ['runbook'],
        excerpt: 'Simulated operational runbook',
        url: `${context.siteUrl || 'https://your-site.atlassian.net'}/wiki/spaces/${spaceKey}`,
      });
      break;
    }
    case 'sync_spec': {
      context.pages = context.pages.map((page) =>
        page.id.toUpperCase() === targetUpper || page.title.toUpperCase() === targetUpper
          ? { ...page, updatedAt: nowIso }
          : page,
      );
      break;
    }
  }
}

/**
 * Extracts deterministic candidate interventions from active risks and blocking graph edges.
 */
export function extractCandidateInterventions(
  context: RiskContext,
  snapshot: RiskSnapshot,
): SimulationIntervention[] {
  const candidates = new Map<string, SimulationIntervention>();
  const projectUpper = context.projectKey.trim().toUpperCase();
  const epicByKey = new Map(context.epics.map((e) => [e.key.toUpperCase(), e]));

  const addCandidate = (item: SimulationIntervention) => {
    if (!candidates.has(item.id)) {
      candidates.set(item.id, item);
    }
  };

  // Suggest first available TWG team member when proposing owner assignment.
  const firstTeamMember = Object.values(context.teamworkGraph?.teamMembersByTeam || {})
    .flat()
    .find((m) => Boolean(m.displayName))?.displayName;

  for (const risk of snapshot.risks) {
    if (risk.status === 'dismissed' || risk.status === 'resolved') continue;

    if (risk.category === 'orphaned_dependency' || risk.category === 'blocked_critical_path') {
      // Prioritize external/terminal blockers referenced in evidence or affectedEpics.
      const externalKeys = risk.affectedEpics
        .map((k) => k.toUpperCase())
        .filter((k) => extractProjectKey(k) !== projectUpper);
      const targetKeys =
        externalKeys.length > 0
          ? externalKeys
          : risk.affectedEpics.map((k) => k.toUpperCase()).slice(-1);

      for (const key of targetKeys) {
        const issue = epicByKey.get(key);
        if (issue && isEpicClosed(issue.status)) continue;
        addCandidate({
          id: `resolve_issue:${key}`,
          type: 'resolve_issue',
          targetId: key,
          label: `Resolve blocker ${key}${issue ? ` (${issue.summary.slice(0, 42)})` : ''}`,
          projectKey: extractProjectKey(key),
        });
        if (risk.category === 'orphaned_dependency' && issue && !issue.assignee) {
          addCandidate({
            id: `assign_issue:${key}`,
            type: 'assign_issue',
            targetId: key,
            label: `Assign owner to ${key}${firstTeamMember ? ` (${firstTeamMember})` : ''}`,
            projectKey: extractProjectKey(key),
            ownerName: firstTeamMember,
          });
        }
      }
    }

    if (risk.category === 'missing_runbook') {
      addCandidate({
        id: `publish_runbook:${projectUpper}`,
        type: 'publish_runbook',
        targetId: projectUpper,
        label: `Publish Confluence runbook for ${projectUpper}`,
        projectKey: projectUpper,
      });
    }

    if (risk.category === 'stale_spec') {
      for (const ev of risk.evidence) {
        if (ev.type === 'confluence_page') {
          addCandidate({
            id: `sync_spec:${ev.id}`,
            type: 'sync_spec',
            targetId: ev.id,
            label: `Sync stale Confluence spec "${ev.title.slice(0, 40)}"`,
            projectKey: projectUpper,
          });
        }
      }
    }

    if (risk.severity === 'critical' || risk.severity === 'high') {
      for (const epicKey of risk.affectedEpics) {
        const normalizedKey = epicKey.toUpperCase();
        if (extractProjectKey(normalizedKey) === projectUpper) {
          addCandidate({
            id: `descope_epic:${normalizedKey}`,
            type: 'descope_epic',
            targetId: normalizedKey,
            label: `Descope ${normalizedKey} from current ${projectUpper} release`,
            projectKey: projectUpper,
          });
        }
      }
    }
  }

  return Array.from(candidates.values()).slice(0, 12);
}

/**
 * Evaluates a set of virtual interventions against `context` using the real deterministic rules engine.
 */
export async function simulateScenario(
  context: RiskContext,
  interventions: SimulationIntervention[],
  baselineSnapshot?: RiskSnapshot,
): Promise<SimulationResult> {
  const baseline = baselineSnapshot ?? (await computeRiskSnapshot(cloneContext(context)));
  const baselineReadiness = baseline.readiness ?? computeReleaseReadiness(baseline.risks);

  const simContext = cloneContext(context);
  for (const intervention of interventions) {
    applyIntervention(simContext, intervention);
  }
  const simulated = await computeRiskSnapshot(simContext);
  const simulatedReadiness = simulated.readiness ?? computeReleaseReadiness(simulated.risks);

  const simulatedRiskIds = new Set(simulated.risks.map((r) => r.id));
  const clearedRiskIds = baseline.risks
    .filter((r) => !simulatedRiskIds.has(r.id))
    .map((r) => r.id);

  return {
    baselineReadiness,
    simulatedReadiness,
    scoreDelta: simulatedReadiness.score - baselineReadiness.score,
    flippedToShip: baselineReadiness.verdict !== 'SHIP' && simulatedReadiness.verdict === 'SHIP',
    clearedRiskIds,
    remainingBlockingCount: simulatedReadiness.blockingCount,
    appliedInterventions: interventions,
  };
}

function meetsVerdict(verdict: ReleaseVerdict, target: ReleaseVerdict): boolean {
  if (target === 'SHIP') return verdict === 'SHIP';
  if (target === 'CAUTION') return verdict === 'SHIP' || verdict === 'CAUTION';
  return true;
}

/**
 * Finds a minimal ordered sequence of interventions to reach `targetVerdict` (default: SHIP).
 */
export async function computeOptimalPathToGreen(
  context: RiskContext,
  targetVerdict: ReleaseVerdict = 'SHIP',
  maxSteps = 4,
): Promise<PathToGreenPlan> {
  const baselineSnapshot = await computeRiskSnapshot(cloneContext(context));
  const baselineReadiness =
    baselineSnapshot.readiness ?? computeReleaseReadiness(baselineSnapshot.risks);

  if (meetsVerdict(baselineReadiness.verdict, targetVerdict)) {
    return {
      projectKey: context.projectKey,
      baselineScore: baselineReadiness.score,
      baselineVerdict: baselineReadiness.verdict,
      targetVerdict,
      reachable: true,
      projectedScore: baselineReadiness.score,
      projectedVerdict: baselineReadiness.verdict,
      totalScoreDelta: 0,
      steps: [],
    };
  }

  const allCandidates = extractCandidateInterventions(context, baselineSnapshot);
  const chosen: SimulationIntervention[] = [];
  const steps: PathToGreenStep[] = [];
  let currentScore = baselineReadiness.score;
  let currentVerdict = baselineReadiness.verdict;
  let remaining = [...allCandidates];

  for (let step = 0; step < maxSteps && remaining.length > 0; step++) {
    if (meetsVerdict(currentVerdict, targetVerdict)) break;

    let bestCandidate: SimulationIntervention | null = null;
    let bestResult: SimulationResult | null = null;

    for (const candidate of remaining) {
      const trial = await simulateScenario(context, [...chosen, candidate], baselineSnapshot);
      const gain = trial.simulatedReadiness.score - currentScore;
      const bestGain = bestResult ? bestResult.simulatedReadiness.score - currentScore : -Infinity;

      if (
        gain > bestGain ||
        (gain === bestGain &&
          bestResult &&
          trial.clearedRiskIds.length > bestResult.clearedRiskIds.length)
      ) {
        bestCandidate = candidate;
        bestResult = trial;
      }
    }

    if (!bestCandidate || !bestResult) break;
    const stepDelta = bestResult.simulatedReadiness.score - currentScore;
    if (stepDelta <= 0 && bestResult.clearedRiskIds.length === 0) break;

    chosen.push(bestCandidate);
    remaining = remaining.filter((c) => c.id !== bestCandidate!.id);
    currentScore = bestResult.simulatedReadiness.score;
    currentVerdict = bestResult.simulatedReadiness.verdict;

    steps.push({
      intervention: bestCandidate,
      scoreDelta: stepDelta,
      projectedScore: currentScore,
      projectedVerdict: currentVerdict,
      clearedRiskIds: bestResult.clearedRiskIds,
    });
  }

  return {
    projectKey: context.projectKey,
    baselineScore: baselineReadiness.score,
    baselineVerdict: baselineReadiness.verdict,
    targetVerdict,
    reachable: meetsVerdict(currentVerdict, targetVerdict),
    projectedScore: currentScore,
    projectedVerdict: currentVerdict,
    totalScoreDelta: currentScore - baselineReadiness.score,
    steps,
  };
}

/**
 * Quantifies how resolving `issueKey` improves Release Readiness across all monitored projects.
 */
export async function computeIssueLeverage(
  issueKey: string,
  projectContexts: Array<{ projectKey: string; context: RiskContext; baselineSnapshot?: RiskSnapshot }>,
): Promise<IssueLeverageImpact[]> {
  const normalizedIssue = issueKey.trim().toUpperCase();
  const intervention: SimulationIntervention = {
    id: `resolve_issue:${normalizedIssue}`,
    type: 'resolve_issue',
    targetId: normalizedIssue,
    label: `Resolve ${normalizedIssue}`,
    projectKey: extractProjectKey(normalizedIssue),
  };

  const impacts: IssueLeverageImpact[] = [];
  for (const entry of projectContexts) {
    const sim = await simulateScenario(entry.context, [intervention], entry.baselineSnapshot);
    if (sim.scoreDelta > 0 || sim.clearedRiskIds.length > 0) {
      impacts.push({
        projectKey: entry.projectKey,
        currentScore: sim.baselineReadiness.score,
        projectedScore: sim.simulatedReadiness.score,
        scoreDelta: sim.scoreDelta,
        currentVerdict: sim.baselineReadiness.verdict,
        projectedVerdict: sim.simulatedReadiness.verdict,
        clearedRiskCount: sim.clearedRiskIds.length,
      });
    }
  }

  return impacts.sort(
    (a, b) => b.scoreDelta - a.scoreDelta || b.clearedRiskCount - a.clearedRiskCount,
  );
}
