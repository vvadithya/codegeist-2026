import { RiskSnapshot, Risk, RiskSeverity, RiskCategory, RiskStatus } from '../types';
import { getRiskSnapshot } from '../storage/riskSnapshots';
import { getDismissedRiskIds } from '../storage/userDismissals';

export interface DashboardData {
  projectKey: string;
  risks: DashboardRisk[];
  summary: RiskSummary;
  computedAt: string;
  currentUserAccountId: string;
}

export interface DashboardRisk extends Omit<Risk, 'evidence'> {
  evidence: RiskEvidence[];
}

export interface RiskEvidence {
  type: string;
  id: string;
  title: string;
  url: string;
  timestamp: string;
  excerpt?: string;
}

export interface RiskSummary {
  total: number;
  bySeverity: Record<RiskSeverity, number>;
  byCategory: Record<RiskCategory, number>;
  trend: 'improving' | 'stable' | 'worsening';
}

export interface ResolverContext {
  requestJira: {
    context: {
      projectKey: string;
      userAccountId: string;
    };
  };
}

export async function dashboardResolver(context: ResolverContext): Promise<DashboardData> {
  const { projectKey, userAccountId } = context.requestJira.context;

  try {
    const snapshot = await getRiskSnapshot(projectKey);

    if (!snapshot) {
      return getEmptyDashboardData(projectKey, userAccountId);
    }

    const dismissedIds = await getDismissedRiskIds(userAccountId);

    const activeRisks = snapshot.risks.filter((r) => !dismissedIds.has(r.id));

    return {
      projectKey,
      risks: activeRisks.map(transformRisk),
      summary: snapshot.summary,
      computedAt: snapshot.computedAt,
      currentUserAccountId: userAccountId,
    };
  } catch (error) {
    console.error('Dashboard resolver failed:', error);
    return getEmptyDashboardData(projectKey, userAccountId);
  }
}

function transformRisk(risk: Risk): DashboardRisk {
  return {
    id: risk.id,
    projectKey: risk.projectKey,
    title: risk.title,
    description: risk.description,
    category: risk.category,
    severity: risk.severity,
    confidence: risk.confidence,
    evidence: risk.evidence,
    affectedEpics: risk.affectedEpics,
    affectedProjects: risk.affectedProjects,
    owner: risk.owner,
    status: risk.status,
    createdAt: risk.createdAt,
    updatedAt: risk.updatedAt,
    dismissedBy: risk.dismissedBy,
    dismissedAt: risk.dismissedAt,
  };
}

function getEmptyDashboardData(projectKey: string, userAccountId: string): DashboardData {
  return {
    projectKey,
    risks: [],
    summary: {
      total: 0,
      bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      byCategory: {
        orphaned_dependency: 0,
        stale_spec: 0,
        deployment_drift: 0,
        missing_runbook: 0,
        single_point_of_failure: 0,
        blocked_critical_path: 0,
        scope_creep: 0,
        untested_integration: 0,
      },
      trend: 'stable',
    },
    computedAt: new Date().toISOString(),
    currentUserAccountId: userAccountId,
  };
}