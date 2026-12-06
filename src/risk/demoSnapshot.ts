import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import type { Risk, RiskSeverity, RiskSnapshot } from '../types';

export const demoSnapshot = sampleSnapshot as RiskSnapshot;

export function getDemoSnapshot(projectKey: string): RiskSnapshot | null {
  const key = projectKey.trim().toUpperCase();
  return key === demoSnapshot.projectKey || key === 'PLAT' ? demoSnapshot : null;
}

const severityOrder: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export function compareRisks(a: Risk, b: Risk): number {
  return severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity) || b.confidence - a.confidence;
}
