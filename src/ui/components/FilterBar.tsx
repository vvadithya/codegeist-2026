import React from 'react';
import { Flex, Select, Option } from '@forge/ui';
import { RiskSeverity, RiskCategory, RiskStatus, RiskFilters } from '../../resolvers/dashboardResolver';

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

const SEVERITY_EMOJIS: Record<RiskSeverity, string> = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🟢',
  info: '⚪',
};

interface FilterBarProps {
  filters: RiskFilters;
  onChange: (filters: RiskFilters) => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({ filters, onChange }) => {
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
            {SEVERITY_EMOJIS[s]} {s.charAt(0).toUpperCase() + s.slice(1)}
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