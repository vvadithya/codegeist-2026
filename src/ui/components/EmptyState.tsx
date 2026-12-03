import { Text } from '@forge/react';

export function EmptyState({ hasRisks }: { hasRisks: boolean }) {
  return (
    <Text>
      {hasRisks ? 'No risks match these filters. Clear a filter to see more.' : 'No risks found.'}
    </Text>
  );
}