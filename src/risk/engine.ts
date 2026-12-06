/**
 * @fileoverview Pure-TypeScript Risk Engine orchestrating rules R01–R08.
 * Evaluates normalized Jira, Confluence, Bitbucket, and dependency signals with zero Forge runtime deps.
 */
import type {
  BitbucketDeployment,
  ConfluencePage,
  GraphDependencyEdge,
  JiraEpic,
  Risk,
  RiskCategory,
  RiskSeverity,
  RiskSnapshot,
  RiskSummary,
  RuleConfig,
} from '../types';
import {
  type CommitOwnershipSignal,
  type IntegrationTestSignals,
  detectBlockedCriticalPath,
  detectDeploymentDrift,
  detectMissingRunbook,
  detectOrphanedDependency,
  detectScopeCreep,
  detectSinglePointOfFailure,
  detectStaleSpec,
  detectUntestedIntegration,
} from './rules';

export interface SourceAvailability {
  confluence?: boolean;
  bitbucket?: boolean;
  graph?: boolean;
}

export interface RiskContext {
  projectKey: string;
  epics: JiraEpic[];
  pages: ConfluencePage[];
  deployments: BitbucketDeployment[];
  graphEdges: GraphDependencyEdge[];
  dismissedRiskIds?: Set<string>;
  ruleConfigs: Map<string, Partial<RuleConfig> & { enabled: boolean }>;
  siteUrl?: string;
  now?: Date;
  previousSnapshot?: RiskSnapshot | null;
  sourceAvailability?: SourceAvailability;
  projectRepoMap?: Record<string, string>;
  projectSpaceMap?: Record<string, string[]>;
  commitOwnership?: Record<string, CommitOwnershipSignal>;
  integrationTestSignals?: IntegrationTestSignals;
}

const SEVERITY_ORDER: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];
const SEVERITY_WEIGHT: Record<RiskSeverity, number> = {
  critical: 5,
  high: 3,
  medium: 2,
  low: 1,
  info: 0,
};

export async function computeRiskSnapshot(context: RiskContext): Promise<RiskSnapshot> {
  const now = context.now ?? new Date();
  const computedAt = now.toISOString();
  const dismissedIds = context.dismissedRiskIds ?? new Set<string>();
  const previousCreatedAtById = new Map(
    (context.previousSnapshot?.risks || []).map((risk) => [risk.id, risk.createdAt]),
  );

  const confluenceAvailable = context.sourceAvailability?.confluence ?? true;
  const integrationTestSignals =
    context.integrationTestSignals ??
    (context.sourceAvailability?.graph === false ? { available: false } : undefined);

  const ruleRunners: Array<{ id: string; run: () => Risk[] }> = [
    {
      id: 'R01',
      run: () =>
        detectOrphanedDependency({
          epics: context.epics,
          graphEdges: context.graphEdges,
          projectKey: context.projectKey,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R02',
      run: () =>
        detectStaleSpec({
          epics: context.epics,
          pages: context.pages,
          graphEdges: context.graphEdges,
          projectKey: context.projectKey,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R03',
      run: () =>
        detectDeploymentDrift({
          epics: context.epics,
          deployments: context.deployments,
          projectKey: context.projectKey,
          projectRepoMap: context.projectRepoMap,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R04',
      run: () =>
        detectMissingRunbook({
          epics: context.epics,
          deployments: context.deployments,
          pages: context.pages,
          projectKey: context.projectKey,
          projectRepoMap: context.projectRepoMap,
          projectSpaceMap: context.projectSpaceMap,
          confluenceAvailable,
          now,
        }),
    },
    {
      id: 'R05',
      run: () =>
        detectSinglePointOfFailure({
          epics: context.epics,
          projectKey: context.projectKey,
          commitOwnership: context.commitOwnership,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R06',
      run: () =>
        detectBlockedCriticalPath({
          epics: context.epics,
          graphEdges: context.graphEdges,
          projectKey: context.projectKey,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R07',
      run: () =>
        detectScopeCreep({
          epics: context.epics,
          projectKey: context.projectKey,
          siteUrl: context.siteUrl,
          now,
        }),
    },
    {
      id: 'R08',
      run: () =>
        detectUntestedIntegration({
          epics: context.epics,
          graphEdges: context.graphEdges,
          pages: context.pages,
          projectKey: context.projectKey,
          integrationTestSignals,
          siteUrl: context.siteUrl,
          now,
        }),
    },
  ];

  const allRisks: Risk[] = [];

  for (const { id, run } of ruleRunners) {
    const ruleConfig = context.ruleConfigs.get(id);
    if (ruleConfig && !ruleConfig.enabled) continue;

    try {
      const detected = run();
      for (const risk of detected) {
        if (dismissedIds.has(risk.id)) continue;
        if (
          typeof ruleConfig?.confidenceThreshold === 'number' &&
          risk.confidence < ruleConfig.confidenceThreshold
        ) {
          continue;
        }

        const preservedCreatedAt = previousCreatedAtById.get(risk.id) ?? risk.createdAt;
        allRisks.push({
          ...risk,
          severity: ruleConfig?.severityOverride ?? risk.severity,
          createdAt: preservedCreatedAt,
          updatedAt: computedAt,
        });
      }
    } catch (error) {
      console.error(`Risk rule ${id} failed:`, error);
    }
  }

  allRisks.sort((a, b) => {
    const severityDiff = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (severityDiff !== 0) return severityDiff;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.id.localeCompare(b.id);
  });

  const summary = computeSummary(allRisks, context.previousSnapshot ?? undefined);

  return {
    projectKey: context.projectKey,
    computedAt,
    risks: allRisks,
    summary,
  };
}

function computeSummary(risks: Risk[], previousSnapshot?: RiskSnapshot): RiskSummary {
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

  let trend: RiskSummary['trend'] = 'stable';
  if (previousSnapshot) {
    const currentScore = scoreRisks(risks);
    const previousScore = scoreRisks(previousSnapshot.risks);
    if (currentScore > previousScore) {
      trend = 'worsening';
    } else if (currentScore < previousScore) {
      trend = 'improving';
    }
  }

  return {
    total: risks.length,
    bySeverity,
    byCategory,
    trend,
    ...(previousSnapshot?.computedAt ? { previousComputedAt: previousSnapshot.computedAt } : {}),
  };
}

function scoreRisks(risks: Risk[]): number {
  return risks.reduce((sum, risk) => sum + SEVERITY_WEIGHT[risk.severity], 0);
}
