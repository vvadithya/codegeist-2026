import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  DynamicTable,
  Heading,
  HorizontalBarChart,
  Inline,
  Label,
  Lozenge,
  Select,
  Stack,
  Tag,
  TagGroup,
  Text,
  Toggle,
  xcss,
} from '@forge/react';
import type { SimulatePathToGreenResponse } from '../../resolvers/dashboardResolver';
import type {
  BlastRadiusResult,
  GraphDependencyEdge,
  PathToGreenPlan,
  SimulationIntervention,
} from '../../types';
import { IMPACT_CHART_PALETTE, VERDICT_LOZENGE_APPEARANCE } from './chartColors';

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.200',
});

const impactAppearance: Record<BlastRadiusResult['impactLevel'], 'removed' | 'moved' | 'inprogress' | 'default'> = {
  critical: 'removed',
  high: 'moved',
  medium: 'inprogress',
  low: 'default',
};

interface BlastRadiusTabProps {
  targets: BlastRadiusResult[];
  candidates?: SimulationIntervention[];
  optimalPlan?: PathToGreenPlan | null;
  simulationResult?: SimulatePathToGreenResponse | null;
  simulating?: boolean;
  shadowEdges?: GraphDependencyEdge[];
  remediating?: boolean;
  onSimulate?: (interventions: SimulationIntervention[]) => void;
  onPromoteShadow?: (sourceKey: string, targetKey: string, relationship: string) => void;
}

export function BlastRadiusTab({
  targets,
  candidates = [],
  optimalPlan,
  simulationResult,
  simulating = false,
  shadowEdges = [],
  remediating = false,
  onSimulate,
  onPromoteShadow,
}: BlastRadiusTabProps) {
  const [selectedKey, setSelectedKey] = useState<string>(targets[0]?.rootKey || '');
  const [selectedInterventionIds, setSelectedInterventionIds] = useState<string[]>([]);

  useEffect(() => {
    if (targets.length > 0 && !targets.some((t) => t.rootKey === selectedKey)) {
      setSelectedKey(targets[0].rootKey);
    }
  }, [targets, selectedKey]);

  function toggleIntervention(item: SimulationIntervention) {
    const nextIds = selectedInterventionIds.includes(item.id)
      ? selectedInterventionIds.filter((id) => id !== item.id)
      : [...selectedInterventionIds, item.id];
    setSelectedInterventionIds(nextIds);
    const nextItems = candidates.filter((c) => nextIds.includes(c.id));
    onSimulate?.(nextItems);
  }

  function applyOptimalPath() {
    if (!optimalPlan || optimalPlan.steps.length === 0) return;
    const ids = optimalPlan.steps.map((s) => s.intervention.id);
    setSelectedInterventionIds(ids);
    onSimulate?.(optimalPlan.steps.map((s) => s.intervention));
  }

  if (targets.length === 0) {
    return (
      <Box xcss={cardStyle}>
        <Text>No cross-project dependency links detected yet. Run Sync now to build the blast radius graph.</Text>
      </Box>
    );
  }

  const options = targets.map((target) => ({
    value: target.rootKey,
    label: `${target.rootKey}${target.rootSummary ? ` — ${target.rootSummary}` : ''} (${target.transitiveDependents.length} downstream)`,
  }));
  const active = targets.find((t) => t.rootKey === selectedKey) ?? targets[0];

  const hasDownstream = targets.some((t) => t.transitiveDependents.length > 0);
  const chartData = targets.map((target) => ({
    issue: target.rootKey,
    count: hasDownstream ? target.transitiveDependents.length : target.relatedRiskIds.length,
    impact: target.impactLevel.toUpperCase(),
  }));

  const cascadeTiers: Array<{ depth: number; issues: string[] }> =
    active.hopLevels && active.hopLevels.length > 0
      ? active.hopLevels
      : (() => {
          const tiers: Array<{ depth: number; issues: string[] }> = [];
          if (active.directDependents.length > 0) {
            tiers.push({ depth: 1, issues: active.directDependents });
          }
          const directSet = new Set(active.directDependents);
          const deeper = active.transitiveDependents.filter((k) => !directSet.has(k));
          if (deeper.length > 0) {
            tiers.push({ depth: 2, issues: deeper });
          }
          return tiers;
        })();

  const head = {
    cells: [
      { key: 'root', content: 'Issue / Epic' },
      { key: 'impact', content: 'Impact' },
      { key: 'direct', content: 'Direct' },
      { key: 'transitive', content: 'Transitive' },
      { key: 'projects', content: 'Projects' },
      { key: 'depth', content: 'Depth' },
    ],
  };

  const rows = targets.map((target) => ({
    key: target.rootKey,
    cells: [
      { key: 'root', content: target.rootKey },
      { key: 'impact', content: <Lozenge appearance={impactAppearance[target.impactLevel]}>{target.impactLevel.toUpperCase()}</Lozenge> },
      { key: 'direct', content: String(target.directDependents.length) },
      { key: 'transitive', content: String(target.transitiveDependents.length) },
      { key: 'projects', content: target.affectedProjects.join(', ') },
      { key: 'depth', content: String(target.maxDepth) },
    ],
  }));

  return (
    <Stack space="space.250">
      <HorizontalBarChart
        title={hasDownstream ? 'Blast Radius Hotspots (Downstream Items)' : 'Epic Risk Hotspots (Correlated Risks)'}
        subtitle={
          hasDownstream
            ? 'Total downstream dependent issues affected if the root item slips'
            : 'Number of active release risks referencing each epic'
        }
        data={chartData}
        xAccessor="issue"
        yAccessor="count"
        colorAccessor="impact"
        colorPalette={IMPACT_CHART_PALETTE}
        height={220}
      />

      <Stack space="space.075">
        <Label labelFor="blast-radius-epic">Inspect Epic / Issue Blast Radius</Label>
        <Select
          inputId="blast-radius-epic"
          options={options}
          value={options.find((opt) => opt.value === active.rootKey) ?? options[0]}
          onChange={(selected) => {
            const val = (selected as { value?: string } | null)?.value;
            if (val) setSelectedKey(val);
          }}
        />
      </Stack>

      <Box xcss={cardStyle}>
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={impactAppearance[active.impactLevel]}>
              {active.impactLevel.toUpperCase()} IMPACT
            </Lozenge>
            <Heading as="h3" size="small">
              {active.rootKey}{active.rootSummary ? ` · ${active.rootSummary}` : ''}
            </Heading>
          </Inline>

          <Stack space="space.100">
            <Heading as="h4" size="xsmall">Visual Dependency Cascade</Heading>
            <Inline space="space.150" alignBlock="center" shouldWrap>
              <Box xcss={cardStyle}>
                <Stack space="space.050">
                  <Lozenge appearance="removed">ROOT BLOCKER</Lozenge>
                  <TagGroup>
                    <Tag text={active.rootKey} color="red" />
                  </TagGroup>
                </Stack>
              </Box>
              {cascadeTiers.length === 0 ? (
                <Text color="color.text.subtle">No downstream cross-project dependencies detected.</Text>
              ) : (
                cascadeTiers.map((tier) => (
                  <Inline key={tier.depth} space="space.100" alignBlock="center">
                    <Text>→</Text>
                    <Box xcss={cardStyle}>
                      <Stack space="space.050">
                        <Lozenge appearance={tier.depth === 1 ? 'moved' : 'inprogress'}>
                          {tier.depth === 1
                            ? 'Hop 1 · Direct'
                            : tier.depth === 2
                              ? 'Hop 2 · Secondary'
                              : `Hop ${tier.depth} · Deep Cascade`}
                        </Lozenge>
                        <TagGroup>
                          {tier.issues.map((issue) => (
                            <Tag
                              key={issue}
                              text={issue}
                              color={tier.depth === 1 ? 'orange' : 'blue'}
                            />
                          ))}
                        </TagGroup>
                      </Stack>
                    </Box>
                  </Inline>
                ))
              )}
            </Inline>
          </Stack>
          <Text>
            Direct dependents ({active.directDependents.length}):{' '}
            {active.directDependents.length > 0 ? active.directDependents.join(', ') : 'None'}
          </Text>
          <Text>
            Transitive downstream impact ({active.transitiveDependents.length} items across max depth{' '}
            {active.maxDepth}):{' '}
            {active.transitiveDependents.length > 0 ? active.transitiveDependents.join(', ') : 'None'}
          </Text>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text color="color.text.subtle">Affected Projects:</Text>
            <TagGroup>
              {active.affectedProjects.map((proj) => (
                <Tag key={proj} text={proj} color="blue" />
              ))}
            </TagGroup>
          </Inline>
          {active.affectedTeams.length > 0 && (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text color="color.text.subtle">Teamwork Graph Teams:</Text>
              <TagGroup>
                {active.affectedTeams.map((team) => (
                  <Tag key={team} text={team} color="purple" />
                ))}
              </TagGroup>
            </Inline>
          )}
          {active.shadowDependents && active.shadowDependents.length > 0 && (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance="inprogress">SHADOW (Unlinked)</Lozenge>
              <Text color="color.text.subtle">
                Dark-matter dependencies discovered in text/specs: {active.shadowDependents.join(', ')}
              </Text>
            </Inline>
          )}
          {active.impactedGoals && active.impactedGoals.length > 0 && (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text color="color.text.subtle">Impacted Atlassian Goals:</Text>
              <TagGroup>
                {active.impactedGoals.map((goal) => (
                  <Tag key={goal} text={goal} color="teal" />
                ))}
              </TagGroup>
            </Inline>
          )}
        </Stack>
      </Box>

      {(candidates.length > 0 || optimalPlan) && (
        <Box xcss={cardStyle}>
          <Stack space="space.150">
            <Inline spread="space-between" space="space.100" alignBlock="center" shouldWrap>
              <Stack space="space.025">
                <Heading as="h3" size="small">
                  Path to Green — Counterfactual What-If Simulator
                </Heading>
                <Text color="color.text.subtle">
                  Toggle interventions to test score jumps using the real deterministic rules engine (zero Jira writes).
                </Text>
              </Stack>
              {optimalPlan && optimalPlan.steps.length > 0 && (
                <Button
                  appearance="primary"
                  isDisabled={simulating}
                  onClick={applyOptimalPath}
                >
                  Auto-select Shortest Path to {optimalPlan.targetVerdict}
                </Button>
              )}
            </Inline>

            {simulationResult?.simulation ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[simulationResult.simulation.baselineReadiness.verdict]}>
                  Before: {simulationResult.simulation.baselineReadiness.verdict} ({simulationResult.simulation.baselineReadiness.score}/100)
                </Lozenge>
                <Text>→</Text>
                <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[simulationResult.simulation.simulatedReadiness.verdict]}>
                  Simulated: {simulationResult.simulation.simulatedReadiness.verdict} ({simulationResult.simulation.simulatedReadiness.score}/100)
                </Lozenge>
                <Text color="color.text.subtle">
                  {simulationResult.simulation.scoreDelta >= 0
                    ? `+${simulationResult.simulation.scoreDelta}`
                    : simulationResult.simulation.scoreDelta}{' '}
                  pts · clears {simulationResult.simulation.clearedRiskIds.length} risk(s)
                </Text>
              </Inline>
            ) : optimalPlan && optimalPlan.steps.length > 0 ? (
              <Text color="color.text.subtle">
                Optimal plan: {optimalPlan.baselineVerdict} ({optimalPlan.baselineScore}) →{' '}
                {optimalPlan.projectedVerdict} ({optimalPlan.projectedScore}/100, +{optimalPlan.totalScoreDelta} pts in {optimalPlan.steps.length} steps)
              </Text>
            ) : null}

            {candidates.slice(0, 6).map((item) => {
              const checked = selectedInterventionIds.includes(item.id);
              const stepInfo = optimalPlan?.steps.find((s) => s.intervention.id === item.id);
              return (
                <Inline key={item.id} spread="space-between" space="space.150" alignBlock="center">
                  <Text>
                    {item.label}
                    {stepInfo ? ` (+${stepInfo.scoreDelta} pts)` : ''}
                  </Text>
                  <Toggle
                    id={`sim-${item.id}`}
                    label={item.label}
                    isChecked={checked}
                    onChange={() => toggleIntervention(item)}
                  />
                </Inline>
              );
            })}
          </Stack>
        </Box>
      )}

      {shadowEdges.length > 0 && (
        <Box xcss={cardStyle}>
          <Stack space="space.150">
            <Heading as="h3" size="small">
              Shadow Dependencies (“Dark Matter” · {shadowEdges.length})
            </Heading>
            <Text color="color.text.subtle">
              Unlinked cross-project dependencies detected inside Jira descriptions or shared Confluence specs. Promote them to real Jira links in 1 click.
            </Text>
            {shadowEdges.slice(0, 5).map((edge) => (
              <Inline
                key={`${edge.source.id}->${edge.target.id}`}
                spread="space-between"
                space="space.100"
                alignBlock="center"
                shouldWrap
              >
                <Stack space="space.025">
                  <Inline space="space.075" alignBlock="center">
                    <Lozenge appearance="inprogress">SHADOW</Lozenge>
                    <Text>
                      {edge.source.id} → {edge.target.id}
                    </Text>
                  </Inline>
                  {edge.evidenceExcerpt && (
                    <Text color="color.text.subtle">{edge.evidenceExcerpt}</Text>
                  )}
                </Stack>
                {onPromoteShadow && (
                  <Button
                    appearance="subtle"
                    isDisabled={remediating}
                    onClick={() => onPromoteShadow(edge.source.id, edge.target.id, edge.relationship)}
                  >
                    Promote to Jira Link
                  </Button>
                )}
              </Inline>
            ))}
          </Stack>
        </Box>
      )}

      <DynamicTable
        caption="Cross-Project Blast Radius Hotspots"
        head={head}
        rows={rows}
        rowsPerPage={8}
      />
    </Stack>
  );
}
