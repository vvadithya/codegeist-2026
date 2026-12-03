import { RiskSnapshot, RiskSeverity, RiskCategory } from '../../types';
import { getRiskSnapshot } from '../../storage/riskSnapshots';

export interface MCPGetRiskReportParams {
  projectKey: string;
  severity?: RiskSeverity;
  category?: RiskCategory;
  timeframe?: string;
  limit?: number;
}

export interface MCPToolResult {
  projectKey: string;
  computedAt: string;
  summary: {
    total: number;
    bySeverity: Record<RiskSeverity, number>;
    byCategory: Record<RiskCategory, number>;
    trend: 'improving' | 'stable' | 'worsening';
  };
  risks: Array<{
    id: string;
    title: string;
    category: RiskCategory;
    severity: RiskSeverity;
    confidence: number;
    evidence: Array<{
      type: string;
      id: string;
      title: string;
      url: string;
    }>;
    affectedEpics: string[];
    affectedProjects: string[];
    status: string;
  }>;
}

export async function handler(params: MCPGetRiskReportParams): Promise<MCPToolResult> {
  try {
    const { projectKey, severity, category, timeframe, limit = 50 } = params;

    const snapshot = await getRiskSnapshot(projectKey);

    if (!snapshot) {
      throw new Error(`INVALID_PROJECT: No risk data for project ${projectKey}`);
    }

    let risks = [...snapshot.risks];

    if (severity) {
      risks = risks.filter((r) => r.severity === severity);
    }

    if (category) {
      risks = risks.filter((r) => r.category === category);
    }

    if (timeframe) {
      const cutoff = parseTimeframe(timeframe);
      if (cutoff) {
        risks = risks.filter((r) => new Date(r.createdAt) >= cutoff);
      }
    }

    risks.sort((a, b) => {
      const severityOrder: Record<RiskSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
      return severityOrder[a.severity] - severityOrder[b.severity] || b.confidence - a.confidence;
    });

    risks = risks.slice(0, limit);

    return {
      projectKey: snapshot.projectKey,
      computedAt: snapshot.computedAt,
      summary: snapshot.summary,
      risks: risks.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        severity: r.severity,
        confidence: r.confidence,
        evidence: r.evidence.map((e) => ({
          type: e.type,
          id: e.id,
          title: e.title,
          url: e.url,
        })),
        affectedEpics: r.affectedEpics,
        affectedProjects: r.affectedProjects,
        status: r.status,
      })),
    };
  } catch (error) {
    console.error('MCP getRiskReport failed:', error);
    throw error;
  }
}

function parseTimeframe(timeframe: string): Date | null {
  const match = timeframe.match(/^P(\d+)D$/i);
  if (match) {
    const days = parseInt(match[1], 10);
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  }
  return null;
}