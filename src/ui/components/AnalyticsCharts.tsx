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
  xcss,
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
  CATEGORY_CHART_PALETTE,
  SEVERITY_CHART_PALETTE,
  TREND_CHART_PALETTE,
  VERDICT_LOZENGE_APPEARANCE,
} from './chartColors';

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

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
      <Inline space="space.200" shouldWrap>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Readiness Score</Text>
            <Heading as="h3" size="medium">{readiness.score}/100 ({readiness.verdict})</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Blocking Risks (Crit/High)</Text>
            <Heading as="h3" size="medium">{readiness.blockingCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Linked Projects Impacted</Text>
            <Heading as="h3" size="medium">{crossProjectCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Teamwork Graph Teams</Text>
            <Heading as="h3" size="medium">{teamsCount}</Heading>
          </Stack>
        </Box>
      </Inline>

      {forecast && (
        <Box xcss={cardStyle}>
          <Stack space="space.075">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={FORECAST_APPEARANCE[forecast.status]}>
                {forecast.status === 'at_risk'
                  ? 'FORECAST: AT RISK'
                  : forecast.status === 'watch'
                    ? 'FORECAST: WATCH'
                    : 'FORECAST: ON TRACK'}
              </Lozenge>
              <Heading as="h3" size="small">
                Predictive Release Weather Forecast
              </Heading>
            </Inline>
            <Text>{forecast.headline}</Text>
          </Stack>
        </Box>
      )}

      <Box xcss={cardStyle}>
        <Stack space="space.075">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[readiness.verdict]}>
              {readiness.verdict}
            </Lozenge>
            <Heading as="h3" size="small">
              Release Gate Rationale
            </Heading>
          </Inline>
          {readiness.topReasons.map((reason) => (
            <Text key={reason}>{reason}</Text>
          ))}
        </Stack>
      </Box>

      {onRunPreMortem && (
        <Box xcss={cardStyle}>
          <Stack space="space.150">
            <Inline spread="space-between" space="space.100" alignBlock="center" shouldWrap>
              <Stack space="space.025">
                <Heading as="h3" size="small">
                  Automated Atlassian Release Pre-Mortem
                </Heading>
                <Text color="color.text.subtle">
                  Synthesizes live graph blockers, shadow dependencies, and specs into the Top 3 Sev-1 outage modes if you ship today.
                </Text>
              </Stack>
              <Button appearance="primary" isDisabled={runningPreMortem} onClick={onRunPreMortem}>
                {runningPreMortem ? 'Analyzing…' : 'Run Release Pre-Mortem'}
              </Button>
            </Inline>
            {preMortem && (
              <Stack space="space.100">
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <Lozenge appearance="inprogress">
                    {preMortem.aiPowered ? 'Forge Claude AI' : 'Deterministic Pre-Mortem'}
                  </Lozenge>
                  <Text>{preMortem.headline}</Text>
                </Inline>
                {preMortem.failureModes.map((mode) => (
                  <Box key={mode.title} xcss={cardStyle}>
                    <Stack space="space.050">
                      <Inline space="space.100" alignBlock="center" shouldWrap>
                        <Lozenge appearance={mode.likelihood === 'High' ? 'removed' : 'moved'}>
                          {mode.likelihood.toUpperCase()} LIKELIHOOD
                        </Lozenge>
                        <Heading as="h4" size="xsmall">{mode.title}</Heading>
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
          title="Risks by Severity"
          subtitle={`${snapshot.risks.length} active risks in ${snapshot.projectKey}`}
          data={severityData}
          colorAccessor="severity"
          valueAccessor="count"
          labelAccessor="severity"
          colorPalette={SEVERITY_CHART_PALETTE}
          height={280}
          showMarkLabels
        />
      ) : (
        <Box xcss={cardStyle}>
          <Text>No active risks to chart by severity.</Text>
        </Box>
      )}

      {categoryData.length > 0 && (
        <HorizontalBarChart
          title="Risks by Rule Category (R01–R10)"
          data={categoryData}
          xAccessor="category"
          yAccessor="count"
          colorAccessor="category"
          colorPalette={CATEGORY_CHART_PALETTE}
          height={300}
        />
      )}

      {trendData.length >= 2 ? (
        <LineChart
          title="Release Readiness Trend"
          subtitle={`Last ${trendData.length} snapshot computations`}
          data={trendData}
          xAccessor="run"
          yAccessor="readiness"
          colorPalette={TREND_CHART_PALETTE}
          height={260}
        />
      ) : (
        <Box xcss={cardStyle}>
          <Text color="color.text.subtle">
            Run Sync now across two updates to build your Release Readiness historical trend line.
          </Text>
        </Box>
      )}

      {(ledgerEntries.length > 0 || ledgerVerification) && (
        <Box xcss={cardStyle}>
          <Stack space="space.150">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={ledgerVerification?.valid !== false ? 'success' : 'removed'}>
                {ledgerVerification?.valid !== false
                  ? `AUDIT CHAIN VERIFIED ✓ (${ledgerVerification?.checkedCount ?? ledgerEntries.length})`
                  : 'AUDIT CHAIN TAMPER DETECTED'}
              </Lozenge>
              <Heading as="h3" size="small">
                SHA-256 Release Governance Ledger
              </Heading>
            </Inline>
            {ledgerEntries.length === 0 ? (
              <Text color="color.text.subtle">
                No Break-Glass overrides or signed Release Passports recorded yet for {snapshot.projectKey}.
              </Text>
            ) : (
              [...ledgerEntries]
                .reverse()
                .slice(0, 6)
                .map((entry) => (
                  <Box key={entry.id} xcss={cardStyle}>
                    <Stack space="space.025">
                      <Inline space="space.100" alignBlock="center" shouldWrap>
                        <Lozenge
                          appearance={
                            entry.eventType === 'RELEASE_PASSPORT' ? 'success' : 'moved'
                          }
                        >
                          {entry.eventType.replace(/_/g, ' ')}
                        </Lozenge>
                        <Text>
                          {entry.verdict} ({entry.score}/100)
                          {entry.issueKey ? ` · ${entry.issueKey}` : ''}
                        </Text>
                      </Inline>
                      <Text>{entry.justification}</Text>
                      <Text color="color.text.subtle">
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
