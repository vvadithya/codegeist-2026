import { makeResolver } from '@forge/resolver';
import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import type { RiskSnapshot } from '../types';

export type DashboardFunctions = {
  getRiskSnapshot: () => RiskSnapshot;
};

export const handler = makeResolver<DashboardFunctions>({
  getRiskSnapshot: () => sampleSnapshot as RiskSnapshot,
});
