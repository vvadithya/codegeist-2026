/**
 * @fileoverview Resilient Atlassian-native Forge LLM adapter (`@forge/llm`, Claude GA).
 * Runs 100% inside Atlassian's trust boundary (Runs on Atlassian Eligible) with strict 10s timeouts
 * and 100% deterministic grounded fallbacks so tests and offline tenants never fail.
 */
import { z } from 'zod';
import { computeReleaseReadiness } from '../../risk/readiness';
import type {
  GraphDependencyEdge,
  JiraEpic,
  PathToGreenPlan,
  RiskSnapshot,
} from '../../types';

const DEFAULT_MODEL = 'claude-sonnet-4-5-20250929';
const LLM_TIMEOUT_MS = 10_000;

export interface PreMortemFailureMode {
  title: string;
  likelihood: 'High' | 'Medium';
  impact: string;
  evidenceKeys: string[];
  preventionAction: string;
}

export interface ReleasePreMortemResult {
  aiPowered: boolean;
  generatedAt: string;
  headline: string;
  failureModes: PreMortemFailureMode[];
}

export interface SemanticSpecDriftResult {
  aiPowered: boolean;
  driftLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  summary: string;
  mismatches: string[];
  suggestedPatchLines: string[];
}

export interface RunbookDraftContent {
  aiPowered: boolean;
  title: string;
  sections: Array<{ heading: string; bullets: string[] }>;
}

export interface ReleasePassportDraft {
  aiPowered: boolean;
  executiveSummary: string;
  keyChecks: string[];
}

const preMortemSchema = z.object({
  headline: z.string().min(5),
  failureModes: z
    .array(
      z.object({
        title: z.string().min(3),
        likelihood: z.enum(['High', 'Medium']),
        impact: z.string().min(3),
        evidenceKeys: z.array(z.string()).default([]),
        preventionAction: z.string().min(3),
      }),
    )
    .min(1)
    .max(4),
});

const specDriftSchema = z.object({
  driftLevel: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  summary: z.string().min(5),
  mismatches: z.array(z.string()).min(1).max(6),
  suggestedPatchLines: z.array(z.string()).min(1).max(6),
});

const runbookSchema = z.object({
  title: z.string().min(3),
  sections: z
    .array(
      z.object({
        heading: z.string().min(2),
        bullets: z.array(z.string()).min(1).max(8),
      }),
    )
    .min(2)
    .max(6),
});

const passportSchema = z.object({
  executiveSummary: z.string().min(5),
  keyChecks: z.array(z.string()).min(1).max(8),
});

export function extractLlmText(content: unknown): string {
  if (!content) return '';
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function parseJsonFromLlm<T>(rawText: string, schema: z.ZodType<T>): T | null {
  if (!rawText) return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown;
    const validated = schema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

async function invokeClaudeJson<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  maxTokens = 850,
): Promise<T | null> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const { chat } = await import('@forge/llm');
    const timeoutPromise = new Promise<null>((resolve) => {
      timerId = setTimeout(() => resolve(null), LLM_TIMEOUT_MS);
    });
    const llmPromise = chat({
      model: DEFAULT_MODEL,
      max_completion_tokens: maxTokens,
      temperature: 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }).catch((error) => {
      console.warn(
        '[RiskRadar] @forge/llm request failed, using deterministic fallback:',
        error instanceof Error ? error.message : String(error),
      );
      return null;
    });

    const response = await Promise.race([llmPromise, timeoutPromise]);
    if (!response || !('choices' in response)) return null;
    const rawText = extractLlmText(response.choices?.[0]?.message?.content);
    return parseJsonFromLlm(rawText, schema);
  } catch (error) {
    console.warn(
      '[RiskRadar] @forge/llm unavailable, using deterministic fallback:',
      error instanceof Error ? error.message : String(error),
    );
    return null;
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Generates an Automated Atlassian Release Pre-Mortem (Top 3 Sev-1 outage modes grounded in live risks).
 */
export async function generateReleasePreMortem(params: {
  projectKey: string;
  snapshot: RiskSnapshot;
  shadowEdges?: GraphDependencyEdge[];
  optimalPlan?: PathToGreenPlan | null;
}): Promise<ReleasePreMortemResult> {
  const { projectKey, snapshot, shadowEdges = [], optimalPlan } = params;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const generatedAt = new Date().toISOString();

  const riskContext = snapshot.risks.slice(0, 8).map((r) => ({
    id: r.id,
    category: r.category,
    severity: r.severity,
    title: r.title,
    affectedEpics: r.affectedEpics,
    affectedProjects: r.affectedProjects,
  }));

  const aiParsed = await invokeClaudeJson(
    'You are an Atlassian Principal Release Reliability Engineer running an Atlassian Team Playbook Release Pre-Mortem. Respond ONLY with strict JSON matching {"headline": string, "failureModes": [{"title": string, "likelihood": "High"|"Medium", "impact": string, "evidenceKeys": string[], "preventionAction": string}]}. Ground every claim strictly in the provided risks and issue keys.',
    JSON.stringify({
      projectKey,
      readiness,
      topRisks: riskContext,
      shadowDependencies: shadowEdges.slice(0, 5).map((e) => `${e.source.id} -> ${e.target.id}`),
      pathToGreen: optimalPlan?.steps.map((s) => s.intervention.label) || [],
    }),
    preMortemSchema,
  );

  if (aiParsed) {
    return {
      aiPowered: true,
      generatedAt,
      headline: aiParsed.headline,
      failureModes: aiParsed.failureModes.slice(0, 3).map((m) => ({
        ...m,
        evidenceKeys: m.evidenceKeys ?? [],
      })),
    };
  }

  // Deterministic grounded fallback
  const topRisks = snapshot.risks.slice(0, 3);
  const failureModes: PreMortemFailureMode[] = topRisks.map((risk) => ({
    title: risk.title,
    likelihood: risk.severity === 'critical' || risk.severity === 'high' ? 'High' : 'Medium',
    impact: `${risk.affectedProjects.join(', ') || projectKey} release quality or cutover delayed (${risk.category.replace(/_/g, ' ')})`,
    evidenceKeys: risk.affectedEpics.slice(0, 4),
    preventionAction:
      risk.category === 'missing_runbook'
        ? `Publish Confluence runbook for ${projectKey} before cutover.`
        : risk.category === 'stale_spec'
          ? 'Run Semantic Spec Drift Audit and sync Confluence ADR with latest epics.'
          : `Create mitigation task and assign owner for ${risk.affectedEpics[0] || projectKey}.`,
  }));

  if (failureModes.length === 0) {
    failureModes.push({
      title: 'Unverified cross-project regression during release window',
      likelihood: 'Medium',
      impact: `${projectKey} release validation relies on standard smoke tests.`,
      evidenceKeys: [projectKey],
      preventionAction: 'Verify release checklist and issue a signed Release Passport.',
    });
  }

  return {
    aiPowered: false,
    generatedAt,
    headline:
      readiness.verdict === 'HOLD'
        ? `If ${projectKey} ships today at ${readiness.score}/100 (HOLD), ${failureModes.length} critical/high failure mode(s) threaten cutover.`
        : `Pre-Mortem summary for ${projectKey} (${readiness.verdict} ${readiness.score}/100): ${failureModes.length} scenario(s) reviewed.`,
    failureModes,
  };
}

/**
 * Compares Confluence page text against active Jira epics to pinpoint semantic contradictions.
 */
export async function auditSemanticSpecDrift(params: {
  pageTitle: string;
  pageText: string;
  daysSinceUpdate?: number;
  linkedEpics: Array<{ key: string; summary: string; status: string; descriptionText?: string }>;
}): Promise<SemanticSpecDriftResult> {
  const { pageTitle, pageText, daysSinceUpdate, linkedEpics } = params;

  const aiParsed = await invokeClaudeJson(
    'You compare a Confluence architecture spec/ADR against active Jira delivery epics to detect semantic drift. Respond ONLY with strict JSON: {"driftLevel": "HIGH"|"MEDIUM"|"LOW", "summary": string, "mismatches": string[], "suggestedPatchLines": string[]}. Cite exact Jira keys.',
    JSON.stringify({
      pageTitle,
      daysSinceUpdate,
      pageText: pageText.slice(0, 4500),
      linkedEpics: linkedEpics.slice(0, 6),
    }),
    specDriftSchema,
  );

  if (aiParsed) {
    return {
      aiPowered: true,
      ...aiParsed,
    };
  }

  const staleDays = daysSinceUpdate ?? 0;
  const driftLevel: SemanticSpecDriftResult['driftLevel'] =
    staleDays >= 60 ? 'HIGH' : staleDays >= 30 || linkedEpics.length > 0 ? 'MEDIUM' : 'LOW';
  const mismatches =
    linkedEpics.length > 0
      ? linkedEpics.slice(0, 3).map(
          (e) =>
            `${e.key} (${e.status}): "${e.summary}" progressed while "${pageTitle}" remained unchanged for ${staleDays}d.`,
        )
      : [`"${pageTitle}" has not been updated in ${staleDays} day(s) and should be verified against active sprints.`];

  const suggestedPatchLines = [
    `Verified active delivery epics: ${linkedEpics.map((e) => `${e.key} [${e.status}]`).join(', ') || 'None linked'}.`,
    'Confirmed rollout assumptions, API contracts, and fallback owners match current sprint implementation.',
  ];

  return {
    aiPowered: false,
    driftLevel,
    summary:
      driftLevel === 'LOW'
        ? `"${pageTitle}" appears aligned with current Jira delivery state.`
        : `"${pageTitle}" shows ${driftLevel} drift risk (${staleDays}d since update across ${linkedEpics.length} linked epic(s)).`,
    mismatches,
    suggestedPatchLines,
  };
}

/**
 * Drafts a structured Confluence production runbook grounded in project epics, edges, and teams.
 */
export async function draftMissingRunbookContent(params: {
  projectKey: string;
  epics: JiraEpic[];
  dependencies: GraphDependencyEdge[];
  teams: string[];
}): Promise<RunbookDraftContent> {
  const { projectKey, epics, dependencies, teams } = params;
  const activeEpics = epics.slice(0, 6).map((e) => `${e.key}: ${e.summary} (${e.status})`);
  const depList = dependencies
    .slice(0, 8)
    .map((d) => `${d.source.id} ${d.relationship} ${d.target.id} (${d.origin || 'explicit'})`);

  const aiParsed = await invokeClaudeJson(
    'You write crisp, actionable SRE Production Runbooks for Atlassian Confluence. Respond ONLY with strict JSON: {"title": string, "sections": [{"heading": string, "bullets": string[]}]}. Cite only the provided epics, dependencies, and teams.',
    JSON.stringify({ projectKey, activeEpics, dependencies: depList, owningTeams: teams }),
    runbookSchema,
  );

  if (aiParsed) {
    return { aiPowered: true, ...aiParsed };
  }

  return {
    aiPowered: false,
    title: `${projectKey} Production Release & Incident Runbook`,
    sections: [
      {
        heading: 'Service Scope & Active Epics',
        bullets:
          activeEpics.length > 0
            ? activeEpics
            : [`Covers production releases for Jira project ${projectKey}.`],
      },
      {
        heading: 'Cross-Project Dependencies',
        bullets:
          depList.length > 0
            ? depList
            : [`No cross-project dependencies recorded yet for ${projectKey}.`],
      },
      {
        heading: 'Ownership & Escalation',
        bullets: [
          `Owning Atlassian Team(s): ${teams.length > 0 ? teams.join(', ') : `Assign ${projectKey} team owner in Teamwork Graph`}.`,
          'Verify Risk Radar readiness score >= 80 (SHIP) prior to production cutover.',
          'For P0 hotfixes requiring override, apply break-glass label and review SHA-256 Audit Ledger post-incident.',
        ],
      },
    ],
  };
}

/**
 * Drafts an executive Go/No-Go Release Passport packet stamped with the SHA-256 ledger fingerprint.
 */
export async function draftReleasePassportSummary(params: {
  projectKey: string;
  fixVersion: string;
  snapshot: RiskSnapshot;
  optimalPlan?: PathToGreenPlan | null;
  ledgerHash: string;
}): Promise<ReleasePassportDraft> {
  const { projectKey, fixVersion, snapshot, optimalPlan, ledgerHash } = params;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);

  const aiParsed = await invokeClaudeJson(
    'You draft concise executive Go/No-Go Release Passports for engineering leadership. Respond ONLY with strict JSON: {"executiveSummary": string, "keyChecks": string[]}. Never invent metrics or hashes.',
    JSON.stringify({
      projectKey,
      fixVersion,
      readiness,
      topRisks: snapshot.risks.slice(0, 5).map((r) => `${r.severity.toUpperCase()}: ${r.title}`),
      pathToGreen: optimalPlan?.steps.map((s) => s.intervention.label) || [],
      ledgerHash: ledgerHash.slice(0, 16),
    }),
    passportSchema,
    600,
  );

  if (aiParsed) {
    return { aiPowered: true, ...aiParsed };
  }

  return {
    aiPowered: false,
    executiveSummary: `${projectKey} (${fixVersion}) Release Passport recorded at ${readiness.verdict} (${readiness.score}/100) with ${readiness.blockingCount} blocking risk(s). Ledger SHA-256: ${ledgerHash.slice(0, 16)}.`,
    keyChecks: [
      `Readiness Gate Verdict: ${readiness.verdict} (${readiness.score}/100)`,
      `Active Blocking Risks (Crit/High): ${readiness.blockingCount}`,
      ...(optimalPlan && optimalPlan.steps.length > 0
        ? [`Recommended Unblock Path: ${optimalPlan.steps.map((s) => s.intervention.label).join(' → ')}`]
        : ['No further unblock steps required for SHIP gate']),
    ],
  };
}
