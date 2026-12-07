import {
  Box,
  Button,
  DonutChart,
  Heading,
  HorizontalBarChart,
  Inline,
  LineChart,
  Lozenge,
  Stack,
  Text,
} from '@forge/react';
import type { ReleasePreMortemResult } from '../../functions/ai/forgeLlmClient';
import type { DashboardSnapshot } from '../../resolvers/dashboardResolver';
import { computeReleaseReadiness } from '../../risk/readiness';
import type {
  LedgerVerificationResult,
  ReadinessHistoryPoint,
  ReleaseForecast,
  ReleaseLedgerEntry,
  RiskCategory,
  RiskSeverity,
} from '../../types';
import {
  SEVERITY_CHART_PALETTE,
  TREND_CHART_PALETTE,
  VERDICT_LOZENGE_APPEARANCE,
} from './chartColors';
import { sectionDivider } from './sectionDivider';

const SEVERITIES: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

const CATEGORY_LABELS: Record<RiskCategory, string> = {
  blocked_critical_path: 'Blocked Critical Path',
  deployment_drift: 'Deployment Drift',
  orphaned_dependency: 'Orphaned Dependency',
  single_point_of_failure: 'Single Point of Failure',
  team_ownership_gap: 'Team Ownership Gap',
  stale_spec: 'Stale Spec',
  missing_runbook: 'Missing Runbook',
  scope_creep: 'Scope Creep',
  untested_integration: 'Untested Integration',
  cross_team_bottleneck: 'Cross-Team Bottleneck',
};

const FORECAST_APPEARANCE: Record<ReleaseForecast['status'], 'success' | 'moved' | 'removed'> = {
  on_track: 'success',
  watch: 'moved',
  at_risk: 'removed',
};

interface AnalyticsChartsProps {
  snapshot: DashboardSnapshot;
  history: ReadinessHistoryPoint[];
  forecast?: ReleaseForecast | null;
  ledgerEntries?: ReleaseLedgerEntry[];
  ledgerVerification?: LedgerVerificationResult | null;
  preMortem?: ReleasePreMortemResult | null;
  runningPreMortem?: boolean;
  onRunPreMortem?: () => void;
}

export function AnalyticsCharts({
  snapshot,
  history,
  forecast,
  ledgerEntries = [],
  ledgerVerification,
  preMortem,
  runningPreMortem = false,
  onRunPreMortem,
}: AnalyticsChartsProps) {
  if (snapshot.source === 'unsynced') {
    return <Text color="color.text.subtle">Sync {snapshot.projectKey} to see readiness trends and risk counts.</Text>;
  }

  const readiness = snapshot.readiness ?? computeReleaseReadiness(snapshot.risks);
  const crossProjectCount = new Set(
    snapshot.risks.flatMap((r) => r.affectedProjects).filter((p) => p !== snapshot.projectKey),
  ).size;
  const teamsCount = snapshot.teamworkGraph?.teams?.length ?? 0;

  const severityData = SEVERITIES.map((sev) => ({
    severity: sev.charAt(0).toUpperCase() + sev.slice(1),
    count: snapshot.risks.filter((r) => r.severity === sev).length,
  })).filter((item) => item.count > 0);

  const categoryData = (Object.keys(CATEGORY_LABELS) as RiskCategory[])
    .map((category) => ({
      category: CATEGORY_LABELS[category],
      count: snapshot.risks.filter((r) => r.category === category).length,
    }))
    .filter((item) => item.count > 0);

  const trendData = history.map((point, index) => ({
    run: `#${index + 1}`,
    readiness: point.readinessScore,
    risks: point.total,
  }));

  return (
    <Stack space="space.300">
      <Inline space="space.300" shouldWrap>
        <Stack space="space.025">
          <Text size="small" color="color.text.subtle">Blocking risks</Text>
          <Text weight="semibold">{readiness.blockingCount}</Text>
        </Stack>
        <Stack space="space.025">
          <Text size="small" color="color.text.subtle">Other projects affected</Text>
          <Text weight="semibold">{crossProjectCount}</Text>
        </Stack>
        {snapshot.teamworkGraph?.available && (
          <Stack space="space.025">
            <Text size="small" color="color.text.subtle">Teams in graph</Text>
            <Text weight="semibold">{teamsCount}</Text>
          </Stack>
        )}
      </Inline>

      {forecast && (
        <Box xcss={sectionDivider}>
          <Stack space="space.075">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Heading as="h3" size="small">Release forecast</Heading>
              <Lozenge appearance={FORECAST_APPEARANCE[forecast.status]}>
                {forecast.status === 'at_risk' ? 'At risk' : forecast.status === 'watch' ? 'Watch' : 'On track'}
              </Lozenge>
            </Inline>
            <Text>{forecast.headline}</Text>
          </Stack>
        </Box>
      )}

      <Box xcss={sectionDivider}>
        <Stack space="space.075">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h3" size="small">Readiness factors</Heading>
          </Inline>
          {readiness.topReasons.map((reason) => (
            <Text key={reason}>{reason}</Text>
          ))}
        </Stack>
      </Box>

      {onRunPreMortem && (
        <Box xcss={sectionDivider}>
          <Stack space="space.150">
            <Inline spread="space-between" space="space.100" alignBlock="center" shouldWrap>
              <Heading as="h3" size="small">Release pre-mortem</Heading>
              <Button isDisabled={runningPreMortem} onClick={onRunPreMortem}>
                {runningPreMortem ? 'Analyzing…' : 'Run pre-mortem'}
              </Button>
            </Inline>
            {preMortem && (
              <Stack space="space.100">
                <Text>{preMortem.headline}</Text>
                <Text size="small" color="color.text.subtle">
                  {preMortem.aiPowered ? 'AI-generated analysis' : 'Rule-based analysis'}
                </Text>
                {preMortem.failureModes.map((mode) => (
                  <Box key={mode.title} xcss={sectionDivider}>
                    <Stack space="space.050">
                      <Inline space="space.100" alignBlock="center" shouldWrap>
                        <Heading as="h4" size="xsmall">{mode.title}</Heading>
                        <Text size="small" color="color.text.subtle">{mode.likelihood} likelihood</Text>
                      </Inline>
                      <Text>{mode.impact}</Text>
                      <Text color="color.text.subtle">Prevention: {mode.preventionAction}</Text>
                    </Stack>
                  </Box>
                ))}
              </Stack>
            )}
          </Stack>
        </Box>
      )}

      {severityData.length > 0 ? (
        <DonutChart
          title="Risks by severity"
          data={severityData}
          colorAccessor="severity"
          valueAccessor="count"
          labelAccessor="severity"
          colorPalette={SEVERITY_CHART_PALETTE}
          height={240}
          showMarkLabels
        />
      ) : (
        <Text color="color.text.subtle">No risks to chart.</Text>
      )}

      {categoryData.length > 0 && (
        <HorizontalBarChart
          title="Risks by category"
          data={categoryData}
          xAccessor="category"
          yAccessor="count"
          colorPalette={TREND_CHART_PALETTE}
          height={300}
        />
      )}

      {trendData.length >= 2 ? (
        <LineChart
          title="Readiness over time"
          subtitle={`Last ${trendData.length} snapshots`}
          data={trendData}
          xAccessor="run"
          yAccessor="readiness"
          colorPalette={TREND_CHART_PALETTE}
          height={260}
        />
      ) : (
        <Box xcss={sectionDivider}>
          <Text color="color.text.subtle">
            Readiness history appears after two snapshots.
          </Text>
        </Box>
      )}

      {(ledgerEntries.length > 0 || ledgerVerification) && (
        <Box xcss={sectionDivider}>
          <Stack space="space.150">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Heading as="h3" size="small">Release audit ledger</Heading>
              {ledgerVerification && ledgerEntries.length > 0 && (
                <Lozenge appearance={ledgerVerification.valid ? 'success' : 'removed'}>
                  {ledgerVerification.valid ? `Verified (${ledgerVerification.checkedCount})` : 'Verification failed'}
                </Lozenge>
              )}
            </Inline>
            {ledgerEntries.length === 0 ? (
              <Text color="color.text.subtle">
                No overrides or release passports recorded.
              </Text>
            ) : (
              [...ledgerEntries]
                .reverse()
                .slice(0, 6)
                .map((entry) => (
                  <Box key={entry.id} xcss={sectionDivider}>
                    <Stack space="space.025">
                      <Inline space="space.100" alignBlock="center" shouldWrap>
                        <Text weight="semibold">
                          {entry.eventType === 'RELEASE_PASSPORT' ? 'Release passport' : entry.eventType === 'BREAK_GLASS_OVERRIDE' ? 'Break-glass override' : entry.eventType.replace(/_/g, ' ').toLowerCase()}
                        </Text>
                        <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[entry.verdict]}>{entry.verdict}</Lozenge>
                        <Text size="small" color="color.text.subtle">
                          {entry.score}/100
                          {entry.issueKey ? ` · ${entry.issueKey}` : ''}
                        </Text>
                      </Inline>
                      <Text>{entry.justification}</Text>
                      <Text size="small" color="color.text.subtle">
                        SHA-256: {entry.entryHash.slice(0, 16)}… · Prev: {entry.prevHash.slice(0, 12)}
                      </Text>
                    </Stack>
                  </Box>
                ))
            )}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
