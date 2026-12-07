/**
 * @fileoverview Zero-config Jira Workflow Validator (`jira:workflowValidator`).
 * Enforces project Release Readiness Gates on Jira transitions while supporting an
 * audited Break-Glass override label recorded in the SHA-256 Release Ledger.
 */
import api, { route } from '@forge/api';
import { computeReleaseReadiness } from '../../risk/readiness';
import { appendLedgerEntry } from '../../storage/releaseLedger';
import { getProjectGatePolicy } from '../../storage/riskConfig';
import { getRiskSnapshot } from '../../storage/riskSnapshots';

export interface WorkflowValidatorPayload {
  issue?: { id?: string; key?: string };
  transition?: {
    from?: { id?: string; name?: string };
    to?: { id?: string; name?: string };
  };
  user?: { accountId?: string };
  modifiedFields?: Record<string, unknown>;
}

export interface WorkflowValidatorResult {
  result: boolean;
  errorMessage?: string;
}

function extractLabelsFromModifiedFields(modifiedFields?: Record<string, unknown>): string[] {
  const raw = modifiedFields?.labels;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item : (item as { name?: unknown })?.name))
    .filter((label): label is string => typeof label === 'string')
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
}

async function fetchIssueLabels(issueKey: string): Promise<string[]> {
  try {
    const response = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}?fields=labels`, {
        headers: { Accept: 'application/json' },
      });
    if (!response.ok) return [];
    const data = (await response.json()) as { fields?: { labels?: string[] } };
    return (data.fields?.labels || [])
      .map((l) => l.trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function handler(
  payload: WorkflowValidatorPayload,
): Promise<WorkflowValidatorResult> {
  try {
    const issueKey = payload?.issue?.key?.trim().toUpperCase();
    if (!issueKey || !issueKey.includes('-')) {
      return { result: true };
    }

    const projectKey = issueKey.split('-')[0];
    const [snapshot, policy] = await Promise.all([
      getRiskSnapshot(projectKey),
      getProjectGatePolicy(projectKey),
    ]);

    // Fail-open when a project has never been synced or the gate is explicitly disabled.
    if (!snapshot || !policy.enabled) {
      return { result: true };
    }

    const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
    const breached =
      (policy.blockOnHold && readiness.verdict === 'HOLD') ||
      (policy.blockOnCaution && readiness.verdict === 'CAUTION') ||
      readiness.score < policy.minScore;

    if (!breached) {
      return { result: true };
    }

    const overrideTarget = policy.overrideLabel.trim().toLowerCase();
    let hasOverride = false;
    if (overrideTarget.length > 0) {
      const labels = payload.modifiedFields && Object.hasOwn(payload.modifiedFields, 'labels')
        ? extractLabelsFromModifiedFields(payload.modifiedFields)
        : await fetchIssueLabels(issueKey);
      hasOverride = labels.includes(overrideTarget);
    }

    const fromName = payload.transition?.from?.name || 'Current';
    const toName = payload.transition?.to?.name || 'Target';
    const blockingRiskIds = snapshot.risks
      .filter((r) => r.severity === 'critical' || r.severity === 'high')
      .slice(0, 10)
      .map((r) => r.id);

    if (hasOverride) {
      try {
        await appendLedgerEntry({
          projectKey,
          eventType: 'BREAK_GLASS_OVERRIDE',
          score: readiness.score,
          verdict: readiness.verdict,
          actorAccountId: payload.user?.accountId || 'unknown',
          issueKey,
          justification: `Break-glass label '${policy.overrideLabel}' allowed transition ${fromName} → ${toName}.`,
          blockingRiskIds,
        });
      } catch (error) {
        console.error('Could not audit the release gate override:', error);
        return { result: false, errorMessage: 'Risk Radar could not record the override. Retry the transition to preserve its audit trail.' };
      }
      return { result: true };
    }

    const topReason = readiness.topReasons[0] || 'Resolve critical/high delivery risks.';
    return {
      result: false,
      errorMessage: `Blocked by Risk Radar Gate: ${projectKey} is ${readiness.verdict} (${readiness.score}/100) with ${readiness.blockingCount} blocking risk(s). ${topReason} Resolve blockers or apply label '${policy.overrideLabel}' (recorded in SHA-256 Audit Ledger).`,
    };
  } catch (error) {
    console.error('Release Gate workflow validator error (failing open):', error);
    return { result: true };
  }
}
