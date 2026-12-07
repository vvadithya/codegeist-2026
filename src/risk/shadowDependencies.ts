/**
 * @fileoverview Pure-TypeScript Shadow Dependency ("Dark Matter") Discovery Engine.
 * Detects unlinked cross-project dependencies in Jira ADF descriptions, Smart Links,
 * and shared Confluence specifications without false positives on non-Jira tokens.
 */
import type { ConfluencePage, GraphDependencyEdge, JiraEpic } from '../types';

const ISSUE_KEY_PATTERN = /\b([A-Z][A-Z0-9_]{1,9}-\d+)\b/g;
const MAX_ADF_TEXT_LENGTH = 2500;
const MAX_SHADOW_EDGES = 40;

/**
 * Recursively extracts plain text and inline Smart Link URLs from a Jira REST v3 ADF document
 * or plain-string description.
 */
export function extractAdfText(adf: unknown, maxLength = MAX_ADF_TEXT_LENGTH): string {
  if (!adf) return '';
  if (typeof adf === 'string') return adf.slice(0, maxLength).trim();
  if (typeof adf !== 'object') return '';

  const parts: string[] = [];
  let currentLength = 0;

  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object' || currentLength >= maxLength) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
        if (currentLength >= maxLength) break;
      }
      return;
    }

    const record = node as {
      text?: unknown;
      attrs?: { url?: unknown; text?: unknown };
      content?: unknown;
    };

    if (typeof record.text === 'string' && record.text.trim()) {
      parts.push(record.text);
      currentLength += record.text.length + 1;
    }
    if (record.attrs && typeof record.attrs.url === 'string' && record.attrs.url.trim()) {
      parts.push(record.attrs.url);
      currentLength += record.attrs.url.length + 1;
    }
    if (record.attrs && typeof record.attrs.text === 'string' && record.attrs.text.trim()) {
      parts.push(record.attrs.text);
      currentLength += record.attrs.text.length + 1;
    }

    if (record.content) {
      visit(record.content);
    }
  };

  visit(adf);
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function extractKnownIssueKeys(text: string, knownProjects: Set<string>): string[] {
  if (!text) return [];
  const matches = new Set<string>();
  ISSUE_KEY_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ISSUE_KEY_PATTERN.exec(text)) !== null) {
    const issueKey = match[1].toUpperCase();
    const prefix = issueKey.split('-')[0];
    if (knownProjects.has(prefix)) {
      matches.add(issueKey);
    }
  }
  return Array.from(matches);
}

function pairKey(a: string, b: string): string {
  const upperA = a.toUpperCase();
  const upperB = b.toUpperCase();
  return upperA < upperB ? `${upperA}<->${upperB}` : `${upperB}<->${upperA}`;
}

export interface ShadowDependencyParams {
  projectKey: string;
  epics: JiraEpic[];
  pages: ConfluencePage[];
  knownProjectKeys: string[];
  existingEdges: GraphDependencyEdge[];
  now?: Date;
}

/**
 * Discovers unlinked cross-project ("shadow") dependencies from Jira text/ADF and shared Confluence pages.
 */
export function discoverShadowDependencies(params: ShadowDependencyParams): GraphDependencyEdge[] {
  const projectKey = params.projectKey.trim().toUpperCase();
  const knownProjects = new Set(
    [projectKey, ...params.knownProjectKeys]
      .map((k) => k.trim().toUpperCase())
      .filter(Boolean),
  );

  const existingPairs = new Set<string>();
  for (const edge of params.existingEdges) {
    if (edge.source.type === 'issue' && edge.target.type === 'issue') {
      existingPairs.add(pairKey(edge.source.id, edge.target.id));
    }
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const discovered: GraphDependencyEdge[] = [];

  // 1. Scan Jira issue summaries & ADF descriptions for unlinked cross-project references.
  for (const epic of params.epics) {
    if (discovered.length >= MAX_SHADOW_EDGES) break;
    const sourceKey = epic.key.trim().toUpperCase();
    const sourceProject = sourceKey.split('-')[0];
    if (sourceProject !== projectKey) continue;

    const text = `${epic.summary} ${epic.descriptionText || ''}`.trim();
    const referencedKeys = extractKnownIssueKeys(text, knownProjects);

    for (const targetKey of referencedKeys) {
      if (discovered.length >= MAX_SHADOW_EDGES) break;
      const targetProject = targetKey.split('-')[0];
      if (!targetProject || targetProject === sourceProject) continue;

      const pair = pairKey(sourceKey, targetKey);
      if (existingPairs.has(pair)) continue;
      existingPairs.add(pair);

      const snippet = (epic.descriptionText || epic.summary).slice(0, 140).trim();
      discovered.push({
        source: { type: 'issue', id: sourceKey, projectKey: sourceProject },
        target: { type: 'issue', id: targetKey, projectKey: targetProject },
        relationship: 'depends_on',
        createdAt: epic.updated || nowIso,
        origin: 'shadow',
        evidenceExcerpt: `Unlinked mention of ${targetKey} in ${sourceKey}: "${snippet}"`,
      });
    }
  }

  // 2. Scan Confluence pages that co-reference issues across `projectKey` and another known project.
  for (const page of params.pages) {
    if (discovered.length >= MAX_SHADOW_EDGES) break;
    const pageText = `${page.title} ${page.excerpt || ''}`.trim();
    const keysInPage = extractKnownIssueKeys(pageText, knownProjects);
    if (keysInPage.length < 2) continue;

    const localKeys = keysInPage.filter((k) => k.split('-')[0] === projectKey);
    const externalKeys = keysInPage.filter((k) => k.split('-')[0] !== projectKey);

    for (const localKey of localKeys) {
      for (const externalKey of externalKeys) {
        if (discovered.length >= MAX_SHADOW_EDGES) break;
        const pair = pairKey(localKey, externalKey);
        if (existingPairs.has(pair)) continue;
        existingPairs.add(pair);

        discovered.push({
          source: { type: 'issue', id: localKey, projectKey },
          target: { type: 'issue', id: externalKey, projectKey: externalKey.split('-')[0] },
          relationship: 'depends_on',
          createdAt: page.updatedAt || nowIso,
          origin: 'shadow',
          evidenceExcerpt: `Co-referenced with ${externalKey} in Confluence spec "${page.title}"`,
        });
      }
    }
  }

  return discovered;
}
