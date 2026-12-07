import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendSpecSyncPatch,
  buildConfluenceStorageHtml,
  escapeConfluenceXhtml,
  publishRunbookDraft,
  publishSignedReleasePassport,
  stripHtmlToText,
} from './publishArtifacts';

const { kvRecords, entityRecords, userConfluenceMock, appJiraMock } = vi.hoisted(() => ({
  kvRecords: new Map<string, unknown>(),
  entityRecords: new Map<string, Map<string, unknown>>(),
  userConfluenceMock: vi.fn(),
  appJiraMock: vi.fn(),
}));

vi.mock('@forge/llm', () => ({
  chat: vi.fn().mockRejectedValue(new Error('offline test fallback')),
}));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key: string) => kvRecords.get(key),
    set: async (key: string, value: unknown) => {
      kvRecords.set(key, value);
    },
    entity: (name: string) => {
      let map = entityRecords.get(name);
      if (!map) {
        map = new Map<string, unknown>();
        entityRecords.set(name, map);
      }
      return {
        get: async (key: string) => map!.get(key),
        set: async (key: string, value: unknown) => {
          map!.set(key, value);
        },
        query: () => ({
          index: () => ({
            getMany: async () => ({
              results: Array.from(map!.entries()).map(([key, value]) => ({ key, value })),
              nextCursor: undefined,
            }),
          }),
        }),
      };
    },
  },
}));

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({
      requestJira: appJiraMock,
    }),
    asUser: () => ({
      requestConfluence: userConfluenceMock,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
}));

beforeEach(() => {
  kvRecords.clear();
  entityRecords.clear();
  userConfluenceMock.mockReset();
  appJiraMock.mockReset().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ baseUrl: 'https://one-atlas-glbw.atlassian.net' }),
  });
});

describe('publishArtifacts Confluence writers', () => {
  it('escapes XHTML safely and strips HTML cleanly', () => {
    const escaped = escapeConfluenceXhtml('A & B <tag> "quote"');
    expect(escaped).toBe('A &amp; B &lt;tag&gt; &quot;quote&quot;');

    const html = buildConfluenceStorageHtml([
      { heading: 'R01 & R02', paragraphs: ['Check <script>'], bullets: ['Item 1'] },
    ]);
    expect(html).toContain('<h2>R01 &amp; R02</h2>');
    expect(html).toContain('&lt;script&gt;');
    expect(stripHtmlToText('<p>Hello &amp; <b>world</b></p>')).toBe('Hello & world');
  });

  it('creates a Confluence runbook page via v2 and attaches runbook labels via v1', async () => {
    userConfluenceMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.includes('/wiki/api/v2/spaces')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ results: [{ id: '9001', key: 'MOBL' }] }),
        };
      }
      if (url.includes('/wiki/api/v2/pages') && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '777', _links: { webui: '/spaces/MOBL/pages/777' } }),
        };
      }
      if (url.includes('/wiki/rest/api/content/777/label')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      return { ok: false, status: 404, text: async () => 'Not found' };
    });

    const res = await publishRunbookDraft({ projectKey: 'MOBL' });
    expect(res.ok).toBe(true);
    expect(res.pageId).toBe('777');
    expect(res.url).toBe('https://one-atlas-glbw.atlassian.net/wiki/spaces/MOBL/pages/777');
    expect(
      userConfluenceMock.mock.calls.some((call) => String(call[0]).includes('/content/777/label')),
    ).toBe(true);
  });

  it('appends spec sync patches with version+1 and publishes SHA-256 signed Release Passports', async () => {
    userConfluenceMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.includes('/wiki/api/v2/pages/555')) {
        if (init?.method === 'PUT') {
          return { ok: true, status: 200, json: async () => ({ id: '555' }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '555',
            title: 'ADR-004',
            status: 'current',
            version: { number: 3 },
            body: { storage: { value: '<p>Old spec</p>' } },
          }),
        };
      }
      if (url.includes('/wiki/api/v2/spaces')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ results: [{ id: '9001', key: 'PLATFORM' }] }),
        };
      }
      if (url.includes('/wiki/api/v2/pages') && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: '888', _links: { webui: '/spaces/PLATFORM/pages/888' } }),
        };
      }
      if (url.includes('/label')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      return { ok: false, status: 404, text: async () => 'Not found' };
    });

    const syncRes = await appendSpecSyncPatch({
      contentId: '555',
      summary: 'Aligned with MOBL-5',
      patchLines: ['Updated endpoint contract'],
    });
    expect(syncRes).toEqual({ ok: true, pageId: '555', newVersion: 4 });

    const passportRes = await publishSignedReleasePassport({
      projectKey: 'PLATFORM',
      fixVersion: 'v2.4',
      actorAccountId: 'acc-lead',
    });
    expect(passportRes.ok).toBe(true);
    expect(passportRes.pageId).toBe('888');
    expect(passportRes.ledgerEntry.entryHash).toHaveLength(64);
    expect(passportRes.verification.valid).toBe(true);
  });

  it('does not persist a phantom ledger entry when Confluence fails, validates contentId, and uses _links.base fallback', async () => {
    await expect(
      appendSpecSyncPatch({
        contentId: '../bad',
        summary: 'Test',
        patchLines: [],
      }),
    ).rejects.toThrow('Invalid Confluence content ID');

    userConfluenceMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.includes('/wiki/api/v2/spaces')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ results: [{ id: '9001', key: 'MOBL' }] }),
        };
      }
      if (url.includes('/wiki/api/v2/pages') && init?.method === 'POST') {
        return { ok: false, status: 500, text: async () => 'Confluence down' };
      }
      return { ok: false, status: 404, text: async () => 'Not found' };
    });

    await expect(
      publishSignedReleasePassport({
        projectKey: 'PLATFORM',
        actorAccountId: 'acc-1',
      }),
    ).rejects.toThrow('HTTP 500');

    const ledgerMap = entityRecords.get('release-ledger');
    expect(ledgerMap ? ledgerMap.size : 0).toBe(0);

    appJiraMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    userConfluenceMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.includes('/wiki/api/v2/spaces')) {
        return { ok: true, status: 200, json: async () => ({ results: [{ id: '9001', key: 'MOBL' }] }) };
      }
      if (url.includes('/wiki/api/v2/pages') && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '909',
            _links: { base: 'https://fallback-site.atlassian.net/wiki', webui: '/spaces/MOBL/pages/909' },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const draft = await publishRunbookDraft({ projectKey: 'MOBL' });
    expect(draft.url).toBe('https://fallback-site.atlassian.net/wiki/spaces/MOBL/pages/909');
  });
});
