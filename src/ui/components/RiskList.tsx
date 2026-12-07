import { memo } from 'react';
import { Stack, Text } from '@forge/react';
import type { Risk, RiskSeverity } from '../../types';
import { EmptyState } from './EmptyState';
import type { RiskFilters } from './FilterBar';
import type { RemediationMode } from './RemediationModal';
import { RiskCard } from './RiskCard';

const severityOrder: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

interface RiskListProps {
  risks: Risk[];
  filters: RiskFilters;
  searchQuery?: string;
  onDismiss: (id: string) => void;
  onAcknowledge: (id: string) => void;
  onOpenRemediation?: (risk: Risk, mode: Exclude<RemediationMode, null>) => void;
  onDraftRunbook?: (risk: Risk) => void;
  onPreviewDemo?: () => void;
  isAcknowledging: (id: string) => boolean;
}

export const RiskList = memo(function RiskList({
  risks,
  filters,
  searchQuery = '',
  onDismiss,
  onAcknowledge,
  onOpenRemediation,
  onDraftRunbook,
  onPreviewDemo,
  isAcknowledging,
}: RiskListProps) {
  const needle = searchQuery.trim().toLowerCase();
  const visibleRisks = risks
    .filter(
      (risk) =>
        (filters.severity.length === 0 || filters.severity.includes(risk.severity)) &&
        (filters.category.length === 0 || filters.category.includes(risk.category)) &&
        (filters.status.length === 0 || filters.status.includes(risk.status)) &&
        (!needle ||
          `${risk.id} ${risk.title} ${risk.description} ${risk.affectedEpics.join(' ')} ${risk.affectedProjects.join(' ')}`
            .toLowerCase()
            .includes(needle)),
    )
    .sort(
      (a, b) =>
        severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity) ||
        b.confidence - a.confidence,
    );

  if (visibleRisks.length === 0) {
    return <EmptyState hasRisks={risks.length > 0} onPreviewDemo={onPreviewDemo} />;
  }

  return (
    <Stack space="space.200">
      <Text size="small" color="color.text.subtle">
        {visibleRisks.length === risks.length
          ? `${risks.length} ${risks.length === 1 ? 'risk' : 'risks'}`
          : `Showing ${visibleRisks.length} of ${risks.length} risks`}
      </Text>
      {visibleRisks.map((risk) => (
        <RiskCard
          key={risk.id}
          risk={risk}
          onDismiss={() => onDismiss(risk.id)}
          onAcknowledge={() => onAcknowledge(risk.id)}
          onOpenRemediation={onOpenRemediation}
          onDraftRunbook={onDraftRunbook}
          isAcknowledging={isAcknowledging(risk.id)}
        />
      ))}
    </Stack>
  );
});
