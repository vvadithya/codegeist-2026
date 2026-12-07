import { describe, expect, it } from 'vitest';
import { discoverShadowDependencies, extractAdfText } from './shadowDependencies';
import type { ConfluencePage, GraphDependencyEdge, JiraEpic } from '../types';

describe('extractAdfText', () => {
  it('extracts plain text and inline Smart Link URLs from Jira ADF JSON', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Waiting on OAuth endpoint from' },
            {
              type: 'inlineCard',
              attrs: { url: 'https://site.atlassian.net/browse/PLAT-42' },
            },
            { type: 'text', text: 'using UTF-8 and SHA-256.' },
          ],
        },
      ],
    };

    const text = extractAdfText(adf);
    expect(text).toContain('Waiting on OAuth endpoint from');
    expect(text).toContain('https://site.atlassian.net/browse/PLAT-42');
    expect(text).toContain('UTF-8');
  });

  it('handles strings and nullish inputs safely', () => {
    expect(extractAdfText(null)).toBe('');
    expect(extractAdfText(undefined)).toBe('');
    expect(extractAdfText('  Plain text description  ')).toBe('Plain text description');
  });
});

describe('discoverShadowDependencies', () => {
  const baseEpics: JiraEpic[] = [
    {
      key: 'MOBL-5',
      summary: 'Checkout launch',
      status: 'In Progress',
      fixVersions: ['v2.4'],
      updated: '2026-12-06T12:00:00Z',
      descriptionText:
        'Blocked until PLAT-42 ships and UTF-8 / SHA-256 / ADR-004 checks pass. Also mentions HTTP-404.',
      customFields: {},
    },
    {
      key: 'MOBL-8',
      summary: 'Already explicitly linked item',
      status: 'In Progress',
      fixVersions: ['v2.4'],
      updated: '2026-12-06T12:00:00Z',
      descriptionText: 'Depends on SECOPS-3',
      customFields: {},
    },
  ];

  const pages: ConfluencePage[] = [
    {
      id: '9001',
      title: 'ADR-004 Payment Gateway',
      spaceKey: 'ARCH',
      version: 3,
      updatedAt: '2026-12-05T10:00:00Z',
      labels: ['adr'],
      excerpt: 'Integrates MOBL-5 with LEO-9 billing ledger.',
      url: 'https://site.atlassian.net/wiki/spaces/ARCH/pages/9001',
    },
  ];

  it('discovers unlinked cross-project dependencies while rejecting false-positive tokens like UTF-8 and SHA-256', () => {
    const existingEdges: GraphDependencyEdge[] = [
      {
        source: { type: 'issue', id: 'MOBL-8', projectKey: 'MOBL' },
        target: { type: 'issue', id: 'SECOPS-3', projectKey: 'SECOPS' },
        relationship: 'depends_on',
        createdAt: '2026-12-01T00:00:00Z',
        origin: 'explicit',
      },
    ];

    const shadows = discoverShadowDependencies({
      projectKey: 'MOBL',
      epics: baseEpics,
      pages,
      knownProjectKeys: ['MOBL', 'PLAT', 'SECOPS', 'LEO'],
      existingEdges,
    });

    const targets = shadows.map((s) => `${s.source.id}->${s.target.id}`);
    expect(targets).toContain('MOBL-5->PLAT-42');
    expect(targets).toContain('MOBL-5->LEO-9');
    expect(targets).not.toContain('MOBL-8->SECOPS-3');
    expect(targets.some((t) => t.includes('UTF-8') || t.includes('SHA-256') || t.includes('ADR-004'))).toBe(false);
    expect(shadows.every((s) => s.origin === 'shadow' && Boolean(s.evidenceExcerpt))).toBe(true);
  });
});
