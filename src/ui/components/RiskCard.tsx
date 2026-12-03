import { useState } from 'react';
import { Box, Button, Heading, Inline, Link, Stack, Text, xcss } from '@forge/react';
import type { Risk } from '../../types';
import { SeverityBadge } from './SeverityBadge';

const rowStyle = xcss({
  borderTopColor: 'color.border',
  borderTopStyle: 'solid',
  borderTopWidth: 'border.width',
  paddingBlockStart: 'space.200',
});

export function RiskCard({ risk }: { risk: Risk }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Box xcss={rowStyle}>
      <Stack space="space.100" alignInline="start">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <SeverityBadge severity={risk.severity} />
          <Text color="color.text.subtle">
            {risk.category.replace(/_/g, ' ')} · {risk.status} · {risk.confidence}% confidence
          </Text>
        </Inline>
        <Heading as="h3" size="small">{risk.title}</Heading>
        <Text>{risk.description}</Text>
        {risk.evidence.length > 0 && (
          <Button appearance="subtle" spacing="none" onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Hide evidence' : `Show evidence (${risk.evidence.length})`}
          </Button>
        )}
        {expanded && (
          <Stack space="space.100">
            {risk.evidence.map((item) => (
              <Stack key={`${item.type}:${item.id}`} space="space.025">
                <Link href={item.url} openNewTab>{item.title}</Link>
                {item.excerpt && <Text color="color.text.subtle">{item.excerpt}</Text>}
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}