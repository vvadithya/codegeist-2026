import { memo } from 'react';
import { Stack, Text } from '@forge/react';
import type { Risk, RiskSeverity } from '../../types';
import { EmptyState } from './EmptyState';
import type { RiskFilters } from './FilterBar';
import { RiskCard } from './RiskCard';

const severityOrder: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

interface RiskListProps {
  risks: Risk[];
  filters: RiskFilters;
  onDismiss: (id: string) => void;
  onAcknowledge: (id: string) => void;
  isAcknowledging: (id: string) => boolean;
}

export const RiskList = memo(function RiskList({
  risks,
  filters,
  onDismiss,
  onAcknowledge,
  isAcknowledging,
}: RiskListProps) {
  const visibleRisks = risks
    .filter(
      (risk) =>
        (filters.severity.length === 0 || filters.severity.includes(risk.severity)) &&
        (filters.category.length === 0 || filters.category.includes(risk.category)) &&
        (filters.status.length === 0 || filters.status.includes(risk.status)),
    )
    .sort(
      (a, b) =>
        severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity) ||
        b.confidence - a.confidence,
    );

  if (visibleRisks.length === 0) {
    return <EmptyState hasRisks={risks.length > 0} />;
  }

  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">
        Showing {visibleRisks.length} of {risks.length} risks
      </Text>
      {visibleRisks.map((risk) => (
        <RiskCard
          key={risk.id}
          risk={risk}
          onDismiss={() => onDismiss(risk.id)}
          onAcknowledge={() => onAcknowledge(risk.id)}
          isAcknowledging={isAcknowledging(risk.id)}
        />
      ))}
    </Stack>
  );
});
