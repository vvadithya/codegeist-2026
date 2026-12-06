import type { GraphDependencyEdge, JiraEpic, Risk, RiskEvidence } from '../../types';
import { getIsoNow, isEpicClosed, resolveIssueUrl } from './shared';

export interface R06Context {
  epics: JiraEpic[];
  graphEdges: GraphDependencyEdge[];
  projectKey: string;
  maxChainLength?: number;
  siteUrl?: string;
  now?: Date;
}

const MAX_CHAIN_DEFAULT = 3;

interface NormalizedBlockingEdge {
  waiterId: string;
  blockerId: string;
  originalEdge: GraphDependencyEdge;
}

export function detectBlockedCriticalPath(context: R06Context): Risk[] {
  const risks: Risk[] = [];
  const { epics, graphEdges, projectKey, maxChainLength = MAX_CHAIN_DEFAULT, siteUrl, now } = context;
  const timestamp = getIsoNow(now);

  const epicMap = new Map(epics.map((epic) => [epic.key, epic]));

  // Normalize blocking direction into unique (waiter -> blocker) edges:
  // - "A depends_on B": A waits on B
  // - "A blocks B": B waits on A
  const outgoingByWaiter = new Map<string, NormalizedBlockingEdge[]>();
  const seenPairs = new Set<string>();

  for (const edge of graphEdges) {
    if (edge.source.type !== 'issue' || edge.target.type !== 'issue') continue;
    let waiterId: string | undefined;
    let blockerId: string | undefined;

    if (edge.relationship === 'depends_on') {
      waiterId = edge.source.id;
      blockerId = edge.target.id;
    } else if (edge.relationship === 'blocks') {
      waiterId = edge.target.id;
      blockerId = edge.source.id;
    }

    if (!waiterId || !blockerId || waiterId === blockerId) continue;
    const pairKey = `${waiterId}->${blockerId}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    const list = outgoingByWaiter.get(waiterId) || [];
    list.push({ waiterId, blockerId, originalEdge: edge });
    outgoingByWaiter.set(waiterId, list);
  }

  const memo = new Map<string, string[]>();

  for (const [waiterId, edges] of outgoingByWaiter) {
    const waiterEpic = epicMap.get(waiterId);
    if (!waiterEpic || isEpicClosed(waiterEpic.status)) continue;

    let bestChain: string[] = [];
    let bestEdge: NormalizedBlockingEdge | null = null;

    const visiting = new Set<string>([waiterId]);
    for (const edge of edges) {
      const blockerEpic = epicMap.get(edge.blockerId);
      if (!blockerEpic || isEpicClosed(blockerEpic.status)) continue;

      const chain = findLongestUnresolvedChain(edge.blockerId, outgoingByWaiter, epicMap, visiting, memo);
      if (chain.length > bestChain.length) {
        bestChain = chain;
        bestEdge = edge;
      }
    }

    if (!bestEdge || bestChain.length < 2) continue;

    const affectedKeys = Array.from(new Set([waiterId, ...bestChain]));
    const affectedProjects = Array.from(
      new Set([projectKey, ...affectedKeys.map((key) => key.split('-')[0].toUpperCase())]),
    );
    const isCritical = bestChain.length > maxChainLength;
    const isCrossProjectChain = affectedProjects.length >= 2 && bestChain.length >= 2;
    if (!isCritical && !isCrossProjectChain) continue;

    const terminalBlockerKey = bestChain[bestChain.length - 1];
    const terminalBlocker = epicMap.get(terminalBlockerKey);
    const immediateBlocker = epicMap.get(bestEdge.blockerId);
    if (!terminalBlocker || !immediateBlocker || isEpicClosed(terminalBlocker.status)) continue;

    const evidence: RiskEvidence[] = [
      {
        type: 'graph_edge',
        id: `${bestEdge.originalEdge.source.id}-${bestEdge.originalEdge.target.id}`,
        title: `${bestEdge.originalEdge.source.id} ${bestEdge.originalEdge.relationship} ${bestEdge.originalEdge.target.id}`,
        url: resolveIssueUrl(waiterEpic, siteUrl),
        timestamp: bestEdge.originalEdge.createdAt,
        excerpt: `Unresolved dependency chain (${bestChain.length} blockers): ${waiterId} → ${bestChain.join(' → ')}`,
      },
      {
        type: 'jira_issue',
        id: waiterEpic.key,
        title: waiterEpic.summary,
        url: resolveIssueUrl(waiterEpic, siteUrl),
        timestamp: waiterEpic.updated,
        excerpt: `status: ${waiterEpic.status}`,
      },
      {
        type: 'jira_issue',
        id: terminalBlocker.key,
        title: terminalBlocker.summary,
        url: resolveIssueUrl(terminalBlocker, siteUrl),
        timestamp: terminalBlocker.updated,
        excerpt: `terminal blocker status: ${terminalBlocker.status}`,
      },
    ];

    risks.push({
      id: `risk-blocked-path-${waiterEpic.key}-${terminalBlocker.key}`,
      projectKey,
      title: `Blocked critical path: ${waiterEpic.key} blocked by chain of ${bestChain.length} dependencies`,
      description: `Epic ${waiterEpic.key} (${waiterEpic.summary}) is blocked by an unresolved dependency chain of length ${bestChain.length} ending at ${terminalBlocker.key} (${terminalBlocker.summary}).`,
      category: 'blocked_critical_path',
      severity: isCritical ? 'critical' : 'high',
      confidence: isCritical ? 95 : 85,
      evidence,
      affectedEpics: affectedKeys,
      affectedProjects,
      owner: terminalBlocker.assignee?.accountId || immediateBlocker.assignee?.accountId || waiterEpic.assignee?.accountId,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return risks;
}

function findLongestUnresolvedChain(
  currentKey: string,
  outgoingByWaiter: Map<string, NormalizedBlockingEdge[]>,
  epicMap: Map<string, JiraEpic>,
  visiting: Set<string>,
  memo: Map<string, string[]>,
): string[] {
  if (visiting.has(currentKey)) return [];
  const cached = memo.get(currentKey);
  if (cached) {
    return cached.filter((key) => !visiting.has(key));
  }

  const currentEpic = epicMap.get(currentKey);
  if (!currentEpic || isEpicClosed(currentEpic.status)) return [];

  visiting.add(currentKey);
  const outgoing = outgoingByWaiter.get(currentKey) || [];
  let bestTail: string[] = [];

  for (const edge of outgoing) {
    const tail = findLongestUnresolvedChain(edge.blockerId, outgoingByWaiter, epicMap, visiting, memo);
    if (tail.length > bestTail.length) {
      bestTail = tail;
    }
  }
  visiting.delete(currentKey);

  const result = [currentKey, ...bestTail];
  memo.set(currentKey, result);
  return result;
}
