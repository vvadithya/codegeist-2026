import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import sampleSnapshot from '../../../fixtures/expected-risks.json';
import type { PortfolioOverview } from '../../resolvers/dashboardResolver';
import type { RiskSnapshot } from '../../types';
import { SpecByline } from '../confluence/SpecByline';
import { ReadinessGadget } from '../gadget/ReadinessGadget';
import { IssuePanel } from '../issuePanel/IssuePanel';
import { PortfolioPage } from '../portfolio/PortfolioPage';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@forge/bridge', () => ({ makeInvoke: () => invoke }));

vi.mock('@forge/react', () => {
  type Children = { children?: ReactNode };
  type Option = { value: string; label: string };

  return {
    BarChart: ({ title, colorPalette }: { title?: string; colorPalette?: unknown }) => (
      <div data-testid="bar-chart" data-palette={JSON.stringify(colorPalette)}>{title}</div>
    ),
    Box: ({ children }: Children) => <section>{children}</section>,
    Button: ({ children, onClick, isDisabled }: Children & {
      onClick?: () => void; isDisabled?: boolean;
    }) => <button onClick={onClick} disabled={isDisabled}>{children}</button>,
    DynamicTable: ({ caption, rows = [] }: { caption?: string; rows?: Array<{ key?: string }> }) => (
      <div data-testid="dynamic-table">{caption} ({rows.length})</div>
    ),
    Heading: ({ children }: Children) => <h3>{children}</h3>,
    Inline: ({ children }: Children) => <div>{children}</div>,
    Label: ({ children, labelFor }: Children & { labelFor: string }) => <label htmlFor={labelFor}>{children}</label>,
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
    Select: ({ inputId, options, value, onChange }: {
      inputId: string; options: Option[]; value: Option | undefined;
      onChange: (option: Option | null) => void;
    }) => (
      <select
        id={inputId}
        value={value?.value || ''}
        onChange={(event) => {
          const found = options.find((o) => o.value === event.currentTarget.value);
          onChange(found ?? null);
        }}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    ),
    Spinner: () => <span />,
    Stack: ({ children }: Children) => <div>{children}</div>,
    Tag: ({ text }: { text: string }) => <span>{text}</span>,
    TagGroup: ({ children }: Children) => <div>{children}</div>,
    HorizontalBarChart: ({ title }: { title?: string }) => <div data-testid="hbar-chart">{title}</div>,
    Text: ({ children }: Children) => <p>{children}</p>,
    TextArea: ({ id, value, onChange }: { id?: string; value?: string; onChange?: (e: unknown) => void }) => (
      <textarea id={id} value={value} onChange={(e) => onChange?.(e)} />
    ),
    Textfield: ({ id, value, onChange }: { id?: string; value?: string; onChange?: (e: unknown) => void }) => (
      <input id={id} value={value} onChange={(e) => onChange?.(e)} />
    ),
    xcss: () => ({}),
  };
});

const typedSample = sampleSnapshot as RiskSnapshot;

const mockOverview: PortfolioOverview = {
  projects: [
    {
      projectKey: 'MOBL',
      source: 'live',
      computedAt: '2026-12-07T00:00:00Z',
      readiness: { score: 48, verdict: 'HOLD', blockingCount: 2, deltaFromPrevious: -10, topReasons: ['[CRITICAL] Blocked path'] },
      totalRisks: 4,
      criticalCount: 1,
      highCount: 1,
      mediumCount: 2,
      crossProjectCount: 2,
      trend: 'worsening',
      teamworkGraphConnected: true,
      teams: ['Mobile Apps'],
    },
    {
      projectKey: 'PLAT',
      source: 'live',
      computedAt: '2026-12-07T00:00:00Z',
      readiness: { score: 85, verdict: 'SHIP', blockingCount: 0, deltaFromPrevious: 5, topReasons: ['No critical or high delivery blockers detected'] },
      totalRisks: 1,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 1,
      crossProjectCount: 0,
      trend: 'improving',
      teamworkGraphConnected: true,
      teams: ['Platform Core'],
    },
  ],
  discoveredUnsyncedProjects: ['SECOPS'],
  averageReadiness: 67,
  holdCount: 1,
  cautionCount: 0,
  shipCount: 1,
};

beforeEach(() => {
  invoke.mockReset();
});

describe('Additional 4 Native Atlassian Surfaces', () => {
  it('renders PortfolioPage with chart, table, unsynced notice, and Sync All Projects action', async () => {
    invoke.mockImplementation((key) => {
      if (key === 'syncAllProjects') {
        return Promise.resolve({
          syncedProjects: ['MOBL', 'PLAT', 'SECOPS'],
          failedProjects: [],
          overview: { ...mockOverview, discoveredUnsyncedProjects: [] },
        });
      }
      return Promise.resolve(mockOverview);
    });

    render(<PortfolioPage />);
    await screen.findByText('Cross-Project Risk Radar — Portfolio');
    expect(screen.getByText('67/100')).toBeDefined();
    expect(screen.getByTestId('bar-chart')).toBeDefined();
    expect(screen.getByTestId('bar-chart').getAttribute('data-palette')).toBe(
      JSON.stringify([
        { key: 'HOLD', value: '#E2483D' },
        { key: 'CAUTION', value: '#E2A100' },
        { key: 'SHIP', value: '#22A06B' },
      ]),
    );
    expect(screen.getByTestId('dynamic-table').textContent).toContain('(2)');
    expect(screen.getByText(/SECOPS/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Sync All Projects' }));
    await screen.findByText(/Synced 3 projects/);
    expect(invoke).toHaveBeenCalledWith('syncAllProjects');
  });

  it('renders IssuePanel with blast radius, active risks, linked PRs, and Create Task modal', async () => {
    invoke.mockImplementation((key) => {
      if (key === 'createMitigationTask') {
        return Promise.resolve({
          ok: true,
          issueKey: 'PLAT-555',
          issueUrl: 'https://company.atlassian.net/browse/PLAT-555',
          linkedEpic: 'PLAT-123',
          riskId: typedSample.risks[0].id,
          summary: 'Fix drift',
        });
      }
      return Promise.resolve({
        issueKey: 'PLAT-123',
        projectKey: 'PLATFORM',
        source: 'live',
        readiness: typedSample.readiness,
        relatedRisks: [typedSample.risks[0]],
        blastRadius: {
          rootKey: 'PLAT-123',
          projectKey: 'PLAT',
          directDependents: ['MOB-201', 'MOB-203'],
          transitiveDependents: ['MOB-201', 'MOB-203'],
          affectedProjects: ['PLAT', 'MOB'],
          affectedTeams: ['Platform Core'],
          relatedRiskIds: [typedSample.risks[0].id],
          maxDepth: 1,
          impactLevel: 'high',
        },
        linkedPullRequests: [
          { issueKey: 'PLAT-123', id: 'pr-1', title: 'feat: API v3 gateway', url: 'https://github.com/org/repo/pull/1', status: 'OPEN' },
        ],
      });
    });

    render(<IssuePanel />);
    await screen.findByText(/HIGH BLAST RADIUS/);
    expect(screen.getByText(/MOB-201, MOB-203/)).toBeDefined();
    expect(screen.getByRole('link', { name: /feat: API v3 gateway/ })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));
    expect(screen.getByRole('dialog')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Create Jira Task' }));
    await screen.findByText(/Created mitigation task PLAT-555/);
  });

  it('renders ReadinessGadget and allows switching between monitored projects', async () => {
    invoke.mockResolvedValue(mockOverview);

    render(<ReadinessGadget />);
    await screen.findByText('MOBL Readiness: 48/100');
    expect(screen.getByText('Teamwork Graph Teams: Mobile Apps')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'PLAT' } });
    await waitFor(() => expect(screen.getByText('PLAT Readiness: 85/100')).toBeDefined());
  });

  it('renders SpecByline for both AT_RISK drifting specs and HEALTHY specs', async () => {
    invoke.mockResolvedValueOnce({
      contentId: '1001',
      status: 'AT_RISK',
      source: 'live',
      pageOwner: { displayName: 'Alice Chen' },
      relatedRisks: [typedSample.risks[1]],
      linkedEpics: [{ key: 'PLAT-123', url: 'https://company.atlassian.net/browse/PLAT-123' }],
      monitoredProjectCount: 2,
    });

    const { unmount } = render(<SpecByline />);
    await screen.findByText('DRIFT DETECTED');
    expect(screen.getByText('Teamwork Graph Page Owner: Alice Chen')).toBeDefined();
    expect(screen.getByRole('link', { name: 'PLAT-123' }).getAttribute('href')).toBe(
      'https://company.atlassian.net/browse/PLAT-123',
    );
    unmount();

    invoke.mockResolvedValueOnce({
      contentId: '2002',
      status: 'HEALTHY',
      source: 'live',
      relatedRisks: [],
      linkedEpics: [],
      monitoredProjectCount: 2,
    });

    render(<SpecByline />);
    await screen.findByText('SPEC UP TO DATE');
    expect(screen.getByText(/across 2 synced projects/)).toBeDefined();
  });

  it('handles PortfolioPage load failure and Retry recovery cleanly', async () => {
    invoke
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(mockOverview);

    render(<PortfolioPage />);
    await screen.findByText('Couldn’t load portfolio');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Cross-Project Risk Radar — Portfolio');
  });

  it('allows posting cited Jira alert comments from IssuePanel', async () => {
    invoke.mockImplementation((key) => {
      if (key === 'postRiskComment') {
        return Promise.resolve({ ok: true, issueKey: 'PLAT-123' });
      }
      return Promise.resolve({
        issueKey: 'PLAT-123',
        projectKey: 'PLATFORM',
        source: 'live',
        readiness: typedSample.readiness,
        relatedRisks: [typedSample.risks[0]],
        blastRadius: null,
        linkedPullRequests: [],
      });
    });

    render(<IssuePanel />);
    await screen.findByText('Active Risks (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Post Alert' }));
    expect(screen.getByRole('dialog')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Post Alert Comment' }));
    await screen.findByText(/Posted cited risk alert on PLAT-123/);
    expect(invoke).toHaveBeenCalledWith(
      'postRiskComment',
      expect.objectContaining({ issueKey: 'PLAT-123' }),
    );
  });

  it('renders ReadinessGadget unavailable fallback when overview has 0 projects or errors', async () => {
    invoke.mockResolvedValueOnce({ ...mockOverview, projects: [] });
    render(<ReadinessGadget />);
    await screen.findByText('Release Readiness unavailable');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('renders SpecByline UNSYNCED state cleanly before projects are synced', async () => {
    invoke.mockResolvedValueOnce({
      contentId: '3003',
      status: 'UNSYNCED',
      source: 'sample',
      relatedRisks: [],
      linkedEpics: [],
      monitoredProjectCount: 0,
    });

    render(<SpecByline />);
    await screen.findByText('SYNC REQUIRED');
    expect(screen.getByText(/Sync a Jira project in Risk Radar/)).toBeDefined();
  });

  it('renders live Confluence freshness, Teamwork Graph badge, and owning teams in SpecByline', async () => {
    invoke.mockResolvedValueOnce({
      contentId: '4242',
      status: 'HEALTHY',
      source: 'live',
      pageTitle: 'Mobile Checkout Architecture',
      daysSinceUpdate: 2,
      pageOwner: { displayName: 'Alice Chen' },
      owningTeams: ['Mobile Core'],
      teamworkGraphConnected: true,
      relatedRisks: [],
      linkedEpics: [],
      monitoredProjectCount: 0,
    });

    render(<SpecByline />);
    await screen.findByText('SPEC UP TO DATE');
    expect(screen.getByText('Teamwork Graph: Connected')).toBeDefined();
    expect(screen.getByText('Mobile Checkout Architecture · Updated 2d ago')).toBeDefined();
    expect(screen.getByText('Mobile Core')).toBeDefined();
    expect(screen.getByText(/passes live spec freshness checks/)).toBeDefined();
  });
});
