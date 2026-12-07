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
  HOLD: '#E2483D',
  CAUTION: '#E2A100',
  SHIP: '#22A06B',
};

function App() {
  const [data, setData] = useState<TopologyData | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [simulatedClearedProjects, setSimulatedClearedProjects] = useState<Set<string>>(new Set());
  const [focusActiveOnly, setFocusActiveOnly] = useState<boolean>(true);
  const [banner, setBanner] = useState<string | null>(null);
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
      setBanner(`Failed to load topology data: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (requestId === loadState.requestId) setLoading(false);
    }
  }, [loadState]);

  async function handleSyncAll() {
    setSyncingAll(true);
    setBanner(null);
    try {
      const res = (await invoke('syncAllProjects', {})) as {
        syncedProjects: string[];
        failedProjects: Array<{ projectKey: string; error: string }>;
        overview?: { discoveredUnsyncedProjects?: string[] };
      };
      const remaining = res.overview?.discoveredUnsyncedProjects?.length ?? 0;
      const syncedList = res.syncedProjects.join(', ') || 'none';
      const failedSuffix =
        res.failedProjects.length > 0
          ? ` Failed: ${res.failedProjects.map((f) => f.projectKey).join(', ')}.`
          : '';
      const remainingSuffix =
        remaining > 0 ? ` ${remaining} unsynced projects remaining — click Sync All again for the next batch.` : '';
      setBanner(
        `Synced ${res.syncedProjects.length} projects (${syncedList}).${failedSuffix}${remainingSuffix}`,
      );
      if (demoMode) setDemoMode(false);
      else await loadData(false);
    } catch (err) {
      setBanner(`Couldn't sync all projects: ${err instanceof Error ? err.message : String(err)}`);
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
      setBanner(
        `Promoted Shadow Dependency to real Jira link (${res.linkType}): ${res.sourceKey} → ${res.targetKey}`,
      );
    } catch (err) {
      setBanner(
        `Couldn't promote shadow link: ${err instanceof Error ? err.message : String(err)}`,
      );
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

  if (loading && !data) {
    return <div className="rr-shell">Loading Cross-Project Dependency Topology Map…</div>;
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

  return (
    <div className="rr-shell">
      <div className="rr-header">
        <div>
          <h1 className="rr-title">Cross-Project Risk Radar — Portfolio &amp; Interactive Topology</h1>
          <p className="rr-subtitle">
            100% Runs on Atlassian (zero external egress) · Source: {data?.source === 'live' ? 'Live Jira + Teamwork Graph' : 'Interactive Incident Scenario'}
          </p>
        </div>
        <div className="rr-actions">
          <button
            className="rr-btn rr-btn-primary"
            onClick={() => void handleSyncAll()}
            disabled={syncingAll || loading}
          >
            {syncingAll ? 'Syncing All…' : 'Sync All Projects'}
          </button>
          <button
            className="rr-btn"
            onClick={() => {
              setSimulatedClearedProjects(new Set());
              setDemoMode((prev) => !prev);
            }}
            disabled={syncingAll}
          >
            {demoMode ? 'Back to Live Graph' : 'Load Interactive Incident Scenario'}
          </button>
          <button
            className="rr-btn"
            onClick={() => void loadData(demoMode)}
            disabled={loading || syncingAll}
          >
            Refresh Map
          </button>
        </div>
      </div>

      <div className="rr-kpis">
        <div className="rr-kpi-card">
          <p className="rr-kpi-label">Org Avg Readiness</p>
          <p className="rr-kpi-value">{avgScore}/100</p>
        </div>
        <div className="rr-kpi-card">
          <p className="rr-kpi-label">Gate Verdicts ({projectList.length} projects)</p>
          <p className="rr-kpi-value">
            <span style={{ color: '#E2483D' }}>{holdCount} HOLD</span> ·{' '}
            <span style={{ color: '#E2A100' }}>{cautionCount} CAUTION</span> ·{' '}
            <span style={{ color: '#22A06B' }}>{shipCount} SHIP</span>
          </p>
        </div>
        <div className="rr-kpi-card">
          <p className="rr-kpi-label">Shadow Dependencies</p>
          <p className="rr-kpi-value" style={{ color: '#6E5DC6' }}>
            {shadowCount} unlinked
          </p>
        </div>
        <div className="rr-kpi-card">
          <p className="rr-kpi-label">Cross-Project Bottlenecks</p>
          <p className="rr-kpi-value">{bottlenecks.length} detected</p>
        </div>
      </div>

      {banner && <div className="rr-banner">{banner}</div>}

      <div className="rr-grid">
        <div className="rr-canvas-card">
          <div className="rr-legend" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              <span><span className="rr-dot" style={{ background: '#E2483D' }} />HOLD (&lt;50)</span>
              <span><span className="rr-dot" style={{ background: '#E2A100' }} />CAUTION (50–79)</span>
              <span><span className="rr-dot" style={{ background: '#22A06B' }} />SHIP (80+ / Simulated Green)</span>
              <span><span className="rr-dot" style={{ background: '#6E5DC6' }} />Dashed = Shadow Dependency</span>
            </div>
            {projectList.length > 10 && (
              <button
                className="rr-btn"
                style={{ padding: '4px 9px', fontSize: '12px' }}
                onClick={() => setFocusActiveOnly((prev) => !prev)}
              >
                {focusActiveOnly
                  ? `Showing Active & Linked (${visibleProjects.length}/${projectList.length}) · Show All`
                  : `Showing All (${projectList.length}) · Focus Active`}
              </button>
            )}
          </div>

          <svg viewBox="0 0 720 440" width="100%" height="440" role="img" aria-label="Cross-project dependency graph">
            <defs>
              <marker id="arrow-red" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill="#E2483D" />
              </marker>
              <marker id="arrow-purple" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill="#6E5DC6" />
              </marker>
              <marker id="arrow-green" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill="#22A06B" />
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
                ? '#22A06B'
                : allShadow
                  ? '#6E5DC6'
                  : '#E2483D';
              const marker = isSimulatedGreen
                ? 'url(#arrow-green)'
                : allShadow
                  ? 'url(#arrow-purple)'
                  : 'url(#arrow-red)';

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
                    ? `${bundle.explicitCount} blockers`
                    : bundle.explicitCount === 0
                      ? `${bundle.shadowCount} shadow`
                      : `${bundle.explicitCount} blocks · ${bundle.shadowCount} shadow`;
              const pillWidth = Math.max(64, Math.round(labelText.length * 6.4 + 16));
              const isSelectedEdge =
                activeNode &&
                (bundle.sourceProject === activeNode.projectKey ||
                  bundle.targetProject === activeNode.projectKey);

              return (
                <g
                  key={bundle.key}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelectedProject(bundle.sourceProject)}
                >
                  <title>{bundle.edges.map((e) => `${e.sourceIssue} → ${e.targetIssue}`).join('\n')}</title>
                  <path
                    d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelectedEdge ? 3 : 2}
                    strokeDasharray={allShadow && !isSimulatedGreen ? '6 4' : undefined}
                    markerEnd={marker}
                    opacity={0.92}
                  />
                  <rect
                    x={lx - pillWidth / 2}
                    y={ly - 9}
                    width={pillWidth}
                    height={18}
                    rx={9}
                    fill="var(--rr-card)"
                    stroke={stroke}
                    strokeWidth={1.2}
                  />
                  <text
                    x={lx}
                    y={ly + 3.5}
                    fontSize="10"
                    fill={stroke}
                    textAnchor="middle"
                    fontWeight="600"
                  >
                    {labelText}
                  </text>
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
                  onClick={() => setSelectedProject(node.projectKey)}
                >
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={isSelected ? nodeRadius + 5 : nodeRadius}
                    fill="var(--rr-card)"
                    stroke={ringColor}
                    strokeWidth={isSelected ? 6 : 4}
                  />
                  <text
                    x={pos.x}
                    y={pos.y - 4}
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

        <div className="rr-drawer-card">
          {activeNode ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <span className={`rr-pill rr-pill-${(simulatedClearedProjects.has(activeNode.projectKey) && activePlan ? activePlan.projectedVerdict : activeNode.verdict).toLowerCase()}`}>
                  {simulatedClearedProjects.has(activeNode.projectKey) && activePlan
                    ? `${activePlan.projectedVerdict} ${activePlan.projectedScore}/100`
                    : `${activeNode.verdict} ${activeNode.score}/100`}
                </span>
                <h2 style={{ margin: 0, fontSize: '17px' }}>{activeNode.projectKey}</h2>
              </div>

              {activeNode.topBlocker && (
                <p className="rr-subtitle">{activeNode.topBlocker}</p>
              )}
              {activeNode.teams.length > 0 && (
                <p className="rr-subtitle">Teams: {activeNode.teams.join(', ')}</p>
              )}
              {activeNode.goals.length > 0 && (
                <p className="rr-subtitle">Atlassian Goals: {activeNode.goals.join(', ')}</p>
              )}

              {activePlan && activePlan.steps.length > 0 && (
                <div className="rr-edge-row">
                  <strong>
                    Shortest Path to {activePlan.projectedVerdict} (+{activePlan.totalScoreDelta} pts)
                  </strong>
                  {activePlan.steps.map((s, idx) => (
                    <span key={s.intervention.id} style={{ fontSize: '12px' }}>
                      {idx + 1}. {s.intervention.label} (+{s.scoreDelta} pts)
                    </span>
                  ))}
                  <button
                    className={`rr-btn ${simulatedClearedProjects.has(activeNode.projectKey) ? 'rr-btn-success' : 'rr-btn-primary'}`}
                    onClick={() => toggleSimulateFix(activeNode.projectKey)}
                  >
                    {simulatedClearedProjects.has(activeNode.projectKey)
                      ? 'Simulated Green ✓ (Click to Reset)'
                      : 'Simulate Path to Green on Map'}
                  </button>
                </div>
              )}

              <h3 style={{ fontSize: '14px', marginTop: '14px', marginBottom: '4px' }}>
                Cross-Project Edges ({connectedEdges.length})
              </h3>
              {connectedEdges.length === 0 ? (
                <p className="rr-subtitle">No cross-project dependency edges touching {activeNode.projectKey}.</p>
              ) : (
                connectedEdges.slice(0, 6).map((edge) => (
                  <div key={edge.id} className="rr-edge-row">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '12px' }}>
                        {edge.sourceIssue} → {edge.targetIssue}
                      </strong>
                      {edge.origin === 'shadow' && (
                        <span className="rr-pill rr-pill-shadow">SHADOW</span>
                      )}
                    </div>
                    {edge.evidenceExcerpt && (
                      <span style={{ fontSize: '12px', color: 'var(--rr-subtle)' }}>
                        {edge.evidenceExcerpt}
                      </span>
                    )}
                    {edge.origin === 'shadow' && (
                      <button
                        className="rr-btn"
                        disabled={busy}
                        onClick={() => void handlePromoteShadow(edge)}
                      >
                        Promote to Jira Link
                      </button>
                    )}
                  </div>
                ))
              )}
            </>
          ) : (
            <p className="rr-subtitle">Click a project node on the map to inspect blast radius.</p>
          )}
        </div>
      </div>

      <div className="rr-lower-grid">
        <div className="rr-section-card">
          <h2 style={{ margin: '0 0 8px', fontSize: '16px' }}>Org-Wide Bottleneck Leaderboard</h2>
          {bottlenecks.length === 0 ? (
            <p className="rr-subtitle">No cross-project bottleneck hubs detected across monitored projects.</p>
          ) : (
            bottlenecks.map((item) => (
              <div key={item.projectKey} className="rr-edge-row">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{item.projectKey}</strong>
                  <span className="rr-pill rr-pill-hold">
                    Blocks {item.blockedProjects.length} project{item.blockedProjects.length === 1 ? '' : 's'}
                  </span>
                </div>
                <span className="rr-subtitle">
                  Downstream: {item.blockedProjects.join(', ') || 'None'} · {item.explicitChains} explicit,{' '}
                  {item.shadowChains} shadow
                </span>
                {item.topBlockerKey && (
                  <span style={{ fontSize: '12px' }}>
                    Top lever: <strong>{item.topBlockerKey}</strong>
                    {typeof item.topBlockerLeveragePts === 'number'
                      ? ` (+${item.topBlockerLeveragePts} portfolio pts)`
                      : ''}
                  </span>
                )}
              </div>
            ))
          )}
        </div>

        <div className="rr-section-card">
          <h2 style={{ margin: '0 0 8px', fontSize: '16px' }}>Portfolio Release Risk Matrix</h2>
          <table className="rr-table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Verdict</th>
                <th>Readiness</th>
                <th>Blocking</th>
                <th>Teams</th>
                <th>Top Signal</th>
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
                    onClick={() => setSelectedProject(proj.projectKey)}
                  >
                    <td>
                      <strong>{proj.projectKey}</strong>
                    </td>
                    <td>
                      <span className={`rr-pill rr-pill-${v.toLowerCase()}`}>{v}</span>
                    </td>
                    <td>{s}/100</td>
                    <td>{proj.blockingCount}</td>
                    <td>{proj.teams.length > 0 ? proj.teams.join(', ') : '—'}</td>
                    <td style={{ maxWidth: '280px', color: 'var(--rr-subtle)' }}>
                      {proj.topBlocker || 'No active gate blockers'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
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
