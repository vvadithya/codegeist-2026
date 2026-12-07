/**
 * @fileoverview Human-in-the-loop Rovo action (`create_mitigation_task`).
 * Creates a real Jira mitigation Task via `api.asUser().requestJira` and links it to the affected epic.
 */
import api, { route } from '@forge/api';
import { z } from 'zod';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { resolveLiveOrSampleSnapshot } from '../../storage/liveSnapshots';
import { fetchSiteBaseUrl, DEFAULT_SITE_URL } from '../ingestion/scheduledFetch';
import { isValidIssueKey, isValidProjectKey, normalizeProjectKey } from '../ingestion/shared';

const inputs = z.object({
  riskId: z.string().trim().min(1),
  projectKey: z.string().trim().min(1).optional(),
  summary: z.string().trim().min(3).max(200).optional(),
  assigneeAccountId: z.string().trim().min(1).optional(),
});

export type CreateMitigationTaskParams = z.input<typeof inputs>;

export interface CreateMitigationTaskResult {
  ok: boolean;
  issueKey: string;
  issueUrl: string;
  linkedEpic?: string;
  riskId: string;
  summary: string;
}

export async function handler(params: CreateMitigationTaskParams): Promise<CreateMitigationTaskResult> {
  const { riskId, projectKey, summary, assigneeAccountId } = inputs.parse(params);
  const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
  const targetRisk = resolved?.snapshot.risks.find(
    (risk) => risk.id.toLowerCase() === riskId.toLowerCase(),
  );

  if (!resolved || !targetRisk) {
    throw new Error(`RISK_NOT_FOUND: Risk ${riskId} was not found in active snapshots.`);
  }

  const targetProject = normalizeProjectKey(resolved.source === 'live' ? resolved.snapshot.projectKey : projectKey || targetRisk.projectKey);
  if (!isValidProjectKey(targetProject)) {
    throw new Error(`INVALID_PROJECT: Invalid Jira project key "${targetProject}".`);
  }

  const taskSummary = summary || `[Risk Mitigation] ${targetRisk.title}`.slice(0, 200);
  const evidenceLines = targetRisk.evidence
    .slice(0, 5)
    .map((e) => {
      const safe = toSafeHttpsUrl(e.url);
      return safe ? `• ${e.title} (${safe})` : `• ${e.title}`;
    })
    .join('\n');

  const descriptionText = [
    `Created from Cross-Project Risk Radar for ${targetRisk.id.toUpperCase()} (${targetRisk.severity.toUpperCase()} · ${targetRisk.confidence}% confidence).`,
    '',
    targetRisk.description,
    '',
    'Cited Evidence:',
    evidenceLines || '• See Risk Radar dashboard for full snapshot details.',
  ].join('\n');

  const fields: Record<string, unknown> = {
    project: { key: targetProject },
    summary: taskSummary,
    issuetype: { name: 'Task' },
    labels: ['risk-radar', 'mitigation', targetRisk.category],
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: descriptionText }],
        },
      ],
    },
  };

  if (assigneeAccountId) {
    fields.assignee = { accountId: assigneeAccountId };
  }

  const createResponse = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });

  if (!createResponse.ok) {
    const body = await createResponse.text();
    throw new Error(`JIRA_CREATE_FAILED: HTTP ${createResponse.status}: ${body}`);
  }

  const created = (await createResponse.json()) as { key?: string };
  if (!created.key) {
    throw new Error('JIRA_CREATE_FAILED: Jira did not return a created issue key.');
  }

  const primaryEpic = targetRisk.affectedEpics.find((epicKey) => isValidIssueKey(epicKey));
  let linkedEpic: string | undefined;
  if (primaryEpic) {
    try {
      const linkResponse = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: { name: 'Relates' },
          inwardIssue: { key: created.key },
          outwardIssue: { key: primaryEpic },
        }),
      });
      if (linkResponse.ok) linkedEpic = primaryEpic;
      else console.warn(`Created ${created.key}, but Jira rejected the link to ${primaryEpic} (HTTP ${linkResponse.status}).`);
    } catch (linkError) {
      console.warn(`Created ${created.key}, but linking to ${primaryEpic} failed:`, linkError);
    }
  }

  const baseUrl = await fetchSiteBaseUrl().catch(() => DEFAULT_SITE_URL);
  const issueUrl = `${baseUrl.replace(/\/+$/, '')}/browse/${encodeURIComponent(created.key)}`;

  return {
    ok: true,
    issueKey: created.key,
    issueUrl,
    ...(linkedEpic ? { linkedEpic } : {}),
    riskId: targetRisk.id,
    summary: taskSummary,
  };
}
