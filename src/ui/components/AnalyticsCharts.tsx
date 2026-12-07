import {
  Box,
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
import type { DashboardSnapshot } from '../../resolvers/dashboardResolver';
import { computeReleaseReadiness } from '../../risk/readiness';
import type { ReadinessHistoryPoint, RiskCategory, RiskSeverity } from '../../types';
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

interface AnalyticsChartsProps {
  snapshot: DashboardSnapshot;
  history: ReadinessHistoryPoint[];
}

export function AnalyticsCharts({ snapshot, history }: AnalyticsChartsProps) {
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
    </Stack>
  );
}
