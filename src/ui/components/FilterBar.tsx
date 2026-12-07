import { Inline, Label, Select, Stack } from '@forge/react';

export interface RiskFilters {
  severity: string[];
  category: string[];
  status: string[];
}

const fields = [
  {
    name: 'severity',
    label: 'Severity',
    options: ['critical', 'high', 'medium', 'low', 'info'],
  },
  {
    name: 'category',
    label: 'Category',
    options: [
      'orphaned_dependency',
      'stale_spec',
      'deployment_drift',
      'missing_runbook',
      'single_point_of_failure',
      'blocked_critical_path',
      'scope_creep',
      'untested_integration',
      'team_ownership_gap',
      'cross_team_bottleneck',
    ],
  },
  {
    name: 'status',
    label: 'Status',
    options: ['open', 'acknowledged', 'mitigating', 'resolved', 'dismissed'],
  },
] as const;

interface FilterBarProps {
  filters: RiskFilters;
  onChange: (filters: RiskFilters) => void;
}

export function FilterBar({ filters, onChange }: FilterBarProps) {
  return (
    <Inline space="space.200" shouldWrap>
      {fields.map(({ name, label, options }) => {
        const choices = options.map((value) => ({
          value,
          label: value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' '),
        }));

        return (
          <Stack key={name} space="space.050">
            <Label labelFor={name}>{label}</Label>
            <Select
              inputId={name}
              isMulti
              isClearable
              placeholder="Any"
              options={choices}
              value={choices.filter((choice) => filters[name].includes(choice.value))}
              onChange={(selected) => {
                const values = Array.isArray(selected) ? selected.map((option) => option.value) : [];
                onChange({ ...filters, [name]: values });
              }}
            />
          </Stack>
        );
      })}
    </Inline>
  );
}
