import { beforeEach, expect, it, vi } from 'vitest';
import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import epics from '../../resources/mocks/jira-epics.json';
import deployments from '../../resources/mocks/bitbucket-deployments.json';
import { computeRiskSnapshot } from '../risk/engine';
import type { BitbucketDeployment, RiskSnapshot } from '../types';
import { applyUserRiskActions, dismissRisk } from './dashboardRiskActions';
import { handler } from './dashboardResolver';

const { records } = vi.hoisted(() => ({ records: new Map<string, unknown>() }));

vi.mock('@forge/api', () => ({
  storage: {
    entity: (name: string) => ({
      get: async (key: string) => records.get(`${name}/${key}`),
      set: async (key: string, value: unknown) => { records.set(`${name}/${key}`, value); },
    }),
    get: async (key: string) => records.get(key),
    set: async (key: string, value: unknown) => { records.set(key, value); },
  },
}));

const risk = sampleSnapshot.risks[0];

function invoke(functionKey: string, accountId?: string, payload?: unknown) {
  return handler(
    { call: { functionKey, payload }, context: { accountId: 'untrusted-context' } },
    { principal: { accountId } },
  );
}

async function loadSnapshot(accountId: string) {
  return (await invoke('getRiskSnapshot', accountId)) as RiskSnapshot;
}

beforeEach(() => records.clear());

it('returns the sample snapshot and its evidence through the dashboard invoke key', async () => {
  expect(await loadSnapshot('one')).toEqual(sampleSnapshot);
});

it('persists a dismissal for the signed-in user and refreshes their counts', async () => {
  await invoke('dismissRisk', 'one', { riskId: risk.id, accountId: 'two' });

  const snapshot = await loadSnapshot('one');
  expect(snapshot.risks.map(({ id }) => id)).not.toContain(risk.id);
  expect(snapshot.summary.total).toBe(6);
  expect(snapshot.summary.bySeverity.high).toBe(2);
  expect(snapshot.summary.byCategory.deployment_drift).toBe(0);
  expect(await loadSnapshot('two')).toEqual(sampleSnapshot);
});

it('persists acknowledgment for the signed-in user and lets dismissal take precedence', async () => {
  await invoke('acknowledgeRisk', 'one', { riskId: risk.id });

  expect((await loadSnapshot('one')).risks[0].status).toBe('acknowledged');
  expect((await loadSnapshot('two')).risks[0].status).toBe('open');

  await invoke('dismissRisk', 'one', { riskId: risk.id });
  expect((await loadSnapshot('one')).risks.map(({ id }) => id)).not.toContain(risk.id);
});

it('rejects unknown risks and calls without an authenticated account', async () => {
  await expect(invoke('dismissRisk', 'one', { riskId: 'missing' })).rejects.toThrow('Risk not found');
  await expect(invoke('acknowledgeRisk', 'one', {})).rejects.toThrow('Only open risks');
  await expect(invoke('dismissRisk', undefined, { riskId: risk.id })).rejects.toThrow('Sign in');
  expect(records.size).toBe(0);
});

it('keeps a recomputed risk hidden for the user who dismissed its stable ID', async () => {
  const context = {
    projectKey: 'PLAT',
    epics: [{ ...epics[0], assignee: epics[0].assignee ?? undefined }],
    deployments: [deployments[0] as BitbucketDeployment],
    pages: [],
    graphEdges: [],
    dismissedRiskIds: new Set<string>(),
    ruleConfigs: new Map(),
  };

  const first = await computeRiskSnapshot(context);
  const [detectedRisk] = first.risks;
  expect(detectedRisk.category).toBe('deployment_drift');
  await dismissRisk('one', detectedRisk.id);

  const next = await computeRiskSnapshot(context);
  expect(next.risks[0].id).toBe(detectedRisk.id);
  const visible = await applyUserRiskActions(next, 'one');
  expect(visible.risks).toEqual(next.risks.filter(({ id }) => id !== detectedRisk.id));
  expect((await applyUserRiskActions(next, 'two')).risks).toEqual(next.risks);
});
