/**
 * @fileoverview Shared semantic colors for verdicts and severities across all UI Kit charts and Lozenges.
 */
import type { ReleaseVerdict } from '../../types';

export const VERDICT_LOZENGE_APPEARANCE: Record<ReleaseVerdict, 'success' | 'moved' | 'removed'> = {
  SHIP: 'success',
  CAUTION: 'moved',
  HOLD: 'removed',
};

export const VERDICT_CHART_PALETTE = [
  { key: 'HOLD', value: '#E2483D' },
  { key: 'CAUTION', value: '#E2A100' },
  { key: 'SHIP', value: '#22A06B' },
];

export const IMPACT_CHART_PALETTE = [
  { key: 'CRITICAL', value: '#E2483D' },
  { key: 'HIGH', value: '#E56910' },
  { key: 'MEDIUM', value: '#E2A100' },
  { key: 'LOW', value: '#8590A2' },
];

export const SEVERITY_CHART_PALETTE = [
  { key: 'Critical', value: '#E2483D' },
  { key: 'High', value: '#E56910' },
  { key: 'Medium', value: '#E2A100' },
  { key: 'Low', value: '#8590A2' },
  { key: 'Info', value: '#388BFF' },
];

export const TREND_CHART_PALETTE = ['#0C66E4'];

export const CATEGORY_CHART_PALETTE = [
  '#0C66E4',
  '#1D7AFC',
  '#227D9B',
  '#2898BD',
  '#6E5DC6',
  '#8270DB',
  '#E56910',
  '#E2483D',
  '#758195',
  '#BF2600',
];
