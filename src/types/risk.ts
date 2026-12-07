export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type RiskCategory =
  | 'orphaned_dependency'
  | 'stale_spec'
  | 'deployment_drift'
  | 'missing_runbook'
  | 'single_point_of_failure'
  | 'blocked_critical_path'
  | 'scope_creep'
  | 'untested_integration'
  | 'team_ownership_gap'
  | 'cross_team_bottleneck';

export type RiskStatus = 'open' | 'acknowledged' | 'mitigating' | 'resolved' | 'dismissed';

export type ReleaseVerdict = 'SHIP' | 'CAUTION' | 'HOLD';

export interface ReleaseReadiness {
  score: number;
  verdict: ReleaseVerdict;
  blockingCount: number;
  deltaFromPrevious: number | null;
  topReasons: string[];
}

export interface ReadinessHistoryPoint {
  computedAt: string;
  readinessScore: number;
  verdict: ReleaseVerdict;
  total: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
}

export interface TeamworkGraphTeam {
  teamId: string;
  displayName: string;
  spaceKeys?: string[];
}

export interface TeamworkGraphSummary {
  available: boolean;
  queriedAt?: string;
  teams: TeamworkGraphTeam[];
  linkedPullRequestsCount: number;
  linkedDeploymentsCount: number;
  pageOwnersResolved: number;
}

export interface IssueLeverageImpact {
  projectKey: string;
  currentScore: number;
  projectedScore: number;
  scoreDelta: number;
  currentVerdict: ReleaseVerdict;
  projectedVerdict: ReleaseVerdict;
  clearedRiskCount: number;
}

export interface ChangeDelta {
  newRiskIds: string[];
  resolvedRiskIds: string[];
  scoreDelta: number | null;
  previousComputedAt?: string;
}

export interface SimulationIntervention {
  id: string;
  type: 'resolve_issue' | 'assign_issue' | 'descope_epic' | 'publish_runbook' | 'sync_spec';
  targetId: string;
  label: string;
  projectKey?: string;
  ownerName?: string;
}

export interface SimulationResult {
  baselineReadiness: ReleaseReadiness;
  simulatedReadiness: ReleaseReadiness;
  scoreDelta: number;
  flippedToShip: boolean;
  clearedRiskIds: string[];
  remainingBlockingCount: number;
  appliedInterventions: SimulationIntervention[];
}

export interface PathToGreenStep {
  intervention: SimulationIntervention;
  scoreDelta: number;
  projectedScore: number;
  projectedVerdict: ReleaseVerdict;
  clearedRiskIds: string[];
}

export interface PathToGreenPlan {
  projectKey: string;
  baselineScore: number;
  baselineVerdict: ReleaseVerdict;
  targetVerdict: ReleaseVerdict;
  reachable: boolean;
  projectedScore: number;
  projectedVerdict: ReleaseVerdict;
  totalScoreDelta: number;
  steps: PathToGreenStep[];
}

export interface ReleaseForecast {
  status: 'on_track' | 'watch' | 'at_risk';
  slopePerSync: number | null;
  nearestVersionName?: string;
  releaseDate?: string;
  daysUntilRelease?: number;
  projectedScoreAtRelease?: number;
  projectedVerdictAtRelease?: ReleaseVerdict;
  headline: string;
}

export interface OrgBottleneckEntry {
  projectKey: string;
  blockedProjects: string[];
  explicitChains: number;
  shadowChains: number;
  topBlockerKey?: string;
  topBlockerLeveragePts?: number;
}

export interface BlastRadiusResult {
  rootKey: string;
  rootSummary?: string;
  projectKey: string;
  directDependents: string[];
  transitiveDependents: string[];
  shadowDependents?: string[];
  hopLevels?: Array<{ depth: number; issues: string[] }>;
  affectedProjects: string[];
  affectedTeams: string[];
  suggestedUnblockOwners?: Array<{ displayName: string; accountId?: string; teamName?: string }>;
  impactedGoals?: string[];
  crossProjectLeverage?: IssueLeverageImpact[];
  relatedRiskIds: string[];
  maxDepth: number;
  impactLevel: 'critical' | 'high' | 'medium' | 'low';
}

export interface RiskEvidence {
  type: 'jira_issue' | 'confluence_page' | 'bitbucket_deployment' | 'graph_edge' | 'webhook_event';
  id: string;
  title: string;
  url: string;
  timestamp: string;
  excerpt?: string;
}

export interface Risk {
  id: string;
  projectKey: string;
  title: string;
  description: string;
  category: RiskCategory;
  severity: RiskSeverity;
  confidence: number;
  evidence: RiskEvidence[];
  affectedEpics: string[];
  affectedProjects: string[];
  owner?: string;
  status: RiskStatus;
  createdAt: string;
  updatedAt: string;
  dismissedBy?: string;
  dismissedAt?: string;
}

export interface RiskSummary {
  total: number;
  bySeverity: Record<RiskSeverity, number>;
  byCategory: Record<RiskCategory, number>;
  trend: 'improving' | 'stable' | 'worsening';
  previousComputedAt?: string;
}

export interface RiskSnapshot {
  projectKey: string;
  computedAt: string;
  risks: Risk[];
  summary: RiskSummary;
  readiness?: ReleaseReadiness;
  teamworkGraph?: TeamworkGraphSummary;
  changeDelta?: ChangeDelta;
}

export interface UserDismissal {
  id: string;
  userAccountId: string;
  riskId: string;
  dismissedAt: string;
  reason?: string;
}

export interface RuleConfig {
  ruleId: string;
  enabled: boolean;
  severityOverride?: RiskSeverity;
  confidenceThreshold?: number;
}

export interface GlobalSettings {
  defaultStaleDays: number;
  defaultScopeCreepThreshold: number;
  defaultCommitOwnershipThreshold: number;
}

export interface GatePolicy {
  enabled: boolean;
  blockOnHold: boolean;
  blockOnCaution: boolean;
  minScore: number;
  overrideLabel: string;
}

export type ReleaseLedgerEventType =
  | 'RELEASE_PASSPORT'
  | 'BREAK_GLASS_OVERRIDE'
  | 'GATE_BLOCKED';

export interface ReleaseLedgerEntry {
  id: string;
  projectKey: string;
  eventType: ReleaseLedgerEventType;
  timestamp: string;
  score: number;
  verdict: ReleaseVerdict;
  actorAccountId: string;
  issueKey: string;
  fixVersion: string;
  justification: string;
  confluencePageUrl: string;
  blockingRiskIds: string[];
  prevHash: string;
  entryHash: string;
}

export interface LedgerVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtId?: string;
}