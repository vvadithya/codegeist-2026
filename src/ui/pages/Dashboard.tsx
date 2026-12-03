import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Text,
  Inline,
  Flex,
  Divider,
  SectionMessage,
  Button,
  Badge,
  Spinner,
} from '@forge/ui';
import { useProductContext } from '@forge/bridge';
import { DashboardData, RiskSeverity, RiskCategory, RiskStatus, RiskFilters } from '../resolvers/dashboardResolver';
import { RiskList } from '../components/RiskList';
import { SeverityBadge } from '../components/SeverityBadge';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { useRiskSnapshot, useRiskFilters, useDismissRisk } from '../hooks';

const SEVERITY_EMOJIS: Record<RiskSeverity, string> = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🟢',
  info: '⚪',
};

const SEVERITY_ORDER: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export const Dashboard: React.FC = () => {
  const { projectKey, userAccountId } = useProductContext();
  const { data, loading, error, refetch } = useRiskSnapshot(projectKey);
  const { filters, updateFilters, resetFilters } = useRiskFilters();
  const { dismiss, isDismissing } = useDismissRisk();

  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  const handleRefresh = useCallback(async () => {
    await refetch();
    setLastRefreshed(new Date());
  }, [refetch]);

  const handleDismiss = useCallback(async (riskId: string) => {
    const success = await dismiss(riskId);
    if (success) {
      await refetch();
    }
  }, [dismiss, refetch]);

  const handleAcknowledge = useCallback(async (riskId: string) => {
    try {
      await invoke('acknowledgeRisk', { riskId });
      await refetch();
    } catch (error) {
      console.error('Failed to acknowledge risk:', error);
    }
  }, [refetch]);

  const summary = data?.summary;
  const risks = data?.risks || [];
  const computedAt = data?.computedAt;

  if (loading && !data) {
    return (
      <Box padding="space.100" alignItems="center" justifyContent="center">
        <Spinner size="large" />
        <Text marginTop="space.100">Loading risk radar...</Text>
      </Box>
    );
  }

  if (error) {
    return (
      <SectionMessage appearance="error" title="Failed to load risks">
        <Text>{error.message}</Text>
        <Button appearance="primary" onClick={handleRefresh} marginTop="space.100">
          Retry
        </Button>
      </SectionMessage>
    );
  }

  if (!summary || risks.length === 0) {
    return (
      <EmptyState
        title="No risks detected"
        message="All clear! No risks found for this project."
        actionLabel="Refresh"
        onAction={handleRefresh}
      />
    );
  }

  return (
    <Box padding="space.100">
      <Header projectKey={projectKey} computedAt={computedAt} onRefresh={handleRefresh} lastRefreshed={lastRefreshed} />

      <Divider marginY="space.100" />

      <SeveritySummary summary={summary} />

      <Divider marginY="space.100" />

      <FilterBar filters={filters} onChange={updateFilters} />

      <Divider marginY="space.050" />

      <RiskList
        risks={risks}
        filters={filters}
        onFilterChange={updateFilters}
        onDismiss={handleDismiss}
        onAcknowledge={handleAcknowledge}
        currentUserAccountId={userAccountId}
      />

      <Footer computedAt={computedAt} />
    </Box>
  );
};

const Header: React.FC<{
  projectKey: string;
  computedAt: string;
  onRefresh: () => void;
  lastRefreshed: Date | null;
}> = ({ projectKey, computedAt, onRefresh, lastRefreshed }) => (
  <Flex alignItems="center" justifyContent="space-between" marginBottom="space.100">
    <Flex alignItems="center" gap="space.100">
      <Text weight="bold" fontSize="large">
        Risk Radar
      </Text>
      <Badge appearance="neutral">{projectKey}</Badge>
    </Flex>
    <Flex alignItems="center" gap="space.100">
      <Text color="color.text.subtle" fontSize="small">
        Computed: {formatRelativeTime(computedAt)}
      </Text>
      {lastRefreshed && (
        <Text color="color.text.subtle" fontSize="small">
          Refreshed: {formatRelativeTime(lastRefreshed.toISOString())}
        </Text>
      )}
      <Button appearance="primary" onClick={onRefresh}>
        Refresh
      </Button>
    </Flex>
  </Flex>
);

const SeveritySummary: React.FC<{ summary: DashboardData['summary'] }> = ({ summary }) => {
  if (!summary) return null;

  return (
    <Flex gap="space.050" wrap>
      {SEVERITY_ORDER.map((severity) => (
        <SeverityBadge
          key={severity}
          severity={severity}
          count={summary.bySeverity[severity] || 0}
        />
      ))}
    </Flex>
  );
};

const Footer: React.FC<{ computedAt: string }> = ({ computedAt }) => (
  <Flex alignItems="center" justifyContent="space-between" marginTop="space.200" paddingTop="space.100" borderTop="border.neutral">
    <Text color="color.text.subtle" fontSize="small">
      Last computed: {formatRelativeTime(computedAt)}
    </Text>
    <Text color="color.text.subtle" fontSize="small">
      Cross-Project Risk Radar • Codegeist 2026
    </Text>
  </Flex>
);

function formatRelativeTime(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const minutes = Math.floor(diff / (1000 * 60));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

import { invoke } from '@forge/bridge';