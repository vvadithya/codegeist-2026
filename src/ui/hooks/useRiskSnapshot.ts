import { useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { DashboardFunctions } from '../../resolvers/dashboardResolver';
import type { RiskSnapshot } from '../../types';

const invoke = makeInvoke<DashboardFunctions>();

type SnapshotState =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: RiskSnapshot }
  | { status: 'error' };

export function useRiskSnapshot() {
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const [request, setRequest] = useState(0);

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
    setRequest((previous) => previous + 1);
  }

  return { state, reload };
}
