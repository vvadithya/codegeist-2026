import type { WebTriggerRequest, WebTriggerResponse } from '@forge/api';
import { getConfiguredProjects } from '../../storage/riskConfig';
import { recomputeProject } from './nightlyRiskRecompute';

export async function handler(request: WebTriggerRequest): Promise<WebTriggerResponse> {
  try {
    const requested = request.queryParameters?.projectKey
      ?.flatMap((value) => value.split(','))
      .map((value) => value.trim().toUpperCase())
      .filter(Boolean);

    const projectKeys = requested && requested.length > 0 ? requested : await getConfiguredProjects();
    const results = [];

    for (const projectKey of projectKeys) {
      const outcome = await recomputeProject(projectKey, { forceFetch: true });
      console.log(
        `Manual sync ${outcome.projectKey}: ok=${outcome.ok}, risks=${outcome.riskCount}, readBack=${outcome.verifiedReadBack}, computedAt=${outcome.computedAt}`,
      );
      results.push({
        ok: outcome.ok,
        projectKey: outcome.projectKey,
        baseUrl: outcome.baseUrl,
        computedAt: outcome.computedAt,
        riskCount: outcome.riskCount,
        verifiedReadBack: outcome.verifiedReadBack,
        skippedOverwrite: outcome.skippedOverwrite ?? false,
        availability: outcome.availability,
        errors: outcome.errors,
        summary: outcome.snapshot?.summary ?? null,
        sampleRisks: (outcome.snapshot?.risks || []).slice(0, 5).map((risk) => ({
          id: risk.id,
          category: risk.category,
          severity: risk.severity,
          title: risk.title,
          evidence: risk.evidence.map((e) => ({ type: e.type, id: e.id, url: e.url })),
        })),
      });
    }

    const allOk = results.every((r) => r.ok);
    return {
      statusCode: allOk ? 200 : 207,
      headers: { 'Content-Type': ['application/json'] },
      body: JSON.stringify({ ok: allOk, results }, null, 2),
    };
  } catch (error) {
    console.error('Manual sync trigger failed:', error);
    return {
      statusCode: 500,
      headers: { 'Content-Type': ['application/json'] },
      body: JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
    };
  }
}
