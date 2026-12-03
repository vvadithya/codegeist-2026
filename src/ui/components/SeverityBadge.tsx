import React from 'react';
import { Badge } from '@forge/ui';
import { RiskSeverity } from '../../resolvers/dashboardResolver';

interface SeverityBadgeProps {
  severity: RiskSeverity;
  count: number;
  isActive?: boolean;
  onClick?: () => void;
}

const SEVERITY_COLORS: Record<RiskSeverity, string> = {
  critical: 'danger',
  high: 'warning',
  medium: 'warning',
  low: 'success',
  info: 'neutral',
};

const SEVERITY_EMOJIS: Record<RiskSeverity, string> = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🟢',
  info: '⚪',
};

export const SeverityBadge: React.FC<SeverityBadgeProps> = ({
  severity,
  count,
  isActive = false,
  onClick,
}) => {
  const emoji = SEVERITY_EMOJIS[severity];
  const color = SEVERITY_COLORS[severity];

  if (onClick) {
    return (
      <Badge
        appearance={isActive ? color : 'neutral'}
        onClick={onClick}
        style={{ cursor: 'pointer', textDecoration: isActive ? 'underline' : 'none' }}
      >
        {emoji} {severity.charAt(0).toUpperCase() + severity.slice(1)} ({count})
      </Badge>
    );
  }

  return (
    <Badge appearance={color}>
      {emoji} {severity.charAt(0).toUpperCase() + severity.slice(1)} ({count})
    </Badge>
  );
};