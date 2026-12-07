/**
 * @fileoverview User-confirmed Self-Healing Confluence Writers (`api.asUser().requestConfluence`).
 * Publishes Runbook Drafts, appends Semantic Spec Sync patches, and issues SHA-256 signed Release Passports.
 */
import api, { route } from '@forge/api';
import { computeReleaseReadiness } from '../../risk/readiness';
import { computeOptimalPathToGreen } from '../../risk/simulator';
import { resolveLiveOrSampleSnapshot } from '../../storage/liveSnapshots';
import { loadMergedOrgGraph, loadProjectSimulationContext } from '../../storage/orgGraph';
import {
  getProjectLedger,
  persistLedgerEntry,
  prepareLedgerEntry,
  verifyLedgerChain,
} from '../../storage/releaseLedger';
import { getProjectMappings } from '../../storage/riskConfig';
import type { LedgerVerificationResult, ReleaseLedgerEntry } from '../../types';
import {
  auditSemanticSpecDrift,
  draftMissingRunbookContent,
  draftReleasePassportSummary,
  type SemanticSpecDriftResult,
} from '../ai/forgeLlmClient';
import { fetchSiteBaseUrl } from '../ingestion/scheduledFetch';
import { normalizeProjectKey } from '../ingestion/shared';

function assertValidConfluenceContentId(contentId: string): string {
  const trimmed = String(contentId || '').trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid Confluence content ID: ${contentId}`);
  }
  return trimmed;
}

function buildConfluencePageUrl(params: {
  linkBase?: string;
  siteBaseUrl: string;
  webui?: string;
  spaceKey: string;
  pageId: string;
}): string {
  const fallbackWebui = `/spaces/${encodeURIComponent(params.spaceKey)}/pages/${params.pageId}`;
  const rawWebui = params.webui || fallbackWebui;
  const normalizedWebui = rawWebui.startsWith('/') ? rawWebui : `/${rawWebui}`;
  const baseCandidate = (params.linkBase || params.siteBaseUrl || '').trim().replace(/\/+$/, '');
  if (!baseCandidate) {
    return normalizedWebui;
  }
  if (baseCandidate.endsWith('/wiki') || normalizedWebui.startsWith('/wiki/')) {
    return `${baseCandidate}${normalizedWebui}`;
  }
  return `${baseCandidate}/wiki${normalizedWebui}`;
}

/**
 * Escapes text strictly for Confluence Storage XHTML (`&`, `<`, `>`, `"`, `'`).
 */
export function escapeConfluenceXhtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips HTML/XHTML tags from Confluence storage format into bounded plain text for semantic diffing.
 */
export function stripHtmlToText(html: string, maxLength = 6000): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function buildConfluenceStorageHtml(
  sections: Array<{ heading: string; paragraphs?: string[]; bullets?: string[] }>,
): string {
  return sections
    .map((sec) => {
      const parts: string[] = [`<h2>${escapeConfluenceXhtml(sec.heading)}</h2>`];
      for (const p of sec.paragraphs || []) {
        parts.push(`<p>${escapeConfluenceXhtml(p)}</p>`);
      }
      if (sec.bullets && sec.bullets.length > 0) {
        const items = sec.bullets.map((b) => `<li>${escapeConfluenceXhtml(b)}</li>`).join('');
        parts.push(`<ul>${items}</ul>`);
      }
      return parts.join('');
    })
    .join('');
}

function getUserConfluenceRequester() {
  const userApi = typeof api?.asUser === 'function' ? api.asUser() : undefined;
  const requester =
    userApi && 'requestConfluence' in userApi
      ? (userApi as { requestConfluence?: typeof userApi.requestJira }).requestConfluence
      : undefined;
  if (!userApi || typeof requester !== 'function') {
    throw new Error('Confluence user API is unavailable in this execution context.');
  }
  return { userApi, requester };
}

export async function resolveConfluenceSpaceId(preferredKeys: string[]): Promise<{
  spaceId: string;
  spaceKey: string;
}> {
  const { userApi, requester } = getUserConfluenceRequester();
  const res = await requester.call(userApi, route`/wiki/api/v2/spaces?limit=50`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to list Confluence spaces (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    results?: Array<{ id?: string | number; key?: string }>;
  };
  const spaces = (data.results || []).filter((s) => Boolean(s.id && s.key));
  if (spaces.length === 0) {
    throw new Error('No accessible Confluence spaces found.');
  }

  const desired = preferredKeys.map((k) => k.trim().toUpperCase()).filter(Boolean);
  for (const key of desired) {
    const match = spaces.find((s) => (s.key || '').toUpperCase() === key);
    if (match) {
      return { spaceId: String(match.id), spaceKey: String(match.key) };
    }
  }
  return { spaceId: String(spaces[0].id), spaceKey: String(spaces[0].key) };
}

export async function attachConfluenceLabels(pageId: string, labels: string[]): Promise<void> {
  if (labels.length === 0) return;
  const { userApi, requester } = getUserConfluenceRequester();
  const res = await requester.call(userApi, route`/wiki/rest/api/content/${pageId}/label`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(labels.map((name) => ({ prefix: 'global', name }))),
  });
  if (!res.ok) {
    const text = await res.text();
    console.warn(`Confluence label attach failed (HTTP ${res.status}): ${text}`);
  }
}

export async function auditConfluencePageDrift(params: {
  contentId: string;
  projectKey?: string;
}): Promise<{
  pageId: string;
  pageTitle: string;
  versionNumber: number;
  daysSinceUpdate?: number;
  audit: SemanticSpecDriftResult;
}> {
  const validatedId = assertValidConfluenceContentId(params.contentId);
  const { userApi, requester } = getUserConfluenceRequester();
  const res = await requester.call(
    userApi,
    route`/wiki/api/v2/pages/${validatedId}?body-format=storage`,
    { headers: { Accept: 'application/json' } },
  );
  if (!res.ok) {
    throw new Error(`Failed to load Confluence page ${params.contentId} (HTTP ${res.status}).`);
  }
  const page = (await res.json()) as {
    id?: string;
    title?: string;
    version?: { number?: number; createdAt?: string };
    body?: { storage?: { value?: string } };
  };
  const pageTitle = page.title || `Page ${params.contentId}`;
  const pageText = stripHtmlToText(page.body?.storage?.value || '');
  const createdAt = page.version?.createdAt;
  const daysSinceUpdate =
    createdAt && Number.isFinite(Date.parse(createdAt))
      ? Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 86_400_000))
      : undefined;

  const merged = await loadMergedOrgGraph(params.projectKey);
  const linkedEpics = merged.epics
    .filter((e) => !params.projectKey || e.key.startsWith(`${normalizeProjectKey(params.projectKey)}-`))
    .slice(0, 6)
    .map((e) => ({
      key: e.key,
      summary: e.summary,
      status: e.status,
      descriptionText: e.descriptionText,
    }));

  const audit = await auditSemanticSpecDrift({
    pageTitle,
    pageText,
    daysSinceUpdate,
    linkedEpics,
  });

  return {
    pageId: String(page.id || params.contentId),
    pageTitle,
    versionNumber: page.version?.number || 1,
    daysSinceUpdate,
    audit,
  };
}

export async function appendSpecSyncPatch(params: {
  contentId: string;
  summary: string;
  patchLines: string[];
}): Promise<{ ok: boolean; pageId: string; newVersion: number }> {
  const validatedId = assertValidConfluenceContentId(params.contentId);
  const { userApi, requester } = getUserConfluenceRequester();
  const getRes = await requester.call(
    userApi,
    route`/wiki/api/v2/pages/${validatedId}?body-format=storage`,
    { headers: { Accept: 'application/json' } },
  );
  if (!getRes.ok) {
    throw new Error(`Failed to read Confluence page ${validatedId} (HTTP ${getRes.status}).`);
  }
  const page = (await getRes.json()) as {
    title?: string;
    status?: string;
    version?: { number?: number };
    body?: { storage?: { value?: string } };
  };

  const currentVersion = page.version?.number || 1;
  const existingBody = page.body?.storage?.value || '';
  const patchHtml =
    '<hr/>' +
    buildConfluenceStorageHtml([
      {
        heading: `Risk Radar Spec Sync Update (${new Date().toISOString().slice(0, 10)})`,
        paragraphs: [params.summary],
        bullets: params.patchLines,
      },
    ]);

  const putRes = await requester.call(userApi, route`/wiki/api/v2/pages/${validatedId}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: validatedId,
      status: page.status || 'current',
      title: page.title || `Page ${validatedId}`,
      body: {
        representation: 'storage',
        value: `${existingBody}${patchHtml}`,
      },
      version: {
        number: currentVersion + 1,
        message: 'Synced by Cross-Project Risk Radar',
      },
    }),
  });

  if (putRes.status === 409) {
    throw new Error('Confluence page was modified concurrently (HTTP 409). Refresh and retry.');
  }
  if (!putRes.ok) {
    const text = await putRes.text();
    throw new Error(`Failed to update Confluence page (HTTP ${putRes.status}): ${text}`);
  }

  return { ok: true, pageId: validatedId, newVersion: currentVersion + 1 };
}

export async function publishRunbookDraft(params: {
  projectKey: string;
  spaceKey?: string;
}): Promise<{ ok: boolean; pageId: string; title: string; url: string; aiPowered: boolean }> {
  const projectKey = normalizeProjectKey(params.projectKey);
  const [mappings, resolved, merged, baseUrl] = await Promise.all([
    getProjectMappings(),
    resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true }),
    loadMergedOrgGraph(projectKey),
    fetchSiteBaseUrl(),
  ]);

  const mapping = mappings.find((m) => normalizeProjectKey(m.projectKey) === projectKey);
  const preferredSpaces = [
    ...(params.spaceKey ? [params.spaceKey] : []),
    ...(mapping?.spaceKeys || []),
    projectKey,
    'ARCH',
  ];
  const { spaceId, spaceKey } = await resolveConfluenceSpaceId(preferredSpaces);

  const projectEpics = merged.epics.filter((e) => e.key.startsWith(`${projectKey}-`));
  const projectEdges = merged.graphEdges.filter(
    (e) =>
      e.source.projectKey.toUpperCase() === projectKey ||
      e.target.projectKey.toUpperCase() === projectKey,
  );
  const teams = (resolved?.snapshot.teamworkGraph?.teams || []).map((t) => t.displayName);

  const draft = await draftMissingRunbookContent({
    projectKey,
    epics: projectEpics,
    dependencies: projectEdges,
    teams,
  });

  const uniqueTitle = `${draft.title} (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`;
  const bodyHtml = buildConfluenceStorageHtml(draft.sections);
  const { userApi, requester } = getUserConfluenceRequester();
  const createRes = await requester.call(userApi, route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId,
      status: 'current',
      title: uniqueTitle,
      body: { representation: 'storage', value: bodyHtml },
    }),
  });

  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`Failed to create Confluence runbook (HTTP ${createRes.status}): ${text}`);
  }

  const created = (await createRes.json()) as {
    id?: string;
    _links?: { webui?: string; base?: string };
  };
  const pageId = String(created.id || '');
  if (pageId) {
    await attachConfluenceLabels(pageId, ['runbook', 'risk-radar']);
  }
  const url = buildConfluencePageUrl({
    linkBase: created._links?.base,
    siteBaseUrl: baseUrl,
    webui: created._links?.webui,
    spaceKey,
    pageId,
  });

  return {
    ok: true,
    pageId,
    title: uniqueTitle,
    url,
    aiPowered: draft.aiPowered,
  };
}

export async function publishSignedReleasePassport(params: {
  projectKey: string;
  fixVersion?: string;
  justification?: string;
  spaceKey?: string;
  actorAccountId: string;
}): Promise<{
  ok: boolean;
  pageId: string;
  title: string;
  url: string;
  ledgerEntry: ReleaseLedgerEntry;
  verification: LedgerVerificationResult;
  aiPowered: boolean;
}> {
  const projectKey = normalizeProjectKey(params.projectKey);
  const fixVersion = (params.fixVersion || 'current').trim();
  const [mappings, resolved, baseUrl] = await Promise.all([
    getProjectMappings(),
    resolveLiveOrSampleSnapshot(projectKey, { allowSampleFallback: true }),
    fetchSiteBaseUrl(),
  ]);

  if (!resolved) {
    throw new Error(`Sync project ${projectKey} before publishing a release passport.`);
  }

  const { snapshot, source } = resolved;
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const simCtx = await loadProjectSimulationContext(snapshot.projectKey, source);
  const optimalPlan = await computeOptimalPathToGreen(simCtx, 'SHIP', 4);
  const blockingRiskIds = snapshot.risks
    .filter((r) => r.severity === 'critical' || r.severity === 'high')
    .slice(0, 10)
    .map((r) => r.id);

  const preferredSpaces = [
    ...(params.spaceKey ? [params.spaceKey] : []),
    ...(mappings.find((m) => normalizeProjectKey(m.projectKey) === projectKey)?.spaceKeys || []),
    projectKey,
    'ARCH',
  ];
  const { spaceId, spaceKey } = await resolveConfluenceSpaceId(preferredSpaces);

  const ledgerEntry = await prepareLedgerEntry({
    projectKey: snapshot.projectKey,
    eventType: 'RELEASE_PASSPORT',
    score: readiness.score,
    verdict: readiness.verdict,
    actorAccountId: params.actorAccountId,
    fixVersion,
    justification:
      params.justification?.trim() ||
      `Signed Release Passport (${readiness.verdict} ${readiness.score}/100) published to Confluence.`,
    blockingRiskIds,
  });

  const draft = await draftReleasePassportSummary({
    projectKey: snapshot.projectKey,
    fixVersion,
    snapshot,
    optimalPlan,
    ledgerHash: ledgerEntry.entryHash,
  });

  const title = `${source === 'sample' ? '[Sample] ' : ''}${snapshot.projectKey} Release Passport (${fixVersion}) · ${readiness.verdict} ${readiness.score}/100 · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  const bodyHtml = buildConfluenceStorageHtml([
    {
      heading: `Release Readiness Verdict: ${readiness.verdict} (${readiness.score}/100)`,
      paragraphs: [`Snapshot source: ${source}.`, draft.executiveSummary],
      bullets: draft.keyChecks,
    },
    {
      heading: 'Cryptographic Audit Fingerprint',
      bullets: [
        `Ledger Entry ID: ${ledgerEntry.id}`,
        `SHA-256 Digest: ${ledgerEntry.entryHash}`,
        `Previous Chain Hash: ${ledgerEntry.prevHash}`,
        `Recorded Timestamp: ${ledgerEntry.timestamp}`,
      ],
    },
  ]);

  const { userApi, requester } = getUserConfluenceRequester();
  const createRes = await requester.call(userApi, route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      spaceId,
      status: 'current',
      title,
      body: { representation: 'storage', value: bodyHtml },
    }),
  });

  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`Failed to publish Release Passport (HTTP ${createRes.status}): ${text}`);
  }

  const created = (await createRes.json()) as {
    id?: string;
    _links?: { webui?: string; base?: string };
  };
  const pageId = String(created.id || '');
  if (pageId) {
    await attachConfluenceLabels(pageId, ['risk-radar-passport', 'release-readiness']);
  }

  const url = buildConfluencePageUrl({
    linkBase: created._links?.base,
    siteBaseUrl: baseUrl,
    webui: created._links?.webui,
    spaceKey,
    pageId,
  });
  let savedLedgerEntry: ReleaseLedgerEntry;
  try {
    savedLedgerEntry = await persistLedgerEntry(ledgerEntry);
  } catch (error) {
    throw new Error(`Confluence created ${url}, but Risk Radar could not commit its audit entry.`, { cause: error });
  }
  const allEntries = await getProjectLedger(snapshot.projectKey, 25);
  const verification = verifyLedgerChain(allEntries);

  return {
    ok: true,
    pageId,
    title,
    url,
    ledgerEntry: savedLedgerEntry,
    verification,
    aiPowered: draft.aiPowered,
  };
}
