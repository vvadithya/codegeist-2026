/**
 * @fileoverview Main Jira Project Sidebar UI Kit dashboard for Cross-Project Risk Radar.
 */
import { useState } from 'react';
import { Button, Inline, Lozenge, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import type { RiskSeverity } from '../../types';
import { FilterBar, RiskList } from '../components';
import type { RiskFilters } from '../components/FilterBar';
import { useRiskSnapshot } from '../hooks';

const SEVERITIES: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export function Dashboard() {
  const { state, reload, syncNow, syncing, pending, actionError, actOnRisk } = useRiskSnapshot();
  const [filters, setFilters] = useState<RiskFilters>({
    severity: [],
    category: [],
    status: [],
  });

  if (state.status === 'loading') {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading risks" />
        <Text>Loading risks…</Text>
      </Inline>
    );
  }

  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Couldn’t load risks">
        <Button onClick={reload}>Retry</Button>
      </SectionMessage>
    );
  }

  const { snapshot } = state;
  const isLive = snapshot.source === 'live';
  const computedAt = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(snapshot.computedAt));

  const isBusy = syncing || Object.keys(pending).length > 0;

  function toggleSeverity(severity: RiskSeverity) {
    setFilters((current) => ({
      ...current,
      severity: current.severity.includes(severity)
        ? current.severity.filter((item) => item !== severity)
        : [...current.severity, severity],
    }));
  }

  return (
    <Stack space="space.300">
      <Inline spread="space-between" space="space.200" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={isLive ? 'success' : 'default'}>
            {isLive ? 'Live data' : 'Sample data'}
          </Lozenge>
          <Text color="color.text.subtle">
            {snapshot.projectKey} · Computed {computedAt} UTC · Trend: {snapshot.summary.trend}
          </Text>
        </Inline>
        <Inline space="space.100">
          <Button appearance="primary" onClick={syncNow} isDisabled={isBusy}>
            {syncing ? 'Syncing…' : 'Sync now'}
          </Button>
          <Button onClick={reload} isDisabled={isBusy}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      <Inline space="space.100" shouldWrap>
        {SEVERITIES.map((severity) => {
          const count = snapshot.risks.filter(
            (risk) => risk.severity === severity && pending[risk.id] !== 'dismissRisk',
          ).length;
          const label = `${severity.charAt(0).toUpperCase() + severity.slice(1)}: ${count}`;
          const selected = filters.severity.includes(severity);
          return (
            <Button
              key={severity}
              appearance={selected ? 'primary' : 'subtle'}
              isSelected={selected}
              onClick={() => toggleSeverity(severity)}
            >
              {label}
            </Button>
          );
        })}
      </Inline>

      {actionError && (
        <SectionMessage appearance="error">
          <Text>{actionError}</Text>
        </SectionMessage>
      )}
      <FilterBar filters={filters} onChange={setFilters} />
      <RiskList
        risks={snapshot.risks.filter((risk) => pending[risk.id] !== 'dismissRisk')}
        filters={filters}
        onDismiss={(id) => actOnRisk(id, 'dismissRisk')}
        onAcknowledge={(id) => actOnRisk(id, 'acknowledgeRisk')}
        isAcknowledging={(id) => pending[id] === 'acknowledgeRisk'}
      />
    </Stack>
  );
}
