import { makeResolver } from '@forge/resolver';
import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import type { RiskSnapshot } from '../types';
import { acknowledgeRisk, applyUserRiskActions, dismissRisk } from './dashboardRiskActions';

const snapshot = sampleSnapshot as RiskSnapshot;

function requireAccountId(accountId: unknown): string {
  if (typeof accountId !== 'string' || accountId.length === 0) {
    throw new Error('Sign in to manage dashboard risks.');
  }
  return accountId;
}

export type DashboardFunctions = {
  getRiskSnapshot: () => RiskSnapshot;
  dismissRisk: (payload: { riskId: string }) => void;
  acknowledgeRisk: (payload: { riskId: string }) => void;
};

export const handler = makeResolver<DashboardFunctions>({
  getRiskSnapshot: ({ context }) => applyUserRiskActions(snapshot, requireAccountId(context.accountId)),
  dismissRisk: ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    if (!snapshot.risks.some((risk) => risk.id === payload.riskId)) {
      throw new Error('Risk not found.');
    }
    return dismissRisk(accountId, payload.riskId);
  },
  acknowledgeRisk: ({ context, payload }) => {
    const accountId = requireAccountId(context.accountId);
    if (!snapshot.risks.some((risk) => risk.id === payload.riskId && risk.status === 'open')) {
      throw new Error('Only open risks can be acknowledged.');
    }
    return acknowledgeRisk(accountId, payload.riskId);
  },
});
