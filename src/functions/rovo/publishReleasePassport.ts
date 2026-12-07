/**
 * @fileoverview Human-confirmed Rovo CREATE action (`publish_release_passport`).
 * Publishes either a SHA-256 signed Go/No-Go Release Passport or a Production Runbook Draft to Confluence.
 */
import { z } from 'zod';
import { publishRunbookDraft, publishSignedReleasePassport } from '../confluence/publishArtifacts';

const inputs = z.object({
  projectKey: z.string().trim().min(1),
  mode: z.enum(['passport', 'runbook']).default('passport'),
  fixVersion: z.string().trim().optional(),
  spaceKey: z.string().trim().optional(),
  justification: z.string().trim().optional(),
});

export type PublishPassportParams = z.input<typeof inputs>;

export interface PublishPassportActionResult {
  ok: boolean;
  mode: 'passport' | 'runbook';
  pageId: string;
  title: string;
  url: string;
  entryHash?: string;
  summaryText: string;
}

export async function handler(params: PublishPassportParams): Promise<PublishPassportActionResult> {
  const parsed = inputs.parse(params);

  if (parsed.mode === 'runbook') {
    const res = await publishRunbookDraft({
      projectKey: parsed.projectKey,
      spaceKey: parsed.spaceKey,
    });
    return {
      ok: res.ok,
      mode: 'runbook',
      pageId: res.pageId,
      title: res.title,
      url: res.url,
      summaryText: `Published Confluence Runbook [${res.title}](${res.url}) tagged with \`runbook\` label.`,
    };
  }

  const res = await publishSignedReleasePassport({
    projectKey: parsed.projectKey,
    fixVersion: parsed.fixVersion,
    justification: parsed.justification,
    spaceKey: parsed.spaceKey,
    actorAccountId: 'rovo-user',
  });

  return {
    ok: res.ok,
    mode: 'passport',
    pageId: res.pageId,
    title: res.title,
    url: res.url,
    entryHash: res.ledgerEntry.entryHash,
    summaryText: `Published signed Release Passport [${res.title}](${res.url}) · SHA-256: \`${res.ledgerEntry.entryHash.slice(0, 16)}\` (Chain valid: ${res.verification.valid}).`,
  };
}
