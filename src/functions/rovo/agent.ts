import { compareRisks, demoSnapshot, getDemoSnapshot } from '../../risk/demoSnapshot';
import type { RiskCategory, RiskSeverity } from '../../types';

export interface RovoAgentRequest {
  query: string;
  projectKey?: string;
  context?: { projectKey?: string; userAccountId?: string };
}

export interface RovoAgentResponse {
  text: string;
  citations?: Array<{ title: string; url: string }>;
}

const help = [
  'Risk Radar can answer questions about the PLATFORM sample snapshot.',
  '',
  '- “What’s at risk in PLATFORM?” lists the five highest-priority risks.',
  '- “Show critical risks” or “Any deployment drift?” filters by severity or category.',
  '- “Explain RISK-001” shows one risk and its source evidence.',
].join('\n');

const categories: Array<[RegExp, RiskCategory]> = [
  [/\borphaned dependenc/, 'orphaned_dependency'],
  [/\bstale specs?\b/, 'stale_spec'],
  [/\bdeployment drift\b/, 'deployment_drift'],
  [/\b(?:missing )?runbooks?\b/, 'missing_runbook'],
  [/\b(?:single points? of failure|spof)\b/, 'single_point_of_failure'],
  [/\b(?:blocked|critical path)\b/, 'blocked_critical_path'],
  [/\bscope creep\b/, 'scope_creep'],
  [/\buntested integrations?\b/, 'untested_integration'],
];

export async function handler(request: RovoAgentRequest): Promise<RovoAgentResponse> {
  const query = typeof request?.query === 'string' ? request.query.trim() : '';
  if (!query || /^(?:help|what can you do|can you help)[?!.]*$/i.test(query)) return { text: help };

  const mentionedProject = query.match(/\b(?:in|for)\s+(?:project\s+)?(PLAT(?:FORM)?)\b/i)?.[1]
    ?? query.match(/\b(?:in|for|project)\s+([A-Z][A-Z0-9_]+)\b/)?.[1];
  const suppliedProject = typeof request.projectKey === 'string' ? request.projectKey.trim() : '';
  const projectKey = suppliedProject || mentionedProject || request.context?.projectKey || demoSnapshot.projectKey;
  const snapshot = getDemoSnapshot(projectKey);
  if (!snapshot) {
    return { text: `No sample risk data is available for ${projectKey}. Try PLATFORM.` };
  }

  const riskId = query.match(/\brisk-[\w{}:.-]*[\w{}]/i)?.[0]?.toLowerCase();
  const filterText = query.toLowerCase().replace(/_/g, ' ');
  const severity = filterText.match(/\b(critical(?!\s+path)|high|medium|low|info)\b/)?.[1] as RiskSeverity | undefined;
  const category = categories.find(([pattern]) => pattern.test(filterText))?.[1];
  const risks = snapshot.risks
    .filter((risk) => riskId
      ? risk.id.toLowerCase() === riskId
      : (!severity || risk.severity === severity) && (!category || risk.category === category))
    .sort(compareRisks)
    .slice(0, 5);

  if (risks.length === 0) {
    return {
      text: riskId
        ? `Risk ${riskId} was not found in the ${snapshot.projectKey} sample snapshot.`
        : `No matching risks in the ${snapshot.projectKey} sample snapshot.`,
    };
  }

  const lines = [
    `**${riskId ? 'Risk details' : 'Top risks'} in ${snapshot.projectKey}**`,
    `Sample data · Snapshot computed ${snapshot.computedAt}`,
  ];
  for (const risk of risks) {
    lines.push('', `**${risk.id.toUpperCase()} · ${risk.title}**`, risk.description);
    lines.push(`Severity: ${risk.severity} · Confidence: ${risk.confidence}% · Status: ${risk.status}`);
    if (risk.evidence.length > 0) {
      lines.push(risk.evidence.map(({ id, url }) => `[${id}](${url})`).join(' · '));
    }
  }

  return {
    text: lines.join('\n'),
    citations: risks.flatMap(({ evidence }) => evidence.map(({ title, url }) => ({ title, url }))),
  };
}
