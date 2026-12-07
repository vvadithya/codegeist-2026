import {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import type { DashboardSnapshot } from '../../resolvers/dashboardResolver';
import { computeReleaseReadiness } from '../../risk/readiness';
import type { PathToGreenPlan } from '../../types';
import { VERDICT_LOZENGE_APPEARANCE } from './chartColors';

const heroStyle = xcss({
  borderBottomColor: 'color.border',
  borderBottomStyle: 'solid',
  borderBottomWidth: 'border.width',
  paddingBlockEnd: 'space.200',
});

interface ReadinessHeroProps {
  snapshot: DashboardSnapshot;
  demoMode: boolean;
  isBusy: boolean;
  syncing: boolean;
  optimalPlan?: PathToGreenPlan | null;
  onSyncNow: () => void;
  onReload: () => void;
  onToggleDemo: () => void;
  onIssuePassport?: () => void;
}

export function ReadinessHero({
  snapshot,
  demoMode,
  isBusy,
  syncing,
  optimalPlan,
  onSyncNow,
  onReload,
  onToggleDemo,
  onIssuePassport,
}: ReadinessHeroProps) {
  const isLive = snapshot.source === 'live';
  const isUnsynced = snapshot.source === 'unsynced';
  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const computedAt = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(snapshot.computedAt));

  const twgTeamsCount = snapshot.teamworkGraph?.teams?.length ?? 0;
  const twgConnected = Boolean(snapshot.teamworkGraph?.available);
  const scoreChange = readiness.deltaFromPrevious;
  const changes = snapshot.changeDelta;

  return (
    <Box xcss={heroStyle}>
      <Stack space="space.150">
        <Inline spread="space-between" space="space.200" alignBlock="start" shouldWrap>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Heading as="h2" size="medium">
                {isUnsynced ? 'Release readiness unavailable' : `Release readiness · ${readiness.score}/100`}
              </Heading>
              {!isUnsynced && (
                <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[readiness.verdict]}>{readiness.verdict}</Lozenge>
              )}
            </Inline>
            {!isUnsynced && (
              <Inline space="space.100" shouldWrap>
                <Text size="small" color="color.text.subtle">{snapshot.projectKey}</Text>
                <Text size="small" color="color.text.subtle">{isLive ? 'Live data' : 'Sample data'}</Text>
                <Text size="small" color="color.text.subtle">Updated {computedAt} UTC</Text>
              </Inline>
            )}
          </Stack>
          <Inline space="space.100" shouldWrap>
            <Button appearance="primary" onClick={onSyncNow} isDisabled={isBusy}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
            <Button onClick={onReload} isDisabled={isBusy}>
              Refresh
            </Button>
            {onIssuePassport && !isUnsynced && (
              <Button appearance="subtle" onClick={onIssuePassport} isDisabled={isBusy}>
                Issue Release Passport
              </Button>
            )}
            <Button appearance="subtle" onClick={onToggleDemo} isDisabled={isBusy}>
              {demoMode ? 'Back to Live' : 'Demo Scenario'}
            </Button>
          </Inline>
        </Inline>

        {isUnsynced ? (
          <Text color="color.text.subtle">Sync {snapshot.projectKey} to calculate its readiness.</Text>
        ) : (
          <Stack space="space.050">
            <Inline space="space.150" shouldWrap>
              <Text size="small" weight="medium">
                {readiness.blockingCount} {readiness.blockingCount === 1 ? 'blocking risk' : 'blocking risks'}
              </Text>
              {twgConnected && <Text size="small" color="color.text.subtle">Teams in graph: {twgTeamsCount}</Text>}
              {scoreChange !== null && scoreChange !== 0 && (
                <Text size="small" color="color.text.subtle">{scoreChange > 0 ? '+' : ''}{scoreChange} points since last sync</Text>
              )}
              {changes && changes.newRiskIds.length > 0 && (
                <Text size="small" color="color.text.subtle">{changes.newRiskIds.length} new since last sync</Text>
              )}
              {changes && changes.resolvedRiskIds.length > 0 && (
                <Text size="small" color="color.text.subtle">{changes.resolvedRiskIds.length} resolved</Text>
              )}
            </Inline>
            {readiness.topReasons[0] && <Text>{readiness.topReasons[0]}</Text>}
            {optimalPlan && optimalPlan.steps.length > 0 && (
              <Text size="small" color="color.text.subtle">
                {optimalPlan.steps.length} {optimalPlan.steps.length === 1 ? 'change' : 'changes'} could bring the score to{' '}
                {optimalPlan.projectedScore}/100 ({optimalPlan.projectedVerdict}).
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
