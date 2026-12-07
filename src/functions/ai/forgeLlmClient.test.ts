import { beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../fixtures/expected-risks.json';
import type { RiskSnapshot } from '../../types';
import {
  auditSemanticSpecDrift,
  draftMissingRunbookContent,
  extractLlmText,
  generateReleasePreMortem,
} from './forgeLlmClient';

const { chatMock } = vi.hoisted(() => ({ chatMock: vi.fn() }));

vi.mock('@forge/llm', () => ({
  chat: chatMock,
}));

beforeEach(() => {
  chatMock.mockReset();
});

describe('forgeLlmClient', () => {
  it('extracts both string and block-array content shapes cleanly', () => {
    expect(extractLlmText('hello')).toBe('hello');
    expect(
      extractLlmText([
        { type: 'text', text: '{"a":' },
        { type: 'text', text: '1}' },
      ]),
    ).toBe('{"a":1}');
  });

  it('uses native @forge/llm response when valid JSON is returned', async () => {
    chatMock.mockResolvedValueOnce({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: [
              {
                type: 'text',
                text: '```json\n{"headline":"Critical cutover risk in MOBL","failureModes":[{"title":"OAuth token failure","likelihood":"High","impact":"Checkout down","evidenceKeys":["MOBL-5","LEO-9"],"preventionAction":"Assign and resolve LEO-9"}]}\n```',
              },
            ],
          },
        },
      ],
    });

    const res = await generateReleasePreMortem({
      projectKey: 'MOBL',
      snapshot: fixture as RiskSnapshot,
    });

    expect(res.aiPowered).toBe(true);
    expect(res.headline).toBe('Critical cutover risk in MOBL');
    expect(res.failureModes[0].evidenceKeys).toEqual(['MOBL-5', 'LEO-9']);
  });

  it('falls back deterministically without throwing when @forge/llm fails', async () => {
    chatMock.mockRejectedValue(new Error('LLM quota exhausted'));

    const preMortem = await generateReleasePreMortem({
      projectKey: 'PLATFORM',
      snapshot: fixture as RiskSnapshot,
    });
    expect(preMortem.aiPowered).toBe(false);
    expect(preMortem.failureModes.length).toBeGreaterThan(0);

    const drift = await auditSemanticSpecDrift({
      pageTitle: 'ADR-004 Checkout',
      pageText: 'Uses legacy sync flow.',
      daysSinceUpdate: 90,
      linkedEpics: [{ key: 'MOBL-5', summary: 'Async Webhooks', status: 'In Progress' }],
    });
    expect(drift.aiPowered).toBe(false);
    expect(drift.driftLevel).toBe('HIGH');
    expect(drift.mismatches[0]).toContain('MOBL-5');

    const runbook = await draftMissingRunbookContent({
      projectKey: 'MOBL',
      epics: [],
      dependencies: [],
      teams: ['Mobile Core'],
    });
    expect(runbook.aiPowered).toBe(false);
    expect(runbook.sections.some((s) => s.bullets.some((b) => b.includes('Mobile Core')))).toBe(true);
  });
});
