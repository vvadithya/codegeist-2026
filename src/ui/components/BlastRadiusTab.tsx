import { useEffect, useState } from 'react';
import {
  Box,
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
  xcss,
} from '@forge/react';
import type { BlastRadiusResult } from '../../types';
import { IMPACT_CHART_PALETTE } from './chartColors';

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
}

export function BlastRadiusTab({ targets }: BlastRadiusTabProps) {
  const [selectedKey, setSelectedKey] = useState<string>(targets[0]?.rootKey || '');

  useEffect(() => {
    if (targets.length > 0 && !targets.some((t) => t.rootKey === selectedKey)) {
      setSelectedKey(targets[0].rootKey);
    }
  }, [targets, selectedKey]);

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
        </Stack>
      </Box>

      <DynamicTable
        caption="Cross-Project Blast Radius Hotspots"
        head={head}
        rows={rows}
        rowsPerPage={8}
      />
    </Stack>
  );
}
