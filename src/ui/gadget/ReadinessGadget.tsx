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
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import type { DashboardFunctions, PortfolioOverview } from '../../resolvers/dashboardResolver';
import { VERDICT_LOZENGE_APPEARANCE } from '../components/chartColors';
import { SeverityBadge } from '../components/SeverityBadge';

const invoke = makeInvoke<DashboardFunctions>();

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.150',
});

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
        <Text>Loading Release Readiness…</Text>
      </Inline>
    );
  }

  if (error || !overview || overview.projects.length === 0) {
    return (
      <SectionMessage appearance="error" title="Release Readiness unavailable">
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

      <Box xcss={cardStyle}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[active.readiness.verdict]}>
              {active.readiness.verdict}
            </Lozenge>
            <Heading as="h3" size="small">
              {active.projectKey} Readiness: {active.readiness.score}/100
            </Heading>
          </Inline>
          <ProgressBar
            ariaLabel="Widget readiness score"
            value={Math.max(0, Math.min(1, active.readiness.score / 100))}
            appearance={active.readiness.verdict === 'SHIP' ? 'success' : 'default'}
          />
          <Inline space="space.100" shouldWrap>
            <SeverityBadge severity="critical" />
            <Text>{active.criticalCount}</Text>
            <SeverityBadge severity="high" />
            <Text>{active.highCount}</Text>
            <SeverityBadge severity="medium" />
            <Text>{active.mediumCount}</Text>
          </Inline>
        </Stack>
      </Box>

      <Stack space="space.075">
        <Text color="color.text.subtle">Top Gate Signals</Text>
        {active.readiness.topReasons.slice(0, 3).map((reason) => (
          <Text key={reason}>• {reason}</Text>
        ))}
        {active.teams.length > 0 && (
          <Text color="color.text.subtle">
            Teamwork Graph Teams: {active.teams.join(', ')}
          </Text>
        )}
        {safeSiteUrl ? (
          <Link
            href={`${safeSiteUrl}/browse/${encodeURIComponent(active.projectKey)}`}
            openNewTab
          >
            Open {active.projectKey} in Jira for full Risk Radar remediation
          </Link>
        ) : (
          <Text color="color.text.subtle">
            Open Risk Radar in the {active.projectKey} project sidebar for full remediation.
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
