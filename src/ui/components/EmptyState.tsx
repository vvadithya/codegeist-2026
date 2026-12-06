import { Button, Stack, Text } from '@forge/react';

interface EmptyStateProps {
  hasRisks: boolean;
  onPreviewDemo?: () => void;
}

export function EmptyState({ hasRisks, onPreviewDemo }: EmptyStateProps) {
  return (
    <Stack space="space.150" alignInline="start">
      <Text>
        {hasRisks ? 'No risks match these filters. Clear a filter to see more.' : 'No risks found.'}
      </Text>
      {!hasRisks && onPreviewDemo && (
        <Button appearance="subtle" onClick={onPreviewDemo}>
          Preview Demo Scenario
        </Button>
      )}
    </Stack>
  );
}
