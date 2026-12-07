import { kvs } from '@forge/kvs';
import type { ReadinessHistoryPoint, RiskSnapshot } from '../types';

const ENTITY_KEY = 'risk-snapshots';
const INDEX_BY_PROJECT = 'by-project';
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_MAX_POINTS = 14;

function historyKey(projectKey: string): string {
  return `history:${normalizeProjectKey(projectKey)}`;
}

export async function getReadinessHistory(projectKey: string): Promise<ReadinessHistoryPoint[]> {
  try {
    const raw = (await kvs.get(historyKey(projectKey))) as ReadinessHistoryPoint[] | undefined;
    return Array.isArray(raw) ? raw : [];
  } catch (error) {
    console.error(`Failed to read readiness history for ${projectKey}:`, error);
    return [];
  }
}

export async function appendReadinessHistory(
  projectKey: string,
  point: ReadinessHistoryPoint,
): Promise<ReadinessHistoryPoint[]> {
  const current = await getReadinessHistory(projectKey);
  const next = [...current.filter((p) => p.computedAt !== point.computedAt), point]
    .sort((a, b) => Date.parse(a.computedAt) - Date.parse(b.computedAt))
    .slice(-HISTORY_MAX_POINTS);
  await kvs.set(historyKey(projectKey), next);
  return next;
}

function normalizeProjectKey(projectKey: string): string {
  return projectKey.trim().toUpperCase();
}

export async function getRiskSnapshot(projectKey: string): Promise<RiskSnapshot | null> {
  try {
    const key = normalizeProjectKey(projectKey);
    const entity = kvs.entity<RiskSnapshot>(ENTITY_KEY);
    const result = await entity.get(key);
    return result ?? null;
  } catch (error) {
    console.error(`Failed to get risk snapshot for ${projectKey}:`, error);
    return null;
  }
}

export async function setRiskSnapshot(snapshot: RiskSnapshot): Promise<void> {
  try {
    const key = normalizeProjectKey(snapshot.projectKey);
    const entity = kvs.entity<RiskSnapshot>(ENTITY_KEY);
    const payload: RiskSnapshot = {
      projectKey: key,
      computedAt: snapshot.computedAt,
      risks: snapshot.risks,
      summary: snapshot.summary,
      ...(snapshot.readiness !== undefined ? { readiness: snapshot.readiness } : {}),
      ...(snapshot.teamworkGraph !== undefined ? { teamworkGraph: snapshot.teamworkGraph } : {}),
      ...(snapshot.changeDelta !== undefined ? { changeDelta: snapshot.changeDelta } : {}),
    };
    await entity.set(key, payload);
  } catch (error) {
    console.error(`Failed to set risk snapshot for ${snapshot.projectKey}:`, error);
    throw error;
  }
}

export async function deleteRiskSnapshot(projectKey: string): Promise<void> {
  try {
    const key = normalizeProjectKey(projectKey);
    const entity = kvs.entity<RiskSnapshot>(ENTITY_KEY);
    await entity.delete(key);
  } catch (error) {
    console.error(`Failed to delete risk snapshot for ${projectKey}:`, error);
    throw error;
  }
}

export async function getAllRiskSnapshots(): Promise<RiskSnapshot[]> {
  try {
    const query = kvs.entity<RiskSnapshot>(ENTITY_KEY).query().index(INDEX_BY_PROJECT);
    const snapshots: RiskSnapshot[] = [];
    let cursor: string | undefined;

    do {
      const page = await (cursor ? query.cursor(cursor) : query).getMany();
      snapshots.push(...page.results.map((result) => result.value));
      cursor = page.nextCursor;
    } while (cursor);

    return snapshots;
  } catch (error) {
    console.error('Failed to get all risk snapshots:', error);
    return [];
  }
}

export async function cleanupStaleSnapshots(
  retentionDays = 30,
  nowMs = Date.now(),
): Promise<string[]> {
  const cutoffMs = nowMs - retentionDays * DAY_MS;
  const snapshots = await getAllRiskSnapshots();
  const deletedProjects: string[] = [];

  for (const snapshot of snapshots) {
    const computedMs = Date.parse(snapshot.computedAt);
    if (!Number.isNaN(computedMs) && computedMs < cutoffMs) {
      await deleteRiskSnapshot(snapshot.projectKey);
      deletedProjects.push(snapshot.projectKey);
    }
  }

  return deletedProjects;
}
