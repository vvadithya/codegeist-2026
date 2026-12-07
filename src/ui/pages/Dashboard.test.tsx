import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import sampleSnapshot from '../../../fixtures/expected-risks.json';
import type { RiskSnapshot } from '../../types';
import { Dashboard } from './Dashboard';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@forge/bridge', () => ({ makeInvoke: () => invoke }));

// UI Kit renders these controls through the Jira host. Use HTML equivalents in jsdom.
vi.mock('@forge/react', () => {
  type Children = { children?: ReactNode };
  type Option = { value: string; label: string };

  return {
    Box: ({ children }: Children) => <section>{children}</section>,
    Button: ({ children, onClick, isDisabled }: Children & {
      onClick: () => void; isDisabled?: boolean;
    }) => <button onClick={onClick} disabled={isDisabled}>{children}</button>,
    DonutChart: ({ title }: { title?: string }) => <div data-testid="donut-chart">{title}</div>,
    DynamicTable: ({ caption, rows = [] }: { caption?: string; rows?: Array<{ key?: string }> }) => (
      <div data-testid="dynamic-table">{caption} ({rows.length})</div>
    ),
    Heading: ({ children }: Children) => <h3>{children}</h3>,
    HorizontalBarChart: ({ title }: { title?: string }) => <div data-testid="hbar-chart">{title}</div>,
    Inline: ({ children }: Children) => <div>{children}</div>,
    Label: ({ children, labelFor }: Children & { labelFor: string }) => <label htmlFor={labelFor}>{children}</label>,
    LineChart: ({ title }: { title?: string }) => <div data-testid="line-chart">{title}</div>,
    Link: ({ children, href }: Children & { href: string }) => <a href={href}>{children}</a>,
    Lozenge: ({ children }: Children) => <span>{children}</span>,
    Modal: ({ children }: Children) => <div role="dialog">{children}</div>,
    ModalBody: ({ children }: Children) => <div>{children}</div>,
    ModalFooter: ({ children }: Children) => <div>{children}</div>,
    ModalHeader: ({ children }: Children) => <div>{children}</div>,
    ModalTitle: ({ children }: Children) => <h4>{children}</h4>,
    ModalTransition: ({ children }: Children) => <>{children}</>,
    ProgressBar: ({ value, ariaLabel }: { value: number; ariaLabel?: string }) => (
      <progress aria-label={ariaLabel} value={value} max={1} />
    ),
    SectionMessage: ({ children, title }: Children & { title?: string }) => (
      <div role="alert">{title}{children}</div>
    ),
    Select: ({ inputId, isMulti, options, value, onChange }: {
      inputId: string; isMulti?: boolean; options: Option[]; value: Option[] | Option | undefined;
      onChange: (options: unknown) => void;
    }) => {
      const selectedValues = Array.isArray(value)
        ? value.map((o) => o.value)
        : value ? [value.value] : [];
      return (
        <select
          id={inputId}
          multiple={isMulti}
          value={isMulti ? selectedValues : (selectedValues[0] || '')}
          onChange={(event) => {
            if (isMulti) {
              const selected = Array.from(event.currentTarget.selectedOptions, (option) => option.value);
              onChange(options.filter((option) => selected.includes(option.value)));
            } else {
              const found = options.find((o) => o.value === event.currentTarget.value);
              onChange(found ?? null);
            }
          }}
        >
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      );
    },
    Spinner: () => <span />,
    Stack: ({ children }: Children) => <div>{children}</div>,
    Tab: ({ children }: Children) => <button role="tab">{children}</button>,
    TabList: ({ children }: Children) => <div role="tablist">{children}</div>,
    TabPanel: ({ children }: Children) => <div role="tabpanel">{children}</div>,
    Tabs: ({ children, onChange }: Children & { onChange?: (index: number) => void }) => (
      <div
        onClick={(e) => {
          const tab = (e.target as HTMLElement).closest('[role="tab"]');
          if (!tab || !onChange) return;
          const allTabs = Array.from(e.currentTarget.querySelectorAll('[role="tab"]'));
          const idx = allTabs.indexOf(tab);
          if (idx >= 0) onChange(idx);
        }}
      >
        {children}
      </div>
    ),
    Tag: ({ text }: { text: string }) => <span>{text}</span>,
    TagGroup: ({ children }: Children) => <div>{children}</div>,
    Text: ({ children }: Children) => <p>{children}</p>,
    TextArea: ({ id, value, onChange }: {
      id?: string; value?: string; onChange?: (e: unknown) => void;
    }) => <textarea id={id} value={value} onChange={(e) => onChange?.(e)} />,
    Textfield: ({ id, value, placeholder, onChange }: {
      id?: string; value?: string; placeholder?: string; onChange?: (e: unknown) => void;
    }) => <input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange?.(e)} />,
    Toggle: ({ id, label, isChecked, onChange }: {
      id?: string; label?: string; isChecked?: boolean; onChange?: () => void;
    }) => <input id={id} type="checkbox" aria-label={label} checked={Boolean(isChecked)} onChange={() => onChange?.()} />,
    xcss: () => ({}),
  };
});

const snapshot = sampleSnapshot as RiskSnapshot;
const risk = snapshot.risks[0];

function riskCard() {
  const card = screen.getByRole('heading', { name: risk.title }).closest('section');
  if (!card) throw new Error('Expected risk card');
  return within(card);
}

function selectFilter(label: string, ...values: string[]) {
  const select = screen.getByLabelText<HTMLSelectElement>(label);
  for (const option of select.options) option.selected = values.includes(option.value);
  fireEvent.change(select);
}

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(snapshot);
});

it('combines severity, category, and status filters and allows clearing them', async () => {
  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');

  selectFilter('Severity', 'high', 'medium');
  expect(screen.getByText('Showing 6 of 7 risks')).toBeDefined();
  selectFilter('Category', risk.category);
  expect(screen.getByText('Showing 1 of 7 risks')).toBeDefined();
  selectFilter('Status', 'resolved');
  expect(screen.getByText(/No risks match these filters/)).toBeDefined();
  selectFilter('Status');
  expect(riskCard().getByRole('heading')).toBeDefined();
});

it('expands evidence with actual source links and collapses it again', async () => {
  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');
  const [evidence] = risk.evidence;

  expect(riskCard().queryByRole('link', { name: evidence.title })).toBeNull();
  fireEvent.click(riskCard().getByRole('button', { name: /Show evidence/ }));
  expect(riskCard().getByRole('link', { name: evidence.title }).getAttribute('href')).toBe(evidence.url);
  fireEvent.click(riskCard().getByRole('button', { name: 'Hide evidence' }));
  expect(riskCard().queryByRole('link', { name: evidence.title })).toBeNull();
});

it('hides the risk immediately and keeps it hidden when refreshing after success', async () => {
  let finishDismissal!: () => void;
  let saved = false;
  invoke.mockImplementation((key) => {
    if (key === 'dismissRisk') {
      return new Promise<void>((resolve) => {
        finishDismissal = () => { saved = true; resolve(); };
      });
    }
    return Promise.resolve(saved
      ? { ...snapshot, risks: snapshot.risks.filter(({ id }) => id !== risk.id) }
      : snapshot);
  });

  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');
  fireEvent.click(riskCard().getByRole('button', { name: 'Dismiss' }));

  expect(screen.queryByRole('heading', { name: risk.title })).toBeNull();
  expect(invoke).toHaveBeenCalledWith('dismissRisk', { riskId: risk.id });
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Refresh' }).disabled).toBe(true);

  await act(async () => finishDismissal());
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByText('Showing 6 of 6 risks');
  expect(screen.queryByRole('heading', { name: risk.title })).toBeNull();
});

it('restores the risk when saving a dismissal fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  invoke.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('Storage unavailable'));

  try {
    render(<Dashboard />);
    await screen.findByText('Showing 7 of 7 risks');
    fireEvent.click(riskCard().getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('heading', { name: risk.title })).toBeNull();
    await screen.findByRole('heading', { name: risk.title });
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t dismiss the risk');
  } finally {
    log.mockRestore();
  }
});

it('acknowledges a risk and makes it available through the acknowledged filter', async () => {
  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');
  fireEvent.click(riskCard().getByRole('button', { name: 'Acknowledge' }));

  await waitFor(() => expect(riskCard().queryByRole('button', { name: 'Acknowledge' })).toBeNull());
  expect(invoke).toHaveBeenCalledWith('acknowledgeRisk', { riskId: risk.id });
  selectFilter('Status', 'acknowledged');
  expect(screen.getByText('Showing 1 of 7 risks')).toBeDefined();
});

it('can retry a failed load and shows the empty state for an empty snapshot', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  invoke.mockRejectedValueOnce(new Error('Storage unavailable'))
    .mockResolvedValueOnce({ ...snapshot, source: 'live', risks: [] });

  try {
    render(<Dashboard />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('No risks found.');
    expect(screen.getByText('Live data')).toBeDefined();
  } finally {
    log.mockRestore();
  }
});

it('filters via clickable severity summary chips and syncs live data via Sync now', async () => {
  const syncedSnapshot = {
    ...snapshot,
    projectKey: 'MOBL',
    source: 'live',
    risks: [snapshot.risks[0]],
  };
  invoke.mockImplementation((key) => {
    if (key === 'syncProjectSnapshot') return Promise.resolve(syncedSnapshot);
    return Promise.resolve({ ...snapshot, source: 'sample' });
  });

  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');
  expect(screen.getByText('Sample data')).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Critical: 1' }));
  expect(screen.getByText('Showing 1 of 7 risks')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Critical: 1' }));
  expect(screen.getByText('Showing 7 of 7 risks')).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
  await screen.findByText('Live data');
  expect(invoke).toHaveBeenCalledWith('syncProjectSnapshot');
  expect(screen.getByText('Showing 1 of 1 risks')).toBeDefined();
});

it('renders Readiness Hero, charts, Blast Radius, remediation modals, search, Demo toggle, and Settings save', async () => {
  invoke.mockImplementation((key) => {
    if (key === 'getDashboardExtras') {
      return Promise.resolve({
        projectKey: 'PLATFORM',
        history: [
          { computedAt: '2026-12-01T00:00:00Z', readinessScore: 28, verdict: 'HOLD', total: 8, critical: 1, high: 3, medium: 4, low: 0 },
          { computedAt: '2026-12-03T00:00:00Z', readinessScore: 34, verdict: 'HOLD', total: 7, critical: 1, high: 3, medium: 3, low: 0 },
        ],
        blastTargets: [
          {
            rootKey: 'PLAT-123',
            rootSummary: 'Platform API v3 Rewrite',
            projectKey: 'PLAT',
            directDependents: ['MOB-201'],
            transitiveDependents: ['MOB-201', 'MOB-203'],
            affectedProjects: ['PLAT', 'MOB'],
            affectedTeams: ['Platform Core'],
            relatedRiskIds: ['risk-001'],
            maxDepth: 1,
            impactLevel: 'high',
          },
        ],
        ruleConfigs: [{ ruleId: 'R01', enabled: false }],
        mapping: { projectKey: 'PLATFORM', spaceKeys: ['PLAT', 'ARCH'] },
        globalSettings: { defaultStaleDays: 30, defaultScopeCreepThreshold: 0.5, defaultCommitOwnershipThreshold: 0.8 },
      });
    }
    if (key === 'getDemoScenarioSnapshot') {
      return Promise.resolve({ ...snapshot, source: 'sample' });
    }
    if (key === 'createMitigationTask') {
      return Promise.resolve({
        ok: true,
        issueKey: 'PLAT-888',
        issueUrl: 'https://company.atlassian.net/browse/PLAT-888',
        linkedEpic: 'PLAT-123',
        riskId: risk.id,
        summary: '[Risk Mitigation]',
      });
    }
    if (key === 'saveProjectSettings') {
      return Promise.resolve({ ok: true, snapshot: { ...snapshot, source: 'live' } });
    }
    return Promise.resolve({ ...snapshot, source: 'live' });
  });

  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');

  expect(screen.getByText('Release Readiness: 34/100')).toBeDefined();
  expect(screen.getByText(/Primary gate blockers:/)).toBeDefined();

  // Switch to Analytics & Trends tab -> triggers lazy getDashboardExtras load
  fireEvent.click(screen.getByRole('tab', { name: 'Analytics & Trends' }));
  await screen.findByTestId('line-chart');
  expect(screen.getByTestId('donut-chart')).toBeDefined();
  expect(screen.getAllByTestId('hbar-chart')).toHaveLength(2);
  expect(screen.getByText('Visual Dependency Cascade')).toBeDefined();
  expect(screen.getByText('Hop 1 · Direct')).toBeDefined();
  expect(screen.getByTestId('dynamic-table')).toBeDefined();

  // Search filters risk list
  fireEvent.change(screen.getByLabelText('Search risks'), { target: { value: 'v2.1' } });
  expect(screen.getByText('Showing 1 of 7 risks')).toBeDefined();
  fireEvent.change(screen.getByLabelText('Search risks'), { target: { value: '' } });

  // Open Create Task modal and confirm
  fireEvent.click(riskCard().getByRole('button', { name: 'Create Task' }));
  expect(screen.getByRole('dialog')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Create Jira Task' }));
  await screen.findByText(/Created mitigation task PLAT-888/);

  // Demo toggle
  fireEvent.click(screen.getByRole('button', { name: 'Demo Scenario' }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('getDemoScenarioSnapshot'));

  // Save Settings
  fireEvent.click(screen.getByRole('button', { name: 'Save & Recompute' }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('saveProjectSettings', expect.objectContaining({ projectKey: 'PLATFORM', recompute: true })));
});

it('renders change delta, forecast, interactive Path-to-Green simulator, and 1-click Shadow Dependency promotion', async () => {
  const deltaSnapshot = {
    ...snapshot,
    source: 'live',
    changeDelta: {
      newRiskIds: ['risk-001'],
      resolvedRiskIds: ['risk-old'],
      scoreDelta: -4,
      previousComputedAt: '2026-12-06T00:00:00Z',
    },
  };

  invoke.mockImplementation((key) => {
    if (key === 'getDashboardExtras') {
      return Promise.resolve({
        projectKey: 'PLATFORM',
        history: [],
        blastTargets: [
          {
            rootKey: 'LEO-9',
            rootSummary: 'Token Signing Service',
            projectKey: 'LEO',
            directDependents: ['MOBL-5'],
            transitiveDependents: ['MOBL-5'],
            shadowDependents: ['MOBL-5'],
            affectedProjects: ['LEO', 'MOBL'],
            affectedTeams: ['Core Platform'],
            impactedGoals: ['Q4 Mobile Checkout Launch'],
            relatedRiskIds: ['risk-001'],
            maxDepth: 1,
            impactLevel: 'high',
          },
        ],
        ruleConfigs: [],
        mapping: null,
        globalSettings: { defaultStaleDays: 30, defaultScopeCreepThreshold: 0.5, defaultCommitOwnershipThreshold: 0.8 },
        optimalPlan: {
          projectKey: 'PLATFORM',
          baselineScore: 34,
          baselineVerdict: 'HOLD',
          targetVerdict: 'SHIP',
          reachable: true,
          projectedScore: 84,
          projectedVerdict: 'SHIP',
          totalScoreDelta: 50,
          steps: [
            {
              intervention: {
                id: 'resolve_issue:LEO-9',
                type: 'resolve_issue',
                targetId: 'LEO-9',
                label: 'Resolve blocker LEO-9',
              },
              scoreDelta: 50,
              projectedScore: 84,
              projectedVerdict: 'SHIP',
              clearedRiskIds: ['risk-001'],
            },
          ],
        },
        candidates: [
          {
            id: 'resolve_issue:LEO-9',
            type: 'resolve_issue',
            targetId: 'LEO-9',
            label: 'Resolve blocker LEO-9',
          },
        ],
        forecast: {
          status: 'at_risk',
          slopePerSync: -4,
          nearestVersionName: 'v2.4',
          headline: 'Version v2.4 (in 3d) is projected HOLD (30/100) at -4 pts/sync.',
        },
        shadowEdges: [
          {
            source: { type: 'issue', id: 'MOBL-5', projectKey: 'MOBL' },
            target: { type: 'issue', id: 'LEO-9', projectKey: 'LEO' },
            relationship: 'depends_on',
            createdAt: '2026-12-06T00:00:00Z',
            origin: 'shadow',
            evidenceExcerpt: 'Unlinked mention of LEO-9 in MOBL-5',
          },
        ],
        gatePolicy: {
          enabled: true,
          blockOnHold: true,
          blockOnCaution: false,
          minScore: 50,
          overrideLabel: 'risk-radar-override',
        },
        ledgerEntries: [
          {
            id: 'MOBL-1',
            projectKey: 'MOBL',
            eventType: 'BREAK_GLASS_OVERRIDE',
            timestamp: '2026-12-07T00:00:00Z',
            score: 34,
            verdict: 'HOLD',
            actorAccountId: 'acc-1',
            issueKey: 'MOBL-5',
            fixVersion: 'v2.4',
            justification: 'P0 hotfix override',
            confluencePageUrl: '',
            blockingRiskIds: ['risk-001'],
            prevHash: 'GENESIS',
            entryHash: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
          },
        ],
        ledgerVerification: { valid: true, checkedCount: 1 },
      });
    }
    if (key === 'simulatePathToGreen') {
      return Promise.resolve({
        optimalPlan: null,
        candidates: [],
        simulation: {
          baselineReadiness: { score: 34, verdict: 'HOLD', blockingCount: 2, deltaFromPrevious: null, topReasons: [] },
          simulatedReadiness: { score: 84, verdict: 'SHIP', blockingCount: 0, deltaFromPrevious: null, topReasons: [] },
          scoreDelta: 50,
          flippedToShip: true,
          clearedRiskIds: ['risk-001'],
          remainingBlockingCount: 0,
          appliedInterventions: [],
        },
      });
    }
    if (key === 'promoteShadowDependency') {
      return Promise.resolve({ ok: true, sourceKey: 'MOBL-5', targetKey: 'LEO-9', linkType: 'Depends' });
    }
    if (key === 'runReleasePreMortem') {
      return Promise.resolve({
        aiPowered: true,
        generatedAt: '2026-12-07T00:00:00Z',
        headline: 'Cutover risk on checkout gateway',
        failureModes: [
          {
            title: 'OAuth token signing failure',
            likelihood: 'High',
            impact: 'Checkout fails in PROD',
            evidenceKeys: ['LEO-9'],
            preventionAction: 'Resolve LEO-9 before release cut',
          },
        ],
      });
    }
    if (key === 'publishConfluencePassport') {
      return Promise.resolve({
        ok: true,
        pageId: '999',
        title: 'PLATFORM Release Passport',
        url: 'https://site.atlassian.net/wiki/pages/999',
        ledgerEntry: { entryHash: 'abcdef1234567890abcdef1234567890' },
        verification: { valid: true, checkedCount: 2 },
        aiPowered: false,
      });
    }
    return Promise.resolve(deltaSnapshot);
  });

  render(<Dashboard />);
  await screen.findByText('Showing 7 of 7 risks');
  expect(screen.getByText('+1 new risks')).toBeDefined();
  expect(screen.getByText('1 resolved')).toBeDefined();

  fireEvent.click(screen.getByRole('tab', { name: 'Blast Radius' }));
  await screen.findByText('Predictive Release Weather Forecast');
  expect(screen.getByText('Path to Green — Counterfactual What-If Simulator')).toBeDefined();
  expect(screen.getByText(/Shadow Dependencies/)).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Auto-select Shortest Path to SHIP' }));
  await screen.findByText('Simulated: SHIP (84/100)');

  fireEvent.click(screen.getByRole('button', { name: 'Promote to Jira Link' }));
  await screen.findByText(/Promoted Shadow Dependency to Jira link/);
  expect(screen.getByText(/AUDIT CHAIN VERIFIED ✓/)).toBeDefined();
  expect(screen.getByText(/Workflow Gate & Break-Glass Policy/)).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Run Release Pre-Mortem' }));
  await screen.findByText('OAuth token signing failure');

  fireEvent.click(screen.getByRole('button', { name: 'Issue Release Passport' }));
  await screen.findByText(/Issued Release Passport/);
});