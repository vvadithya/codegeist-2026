import { Lozenge } from '@forge/react';
import type { RiskSeverity } from '../../types';

const appearances = {
  critical: 'danger',
  high: 'warning',
  medium: 'neutral',
  low: 'neutral',
  info: 'information',
} as const;

export function SeverityBadge({ severity }: { severity: RiskSeverity }) {
  const label = severity.charAt(0).toUpperCase() + severity.slice(1);
  return <Lozenge appearance={appearances[severity]}>{label}</Lozenge>;
}