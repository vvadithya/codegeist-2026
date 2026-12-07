/**
 * @fileoverview Confluence Content Byline (`confluence:contentBylineItem`): Spec freshness & Jira drift popup.
 */
import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import type {
  ConfluencePageRiskContext,
  DashboardFunctions,
} from '../../resolvers/dashboardResolver';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import { SeverityBadge } from '../components/SeverityBadge';

const invoke = makeInvoke<DashboardFunctions>();

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.150',
});

const statusBadge: Record<
  ConfluencePageRiskContext['status'],
  { label: string; appearance: 'removed' | 'success' | 'default' }
> = {
  AT_RISK: { label: 'DRIFT DETECTED', appearance: 'removed' },
  HEALTHY: { label: 'SPEC UP TO DATE', appearance: 'success' },
  UNSYNCED: { label: 'SYNC REQUIRED', appearance: 'default' },
};

export function SpecByline() {
  const [ctx, setCtx] = useState<ConfluencePageRiskContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadByline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getConfluencePageRiskContext');
      setCtx(data);
    } catch (err) {
      console.error('Failed to load Confluence spec risk context', err);
      setError('Couldn’t check spec freshness right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadByline();
  }, [loadByline]);

  if (loading && !ctx) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Checking spec status" />
        <Text>Checking Risk Radar status…</Text>
      </Inline>
    );
  }

  if (error || !ctx) {
    return (
      <SectionMessage appearance="error" title="Risk Radar unavailable">
        <Button onClick={() => void loadByline()}>Retry</Button>
      </SectionMessage>
    );
  }

  const badge = statusBadge[ctx.status];

  return (
    <Stack space="space.200">
      <Inline spread="space-between" space="space.100" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={badge.appearance}>{badge.label}</Lozenge>
          <Lozenge appearance={ctx.source === 'live' ? 'success' : 'default'}>
            {ctx.source === 'live' ? 'Live data' : 'Sample data'}
          </Lozenge>
          {ctx.teamworkGraphConnected && (
            <Lozenge appearance="inprogress">Teamwork Graph: Connected</Lozenge>
          )}
        </Inline>
        <Button appearance="subtle" onClick={() => void loadByline()}>
          Refresh
        </Button>
      </Inline>

      {(ctx.pageTitle || ctx.daysSinceUpdate !== undefined) && (
        <Text color="color.text.subtle">
          {ctx.pageTitle || 'Confluence Page'}
          {ctx.daysSinceUpdate !== undefined
            ? ` · ${ctx.daysSinceUpdate === 0 ? 'Updated today' : `Updated ${ctx.daysSinceUpdate}d ago`}`
            : ''}
        </Text>
      )}

      {ctx.pageOwner && (
        <Text color="color.text.subtle">
          Teamwork Graph Page Owner: {ctx.pageOwner.displayName}
        </Text>
      )}

      {ctx.owningTeams && ctx.owningTeams.length > 0 && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text color="color.text.subtle">Owning Atlassian Teams:</Text>
          <TagGroup>
            {ctx.owningTeams.map((team) => (
              <Tag key={team} text={team} color="purple" />
            ))}
          </TagGroup>
        </Inline>
      )}

      {ctx.relatedRisks.length === 0 ? (
        <Box xcss={cardStyle}>
          <Text>
            {ctx.status === 'HEALTHY'
              ? ctx.monitoredProjectCount > 0
                ? `No stale spec or ownership risks reference this page across ${ctx.monitoredProjectCount} synced projects.`
                : `${ctx.pageTitle || 'This page'} ${
                    ctx.daysSinceUpdate !== undefined
                      ? ctx.daysSinceUpdate === 0
                        ? 'was updated today'
                        : `was updated ${ctx.daysSinceUpdate}d ago`
                      : 'was checked live'
                  } and passes live spec freshness checks.`
              : 'Sync a Jira project in Risk Radar to correlate this Confluence page with active epics.'}
          </Text>
        </Box>
      ) : (
        <Stack space="space.150">
          <Heading as="h3" size="small">
            Correlated Jira Risks ({ctx.relatedRisks.length})
          </Heading>
          {ctx.relatedRisks.map((risk) => (
            <Box key={risk.id} xcss={cardStyle}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center">
                  <SeverityBadge severity={risk.severity} />
                  <Text color="color.text.subtle">
                    {risk.category.replace(/_/g, ' ')} · {risk.confidence}% confidence
                  </Text>
                </Inline>
                <Heading as="h4" size="xsmall">{risk.title}</Heading>
                <Text>{risk.description}</Text>
              </Stack>
            </Box>
          ))}

          {ctx.linkedEpics.length > 0 && (
            <Box xcss={cardStyle}>
              <Stack space="space.050">
                <Text color="color.text.subtle">Drifting Jira Epics:</Text>
                {ctx.linkedEpics.map((epic) => {
                  const safeUrl = toSafeHttpsUrl(epic.url);
                  return safeUrl ? (
                    <Link key={epic.key} href={safeUrl} openNewTab>
                      {epic.key}
                    </Link>
                  ) : (
                    <Text key={epic.key}>{epic.key}</Text>
                  );
                })}
              </Stack>
            </Box>
          )}
        </Stack>
      )}
    </Stack>
  );
}
