import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import sampleSnapshot from '../../../resources/mocks/expected-risks.json';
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
    Heading: ({ children }: Children) => <h3>{children}</h3>,
    Inline: ({ children }: Children) => <div>{children}</div>,
    Label: ({ children, labelFor }: Children & { labelFor: string }) => <label htmlFor={labelFor}>{children}</label>,
    Link: ({ children, href }: Children & { href: string }) => <a href={href}>{children}</a>,
    Lozenge: ({ children }: Children) => <span>{children}</span>,
    SectionMessage: ({ children, title }: Children & { title: string }) => <div role="alert">{title}{children}</div>,
    Select: ({ inputId, options, value, onChange }: {
      inputId: string; options: Option[]; value: Option[]; onChange: (options: Option[]) => void;
    }) => (
      <select id={inputId} multiple value={value.map((option) => option.value)} onChange={(event) => {
        const selected = Array.from(event.currentTarget.selectedOptions, (option) => option.value);
        onChange(options.filter((option) => selected.includes(option.value)));
      }}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    ),
    Spinner: () => <span />,
    Stack: ({ children }: Children) => <div>{children}</div>,
    Text: ({ children }: Children) => <p>{children}</p>,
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