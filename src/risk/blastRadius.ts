/**
 * @fileoverview Pure-TypeScript Downstream Blast Radius Graph Analyzer.
 * Computes cycle-safe transitive dependents, affected projects, and impacted Teamwork Graph teams.
 */
import type {
  BlastRadiusResult,
  GraphDependencyEdge,
  JiraEpic,
  Risk,
  TeamworkGraphContext,
} from '../types';

export interface BlastRadiusInput {
  issueKey: string;
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  risks: Risk[];
  teamworkGraph?: TeamworkGraphContext;
}

/**
 * Traverses downstream dependencies from `issueKey` to quantify release slip impact.
 */
export function analyzeBlastRadius(input: BlastRadiusInput): BlastRadiusResult {
  const rootKey = input.issueKey.trim().toUpperCase();
  const rootProject = rootKey.split('-')[0] || '';
  const epicByKey = new Map(input.epics.map((epic) => [epic.key.toUpperCase(), epic]));
  const rootEpic = epicByKey.get(rootKey);

  // Build adjacency list: blockerKey -> downstream waiterKeys impacted if blocker slips.
  const downstreamByKey = new Map<string, Set<string>>();
  for (const edge of input.graphEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    const sourceKey = edge.source.id.trim().toUpperCase();
    const targetKey = edge.target.id.trim().toUpperCase();
    if (!sourceKey || !targetKey || sourceKey === targetKey) continue;

    let blocker = '';
    let waiter = '';
    if (edge.relationship === 'blocks') {
      blocker = sourceKey;
      waiter = targetKey;
    } else if (edge.relationship === 'depends_on') {
      blocker = targetKey;
      waiter = sourceKey;
    } else {
      continue;
    }

    const waiters = downstreamByKey.get(blocker) ?? new Set<string>();
    waiters.add(waiter);
    downstreamByKey.set(blocker, waiters);
  }

  const visited = new Set<string>([rootKey]);
  const queue: Array<{ key: string; depth: number }> = [{ key: rootKey, depth: 0 }];
  const directDependents: string[] = [];
  const transitiveDependents: string[] = [];
  const byDepth = new Map<number, string[]>();
  let maxDepth = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = Array.from(downstreamByKey.get(current.key) ?? []).sort();
    for (const nextKey of neighbors) {
      if (visited.has(nextKey)) continue;
      visited.add(nextKey);
      const nextDepth = current.depth + 1;
      maxDepth = Math.max(maxDepth, nextDepth);
      if (nextDepth === 1) {
        directDependents.push(nextKey);
      }
      transitiveDependents.push(nextKey);
      const tier = byDepth.get(nextDepth) ?? [];
      tier.push(nextKey);
      byDepth.set(nextDepth, tier);
      queue.push({ key: nextKey, depth: nextDepth });
    }
  }

  const hopLevels = Array.from(byDepth.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([depth, issues]) => ({ depth, issues }));

  const affectedProjects = Array.from(
    new Set(
      [rootKey, ...transitiveDependents]
        .map((key) => key.split('-')[0])
        .filter(Boolean),
    ),
  );

  const teamNames = new Set<string>();
  if (input.teamworkGraph?.teamsBySpace) {
    for (const proj of affectedProjects) {
      for (const team of input.teamworkGraph.teamsBySpace[proj] || []) {
        if (team.displayName) teamNames.add(team.displayName);
      }
    }
  }

  const touchedKeys = new Set([rootKey, ...transitiveDependents]);
  const relatedRisks = input.risks.filter((risk) =>
    risk.affectedEpics.some((epicKey) => touchedKeys.has(epicKey.toUpperCase())),
  );
  const hasCriticalRisk = relatedRisks.some((risk) => risk.severity === 'critical');

  let impactLevel: BlastRadiusResult['impactLevel'] = 'low';
  if (transitiveDependents.length >= 4 || affectedProjects.length >= 3 || hasCriticalRisk) {
    impactLevel = 'critical';
  } else if (transitiveDependents.length >= 2 || affectedProjects.length >= 2) {
    impactLevel = 'high';
  } else if (transitiveDependents.length >= 1 || relatedRisks.length > 0) {
    impactLevel = 'medium';
  }

  return {
    rootKey,
    ...(rootEpic?.summary ? { rootSummary: rootEpic.summary } : {}),
    projectKey: rootProject,
    directDependents,
    transitiveDependents,
    hopLevels,
    affectedProjects,
    affectedTeams: Array.from(teamNames).sort(),
    relatedRiskIds: relatedRisks.map((risk) => risk.id),
    maxDepth,
    impactLevel,
  };
}
