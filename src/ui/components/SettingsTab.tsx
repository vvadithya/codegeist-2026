import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  Stack,
  Text,
  Textfield,
  Toggle,
  xcss,
} from '@forge/react';
import type { ProjectMapping } from '../../storage/riskConfig';
import type { GatePolicy, RuleConfig } from '../../types';

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const RULES_CATALOG: Array<{ id: string; label: string; description: string }> = [
  { id: 'R01', label: 'Orphaned Dependency', description: 'Cross-project dependency targeting an unassigned open issue.' },
  { id: 'R02', label: 'Stale Spec / ADR', description: 'Confluence spec >30d old while linked Jira epic moved recently.' },
  { id: 'R03', label: 'Deployment / Release Drift', description: 'Production version or Jira fixVersion release schedule mismatch.' },
  { id: 'R04', label: 'Missing Runbook', description: 'Shipping service or active release lacks a Confluence runbook.' },
  { id: 'R05', label: 'Single Point of Failure', description: 'One owner holds >=80% of commits or active project epics.' },
  { id: 'R06', label: 'Blocked Critical Path', description: 'Multi-hop unresolved dependency chain blocking delivery.' },
  { id: 'R07', label: 'Scope Creep', description: 'Epic child issues grew >50% in 14d without matching capacity.' },
  { id: 'R08', label: 'Untested Integration', description: 'Cross-project link lacks shared integration test evidence.' },
  { id: 'R09', label: 'Team Ownership Gap', description: 'Teamwork Graph shows unowned space or disjoint team handoff.' },
  { id: 'R10', label: 'Cross-Team Bottleneck', description: 'Teamwork Graph shows multi-project contributor overload or threatened Atlassian Goal.' },
];

function readInputValue(event: unknown): string {
  if (typeof event === 'string') return event;
  const target = (event as { target?: { value?: unknown } } | undefined)?.target;
  return typeof target?.value === 'string' ? target.value : '';
}

const DEFAULT_POLICY: GatePolicy = {
  enabled: true,
  blockOnHold: true,
  blockOnCaution: false,
  minScore: 50,
  overrideLabel: 'risk-radar-override',
};

interface SettingsTabProps {
  projectKey: string;
  ruleConfigs: RuleConfig[];
  mapping: ProjectMapping | null;
  gatePolicy?: GatePolicy | null;
  saving: boolean;
  onSave: (payload: {
    ruleConfigs: RuleConfig[];
    spaceKeys: string[];
    repository?: string;
    gatePolicy?: GatePolicy;
  }) => void;
}

export function SettingsTab({
  projectKey,
  ruleConfigs,
  mapping,
  gatePolicy,
  saving,
  onSave,
}: SettingsTabProps) {
  const buildEnabledMap = (configs: RuleConfig[]) => {
    const map: Record<string, boolean> = {};
    for (const rule of RULES_CATALOG) {
      const existing = configs.find((c) => c.ruleId === rule.id);
      map[rule.id] = existing ? existing.enabled : true;
    }
    return map;
  };

  const [enabledByRule, setEnabledByRule] = useState<Record<string, boolean>>(() =>
    buildEnabledMap(ruleConfigs),
  );
  const [spacesInput, setSpacesInput] = useState(
    (mapping?.spaceKeys || [projectKey, 'ARCH']).join(', '),
  );
  const [repoInput, setRepoInput] = useState(mapping?.repository || '');
  const [policy, setPolicy] = useState<GatePolicy>(() => gatePolicy || { ...DEFAULT_POLICY });

  useEffect(() => {
    setEnabledByRule(buildEnabledMap(ruleConfigs));
    setSpacesInput((mapping?.spaceKeys || [projectKey, 'ARCH']).join(', '));
    setRepoInput(mapping?.repository || '');
    setPolicy(gatePolicy || { ...DEFAULT_POLICY });
  }, [projectKey, ruleConfigs, mapping, gatePolicy]);

  function handleSave() {
    const nextConfigs: RuleConfig[] = RULES_CATALOG.map((rule) => ({
      ruleId: rule.id,
      enabled: enabledByRule[rule.id] !== false,
    }));
    const spaceKeys = spacesInput
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    onSave({
      ruleConfigs: nextConfigs,
      spaceKeys,
      repository: repoInput.trim() || undefined,
      gatePolicy: policy,
    });
  }

  return (
    <Stack space="space.250">
      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Heading as="h3" size="small">
            Confluence & Repository Mapping ({projectKey})
          </Heading>
          <Label labelFor="settings-spaces">Confluence Space Keys (comma-separated)</Label>
          <Textfield
            id="settings-spaces"
            value={spacesInput}
            placeholder="PLAT, ARCH, INFRA"
            onChange={(event) => setSpacesInput(readInputValue(event))}
          />
          <Label labelFor="settings-repo">Bitbucket Repository (optional, workspace/repo)</Label>
          <Textfield
            id="settings-repo"
            value={repoInput}
            placeholder="workspace/service-repo"
            onChange={(event) => setRepoInput(readInputValue(event))}
          />
        </Stack>
      </Box>

      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Heading as="h3" size="small">
            Risk Detection Rules (R01–R10)
          </Heading>
          {RULES_CATALOG.map((rule) => {
            const checked = enabledByRule[rule.id] !== false;
            return (
              <Inline key={rule.id} spread="space-between" space="space.200" alignBlock="center">
                <Stack space="space.025">
                  <Text>
                    {rule.id} · {rule.label}
                  </Text>
                  <Text color="color.text.subtle">{rule.description}</Text>
                </Stack>
                <Toggle
                  id={`toggle-${rule.id}`}
                  label={`Enable ${rule.id}`}
                  isChecked={checked}
                  onChange={() =>
                    setEnabledByRule((prev) => ({ ...prev, [rule.id]: !checked }))
                  }
                />
              </Inline>
            );
          })}
        </Stack>
      </Box>

      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Heading as="h3" size="small">
            Workflow Gate &amp; Break-Glass Policy ({projectKey})
          </Heading>
          <Text color="color.text.subtle">
            Controls the Risk Radar Jira workflow validator &amp; Automation gate. Adding the override label permits P0 hotfixes and records a SHA-256 audit entry.
          </Text>
          <Inline spread="space-between" space="space.200" alignBlock="center">
            <Text>Enable Jira transition gate</Text>
            <Toggle
              id="toggle-gate-enabled"
              label="Enable Jira transition gate"
              isChecked={policy.enabled}
              onChange={() => setPolicy((prev) => ({ ...prev, enabled: !prev.enabled }))}
            />
          </Inline>
          <Inline spread="space-between" space="space.200" alignBlock="center">
            <Text>Block transitions on HOLD verdict</Text>
            <Toggle
              id="toggle-gate-hold"
              label="Block transitions on HOLD"
              isChecked={policy.blockOnHold}
              onChange={() => setPolicy((prev) => ({ ...prev, blockOnHold: !prev.blockOnHold }))}
            />
          </Inline>
          <Inline spread="space-between" space="space.200" alignBlock="center">
            <Text>Block transitions on CAUTION verdict</Text>
            <Toggle
              id="toggle-gate-caution"
              label="Block transitions on CAUTION"
              isChecked={policy.blockOnCaution}
              onChange={() =>
                setPolicy((prev) => ({ ...prev, blockOnCaution: !prev.blockOnCaution }))
              }
            />
          </Inline>
          <Label labelFor="gate-min-score">Minimum Readiness Score (0–100)</Label>
          <Textfield
            id="gate-min-score"
            value={String(policy.minScore)}
            onChange={(event) => {
              const parsed = Number(readInputValue(event));
              if (Number.isFinite(parsed)) {
                setPolicy((prev) => ({
                  ...prev,
                  minScore: Math.max(0, Math.min(100, Math.round(parsed))),
                }));
              }
            }}
          />
          <Label labelFor="gate-override-label">Break-Glass Override Label</Label>
          <Textfield
            id="gate-override-label"
            value={policy.overrideLabel}
            placeholder="risk-radar-override"
            onChange={(event) =>
              setPolicy((prev) => ({
                ...prev,
                overrideLabel: readInputValue(event) || 'risk-radar-override',
              }))
            }
          />
        </Stack>
      </Box>

      <Inline space="space.100">
        <Button appearance="primary" onClick={handleSave} isDisabled={saving}>
          {saving ? 'Saving & Recomputing…' : 'Save & Recompute'}
        </Button>
      </Inline>
    </Stack>
  );
}
