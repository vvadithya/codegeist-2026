import { storage } from '@forge/api';
import { getUserDismissal, makeDismissalKey, setUserDismissal } from '../storage/userDismissals';
import type { Risk, RiskSnapshot } from '../types';

function acknowledgmentKey(accountId: string, riskId: string) {
  return `risk-acknowledgment:${makeDismissalKey(accountId, riskId)}`;
}

export async function dismissRisk(accountId: string, riskId: string) {
  await setUserDismissal({
    id: makeDismissalKey(accountId, riskId),
    userAccountId: accountId,
    riskId,
    dismissedAt: new Date().toISOString(),
  });
}

export async function acknowledgeRisk(accountId: string, riskId: string) {
  await storage.set(acknowledgmentKey(accountId, riskId), true);
}

export async function applyUserRiskActions(snapshot: RiskSnapshot, accountId: string): Promise<RiskSnapshot> {
  const results = await Promise.all(snapshot.risks.map(async (risk): Promise<Risk | null> => {
    if (await getUserDismissal(accountId, risk.id)) return null;
    if (risk.status === 'open' && await storage.get(acknowledgmentKey(accountId, risk.id))) {
      return { ...risk, status: 'acknowledged' };
    }
    return risk;
  }));

  const risks: Risk[] = [];
  const bySeverity = { ...snapshot.summary.bySeverity };
  const byCategory = { ...snapshot.summary.byCategory };
  results.forEach((risk, index) => {
    if (risk) {
      risks.push(risk);
    } else {
      const dismissedRisk = snapshot.risks[index];
      bySeverity[dismissedRisk.severity]--;
      byCategory[dismissedRisk.category]--;
    }
  });

  return {
    ...snapshot,
    risks,
    summary: { ...snapshot.summary, total: risks.length, bySeverity, byCategory },
  };
}
