export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type RiskCategory =
  | 'orphaned_dependency'
  | 'stale_spec'
  | 'deployment_drift'
  | 'missing_runbook'
  | 'single_point_of_failure'
  | 'blocked_critical_path'
  | 'scope_creep'
  | 'untested_integration';

export type RiskStatus = 'open' | 'acknowledged' | 'mitigating' | 'resolved' | 'dismissed';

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