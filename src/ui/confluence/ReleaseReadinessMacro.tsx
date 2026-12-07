/**
 * @fileoverview Live Confluence Macro (`macro`, `render: native`, `config: true`).
 * Embeds a live SHIP/CAUTION/HOLD readiness gate, top blockers, and Path to Green inside Confluence Launch Plans.
 */
import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Tag,
  TagGroup,
  Text,
  Textfield,
  useConfig,
  xcss,
} from '@forge/react';
import type { DashboardFunctions, MacroReadinessPayload } from '../../resolvers/dashboardResolver';
import { VERDICT_LOZENGE_APPEARANCE } from '../components/chartColors';

const invoke = makeInvoke<DashboardFunctions>();

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
  padding: 'space.200',
});

export interface MacroConfigValues {
  projectKey?: string;
  showPathToGreen?: string;
}

const DEFAULT_CONFIG: Required<MacroConfigValues> = {
  projectKey: '',
  showPathToGreen: 'true',
};

export function MacroConfig() {
  return (
    <Stack space="space.150">
      <Label labelFor="macro-project">Jira Project Key (blank = primary monitored project)</Label>
      <Textfield
        name="projectKey"
        id="macro-project"
        placeholder="MOBL"
        defaultValue={DEFAULT_CONFIG.projectKey}
      />
      <Label labelFor="macro-path">Show Shortest Path to Green (true / false)</Label>
      <Textfield
        name="showPathToGreen"
        id="macro-path"
        defaultValue={DEFAULT_CONFIG.showPathToGreen}
      />
    </Stack>
  );
}

export function ReleaseReadinessMacro() {
  const rawConfig = useConfig() as MacroConfigValues | undefined;
  const config = {
    projectKey: rawConfig?.projectKey?.trim().toUpperCase() || DEFAULT_CONFIG.projectKey,
    showPathToGreen:
      (rawConfig?.showPathToGreen ?? DEFAULT_CONFIG.showPathToGreen).toLowerCase() !== 'false',
  };

  const [data, setData] = useState<MacroReadinessPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMacro = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke(
        'getMacroReadiness',
        config.projectKey ? { projectKey: config.projectKey } : {},
      );
      setData(res);
    } catch (err) {
      console.error('Failed to load Risk Radar macro readiness', err);
      setError('Couldn’t load Risk Radar readiness gate.');
    } finally {
      setLoading(false);
    }
  }, [config.projectKey]);

  useEffect(() => {
    void loadMacro();
  }, [loadMacro]);

  if (loading && !data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading Risk Radar Gate" />
        <Text>Loading live Release Readiness Gate…</Text>
      </Inline>
    );
  }

  if (error || !data) {
    return (
      <SectionMessage appearance="error" title="Risk Radar Gate unavailable">
        <Button onClick={() => void loadMacro()}>Retry</Button>
      </SectionMessage>
    );
  }

  return (
    <Box xcss={cardStyle}>
      <Stack space="space.150">
        <Inline spread="space-between" space="space.150" alignBlock="center" shouldWrap>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[data.readiness.verdict]}>
              {data.readiness.verdict}
            </Lozenge>
            <Heading as="h3" size="small">
              {data.projectKey} Release Readiness: {data.readiness.score}/100
            </Heading>
            <Lozenge appearance={data.source === 'live' ? 'success' : 'default'}>
              {data.source === 'live' ? 'Live data' : 'Sample data'}
            </Lozenge>
          </Inline>
          <Button appearance="subtle" onClick={() => void loadMacro()}>
            Refresh
          </Button>
        </Inline>

        <ProgressBar
          ariaLabel="Macro release readiness"
          value={Math.max(0, Math.min(1, data.readiness.score / 100))}
          appearance={data.readiness.verdict === 'SHIP' ? 'success' : 'default'}
        />

        {data.readiness.topReasons.length > 0 && (
          <Stack space="space.025">
            {data.readiness.topReasons.slice(0, 2).map((reason) => (
              <Text key={reason} color="color.text.subtle">
                • {reason}
              </Text>
            ))}
          </Stack>
        )}

        {config.showPathToGreen && data.optimalPlan && data.optimalPlan.steps.length > 0 && (
          <Text>
            Shortest Path to {data.optimalPlan.targetVerdict}:{' '}
            {data.optimalPlan.steps.map((s) => `${s.intervention.label} (+${s.scoreDelta})`).join(' → ')}{' '}
            (Projected: {data.optimalPlan.projectedVerdict} {data.optimalPlan.projectedScore}/100)
          </Text>
        )}

        {data.teams.length > 0 && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text color="color.text.subtle">Teamwork Graph Teams:</Text>
            <TagGroup>
              {data.teams.map((team) => (
                <Tag key={team} text={team} color="purple" />
              ))}
            </TagGroup>
          </Inline>
        )}
      </Stack>
    </Box>
  );
}
