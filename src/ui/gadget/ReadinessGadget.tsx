/**
 * @fileoverview Jira Dashboard Gadget (`jira:dashboardGadget`): Compact Release Readiness Gate widget.
 */
import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import type { DashboardFunctions, PortfolioOverview } from '../../resolvers/dashboardResolver';
import { VERDICT_LOZENGE_APPEARANCE } from '../components/chartColors';
import { sectionDivider } from '../components/sectionDivider';

const invoke = makeInvoke<DashboardFunctions>();

export function ReadinessGadget() {
  const [overview, setOverview] = useState<PortfolioOverview | null>(null);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWidget = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getPortfolioOverview');
      setOverview(data);
      if (data.projects.length > 0) {
        setSelectedProject((prev) =>
          prev && data.projects.some((p) => p.projectKey === prev)
            ? prev
            : data.projects[0].projectKey,
        );
      }
    } catch (err) {
      console.error('Failed to load readiness gadget', err);
      setError('Couldn’t load Release Readiness widget.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWidget();
  }, [loadWidget]);

  if (loading && !overview) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading widget" />
        <Text>Loading readiness…</Text>
      </Inline>
    );
  }

  if (error || !overview || overview.projects.length === 0) {
    return (
      <SectionMessage appearance="error" title="Readiness unavailable">
        <Button onClick={() => void loadWidget()}>Retry</Button>
      </SectionMessage>
    );
  }

  const active =
    overview.projects.find((p) => p.projectKey === selectedProject) ?? overview.projects[0];
  const projectOptions = overview.projects.map((p) => ({
    value: p.projectKey,
    label: `${p.projectKey} (${p.readiness.verdict} · ${p.readiness.score}/100)`,
  }));
  const safeSiteUrl =
    overview.siteUrl && /^https:\/\//i.test(overview.siteUrl)
      ? overview.siteUrl.replace(/\/+$/, '')
      : '';

  return (
    <Stack space="space.200">
      <Inline spread="space-between" space="space.150" alignBlock="end" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="gadget-project">Project</Label>
          <Select
            inputId="gadget-project"
            options={projectOptions}
            value={projectOptions.find((o) => o.value === active.projectKey) ?? projectOptions[0]}
            onChange={(selected) => {
              const val = (selected as { value?: string } | null)?.value;
              if (val) setSelectedProject(val);
            }}
          />
        </Stack>
        <Button appearance="subtle" onClick={() => void loadWidget()}>
          Refresh
        </Button>
      </Inline>

      <Box xcss={sectionDivider}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[active.readiness.verdict]}>
              {active.readiness.verdict}
            </Lozenge>
            <Heading as="h3" size="small">{active.projectKey} · {active.readiness.score}/100</Heading>
          </Inline>
          {active.source === 'sample' && <Text size="small" color="color.text.subtle">Sample data</Text>}
          <Inline space="space.100" shouldWrap>
            <Text size="small">{active.criticalCount} critical</Text>
            <Text size="small">{active.highCount} high</Text>
            <Text size="small">{active.mediumCount} medium</Text>
          </Inline>
        </Stack>
      </Box>

      <Stack space="space.075">
        <Heading as="h4" size="xsmall">Readiness factors</Heading>
        {active.readiness.topReasons.slice(0, 3).map((reason) => (
          <Text key={reason}>{reason}</Text>
        ))}
        {active.teams.length > 0 && (
          <Text color="color.text.subtle">
            Teams: {active.teams.join(', ')}
          </Text>
        )}
        {safeSiteUrl ? (
          <Link
            href={`${safeSiteUrl}/browse/${encodeURIComponent(active.projectKey)}`}
            openNewTab
          >
            Open {active.projectKey} in Jira
          </Link>
        ) : (
          <Text color="color.text.subtle">
            Open the Risk Radar tab in {active.projectKey}.
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
