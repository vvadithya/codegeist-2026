/**
 * @fileoverview Jira Global Page (`jira:globalPage`): Portfolio Risk Radar across all projects.
 */
import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import {
  BarChart,
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import type { DashboardFunctions, PortfolioOverview } from '../../resolvers/dashboardResolver';
import { VERDICT_CHART_PALETTE, VERDICT_LOZENGE_APPEARANCE } from '../components/chartColors';
import { sectionDivider } from '../components/sectionDivider';

const invoke = makeInvoke<DashboardFunctions>();

export function PortfolioPage() {
  const [overview, setOverview] = useState<PortfolioOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getPortfolioOverview');
      setOverview(data);
    } catch (err) {
      console.error('Failed to load portfolio overview', err);
      setError('Couldn’t load the portfolio risk overview. Try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio]);

  async function handleSyncAll() {
    setSyncingAll(true);
    setError(null);
    setStatusBanner(null);
    try {
      const result = await invoke('syncAllProjects');
      setOverview(result.overview);
      setStatusBanner(
        `Synced ${result.syncedProjects.length} projects (${result.syncedProjects.join(', ') || 'none'}).` +
          (result.failedProjects.length > 0
            ? ` Failed: ${result.failedProjects.map((f) => f.projectKey).join(', ')}.`
            : ''),
      );
    } catch (err) {
      console.error('Failed to sync all projects', err);
      setError('Couldn’t sync all projects right now. Try again.');
    } finally {
      setSyncingAll(false);
    }
  }

  if (loading && !overview) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading portfolio risk radar" />
        <Text>Loading portfolio risk overview…</Text>
      </Inline>
    );
  }

  if (error && !overview) {
    return (
      <SectionMessage appearance="error" title="Couldn’t load portfolio">
        <Button onClick={() => void loadPortfolio()}>Retry</Button>
      </SectionMessage>
    );
  }

  if (!overview) return null;

  const chartData = overview.projects.map((proj) => ({
    project: proj.projectKey,
    readiness: proj.readiness.score,
    verdict: proj.readiness.verdict,
  }));

  const head = {
    cells: [
      { key: 'project', content: 'Project' },
      { key: 'verdict', content: 'Gate Verdict' },
      { key: 'score', content: 'Readiness' },
      { key: 'blocking', content: 'Blocking (Crit/High)' },
      { key: 'total', content: 'Total Risks' },
      { key: 'trend', content: 'Trend' },
      { key: 'twg', content: 'Teamwork Graph' },
      { key: 'source', content: 'Source' },
    ],
  };

  const rows = overview.projects.map((proj) => ({
    key: proj.projectKey,
    cells: [
      { key: 'project', content: proj.projectKey },
      {
        key: 'verdict',
        content: (
          <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[proj.readiness.verdict]}>
            {proj.readiness.verdict}
          </Lozenge>
        ),
      },
      { key: 'score', content: `${proj.readiness.score}/100` },
      { key: 'blocking', content: `${proj.readiness.blockingCount} (${proj.criticalCount}C / ${proj.highCount}H)` },
      { key: 'total', content: String(proj.totalRisks) },
      { key: 'trend', content: proj.trend },
      {
        key: 'twg',
        content: proj.teamworkGraphConnected
          ? `Connected (${proj.teams.length} teams)`
          : 'Ready on sync',
      },
      { key: 'source', content: proj.source === 'live' ? 'Live' : 'Sample' },
    ],
  }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" space="space.200" alignBlock="center" shouldWrap>
        <Heading as="h1" size="large">Risk Radar Portfolio</Heading>
        <Inline space="space.100">
          <Button appearance="primary" onClick={() => void handleSyncAll()} isDisabled={syncingAll}>
            {syncingAll ? 'Syncing All…' : 'Sync All Projects'}
          </Button>
          <Button onClick={() => void loadPortfolio()} isDisabled={syncingAll || loading}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      <Inline space="space.200" shouldWrap>
        <Box xcss={sectionDivider}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Average readiness</Text>
            <Heading as="h3" size="medium">{overview.averageReadiness}/100</Heading>
          </Stack>
        </Box>
        <Box xcss={sectionDivider}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Hold</Text>
            <Heading as="h3" size="medium">{overview.holdCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={sectionDivider}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Caution</Text>
            <Heading as="h3" size="medium">{overview.cautionCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={sectionDivider}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Ship</Text>
            <Heading as="h3" size="medium">{overview.shipCount}</Heading>
          </Stack>
        </Box>
      </Inline>

      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {statusBanner && (
        <SectionMessage appearance="success">
          <Text>{statusBanner}</Text>
        </SectionMessage>
      )}
      {overview.discoveredUnsyncedProjects.length > 0 && (
        <SectionMessage appearance="information" title="Projects awaiting sync">
          <Text>
            Select Sync All Projects to sync the next batch:{' '}
            {overview.discoveredUnsyncedProjects.join(', ')}
          </Text>
        </SectionMessage>
      )}

      {overview.bottlenecks && overview.bottlenecks.length > 0 && (
        <Box xcss={sectionDivider}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Heading as="h3" size="small">
                Cross-project bottlenecks
              </Heading>
              {typeof overview.shadowDependenciesCount === 'number' && overview.shadowDependenciesCount > 0 && (
                <Lozenge appearance="inprogress">
                  {overview.shadowDependenciesCount} Shadow Dependencies
                </Lozenge>
              )}
            </Inline>
            {overview.bottlenecks.map((item) => (
              <Text key={item.projectKey}>
                {item.projectKey} blocks {item.blockedProjects.join(', ')} ({item.explicitChains} explicit ·{' '}
                {item.shadowChains} shadow)
                {item.topBlockerKey
                  ? ` — top blocker ${item.topBlockerKey}${
                      item.topBlockerLeveragePts ? ` (+${item.topBlockerLeveragePts} pts org-wide leverage)` : ''
                    }`
                  : ''}
              </Text>
            ))}
          </Stack>
        </Box>
      )}

      {chartData.length > 0 && (
        <BarChart
          title="Readiness by project"
          data={chartData}
          xAccessor="project"
          yAccessor="readiness"
          colorAccessor="verdict"
          colorPalette={VERDICT_CHART_PALETTE}
          height={280}
        />
      )}

      <DynamicTable
        caption="Projects"
        head={head}
        rows={rows}
        rowsPerPage={10}
      />
    </Stack>
  );
}
