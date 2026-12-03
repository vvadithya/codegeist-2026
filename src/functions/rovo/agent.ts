import { RiskSnapshot, RiskSeverity, RiskCategory } from '../../types';
import { getRiskSnapshot } from '../../storage/riskSnapshots';

export interface RovoAgentRequest {
  query: string;
  context: {
    projectKey?: string;
    userAccountId: string;
  };
}

export interface RovoAgentResponse {
  text: string;
  citations?: Array<{ title: string; url: string }>;
}

const SEVERITY_ORDER: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export async function handler(request: RovoAgentRequest): Promise<RovoAgentResponse> {
  try {
    const { query, context } = request;
    const projectKey = context.projectKey || extractProjectKey(query);

    if (!projectKey) {
      return {
        text: "I need a project key to check risks. Try: 'What's at risk in PLATFORM?'",
      };
    }

    const snapshot = await getRiskSnapshot(projectKey);

    if (!snapshot) {
      return {
        text: `No risk data found for project ${projectKey}. The nightly computation may not have run yet.`,
      };
    }

    const intent = parseIntent(query);
    const risks = filterRisks(snapshot.risks, intent);

    if (risks.length === 0) {
      return {
        text: `No matching risks found for ${projectKey}.`,
      };
    }

    const topRisks = risks.slice(0, 5);
    const responseText = formatRisks(topRisks, projectKey);
    const citations = extractCitations(topRisks);

    return { text: responseText, citations };
  } catch (error) {
    console.error('Rovo agent handler failed:', error);
    return {
      text: 'Sorry, I encountered an error while fetching risk data. Please try again.',
    };
  }
}

function extractProjectKey(query: string): string | null {
  const match = query.match(/\b([A-Z]{2,10})\b/);
  return match ? match[1] : null;
}

interface ParsedIntent {
  type: 'top' | 'bySeverity' | 'byCategory' | 'single' | 'help';
  severity?: RiskSeverity;
  category?: RiskCategory;
  riskId?: string;
}

function parseIntent(query: string): ParsedIntent {
  const lower = query.toLowerCase();

  if (lower.includes('help') || lower.includes('what can you do')) {
    return { type: 'help' };
  }

  const riskIdMatch = query.match(/\b(RISK-[A-Z0-9-]+)\b/i);
  if (riskIdMatch) {
    return { type: 'single', riskId: riskIdMatch[1] };
  }

  for (const sev of ['critical', 'high', 'medium', 'low'] as RiskSeverity[]) {
    if (lower.includes(sev)) {
      return { type: 'bySeverity', severity: sev };
    }
  }

  const categories: Record<string, RiskCategory> = {
    'orphaned': 'orphaned_dependency',
    'stale': 'stale_spec',
    'drift': 'deployment_drift',
    'missing runbook': 'missing_runbook',
    'runbook': 'missing_runbook',
    'single point': 'single_point_of_failure',
    'spof': 'single_point_of_failure',
    'blocked': 'blocked_critical_path',
    'critical path': 'blocked_critical_path',
    'scope creep': 'scope_creep',
    'untested': 'untested_integration',
    'integration': 'untested_integration',
  };

  for (const [keyword, category] of Object.entries(categories)) {
    if (lower.includes(keyword)) {
      return { type: 'byCategory', category };
    }
  }

  return { type: 'top' };
}

function filterRisks(risks: RiskSnapshot['risks'], intent: ParsedIntent): RiskSnapshot['risks'] {
  let filtered = [...risks];

  switch (intent.type) {
    case 'bySeverity':
      filtered = filtered.filter((r) => r.severity === intent.severity);
      break;
    case 'byCategory':
      filtered = filtered.filter((r) => r.category === intent.category);
      break;
    case 'single':
      filtered = filtered.filter((r) => r.id === intent.riskId);
      break;
  }

  filtered.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (sevDiff !== 0) return sevDiff;
    return b.confidence - a.confidence;
  });

  return filtered;
}

function formatRisks(risks: RiskSnapshot['risks'], projectKey: string): string {
  const lines = [`**Top Risks in ${projectKey}** (computed ${formatTimeAgo(risks[0]?.createdAt)})`, ''];

  for (const risk of risks) {
    const sevEmoji = getSeverityEmoji(risk.severity);
    lines.push(`${sevEmoji} **${risk.category.replace(/_/g, ' ')}** — ${risk.title}`);
    lines.push(`   ${risk.description}`);
    lines.push(`   Confidence: ${risk.confidence}% | Status: ${risk.status}`);
    if (risk.evidence.length > 0) {
      lines.push(`   📎 ${risk.evidence.map((e) => `[${e.type.replace(/_/g, ' ')}: ${e.id}](${e.url})`).join(' | ')}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function extractCitations(risks: RiskSnapshot['risks']): Array<{ title: string; url: string }> {
  const citations: Array<{ title: string; url: string }> = [];
  for (const risk of risks) {
    for (const evidence of risk.evidence) {
      citations.push({ title: evidence.title, url: evidence.url });
    }
  }
  return citations;
}

function getSeverityEmoji(severity: RiskSeverity): string {
  switch (severity) {
    case 'critical':
      return '🔴';
    case 'high':
      return '🟠';
    case 'medium':
      return '🟡';
    case 'low':
      return '🟢';
    default:
      return '⚪';
  }
}

function formatTimeAgo(isoString?: string): string {
  if (!isoString) return 'unknown';
  const diff = Date.now() - new Date(isoString).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}