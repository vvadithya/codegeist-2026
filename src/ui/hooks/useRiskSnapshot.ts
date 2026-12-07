import { useCallback, useEffect, useRef, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import type { ReleasePreMortemResult } from '../../functions/ai/forgeLlmClient';
import type {
  DashboardExtras,
  DashboardFunctions,
  DashboardSnapshot,
  SimulatePathToGreenResponse,
} from '../../resolvers/dashboardResolver';
import type { GatePolicy, RuleConfig, SimulationIntervention } from '../../types';

const invoke = makeInvoke<DashboardFunctions>();

type SnapshotState =
  | { status: 'loading' }
  | { status: 'ready'; snapshot: DashboardSnapshot }
  | { status: 'error' };

type RiskAction = 'dismissRisk' | 'acknowledgeRisk';

export function useRiskSnapshot() {
  const [state, setState] = useState<SnapshotState>({ status: 'loading' });
  const [extras, setExtras] = useState<DashboardExtras | null>(null);
  const [request, setRequest] = useState(0);
  const [pending, setPending] = useState<Record<string, RiskAction>>({});
  const [syncing, setSyncing] = useState(false);
  const [remediating, setRemediating] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<SimulatePathToGreenResponse | null>(null);
  const [runningPreMortem, setRunningPreMortem] = useState(false);
  const [preMortem, setPreMortem] = useState<ReleasePreMortemResult | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const extrasRequest = useRef(0);
  const loadExtras = useCallback(async (overrideProjectKey?: string, useDemo = false) => {
    const requestId = ++extrasRequest.current;
    try {
      const payload = { projectKey: overrideProjectKey, demoMode: useDemo };
      const nextExtras = await invoke('getDashboardExtras', payload);
      if (requestId === extrasRequest.current && nextExtras && 'blastTargets' in nextExtras) {
        setExtras(nextExtras);
      }
    } catch {
      // Optional extras: ignore gracefully when running against minimal test mocks.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadPrimary = demoMode ? invoke('getDemoScenarioSnapshot') : invoke('getRiskSnapshot');
    loadPrimary.then(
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
  }, [request, demoMode]);

  function reload() {
    setState({ status: 'loading' });
    setActionError(null);
    setActionSuccess(null);
    setRequest((previous) => previous + 1);
  }

  function toggleDemoMode() {
    extrasRequest.current++;
    setActionError(null);
    setActionSuccess(null);
    setExtras(null);
    setSimulationResult(null);
    setPreMortem(null);
    setDemoMode((prev) => !prev);
  }

  async function syncNow() {
    setSyncing(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const snapshot = await invoke('syncProjectSnapshot');
      setDemoMode(false);
      setState({ status: 'ready', snapshot });
      setActionSuccess(`Synced live data for ${snapshot.projectKey}.`);
      if (extras !== null) {
        void loadExtras(snapshot.projectKey);
      }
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
    setActionSuccess(null);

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

  async function createMitigationTask(riskId: string, projectKey: string, summary: string) {
    setRemediating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('createMitigationTask', { riskId, projectKey, summary });
      setActionSuccess(
        `Created mitigation task ${result.issueKey}${result.linkedEpic ? ` linked to ${result.linkedEpic}` : ''}.`,
      );
      return result;
    } catch (error) {
      console.error('Could not create mitigation task', error);
      setActionError('Couldn’t create the mitigation Jira task. Check Jira permissions and try again.');
      throw error;
    } finally {
      setRemediating(false);
    }
  }

  async function postRiskComment(issueKey: string, body: string) {
    setRemediating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('postRiskComment', { issueKey, body });
      setActionSuccess(`Posted cited risk alert on ${result.issueKey}.`);
      return result;
    } catch (error) {
      console.error('Could not post risk comment', error);
      setActionError('Couldn’t post the risk alert comment. Check Jira permissions and try again.');
      throw error;
    } finally {
      setRemediating(false);
    }
  }

  async function saveSettings(payload: {
    projectKey: string;
    ruleConfigs: RuleConfig[];
    spaceKeys: string[];
    repository?: string;
    gatePolicy?: GatePolicy;
  }) {
    setSavingSettings(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('saveProjectSettings', {
        ...payload,
        recompute: true,
      });
      if (result.snapshot) {
        setDemoMode(false);
        setState({ status: 'ready', snapshot: result.snapshot });
      }
      if (result.refreshError) {
        setActionError(`Settings saved for ${payload.projectKey}. ${result.refreshError}`);
      } else {
        setActionSuccess(`Saved rule & mapping settings for ${payload.projectKey}.`);
      }
      await loadExtras(payload.projectKey, !result.snapshot && demoMode);
    } catch (error) {
      console.error('Could not save settings', error);
      setActionError(error instanceof Error ? error.message : 'Couldn’t save project settings.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function simulatePathToGreen(
    projectKey: string,
    interventions: SimulationIntervention[],
  ) {
    setSimulating(true);
    setActionError(null);
    try {
      const result = await invoke('simulatePathToGreen', {
        projectKey,
        interventions,
        demoMode,
      });
      setSimulationResult(result);
      return result;
    } catch (error) {
      console.error('Could not simulate path to green', error);
      setActionError('Couldn’t run Path-to-Green simulation right now.');
      return null;
    } finally {
      setSimulating(false);
    }
  }

  async function promoteShadowDependency(
    sourceKey: string,
    targetKey: string,
    relationship = 'blocks',
  ) {
    setRemediating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('promoteShadowDependency', {
        sourceKey,
        targetKey,
        relationship,
      });
      setActionSuccess(
        `Promoted Shadow Dependency to Jira link (${result.linkType}): ${result.sourceKey} → ${result.targetKey}.`,
      );
      return result;
    } catch (error) {
      console.error('Could not promote shadow dependency', error);
      setActionError('Couldn’t create the Jira issue link. Check permissions and try again.');
      throw error;
    } finally {
      setRemediating(false);
    }
  }

  async function runPreMortem(projectKey: string) {
    setRunningPreMortem(true);
    setActionError(null);
    try {
      const result = await invoke('runReleasePreMortem', { projectKey, demoMode });
      setPreMortem(result);
      return result;
    } catch (error) {
      console.error('Could not run Release Pre-Mortem', error);
      setActionError('Couldn’t generate Release Pre-Mortem right now.');
      return null;
    } finally {
      setRunningPreMortem(false);
    }
  }

  async function draftRunbookInConfluence(projectKey: string) {
    setRemediating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('publishConfluenceRunbook', { projectKey });
      setActionSuccess(
        `Published Confluence Runbook "${result.title}" (${result.aiPowered ? 'Forge Claude' : 'Template'}).`,
      );
      return result;
    } catch (error) {
      console.error('Could not publish Confluence runbook', error);
      setActionError('Couldn’t publish Confluence runbook. Check Confluence edit permissions.');
      return null;
    } finally {
      setRemediating(false);
    }
  }

  async function issueReleasePassport(projectKey: string) {
    setRemediating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await invoke('publishConfluencePassport', { projectKey });
      setActionSuccess(
        `Issued Release Passport "${result.title}" · SHA-256: ${result.ledgerEntry.entryHash.slice(0, 12)}…`,
      );
      await loadExtras(projectKey);
      return result;
    } catch (error) {
      console.error('Could not issue Confluence Release Passport', error);
      setActionError('Couldn’t publish Release Passport to Confluence. Check Confluence permissions.');
      return null;
    } finally {
      setRemediating(false);
    }
  }

  return {
    state,
    extras,
    demoMode,
    reload,
    loadExtras,
    toggleDemoMode,
    syncNow,
    syncing,
    simulating,
    simulationResult,
    simulatePathToGreen,
    promoteShadowDependency,
    runningPreMortem,
    preMortem,
    runPreMortem,
    draftRunbookInConfluence,
    issueReleasePassport,
    pending,
    remediating,
    savingSettings,
    actionError,
    actionSuccess,
    actOnRisk,
    createMitigationTask,
    postRiskComment,
    saveSettings,
  };
}
