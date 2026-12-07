/**
 * @fileoverview Rovo Agent action (`audit_spec_drift`).
 * Audits a Confluence spec/ADR against active Jira epics using native @forge/llm (with deterministic fallback).
 */
import { z } from 'zod';
import { resolveLiveOrSampleSnapshot } from '../../storage/liveSnapshots';
import { loadMergedOrgGraph } from '../../storage/orgGraph';
import { auditSemanticSpecDrift } from '../ai/forgeLlmClient';
import { auditConfluencePageDrift } from '../confluence/publishArtifacts';

const inputs = z.object({
  contentId: z.string().trim().min(1).optional(),
  projectKey: z.string().trim().min(1).optional(),
});

export type AuditSpecDriftParams = z.input<typeof inputs>;

export interface AuditSpecDriftResponse {
  pageTitle: string;
  driftLevel: 'HIGH' | 'MEDIUM' | 'LOW';
  aiPowered: boolean;
  summary: string;
  mismatches: string[];
  suggestedPatchLines: string[];
  summaryText: string;
}

export async function handler(params: AuditSpecDriftParams = {}): Promise<AuditSpecDriftResponse> {
  const { contentId, projectKey } = inputs.parse(params);

  if (contentId) {
    try {
      const live = await auditConfluencePageDrift({ contentId, projectKey });
      return {
        pageTitle: live.pageTitle,
        driftLevel: live.audit.driftLevel,
        aiPowered: live.audit.aiPowered,
        summary: live.audit.summary,
        mismatches: live.audit.mismatches,
        suggestedPatchLines: live.audit.suggestedPatchLines,
        summaryText: [
          `**Semantic Spec Drift Audit: "${live.pageTitle}" (${live.audit.driftLevel})**`,
          live.audit.summary,
          '',
          ...live.audit.mismatches.map((m) => `- ${m}`),
        ].join('\n'),
      };
    } catch {
      // Fall back cleanly to snapshot-based stale spec audit when Confluence user context is unavailable.
    }
  }

  const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
  const snapshot = resolved?.snapshot;
  const staleRisk = snapshot?.risks.find((r) => r.category === 'stale_spec');
  const pageEvidence = staleRisk?.evidence.find((e) => e.type === 'confluence_page');
  const merged = await loadMergedOrgGraph(snapshot?.projectKey);

  const linkedEpics = merged.epics
    .filter((e) => !snapshot || e.key.startsWith(`${snapshot.projectKey}-`))
    .slice(0, 5)
    .map((e) => ({
      key: e.key,
      summary: e.summary,
      status: e.status,
      descriptionText: e.descriptionText,
    }));

  const pageTitle = pageEvidence?.title || `${snapshot?.projectKey || 'Project'} Architecture Spec`;
  const audit = await auditSemanticSpecDrift({
    pageTitle,
    pageText: pageEvidence?.excerpt || staleRisk?.description || 'Architecture spec snapshot context.',
    daysSinceUpdate: staleRisk ? 45 : 5,
    linkedEpics,
  });

  return {
    pageTitle,
    driftLevel: audit.driftLevel,
    aiPowered: audit.aiPowered,
    summary: audit.summary,
    mismatches: audit.mismatches,
    suggestedPatchLines: audit.suggestedPatchLines,
    summaryText: [
      `**Semantic Spec Drift Audit: "${pageTitle}" (${audit.driftLevel})**`,
      audit.summary,
      '',
      ...audit.mismatches.map((m) => `- ${m}`),
    ].join('\n'),
  };
}
