import {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import type { DashboardSnapshot } from '../../resolvers/dashboardResolver';
import { computeReleaseReadiness } from '../../risk/readiness';
import type { PathToGreenPlan } from '../../types';
import { VERDICT_LOZENGE_APPEARANCE } from './chartColors';

const heroStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
  padding: 'space.250',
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
  const deltaText =
    readiness.deltaFromPrevious === null
      ? null
      : readiness.deltaFromPrevious > 0
        ? `+${readiness.deltaFromPrevious} vs previous sync`
        : readiness.deltaFromPrevious < 0
          ? `${readiness.deltaFromPrevious} vs previous sync`
          : 'No change vs previous sync';

  return (
    <Box xcss={heroStyle}>
      <Stack space="space.150">
        <Inline spread="space-between" space="space.200" alignBlock="center" shouldWrap>
          <Inline space="space.150" alignBlock="center" shouldWrap>
            {!isUnsynced && <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[readiness.verdict]}>{readiness.verdict}</Lozenge>}
            <Heading as="h2" size="medium">
              {isUnsynced ? 'Release readiness unavailable' : `Release Readiness: ${readiness.score}/100`}
            </Heading>
            <Lozenge appearance={isLive ? 'success' : 'default'}>
              {isUnsynced ? 'Not synced' : isLive ? 'Live data' : 'Sample data'}
            </Lozenge>
            <Lozenge appearance={twgConnected ? 'inprogress' : 'default'}>
              {twgConnected
                ? `Teamwork Graph: Connected (${twgTeamsCount} teams)`
                : 'Teamwork Graph: Ready on Sync'}
            </Lozenge>
          </Inline>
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

        {!isUnsynced && <ProgressBar
          ariaLabel="Release readiness score"
          value={Math.max(0, Math.min(1, readiness.score / 100))}
          appearance={readiness.verdict === 'SHIP' ? 'success' : 'default'}
        />}

        {!isUnsynced && readiness.topReasons.length > 0 && (
          <Text color="color.text.subtle">
            {readiness.verdict === 'SHIP'
              ? `Gate status: ${readiness.topReasons[0]}`
              : `Primary gate blockers: ${readiness.topReasons.slice(0, 2).join(' · ')}`}
          </Text>
        )}

        {snapshot.changeDelta &&
          (snapshot.changeDelta.newRiskIds.length > 0 ||
            snapshot.changeDelta.resolvedRiskIds.length > 0) && (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text color="color.text.subtle">Since previous sync:</Text>
              {snapshot.changeDelta.newRiskIds.length > 0 && (
                <Lozenge appearance="removed">+{snapshot.changeDelta.newRiskIds.length} new risks</Lozenge>
              )}
              {snapshot.changeDelta.resolvedRiskIds.length > 0 && (
                <Lozenge appearance="success">{snapshot.changeDelta.resolvedRiskIds.length} resolved</Lozenge>
              )}
            </Inline>
          )}

        {!isUnsynced && optimalPlan && optimalPlan.steps.length > 0 && (
          <Text color="color.text.subtle">
            Shortest Path to {optimalPlan.targetVerdict}: complete {optimalPlan.steps.length} item(s) to move{' '}
            {optimalPlan.baselineVerdict} ({optimalPlan.baselineScore}) → {optimalPlan.projectedVerdict} (
            {optimalPlan.projectedScore}/100, +{optimalPlan.totalScoreDelta} pts).
          </Text>
        )}

        {isUnsynced ? (
          <Text color="color.text.subtle">Sync {snapshot.projectKey} to calculate release readiness from Jira data.</Text>
        ) : <Inline spread="space-between" space="space.200" shouldWrap>
          <Text color="color.text.subtle">
            {snapshot.projectKey} · Computed {computedAt} UTC · Trend: {snapshot.summary.trend} ·{' '}
            {readiness.blockingCount} blocking risks
          </Text>
          {deltaText && <Text color="color.text.subtle">{deltaText}</Text>}
        </Inline>}
      </Stack>
    </Box>
  );
}
