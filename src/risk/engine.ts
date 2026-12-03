import {
  Risk,
  RiskSnapshot,
  RiskSummary,
  RiskSeverity,
  RiskCategory,
  JiraEpic,
  ConfluencePage,
  BitbucketDeployment,
  GraphDependencyEdge,
} from '../types';
import {
  detectOrphanedDependency,
  detectStaleSpec,
  detectDeploymentDrift,
  detectMissingRunbook,
  detectSinglePointOfFailure,
  detectBlockedCriticalPath,
  detectScopeCreep,
  detectUntestedIntegration,
} from './rules';

export interface RiskContext {
  projectKey: string;
  epics: JiraEpic[];
  pages: ConfluencePage[];
  deployments: BitbucketDeployment[];
  graphEdges: GraphDependencyEdge[];
  dismissedRiskIds: Set<string>;
  ruleConfigs: Map<string, { enabled: boolean }>;
}

export async function computeRiskSnapshot(context: RiskContext): Promise<RiskSnapshot> {
  const allRisks: Risk[] = [];

  const ruleContexts = {
    R01: { epics: context.epics, graphEdges: context.graphEdges, projectKey: context.projectKey },
    R02: { epics: context.epics, pages: context.pages, graphEdges: context.graphEdges, projectKey: context.projectKey },
    R03: { epics: context.epics, deployments: context.deployments, projectKey: context.projectKey },
    R04: { epics: context.epics, deployments: context.deployments, pages: context.pages, projectKey: context.projectKey },
    R05: { epics: context.epics, projectKey: context.projectKey },
    R06: { epics: context.epics, graphEdges: context.graphEdges, projectKey: context.projectKey },
    R07: { epics: context.epics, projectKey: context.projectKey },
    R08: { epics: context.epics, graphEdges: context.graphEdges, projectKey: context.projectKey },
  };

  const ruleFns = [
    { id: 'R01', fn: detectOrphanedDependency, ctx: ruleContexts.R01 },
    { id: 'R02', fn: detectStaleSpec, ctx: ruleContexts.R02 },
    { id: 'R03', fn: detectDeploymentDrift, ctx: ruleContexts.R03 },
    { id: 'R04', fn: detectMissingRunbook, ctx: ruleContexts.R04 },
    { id: 'R05', fn: detectSinglePointOfFailure, ctx: ruleContexts.R05 },
    { id: 'R06', fn: detectBlockedCriticalPath, ctx: ruleContexts.R06 },
    { id: 'R07', fn: detectScopeCreep, ctx: ruleContexts.R07 },
    { id: 'R08', fn: detectUntestedIntegration, ctx: ruleContexts.R08 },
  ];

  for (const { id, fn, ctx } of ruleFns) {
    const ruleConfig = context.ruleConfigs.get(id);
    if (ruleConfig && !ruleConfig.enabled) continue;

    try {
      const risks = fn(ctx as never);
      const filtered = risks.filter((r) => !context.dismissedRiskIds.has(r.id));
      allRisks.push(...filtered);
    } catch (error) {
      console.error(`Risk rule ${id} failed:`, error);
    }
  }

  const summary = computeSummary(allRisks);
  const now = new Date().toISOString();

  return {
    projectKey: context.projectKey,
    computedAt: now,
    risks: allRisks,
    summary,
  };
}

function computeSummary(risks: Risk[]): RiskSummary {
  const bySeverity: Record<RiskSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };

  const byCategory: Record<RiskCategory, number> = {
    orphaned_dependency: 0,
    stale_spec: 0,
    deployment_drift: 0,
    missing_runbook: 0,
    single_point_of_failure: 0,
    blocked_critical_path: 0,
    scope_creep: 0,
    untested_integration: 0,
  };

  for (const risk of risks) {
    bySeverity[risk.severity]++;
    byCategory[risk.category]++;
  }

  return {
    total: risks.length,
    bySeverity,
    byCategory,
    trend: 'stable',
  };
}