import { useEffect, useState } from 'react';
import {
  Box,
  DynamicTable,
  Heading,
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
