/**
 * @fileoverview SHA-256 Hash-Chained Release Governance Ledger stored in Forge Entity Storage.
 * Records immutable Break-Glass overrides, blocked gate audits, and signed Release Passports.
 */
import { createHash, randomUUID } from 'node:crypto';
import { kvs } from '@forge/kvs';
import type {
  LedgerVerificationResult,
  ReleaseLedgerEntry,
  ReleaseLedgerEventType,
  ReleaseVerdict,
} from '../types';

const ENTITY_KEY = 'release-ledger';
const INDEX_BY_PROJECT = 'by-project';
export const GENESIS_HASH = 'GENESIS';

class LedgerAppendConflict extends Error {}

function successorKey(projectKey: string, prevHash: string): string {
  return `next:${projectKey}:${prevHash}`;
}

export interface AppendLedgerInput {
  projectKey: string;
  eventType: ReleaseLedgerEventType;
  score: number;
  verdict: ReleaseVerdict;
  actorAccountId?: string;
  issueKey?: string;
  fixVersion?: string;
  justification?: string;
  confluencePageUrl?: string;
  blockingRiskIds?: string[];
  timestamp?: string;
}

function normalizeProjectKey(projectKey: string): string {
  return projectKey.trim().toUpperCase();
}

/**
 * Computes a deterministic SHA-256 hex digest over all canonical fields of a ledger entry.
 */
export function computeEntryHash(entry: Omit<ReleaseLedgerEntry, 'entryHash'>): string {
  const canonical = JSON.stringify({
    id: entry.id,
    projectKey: entry.projectKey,
    eventType: entry.eventType,
    timestamp: entry.timestamp,
    score: entry.score,
    verdict: entry.verdict,
    actorAccountId: entry.actorAccountId,
    issueKey: entry.issueKey,
    fixVersion: entry.fixVersion,
    justification: entry.justification,
    confluencePageUrl: entry.confluencePageUrl,
    blockingRiskIds: [...entry.blockingRiskIds],
    prevHash: entry.prevHash,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Queries all ledger entries for a project, ordered chronologically (oldest -> newest).
 */
export async function getProjectLedger(
  projectKey: string,
  limit = 25,
): Promise<ReleaseLedgerEntry[]> {
  const normalized = normalizeProjectKey(projectKey);
  const entity = kvs.entity<ReleaseLedgerEntry>(ENTITY_KEY);
  const query = entity.query().index(INDEX_BY_PROJECT, { partition: [normalized] });
  const entries: ReleaseLedgerEntry[] = [];
  let cursor: string | undefined;

  do {
    const page = await (cursor ? query.cursor(cursor) : query).getMany();
    entries.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);

  entries.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id));

  // The index is eventually consistent. Read any newly committed successors by key.
  for (;;) {
    const last = entries.at(-1);
    const previousHash = last?.entryHash ?? GENESIS_HASH;
    const next = await entity.get(successorKey(normalized, previousHash));
    if (!next) break;
    if (next.prevHash !== previousHash || next.projectKey !== normalized ||
        !Number.isFinite(Date.parse(next.timestamp)) ||
        (last && Date.parse(next.timestamp) <= Date.parse(last.timestamp))) {
      throw new Error(`Invalid release ledger successor for ${normalized}.`);
    }
    entries.push(next);
  }
  return entries.slice(-Math.max(1, limit));
}

/**
 * Builds and hashes a SHA-256 governance ledger entry without writing to storage yet.
 * Useful when writing external artifacts (e.g. Confluence) before committing the entry.
 */
export async function prepareLedgerEntry(input: AppendLedgerInput): Promise<ReleaseLedgerEntry> {
  const projectKey = normalizeProjectKey(input.projectKey);
  const [last] = await getProjectLedger(projectKey, 1);
  const prevHash = last?.entryHash ?? GENESIS_HASH;
  const lastTs = last ? Date.parse(last.timestamp) : -Infinity;
  const requestedTs = input.timestamp ? Date.parse(input.timestamp) : Date.now();
  const timestamp = new Date(Math.max(Number.isFinite(requestedTs) ? requestedTs : Date.now(), lastTs + 1)).toISOString();
  const id = `${projectKey}-${Date.now()}-${randomUUID().slice(0, 8)}`;

  const unsigned: Omit<ReleaseLedgerEntry, 'entryHash'> = {
    id,
    projectKey,
    eventType: input.eventType,
    timestamp,
    score: Math.round(input.score),
    verdict: input.verdict,
    actorAccountId: input.actorAccountId || 'system',
    issueKey: (input.issueKey || '').trim().toUpperCase(),
    fixVersion: (input.fixVersion || '').trim(),
    justification: (input.justification || '').trim().slice(0, 500),
    confluencePageUrl: (input.confluencePageUrl || '').trim(),
    blockingRiskIds: [...(input.blockingRiskIds || [])].slice(0, 20),
    prevHash,
  };

  return {
    ...unsigned,
    entryHash: computeEntryHash(unsigned),
  };
}

/**
 * Persists a prepared ledger entry into Forge Entity Storage.
 */
export async function persistLedgerEntry(entry: ReleaseLedgerEntry): Promise<ReleaseLedgerEntry> {
  const entity = kvs.entity<ReleaseLedgerEntry>(ENTITY_KEY);
  const key = successorKey(entry.projectKey, entry.prevHash);
  try {
    // One atomic write per predecessor keeps simultaneous invocations from forking the chain.
    await entity.set(key, entry, { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (error) {
    const existing = await entity.get(key);
    if (existing?.entryHash === entry.entryHash) return existing;
    if (existing) throw new LedgerAppendConflict(`The release ledger for ${entry.projectKey} advanced during this write.`);
    throw error;
  }
  return entry;
}

/**
 * Appends a new SHA-256 hash-chained governance event to the project's release ledger.
 */
export async function appendLedgerEntry(input: AppendLedgerInput): Promise<ReleaseLedgerEntry> {
  for (let attempt = 0; ; attempt++) {
    const entry = await prepareLedgerEntry(input);
    try {
      return await persistLedgerEntry(entry);
    } catch (error) {
      if (!(error instanceof LedgerAppendConflict) || attempt >= 3) throw error;
    }
  }
}

/**
 * Verifies every prevHash link and SHA-256 digest across a chronological list of ledger entries.
 */
export function verifyLedgerChain(entries: ReleaseLedgerEntry[]): LedgerVerificationResult {
  if (entries.length === 0) {
    return { valid: true, checkedCount: 0 };
  }

  const ordered = [...entries].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id),
  );

  for (let i = 0; i < ordered.length; i++) {
    const current = ordered[i];
    if (i > 0 && current.prevHash !== ordered[i - 1].entryHash) {
      return { valid: false, checkedCount: i + 1, brokenAtId: current.id };
    }
    const { entryHash, ...unsigned } = current;
    const expectedHash = computeEntryHash(unsigned);
    if (entryHash !== expectedHash) {
      return { valid: false, checkedCount: i + 1, brokenAtId: current.id };
    }
  }

  return { valid: true, checkedCount: ordered.length };
}
