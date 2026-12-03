import React, { useState, useMemo, useCallback } from 'react';
import {
  Box,
  Text,
  Inline,
  Badge,
  Button,
  Select,
  Option,
  Flex,
  Divider,
  SectionMessage,
  Toggle,
  Tooltip,
} from '@forge/ui';
import { DashboardData, DashboardRisk, RiskSeverity, RiskCategory, RiskStatus } from '../../resolvers/dashboardResolver';

interface RiskListProps {
  risks: DashboardRisk[];
  filters: RiskFilters;
  onFilterChange: (filters: RiskFilters) => void;
  onDismiss: (riskId: string) => void;
  onAcknowledge: (riskId: string) => void;
  currentUserAccountId: string;
}

interface RiskFilters {
  severities: RiskSeverity[];
  categories: RiskCategory[];
  statuses: RiskStatus[];
}

const ALL_SEVERITIES: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];
const ALL_CATEGORIES: RiskCategory[] = [
  'orphaned_dependency',
  'stale_spec',
  'deployment_drift',
  'missing_runbook',
  'single_point_of_failure',
  'blocked_critical_path',
  'scope_creep',
  'untested_integration',
];
const ALL_STATUSES: RiskStatus[] = ['open', 'acknowledged', 'mitigating', 'resolved', 'dismissed'];

const SEVERITY_COLORS: Record<RiskSeverity, string> = {
  critical: 'danger',
  high: 'warning',
  medium: 'warning',
  low: 'success',
  info: 'neutral',
};

const CATEGORY_LABELS: Record<RiskCategory, string> = {
  orphaned_dependency: 'Orphaned Dependency',
  stale_spec: 'Stale Spec',
  deployment_drift: 'Deployment Drift',
  missing_runbook: 'Missing Runbook',
  single_point_of_failure: 'Single Point of Failure',
  blocked_critical_path: 'Blocked Critical Path',
  scope_creep: 'Scope Creep',
  untested_integration: 'Untested Integration',
};

export const RiskList: React.FC<RiskListProps> = ({
  risks,
  filters,
  onFilterChange,
  onDismiss,
  onAcknowledge,
  currentUserAccountId,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const filteredRisks = useMemo(() => {
    return risks.filter((risk) => {
      if (filters.severities.length && !filters.severities.includes(risk.severity)) return false;
      if (filters.categories.length && !filters.categories.includes(risk.category)) return false;
      if (filters.statuses.length && !filters.statuses.includes(risk.status)) return false;
      return true;
    });
  }, [risks, filters]);

  const toggleExpanded = useCallback((riskId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(riskId)) next.delete(riskId);
      else next.add(riskId);
      return next;
    });
  }, []);

  const isExpanded = useCallback((riskId: string) => expandedIds.has(riskId), [expandedIds]);

  if (filteredRisks.length === 0) {
    return (
      <SectionMessage appearance="info" title="No risks found">
        <Text>No risks match your current filters. Try adjusting your filter criteria.</Text>
      </SectionMessage>
    );
  }

  return (
    <Box>
      <FilterBar filters={filters} onChange={onFilterChange} />
      <Divider />
      <Box>
        {filteredRisks.map((risk) => (
          <RiskCard
            key={risk.id}
            risk={risk}
            isExpanded={isExpanded(risk.id)}
            onToggleExpand={() => toggleExpanded(risk.id)}
            onDismiss={() => onDismiss(risk.id)}
            onAcknowledge={() => onAcknowledge(risk.id)}
            currentUserAccountId={currentUserAccountId}
          />
        ))}
      </Box>
    </Box>
  );
};

const FilterBar: React.FC<{
  filters: RiskFilters;
  onChange: (filters: RiskFilters) => void;
}> = ({ filters, onChange }) => {
  const updateFilters = (key: keyof RiskFilters, value: string[]) => {
    onChange({ ...filters, [key]: value as any });
  };

  return (
    <Flex gap="space.050" wrap>
      <Select
        label="Severity"
        isMulti
        value={filters.severities}
        onChange={(value) => updateFilters('severities', value as RiskSeverity[])}
      >
        {ALL_SEVERITIES.map((s) => (
          <Option key={s} value={s}>
            {getSeverityEmoji(s)} {s.charAt(0).toUpperCase() + s.slice(1)}
          </Option>
        ))}
      </Select>

      <Select
        label="Category"
        isMulti
        value={filters.categories}
        onChange={(value) => updateFilters('categories', value as RiskCategory[])}
      >
        {ALL_CATEGORIES.map((c) => (
          <Option key={c} value={c}>
            {CATEGORY_LABELS[c]}
          </Option>
        ))}
      </Select>

      <Select
        label="Status"
        isMulti
        value={filters.statuses}
        onChange={(value) => updateFilters('statuses', value as RiskStatus[])}
      >
        {ALL_STATUSES.map((s) => (
          <Option key={s} value={s}>
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </Option>
        ))}
      </Select>
    </Flex>
  );
};

const RiskCard: React.FC<{
  risk: DashboardRisk;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onDismiss: () => void;
  onAcknowledge: () => void;
  currentUserAccountId: string;
}> = ({ risk, isExpanded, onToggleExpand, onDismiss, onAcknowledge, currentUserAccountId }) => {
  const isOwnedByCurrentUser = risk.owner === currentUserAccountId;
  const canDismiss = risk.status === 'open' || risk.status === 'acknowledged';

  return (
    <Box
      border="border.neutral"
      borderRadius="medium"
      padding="space.100"
      marginBottom="space.050"
      background={isExpanded ? 'background.neutral-subtle' : 'background.default'}
    >
      <Flex alignItems="flex-start" gap="space.100">
        <Box flex="1" minWidth="0">
          <Flex alignItems="center" gap="space.050" wrap>
            <Badge appearance={SEVERITY_COLORS[risk.severity]}>
              {getSeverityEmoji(risk.severity)} {risk.severity.toUpperCase()}
            </Badge>
            <Badge appearance="neutral">{CATEGORY_LABELS[risk.category]}</Badge>
            <Badge appearance={risk.status === 'dismissed' ? 'removed' : 'neutral'}>
              {risk.status}
            </Badge>
            {risk.confidence < 100 && (
              <Tooltip content={`Confidence: ${risk.confidence}%`}>
                <Badge appearance="neutral">🎯 {risk.confidence}%</Badge>
              </Tooltip>
            )}
          </Flex>
          <Text weight="bold" marginTop="space.050" marginBottom="space.025">
            {risk.title}
          </Text>
          <Text color="color.text.subtle" fontSize="small">
            {risk.description}
          </Text>
        </Box>

        <Flex direction="column" gap="space.050" alignItems="flex-end">
          <Button
            appearance="subtle"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-controls={`evidence-${risk.id}`}
          >
            {isExpanded ? 'Hide Evidence' : 'Show Evidence'}
          </Button>
          {canDismiss && (
            <Flex gap="space.025">
              <Button
                appearance="subtle"
                onClick={onAcknowledge}
                disabled={risk.status !== 'open'}
              >
                Acknowledge
              </Button>
              <Button appearance="danger" onClick={onDismiss} isPrimary={false}>
                Dismiss
              </Button>
            </Flex>
          )}
        </Flex>
      </Flex>

      {isExpanded && (
        <EvidenceCitations riskId={risk.id} evidence={risk.evidence} />
      )}
    </Box>
  );
};

const EvidenceCitations: React.FC<{
  riskId: string;
  evidence: DashboardRisk['evidence'];
}> = ({ riskId, evidence }) => {
  if (evidence.length === 0) return null;

  return (
    <Box
      id={`evidence-${riskId}`}
      marginTop="space.100"
      paddingTop="space.100"
      borderTop="border.neutral"
    >
      <Text weight="bold" marginBottom="space.050">
        Evidence ({evidence.length})
      </Text>
      <Box>
        {evidence.map((e, i) => (
          <Flex key={i} alignItems="center" gap="space.050" marginBottom="space.025">
            <Badge appearance="neutral" size="small">
              {e.type.replace(/_/g, ' ')}
            </Badge>
            <Inline>
              <a href={e.url} target="_blank" rel="noopener noreferrer">
                {e.title}
              </a>
            </Inline>
            {e.excerpt && (
              <Tooltip content={e.excerpt}>
                <Text color="color.text.subtle" fontSize="small">
                  📄
                </Text>
              </Tooltip>
            )}
          </Flex>
        ))}
      </Box>
    </Box>
  );
};

function getSeverityEmoji(severity: RiskSeverity): string {
  switch (severity) {
    case 'critical':
      return '🔴';
    case 'high':
      return '🟠';
    case 'medium':
      return '🟡';
    case 'low':
      return '🟢';
    default:
      return '⚪';
  }
}