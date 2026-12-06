import { useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { DashboardFunctions, DashboardSnapshot } from '../../resolvers/dashboardResolver';

const invoke = makeInvoke<DashboardFunctions>();

type SnapshotState =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: DashboardSnapshot }
  | { status: 'error' };

type RiskAction = 'dismissRisk' | 'acknowledgeRisk';

export function useRiskSnapshot() {
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const [request, setRequest] = useState(0);
  const [pending, setPending] = useState<Record<string, RiskAction>>({});
  const [syncing, setSyncing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    invoke('getRiskSnapshot').then(
      (snapshot) => {
        if (!cancelled) setState({ status: 'ready', snapshot });
      },
      (error: unknown) => {
        if (cancelled) return;
        console.error('Could not load the risk snapshot', error);
        setState({ status: 'error' });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [request]);

  function reload() {
    setState({ status: 'loading' });
    setActionError(null);
    setRequest((previous) => previous + 1);
  }

  async function syncNow() {
    setSyncing(true);
    setActionError(null);

    try {
      const snapshot = await invoke('syncProjectSnapshot');
      setState({ status: 'ready', snapshot });
    } catch (error) {
      console.error('Could not sync project risks', error);
      setActionError('Couldn’t sync live risks right now. Try again.');
    } finally {
      setSyncing(false);
    }
  }

  async function actOnRisk(riskId: string, action: RiskAction) {
    setPending((previous) => ({ ...previous, [riskId]: action }));
    setActionError(null);

    try {
      await invoke(action, { riskId });
      setState((current) => {
        if (current.status !== 'ready') return current;
        const { snapshot } = current;
        const risks =
          action === 'dismissRisk'
            ? snapshot.risks.filter((risk) => risk.id !== riskId)
            : snapshot.risks.map((risk) =>
                risk.id === riskId ? { ...risk, status: 'acknowledged' as const } : risk,
              );
        return { status: 'ready', snapshot: { ...snapshot, risks } };
      });
    } catch (error) {
      console.error('Could not update risk', error);
      setActionError(
        action === 'dismissRisk'
          ? 'Couldn’t dismiss the risk. Try again.'
          : 'Couldn’t acknowledge the risk. Try again.',
      );
    } finally {
      setPending((previous) => {
        const next = { ...previous };
        delete next[riskId];
        return next;
      });
    }
  }

  return { state, reload, syncNow, syncing, pending, actionError, actOnRisk };
}
