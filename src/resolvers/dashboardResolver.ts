/**
 * @fileoverview Forge UI Kit resolver for the Jira Project Page Risk Radar dashboard.
 * Serves viewer-scoped risk snapshots, on-demand sync, and per-user acknowledge/dismiss actions.
 */
import { makeResolver } from '@forge/resolver';
import { recomputeProject } from '../functions/triggers/nightlyRiskRecompute';
import { demoSnapshot } from '../risk/demoSnapshot';
import {
  resolveLiveOrSampleSnapshot,
  type SnapshotSource,
} from '../storage/liveSnapshots';
import { getAllRiskSnapshots } from '../storage/riskSnapshots';
import type { RiskSnapshot } from '../types';
import { acknowledgeRisk, applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

export type DashboardSnapshot = RiskSnapshot & { source: SnapshotSource };

function requireAccountId(accountId: unknown): string {
  if (typeof accountId !== 'string' || accountId.length === 0) {
    throw new Error('Sign in to manage dashboard risks.');
  }
  return accountId;
}

function extractProjectKey(context: unknown, payload?: { projectKey?: string }): string | undefined {
  const ext = (context as { extension?: { project?: { key?: unknown } } } | undefined)?.extension;
  if (typeof ext?.project?.key === 'string' && ext.project.key.trim().length > 0) {
    return ext.project.key.trim().toUpperCase();
  }
  if (typeof payload?.projectKey === 'string' && payload.projectKey.trim().length > 0) {
    return payload.projectKey.trim().toUpperCase();
  }
  return undefined;
}

function makeEmptySnapshot(projectKey: string): RiskSnapshot {
  return {
    projectKey,
    computedAt: new Date().toISOString(),
    risks: [],
    summary: {
      total: 0,
      bySeverity: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      byCategory: {
        orphaned_dependency: 0,
        stale_spec: 0,
        deployment_drift: 0,
        missing_runbook: 0,
        single_point_of_failure: 0,
        blocked_critical_path: 0,
        scope_creep: 0,
        untested_integration: 0,
      },
      trend: 'stable',
    },
  };
}

async function findRiskInSnapshots(
  riskId: string,
  projectKey?: string,
): Promise<{ id: string; status: string } | undefined> {
  if (projectKey) {
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });
    return resolved?.snapshot.risks.find((risk) => risk.id === riskId);
  }

  const allLive = await getAllRiskSnapshots();
  for (const snap of allLive) {
    const found = snap.risks.find((risk) => risk.id === riskId);
    if (found) return found;
  }

  return demoSnapshot.risks.find((risk) => risk.id === riskId);
}

export type DashboardFunctions = {
  getRiskSnapshot: () => DashboardSnapshot;
  syncProjectSnapshot: () => DashboardSnapshot;
  dismissRisk: (payload: { riskId: string; projectKey?: string }) => void;
  acknowledgeRisk: (payload: { riskId: string; projectKey?: string }) => void;
};

export const handler = makeResolver<DashboardFunctions>({
  getRiskSnapshot: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload as { projectKey?: string } | undefined);
    const resolved = await resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true });

    const snapshot = resolved?.snapshot ?? makeEmptySnapshot(projectKey || 'PLAT');
    const source: SnapshotSource = resolved ? resolved.source : 'live';
    const userScoped = await applyUserRiskActions(snapshot, accountId);

    return { ...userScoped, source };
  },
  syncProjectSnapshot: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload as { projectKey?: string } | undefined) ?? 'PLAT';
    const outcome = await recomputeProject(projectKey, { forceFetch: true });

    if (!outcome.ok || !outcome.snapshot) {
      throw new Error(outcome.errors.jira || `Failed to sync project ${projectKey}.`);
    }

    const userScoped = await applyUserRiskActions(outcome.snapshot, accountId);
    return { ...userScoped, source: 'live' };
  },
  dismissRisk: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    const target = await findRiskInSnapshots(payload.riskId, projectKey);
    if (!target) {
      throw new Error('Risk not found.');
    }
    return dismissRisk(accountId, payload.riskId);
  },
  acknowledgeRisk: async ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    const projectKey = extractProjectKey(context, payload);
    const target = await findRiskInSnapshots(payload.riskId, projectKey);
    if (!target || target.status !== 'open') {
      throw new Error('Only open risks can be acknowledged.');
    }
    return acknowledgeRisk(accountId, payload.riskId);
  },
});
