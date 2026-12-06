import { useState } from 'react';
import { Button, Inline, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { FilterBar, RiskList } from '../components';
import type { RiskFilters } from '../components/FilterBar';
import { useRiskSnapshot } from '../hooks';

export function Dashboard() {
  const { state, reload, pending, actionError, actOnRisk } = useRiskSnapshot();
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
  const computedAt = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(snapshot.computedAt));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" space="space.200" alignBlock="center" shouldWrap>
        <Text color="color.text.subtle">
          Sample data for {snapshot.projectKey} · Computed {computedAt} UTC
        </Text>
        <Button onClick={reload} isDisabled={Object.keys(pending).length > 0}>Refresh</Button>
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
