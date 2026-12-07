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
  xcss,
} from '@forge/react';
import type { DashboardFunctions, PortfolioOverview } from '../../resolvers/dashboardResolver';
import type { ReleaseVerdict } from '../../types';

const invoke = makeInvoke<DashboardFunctions>();

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const verdictAppearance: Record<ReleaseVerdict, 'success' | 'moved' | 'removed'> = {
  SHIP: 'success',
  CAUTION: 'moved',
  HOLD: 'removed',
};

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
          <Lozenge appearance={verdictAppearance[proj.readiness.verdict]}>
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
        <Stack space="space.050">
          <Heading as="h1" size="large">Cross-Project Risk Radar — Portfolio</Heading>
          <Text color="color.text.subtle">
            Org-wide Release Readiness Gate across Jira, Confluence, and Teamwork Graph
          </Text>
        </Stack>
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
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">Avg Portfolio Readiness</Text>
            <Heading as="h3" size="medium">{overview.averageReadiness}/100</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">HOLD Gates</Text>
            <Heading as="h3" size="medium">{overview.holdCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">CAUTION Gates</Text>
            <Heading as="h3" size="medium">{overview.cautionCount}</Heading>
          </Stack>
        </Box>
        <Box xcss={cardStyle}>
          <Stack space="space.050">
            <Text color="color.text.subtle">SHIP Ready</Text>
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
        <SectionMessage appearance="information" title="Discovered Jira projects not yet synced">
          <Text>
            Synced snapshots stay saved automatically. Click Sync All Projects to evaluate the next batch (up to 4 per click):{' '}
            {overview.discoveredUnsyncedProjects.join(', ')}
          </Text>
        </SectionMessage>
      )}

      {chartData.length > 0 && (
        <BarChart
          title="Release Readiness Score by Project"
          subtitle="0–100 score (SHIP >= 80, CAUTION >= 50, HOLD < 50)"
          data={chartData}
          xAccessor="project"
          yAccessor="readiness"
          colorAccessor="verdict"
          height={280}
        />
      )}

      <DynamicTable
        caption="Portfolio Release Risk Matrix"
        head={head}
        rows={rows}
        rowsPerPage={10}
      />
    </Stack>
  );
}
