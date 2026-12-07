/**
 * @fileoverview Rovo Agent action handler (`ask-risk-radar`).
 * Answers conversational delivery-risk queries with cited evidence from live or sample snapshots.
 */
import { compareRisks, demoSnapshot } from '../../risk/demoSnapshot';
import { computeReleaseReadiness } from '../../risk/readiness';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { listLiveProjectKeys, resolveLiveOrSampleSnapshot } from '../../storage/liveSnapshots';
import { getAllRiskSnapshots } from '../../storage/riskSnapshots';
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

const categories: Array<[RegExp, RiskCategory]> = [
  [/\borphaned dependenc/, 'orphaned_dependency'],
  [/\bstale specs?\b/, 'stale_spec'],
  [/\bdeployment drift\b/, 'deployment_drift'],
  [/\b(?:missing )?runbooks?\b/, 'missing_runbook'],
  [/\b(?:single points? of failure|spof)\b/, 'single_point_of_failure'],
  [/\b(?:blocked|critical path)\b/, 'blocked_critical_path'],
  [/\bscope creep\b/, 'scope_creep'],
  [/\buntested integrations?\b/, 'untested_integration'],
  [/\b(?:team ownership|ownership gap|unowned space)\b/, 'team_ownership_gap'],
  [/\b(?:bottleneck|overload|goal|cross[- ]team bottleneck)\b/, 'cross_team_bottleneck'],
];

async function buildHelpText(): Promise<string> {
  const liveKeys = await listLiveProjectKeys();
  const exampleProject = liveKeys[0] || demoSnapshot.projectKey;
  const sourceNote =
    liveKeys.length > 0
      ? `Risk Radar is connected to live snapshots for: ${liveKeys.join(', ')}.`
      : 'Risk Radar can answer questions about the PLATFORM sample snapshot.';

  return [
    sourceNote,
    '',
    `- “What’s at risk in ${exampleProject}?” lists the five highest-priority risks.`,
    '- “Can we ship ' + exampleProject + '?” checks the Release Readiness Gate (SHIP / CAUTION / HOLD).',
    '- “Show critical risks” or “Any deployment drift?” filters by severity or category.',
    '- “Explain RISK-001” shows one risk and its source evidence.',
  ].join('\n');
}

export async function handler(request: RovoAgentRequest): Promise<RovoAgentResponse> {
  const query = typeof request?.query === 'string' ? request.query.trim() : '';
  if (!query || /^(?:help|what can you do|can you help)[?!.]*$/i.test(query)) {
    return { text: await buildHelpText() };
  }

  if (/\b(?:across all projects|all projects|portfolio)\b/i.test(query) && !request.projectKey) {
    const allSnapshots = await getAllRiskSnapshots();
    const list = allSnapshots.length > 0 ? allSnapshots : [demoSnapshot];
    const sourceLabel = allSnapshots.length > 0 ? 'Live data' : 'Sample data';
    const rows = list.map((snap) => {
      const readiness = snap.readiness ?? computeReleaseReadiness(snap.risks);
      return `- **${snap.projectKey}**: ${readiness.verdict} (${readiness.score}/100) · ${snap.summary.total} risks (${readiness.blockingCount} blocking)`;
    });
    return {
      text: [`**Portfolio Release Readiness (${sourceLabel})**`, ...rows].join('\n'),
    };
  }

  const mentionedProject =
    query.match(/\b(?:in|for)\s+(?:project\s+)?(PLAT(?:FORM)?)\b/i)?.[1] ??
    query.match(/\b(?:in|for|project)\s+([A-Z][A-Z0-9_]+)\b/)?.[1];
  const suppliedProject = typeof request.projectKey === 'string' ? request.projectKey.trim() : '';
  const requestedProject = suppliedProject || mentionedProject || request.context?.projectKey || '';

  const resolved = await resolveLiveOrSampleSnapshot(requestedProject || undefined, {
    allowSampleFallback: true,
  });

  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const availableHint = liveKeys.length > 0 ? `Available live projects: ${liveKeys.join(', ')}.` : 'Try PLATFORM.';
    return { text: `No risk data is available for ${requestedProject}. ${availableHint}` };
  }

  const { snapshot, source } = resolved;
  const sourceLabel = source === 'live' ? 'Live data' : 'Sample data';

  const riskId = query.match(/\brisk-[\w{}:.-]*[\w{}]/i)?.[0]?.toLowerCase();
  const filterText = query.toLowerCase().replace(/_/g, ' ');
  const severity = filterText.match(/\b(critical(?!\s+path)|high|medium|low|info)\b/)?.[1] as RiskSeverity | undefined;
  const category = categories.find(([pattern]) => pattern.test(filterText))?.[1];
  const risks = snapshot.risks
    .filter((risk) =>
      riskId
        ? risk.id.toLowerCase() === riskId
        : (!severity || risk.severity === severity) && (!category || risk.category === category),
    )
    .sort(compareRisks)
    .slice(0, 5);

  if (risks.length === 0) {
    return {
      text: riskId
        ? `Risk ${riskId} was not found in the ${snapshot.projectKey} ${source} snapshot.`
        : `No matching risks in the ${snapshot.projectKey} ${source} snapshot.`,
    };
  }

  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const lines = [
    `**${riskId ? 'Risk details' : 'Top risks'} in ${snapshot.projectKey}**`,
    `${sourceLabel} · Snapshot computed ${snapshot.computedAt} · Readiness: ${readiness.verdict} (${readiness.score}/100)`,
  ];
  for (const risk of risks) {
    lines.push('', `**${risk.id.toUpperCase()} · ${risk.title}**`, risk.description);
    lines.push(`Severity: ${risk.severity} · Confidence: ${risk.confidence}% · Status: ${risk.status}`);
    if (risk.evidence.length > 0) {
      lines.push(
        risk.evidence
          .map(({ id, url }) => {
            const safeUrl = toSafeHttpsUrl(url);
            return safeUrl ? `[${id}](${safeUrl})` : id;
          })
          .join(' · '),
      );
    }
  }

  return {
    text: lines.join('\n'),
    citations: risks.flatMap(({ evidence }) =>
      evidence
        .map(({ title, url }) => {
          const safeUrl = toSafeHttpsUrl(url);
          return safeUrl ? { title, url: safeUrl } : null;
        })
        .filter((entry): entry is { title: string; url: string } => entry !== null),
    ),
  };
}
