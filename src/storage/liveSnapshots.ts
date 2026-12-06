import { demoSnapshot, getDemoSnapshot } from '../risk/demoSnapshot';
import type { RiskSnapshot } from '../types';
import { getAllRiskSnapshots, getRiskSnapshot } from './riskSnapshots';

export type SnapshotSource = 'live' | 'sample';

export interface ResolvedSnapshot {
  snapshot: RiskSnapshot;
  source: SnapshotSource;
}

export async function resolveLiveOrSampleSnapshot(
  projectKey?: string,
  options: { allowSampleFallback?: boolean } = {},
): Promise<ResolvedSnapshot | null> {
  const allowSampleFallback = options.allowSampleFallback !== false;
  const normalized = typeof projectKey === 'string' ? projectKey.trim().toUpperCase() : '';

  if (normalized) {
    const live = await getRiskSnapshot(normalized);
    if (live) {
      return { snapshot: live, source: 'live' };
    }

    if (normalized === 'PLATFORM') {
      const platLive = await getRiskSnapshot('PLAT');
      if (platLive) {
        return { snapshot: platLive, source: 'live' };
      }
    }

    if (allowSampleFallback) {
      const sample = getDemoSnapshot(normalized);
      if (sample) {
        return { snapshot: sample, source: 'sample' };
      }
    }

    return null;
  }

  const allLive = await getAllRiskSnapshots();
  if (allLive.length > 0) {
    const best = [...allLive].sort((a, b) => {
      const countDiff = (b.summary?.total ?? b.risks.length) - (a.summary?.total ?? a.risks.length);
      if (countDiff !== 0) return countDiff;
      return Date.parse(b.computedAt) - Date.parse(a.computedAt);
    })[0];
    return { snapshot: best, source: 'live' };
  }

  return allowSampleFallback ? { snapshot: demoSnapshot, source: 'sample' } : null;
}

export async function listLiveProjectKeys(): Promise<string[]> {
  const snapshots = await getAllRiskSnapshots();
  return Array.from(new Set(snapshots.map((s) => s.projectKey))).sort();
}
