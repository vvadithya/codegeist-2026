import { memo, useState } from 'react';
import { Box, Button, Heading, Inline, Link, Stack, Tag, TagGroup, Text, xcss } from '@forge/react';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import type { Risk } from '../../types';
import type { RemediationMode } from './RemediationModal';
import { SeverityBadge } from './SeverityBadge';

const rowStyle = xcss({
  borderTopColor: 'color.border',
  borderTopStyle: 'solid',
  borderTopWidth: 'border.width',
  paddingBlockStart: 'space.200',
});

interface RiskCardProps {
  risk: Risk;
  onDismiss: () => void;
  onAcknowledge: () => void;
  onOpenRemediation?: (risk: Risk, mode: Exclude<RemediationMode, null>) => void;
  onDraftRunbook?: (risk: Risk) => void;
  isAcknowledging: boolean;
}

export const RiskCard = memo(function RiskCard({
  risk,
  onDismiss,
  onAcknowledge,
  onOpenRemediation,
  onDraftRunbook,
  isAcknowledging,
}: RiskCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Box xcss={rowStyle}>
      <Stack space="space.100" alignInline="start">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <SeverityBadge severity={risk.severity} />
          <Text color="color.text.subtle">
            {risk.category.replace(/_/g, ' ')} · {risk.status} · {risk.confidence}% confidence
          </Text>
          {risk.affectedProjects.length > 0 && (
            <TagGroup>
              {risk.affectedProjects.map((proj) => (
                <Tag key={proj} text={proj} color="blue" />
              ))}
            </TagGroup>
          )}
        </Inline>
        <Heading as="h3" size="small">{risk.title}</Heading>
        <Text>{risk.description}</Text>
        <Inline space="space.100" shouldWrap>
          {risk.evidence.length > 0 && (
            <Button appearance="subtle" onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Hide evidence' : `Show evidence (${risk.evidence.length})`}
            </Button>
          )}
          {onOpenRemediation && (
            <Button appearance="subtle" onClick={() => onOpenRemediation(risk, 'task')}>
              Create Task
            </Button>
          )}
          {onOpenRemediation && risk.affectedEpics.length > 0 && (
            <Button appearance="subtle" onClick={() => onOpenRemediation(risk, 'comment')}>
              Post Alert
            </Button>
          )}
          {onDraftRunbook && risk.category === 'missing_runbook' && (
            <Button appearance="subtle" onClick={() => onDraftRunbook(risk)}>
              Draft Runbook in Confluence
            </Button>
          )}
          {risk.status === 'open' && (
            <Button appearance="subtle" onClick={onAcknowledge} isDisabled={isAcknowledging}>
              {isAcknowledging ? 'Acknowledging…' : 'Acknowledge'}
            </Button>
          )}
          <Button appearance="subtle" onClick={onDismiss} isDisabled={isAcknowledging}>
            Dismiss
          </Button>
        </Inline>
        {expanded && (
          <Stack space="space.100">
            {risk.evidence.map((item) => {
              const safeUrl = toSafeHttpsUrl(item.url);
              return (
                <Stack key={`${item.type}:${item.id}`} space="space.025">
                  {safeUrl ? (
                    <Link href={safeUrl} openNewTab>{item.title}</Link>
                  ) : (
                    <Text>{item.title}</Text>
                  )}
                  {item.excerpt && <Text color="color.text.subtle">{item.excerpt}</Text>}
                </Stack>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Box>
  );
});
