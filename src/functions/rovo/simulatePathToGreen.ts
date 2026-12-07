/**
 * @fileoverview Shared Rovo & MCP action (`simulate_path_to_green`).
 * Computes the shortest counterfactual sequence of fixes/descopes to reach SHIP (or CAUTION).
 */
import { z } from 'zod';
import { computeOptimalPathToGreen } from '../../risk/simulator';
import {
  listLiveProjectKeys,
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../../storage/liveSnapshots';
import { loadProjectSimulationContext } from '../../storage/orgGraph';
import type { PathToGreenPlan, ReleaseVerdict } from '../../types';

const inputs = z.object({
  projectKey: z.string().trim().min(1).optional(),
  targetVerdict: z.enum(['SHIP', 'CAUTION']).default('SHIP'),
});

export type SimulatePathToGreenParams = z.input<typeof inputs>;

export interface SimulatePathToGreenResult extends PathToGreenPlan {
  source: SnapshotSource;
  summaryText: string;
}

export async function handler(
  params: SimulatePathToGreenParams = {},
): Promise<SimulatePathToGreenResult> {
  const { projectKey, targetVerdict } = inputs.parse(params);
  const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });

  if (!resolved) {
    const liveKeys = await listLiveProjectKeys();
    const hint = liveKeys.length > 0 ? `Available live projects: ${liveKeys.join(', ')}.` : 'Try PLATFORM.';
    throw new Error(`INVALID_PROJECT: No risk data for ${projectKey}. ${hint}`);
  }

  const { snapshot, source } = resolved;
  const simContext = await loadProjectSimulationContext(snapshot.projectKey, source);
  const plan = await computeOptimalPathToGreen(simContext, targetVerdict as ReleaseVerdict, 4);

  const lines: string[] = [
    `**Path to ${plan.targetVerdict} for ${plan.projectKey}** (${source === 'live' ? 'Live data' : 'Sample data'})`,
    `Current: ${plan.baselineVerdict} (${plan.baselineScore}/100) → Projected: ${plan.projectedVerdict} (${plan.projectedScore}/100, +${plan.totalScoreDelta} pts)`,
  ];

  if (plan.steps.length === 0) {
    lines.push(
      plan.reachable
        ? `Project ${plan.projectKey} already satisfies ${plan.targetVerdict}.`
        : 'No single counterfactual interventions could improve the score further.',
    );
  } else {
    lines.push('', '**Recommended Minimal Unblock Sequence:**');
    plan.steps.forEach((step, idx) => {
      lines.push(
        `${idx + 1}. **${step.intervention.label}** → +${step.scoreDelta} pts (${step.projectedVerdict} ${step.projectedScore}/100 · clears ${step.clearedRiskIds.length} risks)`,
      );
    });
  }

  return {
    ...plan,
    source,
    summaryText: lines.join('\n'),
  };
}
