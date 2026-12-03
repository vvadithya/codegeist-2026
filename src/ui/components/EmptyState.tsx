import React from 'react';
import { SectionMessage, Text, Button } from '@forge/ui';

interface EmptyStateProps {
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title = 'No risks found',
  message = 'All clear! No risks match your current filters.',
  actionLabel,
  onAction,
}) => {
  return (
    <SectionMessage appearance="info" title={title}>
      <Text>{message}</Text>
      {actionLabel && onAction && (
        <Button appearance="primary" onClick={onAction} marginTop="space.100">
          {actionLabel}
        </Button>
      )}
    </SectionMessage>
  );
};