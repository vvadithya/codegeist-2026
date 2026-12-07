import { invoke, view } from '@forge/bridge';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

interface TopologyProjectNode {
  projectKey: string;
  score: number;
  verdict: 'SHIP' | 'CAUTION' | 'HOLD';
  blockingCount: number;
  teams: string[];
  goals: string[];
  topBlocker?: string;
}

interface TopologyEdgeItem {
  id: string;
  sourceIssue: string;
  targetIssue: string;
  sourceProject: string;
  targetProject: string;
  relationship: string;
  origin: 'explicit' | 'shadow';
  evidenceExcerpt?: string;
}

interface PathStep {
  intervention: { id: string; type: string; targetId: string; label: string };
  scoreDelta: number;
  projectedScore: number;
  projectedVerdict: 'SHIP' | 'CAUTION' | 'HOLD';
  clearedRiskIds: string[];
}

interface PathPlan {
  projectKey: string;
  baselineScore: number;
  baselineVerdict: 'SHIP' | 'CAUTION' | 'HOLD';
  projectedScore: number;
  projectedVerdict: 'SHIP' | 'CAUTION' | 'HOLD';
  totalScoreDelta: number;
  steps: PathStep[];
}

interface TopologyData {
  source: 'live' | 'sample';
  projects: TopologyProjectNode[];
  edges: TopologyEdgeItem[];
  bottlenecks: Array<{
    projectKey: string;
    blockedProjects: string[];
    explicitChains: number;
    shadowChains: number;
    topBlockerKey?: string;
    topBlockerLeveragePts?: number;
  }>;
  optimalPlansByProject: Record<string, PathPlan>;
}

const VERDICT_COLOR: Record<'SHIP' | 'CAUTION' | 'HOLD', string> = {
  HOLD: 'var(--rr-hold)',
  CAUTION: 'var(--rr-caution)',
  SHIP: 'var(--rr-ship)',
};

function App() {
  const [data, setData] = useState<TopologyData | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [simulatedClearedProjects, setSimulatedClearedProjects] = useState<Set<string>>(new Set());
  const [focusActiveOnly, setFocusActiveOnly] = useState<boolean>(true);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const { current: loadState } = useRef({ requestId: 0 });
  const loadData = useCallback(async (useDemo: boolean) => {
    const requestId = ++loadState.requestId;
    setLoading(true);
    try {
      const res = (await invoke('getTopologyData', { demoMode: useDemo })) as TopologyData;
      if (requestId !== loadState.requestId) return;
      setData(res);
      setSelectedProject((prev) =>
        res.projects.some((p) => p.projectKey === prev) ? prev : res.projects[0]?.projectKey ?? '',
      );
    } catch (err) {
      if (requestId !== loadState.requestId) return;
      setNotice({ text: `Couldn’t load the dependency map. ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      if (requestId === loadState.requestId) setLoading(false);
    }
  }, [loadState]);

  async function handleSyncAll() {
    setSyncingAll(true);
    setNotice(null);
    try {
      const res = (await invoke('syncAllProjects', {})) as {
        syncedProjects: string[];
        failedProjects: Array<{ projectKey: string; error: string }>;
        overview?: { discoveredUnsyncedProjects?: string[] };
      };
      const remaining = res.overview?.discoveredUnsyncedProjects?.length ?? 0;
      const failedSuffix =
        res.failedProjects.length > 0
          ? ` Couldn’t sync ${res.failedProjects.map((f) => f.projectKey).join(', ')}.`
          : '';
      const remainingSuffix =
        remaining > 0 ? ` ${remaining} remaining. Select Sync projects again for the next batch.` : '';
      const synced = res.syncedProjects.length;
      setNotice({
        text: `Synced ${synced} ${synced === 1 ? 'project' : 'projects'}.${failedSuffix}${remainingSuffix}`,
        error: res.failedProjects.length > 0,
      });
      if (demoMode) setDemoMode(false);
      else await loadData(false);
    } catch (err) {
      setNotice({ text: `Couldn’t sync projects. ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      setSyncingAll(false);
    }
  }

  useEffect(() => {
    void view.theme.enable().catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadData(demoMode);
    return () => { loadState.requestId++; };
  }, [demoMode, loadData, loadState]);

  const visibleProjects = useMemo(() => {
    const all = data?.projects || [];
    if (!focusActiveOnly || all.length <= 10) {
      return all;
    }
    const edgeProjects = new Set<string>();
    for (const edge of data?.edges || []) {
      edgeProjects.add(edge.sourceProject);
      edgeProjects.add(edge.targetProject);
    }
    const filtered = all.filter(
      (p) =>
        p.verdict !== 'SHIP' ||
        edgeProjects.has(p.projectKey) ||
        p.projectKey === selectedProject,
    );
    return filtered.length >= 2 ? filtered : all.slice(0, 8);
  }, [data, focusActiveOnly, selectedProject]);

  const nodeRadius = visibleProjects.length > 10 ? 30 : 42;

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    const list = visibleProjects;
    const cx = 360;
    const cy = 220;
    if (list.length === 1) {
      map.set(list[0].projectKey, { x: cx, y: cy });
      return map;
    }
    if (list.length <= 10) {
      const rx = 230;
      const ry = 145;
      list.forEach((node, idx) => {
        const angle = (Math.PI * 2 * idx) / list.length - Math.PI / 2;
        map.set(node.projectKey, {
          x: Math.round(cx + rx * Math.cos(angle)),
          y: Math.round(cy + ry * Math.sin(angle)),
        });
      });
      return map;
    }

    // Dual concentric layout prevents node collisions on 20+ project enterprise sites.
    const innerCount = Math.min(8, Math.ceil(list.length / 3));
    const inner = list.slice(0, innerCount);
    const outer = list.slice(innerCount);
    inner.forEach((node, idx) => {
      const angle = (Math.PI * 2 * idx) / inner.length - Math.PI / 2;
      map.set(node.projectKey, {
        x: Math.round(cx + 125 * Math.cos(angle)),
        y: Math.round(cy + 85 * Math.sin(angle)),
      });
    });
    outer.forEach((node, idx) => {
      const angle = (Math.PI * 2 * idx) / outer.length - Math.PI / 2 + 0.18;
      map.set(node.projectKey, {
        x: Math.round(cx + 285 * Math.cos(angle)),
        y: Math.round(cy + 175 * Math.sin(angle)),
      });
    });
    return map;
  }, [visibleProjects]);

  const edgeBundles = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        sourceProject: string;
        targetProject: string;
        edges: TopologyEdgeItem[];
        explicitCount: number;
        shadowCount: number;
      }
    >();

    for (const edge of data?.edges || []) {
      if (edge.sourceProject === edge.targetProject) continue;
      if (!positions.has(edge.sourceProject) || !positions.has(edge.targetProject)) continue;

      const key = `${edge.sourceProject}->${edge.targetProject}`;
      const existing = groups.get(key) || {
        key,
        sourceProject: edge.sourceProject,
        targetProject: edge.targetProject,
        edges: [],
        explicitCount: 0,
        shadowCount: 0,
      };
      existing.edges.push(edge);
      if (edge.origin === 'shadow') existing.shadowCount += 1;
      else existing.explicitCount += 1;
      groups.set(key, existing);
    }

    return Array.from(groups.values());
  }, [data?.edges, positions]);

  const bundleKeys = useMemo(() => new Set(edgeBundles.map((b) => b.key)), [edgeBundles]);

  async function handlePromoteShadow(edge: TopologyEdgeItem) {
    setBusy(true);
    try {
      const res = (await invoke('promoteShadowDependency', {
        sourceKey: edge.sourceIssue,
        targetKey: edge.targetIssue,
        relationship: edge.relationship,
      })) as { linkType: string; sourceKey: string; targetKey: string };
      setData((prev) =>
        prev
          ? {
              ...prev,
              edges: prev.edges.map((item) =>
                item.id === edge.id
                  ? {
                      ...item,
                      origin: 'explicit',
                      evidenceExcerpt: `Promoted to Jira link (${res.linkType})`,
                    }
                  : item,
              ),
            }
          : prev,
      );
      setNotice({ text: `Linked ${res.sourceKey} to ${res.targetKey} in Jira (${res.linkType}).` });
    } catch (err) {
      setNotice({ text: `Couldn’t create the Jira link. ${err instanceof Error ? err.message : String(err)}`, error: true });
    } finally {
      setBusy(false);
    }
  }

  function toggleSimulateFix(projectKey: string) {
    setSimulatedClearedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(projectKey)) next.delete(projectKey);
      else next.add(projectKey);
      return next;
    });
  }

  const activeNode = data?.projects.find((p) => p.projectKey === selectedProject) || data?.projects[0];
  const activePlan = activeNode ? data?.optimalPlansByProject[activeNode.projectKey] : undefined;
  const connectedEdges = (data?.edges || []).filter(
    (e) => e.sourceProject === activeNode?.projectKey || e.targetProject === activeNode?.projectKey,
  );
  const projectList = data?.projects || [];
  const avgScore =
    projectList.length > 0
      ? Math.round(projectList.reduce((acc, p) => acc + p.score, 0) / projectList.length)
      : 0;
  const holdCount = projectList.filter((p) => p.verdict === 'HOLD').length;
  const cautionCount = projectList.filter((p) => p.verdict === 'CAUTION').length;
  const shipCount = projectList.filter((p) => p.verdict === 'SHIP').length;
  const shadowCount = (data?.edges || []).filter((e) => e.origin === 'shadow').length;
  const bottlenecks = data?.bottlenecks || [];
  const activeSim = activeNode && simulatedClearedProjects.has(activeNode.projectKey) ? activePlan : undefined;
  const activeVerdict = activeSim?.projectedVerdict ?? activeNode?.verdict;

  return (
    <main className="rr-shell" aria-busy={loading || syncingAll}>
      <header className="rr-header">
        <div>
          <h1 className="rr-title">Risk Radar Portfolio</h1>
          {data && <p className="rr-meta">{data.source === 'live' ? 'Live data' : 'Sample data'}</p>}
        </div>
        <div className="rr-actions">
          <button
            className="rr-btn rr-btn-primary"
            onClick={() => void handleSyncAll()}
            disabled={syncingAll || loading}
          >
            {syncingAll ? 'Syncing…' : 'Sync projects'}
          </button>
          <button
            className="rr-btn"
            onClick={() => {
              setSimulatedClearedProjects(new Set());
              setNotice(null);
              setDemoMode((prev) => !prev);
            }}
            disabled={syncingAll}
          >
            {demoMode ? 'Back to live' : 'Try demo'}
          </button>
          <button
            className="rr-btn"
            onClick={() => {
              setNotice(null);
              void loadData(demoMode);
            }}
            disabled={loading || syncingAll}
          >
            Refresh
          </button>
        </div>
      </header>

      {notice && <p className={notice.error ? 'rr-notice rr-notice-error' : 'rr-notice'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {loading && !data && <p className="rr-meta" role="status">Loading portfolio…</p>}
      {data && projectList.length === 0 && <p className="rr-empty">No project snapshots yet. Select Sync projects to get started.</p>}
      {data && projectList.length > 0 && (
        <>
          <dl className="rr-metrics" aria-label="Portfolio overview">
            <div><dt>Average readiness</dt><dd>{avgScore}<span className="rr-meta"> / 100</span></dd></div>
            <div>
              <dt>{projectList.length} projects</dt>
              <dd className="rr-verdicts">
                <span className="rr-verdict-hold">{holdCount} HOLD</span>
                <span className="rr-verdict-caution">{cautionCount} CAUTION</span>
                <span className="rr-verdict-ship">{shipCount} SHIP</span>
              </dd>
            </div>
            <div><dt>Unlinked dependencies</dt><dd>{shadowCount}</dd></div>
            <div><dt>Bottleneck projects</dt><dd>{bottlenecks.length}</dd></div>
          </dl>

          <div className="rr-grid">
            <section className="rr-canvas" aria-labelledby="rr-map-title">
              <div className="rr-section-heading">
                <h2 id="rr-map-title">Dependency map</h2>
                {projectList.length > 10 && (
                  <button
                    className="rr-btn rr-btn-small"
                    onClick={() => setFocusActiveOnly((prev) => !prev)}
                  >
                    {focusActiveOnly ? `Show all ${projectList.length} projects` : 'Show active and linked projects'}
                  </button>
                )}
              </div>
              <div className="rr-legend">
                <span><i aria-hidden="true" /> Jira links</span>
                <span><i className="rr-inferred-line" aria-hidden="true" /> Unlinked dependencies</span>
                {simulatedClearedProjects.size > 0 && <span><i className="rr-simulated-line" aria-hidden="true" /> Simulated</span>}
              </div>

              <div className="rr-graph-scroll" role="region" aria-labelledby="rr-map-title" tabIndex={0}>
                <svg className="rr-graph" viewBox="0 0 720 440" aria-label="Cross-project dependency graph">
                  <defs>
                    <marker id="arrow-linked" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                      <path d="M0,0 L0,6 L8,3 z" fill="var(--rr-line)" />
                    </marker>
                    <marker id="arrow-purple" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                      <path d="M0,0 L0,6 L8,3 z" fill="var(--rr-inferred)" />
                    </marker>
                    <marker id="arrow-green" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                      <path d="M0,0 L0,6 L8,3 z" fill="var(--rr-ship)" />
                    </marker>
                  </defs>

                  {edgeBundles.map((bundle) => {
                    const from = positions.get(bundle.sourceProject);
                    const to = positions.get(bundle.targetProject);
                    if (!from || !to) return null;

                    const isSimulatedGreen =
                      simulatedClearedProjects.has(bundle.sourceProject) ||
                      simulatedClearedProjects.has(bundle.targetProject);
                    const allShadow = bundle.explicitCount === 0 && bundle.shadowCount > 0;
                    const stroke = isSimulatedGreen
                      ? 'var(--rr-ship)'
                      : allShadow
                        ? 'var(--rr-inferred)'
                        : 'var(--rr-line)';
                    const marker = isSimulatedGreen
                      ? 'url(#arrow-green)'
                      : allShadow
                        ? 'url(#arrow-purple)'
                        : 'url(#arrow-linked)';

                    const dx = to.x - from.x;
                    const dy = to.y - from.y;
                    const dist = Math.hypot(dx, dy) || 1;
                    const ux = dx / dist;
                    const uy = dy / dist;
                    const nx = -uy;
                    const ny = ux;

                    const sx = from.x + ux * (nodeRadius + 4);
                    const sy = from.y + uy * (nodeRadius + 4);
                    const ex = to.x - ux * (nodeRadius + 8);
                    const ey = to.y - uy * (nodeRadius + 8);

                    const hasReverse = bundleKeys.has(`${bundle.targetProject}->${bundle.sourceProject}`);
                    const curveOffset = hasReverse ? 42 : 24;
                    const cx = (sx + ex) / 2 + nx * curveOffset;
                    const cy = (sy + ey) / 2 + ny * curveOffset;
                    const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
                    const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;

                    const labelText =
                      bundle.edges.length === 1
                        ? `${bundle.edges[0].sourceIssue} → ${bundle.edges[0].targetIssue}`
                        : bundle.shadowCount === 0
                            ? `${bundle.explicitCount} links`
                          : bundle.explicitCount === 0
                            ? `${bundle.shadowCount} unlinked`
                            : `${bundle.explicitCount} linked, ${bundle.shadowCount} unlinked`;
                    const labelWidth = Math.max(64, Math.round(labelText.length * 6.4 + 16));
                    const isSelectedEdge =
                      activeNode &&
                      (bundle.sourceProject === activeNode.projectKey ||
                        bundle.targetProject === activeNode.projectKey);

                    return (
                      <g
                        key={bundle.key}
                        className="rr-map-edge"
                        opacity={isSelectedEdge ? 1 : 0.45}
                        role="button"
                        tabIndex={0}
                        aria-label={`Inspect dependencies from ${bundle.sourceProject} to ${bundle.targetProject}`}
                        onClick={() => setSelectedProject(bundle.sourceProject)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedProject(bundle.sourceProject);
                          }
                        }}
                      >
                        <title>{bundle.edges.map((e) => `${e.sourceIssue} → ${e.targetIssue}`).join('\n')}</title>
                        <path
                          d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isSelectedEdge ? 2 : 1.5}
                          strokeDasharray={allShadow && !isSimulatedGreen ? '6 4' : undefined}
                          markerEnd={marker}
                        />
                        {isSelectedEdge && <>
                          <rect x={lx - labelWidth / 2} y={ly - 9} width={labelWidth} height={18} rx={3} fill="var(--rr-bg)" />
                          <text className="rr-edge-label" x={lx} y={ly + 3.5} fontSize="11" fill="var(--rr-text)" textAnchor="middle">
                            {labelText}
                          </text>
                        </>}
                      </g>
                    );
                  })}

                  {visibleProjects.map((node) => {
                    const pos = positions.get(node.projectKey);
                    if (!pos) return null;
                    const isSim = simulatedClearedProjects.has(node.projectKey);
                    const plan = data?.optimalPlansByProject[node.projectKey];
                    const displayVerdict = isSim && plan ? plan.projectedVerdict : node.verdict;
                    const displayScore = isSim && plan ? plan.projectedScore : node.score;
                    const ringColor = VERDICT_COLOR[displayVerdict];
                    const isSelected = activeNode?.projectKey === node.projectKey;

                    return (
                      <g
                        key={node.projectKey}
                        className="rr-node"
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        aria-label={`${node.projectKey}, ${displayVerdict}, ${displayScore} out of 100`}
                        onClick={() => setSelectedProject(node.projectKey)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setSelectedProject(node.projectKey);
                          }
                        }}
                      >
                        <circle
                          cx={pos.x}
                          cy={pos.y}
                          r={nodeRadius}
                          fill={isSelected ? 'var(--rr-selected)' : 'var(--rr-bg)'}
                          stroke={ringColor}
                          strokeWidth={isSelected ? 3 : 1.5}
                        />
                        <text
                          x={pos.x}
                          y={pos.y - 4}
                          className="rr-node-key"
                          textAnchor="middle"
                          fontSize={visibleProjects.length > 10 ? '12' : '14'}
                          fontWeight="700"
                          fill="var(--rr-text)"
                        >
                          {node.projectKey}
                        </text>
                        <text
                          x={pos.x}
                          y={pos.y + 12}
                          className="rr-node-score"
                          textAnchor="middle"
                          fontSize={visibleProjects.length > 10 ? '10' : '11'}
                          fontWeight="600"
                          fill={ringColor}
                        >
                          {displayVerdict} · {displayScore}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </section>

            <aside className="rr-details" aria-label="Project details">
              {activeNode ? (
                <>
                  <div className="rr-section-heading">
                    <h2>{activeNode.projectKey}</h2>
                    <span className={`rr-status rr-verdict-${activeVerdict?.toLowerCase()}`}>{activeVerdict} · {activeSim?.projectedScore ?? activeNode.score}/100</span>
                  </div>

                  {activeNode.topBlocker && (
                    <p className="rr-blocker">{activeNode.topBlocker}</p>
                  )}
                  {activeNode.teams.length > 0 && (
                    <p className="rr-meta">Teams: {activeNode.teams.join(', ')}</p>
                  )}
                  {activeNode.goals.length > 0 && (
                    <p className="rr-meta">Goals: {activeNode.goals.join(', ')}</p>
                  )}

                  {activePlan && activePlan.steps.length > 0 && (
                    <section className="rr-detail-section">
                      <h3>Path to {activePlan.projectedVerdict}</h3>
                      <p className="rr-meta">Projected score {activePlan.projectedScore}/100 (+{activePlan.totalScoreDelta})</p>
                      <ol className="rr-plan">
                        {activePlan.steps.map((step) => <li key={step.intervention.id}>{step.intervention.label} (+{step.scoreDelta})</li>)}
                      </ol>
                      <button
                        className="rr-btn rr-btn-small"
                        onClick={() => toggleSimulateFix(activeNode.projectKey)}
                      >
                        {activeSim ? 'Reset simulation' : 'Simulate on map'}
                      </button>
                    </section>
                  )}

                  <section className="rr-detail-section" aria-labelledby="rr-dependencies-title">
                    <h3 id="rr-dependencies-title">Dependencies ({connectedEdges.length})</h3>
                    {connectedEdges.length === 0 ? (
                      <p className="rr-meta">No cross-project dependencies.</p>
                    ) : (
                      <div className="rr-dependencies" role="region" aria-label="Dependency list" tabIndex={0}>
                        {connectedEdges.map((edge) => (
                          <div key={edge.id} className="rr-edge-row">
                            <div className="rr-section-heading">
                              <strong>
                                {edge.sourceIssue} → {edge.targetIssue}
                              </strong>
                              {edge.origin === 'shadow' && (
                                <span className="rr-meta">Unlinked</span>
                              )}
                            </div>
                            {edge.evidenceExcerpt && (
                              <span className="rr-meta">
                                {edge.evidenceExcerpt}
                              </span>
                            )}
                            {edge.origin === 'shadow' && (
                              <button
                                className="rr-btn rr-btn-small"
                                disabled={busy}
                                onClick={() => void handlePromoteShadow(edge)}
                              >
                                Create Jira link
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              ) : null}
            </aside>
          </div>

          <div className="rr-lower-grid">
            <section className="rr-section">
              <h2>Cross-project bottlenecks</h2>
              {bottlenecks.length === 0 ? (
                <p className="rr-meta">No bottlenecks detected.</p>
              ) : (
                bottlenecks.map((item) => (
                  <div key={item.projectKey} className="rr-edge-row">
                    <div className="rr-section-heading">
                      <strong>{item.projectKey}</strong>
                      <span className="rr-meta">
                        Blocks {item.blockedProjects.length} project{item.blockedProjects.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span className="rr-meta">
                      {item.blockedProjects.join(', ')} · {item.explicitChains} linked, {item.shadowChains} unlinked
                    </span>
                    {item.topBlockerKey && (
                      <span className="rr-meta">
                        Top blocker: <strong>{item.topBlockerKey}</strong>
                        {typeof item.topBlockerLeveragePts === 'number'
                          ? ` (+${item.topBlockerLeveragePts} portfolio pts)`
                          : ''}
                      </span>
                    )}
                  </div>
                ))
              )}
            </section>

            <section className="rr-section">
              <h2 id="rr-projects-title">Projects</h2>
              <div className="rr-table-scroll" role="region" aria-labelledby="rr-projects-title" tabIndex={0}>
                <table className="rr-table" aria-labelledby="rr-projects-title">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Verdict</th>
                      <th>Readiness</th>
                      <th>Blocking</th>
                      <th>Teams</th>
                      <th>Top blocker</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projectList.map((proj) => {
                      const isSim = simulatedClearedProjects.has(proj.projectKey);
                      const plan = data?.optimalPlansByProject[proj.projectKey];
                      const v = isSim && plan ? plan.projectedVerdict : proj.verdict;
                      const s = isSim && plan ? plan.projectedScore : proj.score;
                      return (
                        <tr
                          key={proj.projectKey}
                          className={activeNode?.projectKey === proj.projectKey ? 'rr-row-selected' : undefined}
                        >
                          <td>
                            <button
                              className="rr-project-button"
                              onClick={() => setSelectedProject(proj.projectKey)}
                              aria-pressed={activeNode?.projectKey === proj.projectKey}
                            >
                              {proj.projectKey}
                            </button>
                          </td>
                          <td>
                            <span className={`rr-status rr-verdict-${v.toLowerCase()}`}>{v}</span>
                          </td>
                          <td>{s}/100</td>
                          <td>{proj.blockingCount}</td>
                          <td>{proj.teams.length > 0 ? proj.teams.join(', ') : '—'}</td>
                          <td className="rr-blocker-cell">
                            {proj.topBlocker || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </main>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
