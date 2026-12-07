/**
 * @fileoverview Main Jira Project Sidebar UI Kit 4-Tab Release Risk Command Center.
 */
import { useState } from 'react';
import {
  Button,
  Inline,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
} from '@forge/react';
import type { Risk, RiskSeverity } from '../../types';
import {
  AnalyticsCharts,
  BlastRadiusTab,
  FilterBar,
  ReadinessHero,
  RemediationModal,
  RiskList,
  SettingsTab,
  type RemediationMode,
} from '../components';
import type { RiskFilters } from '../components/FilterBar';
import { useRiskSnapshot } from '../hooks';

const SEVERITIES: RiskSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

function readSearchValue(event: unknown): string {
  if (typeof event === 'string') return event;
  const target = (event as { target?: { value?: unknown } } | undefined)?.target;
  return typeof target?.value === 'string' ? target.value : '';
}

export function Dashboard() {
  const {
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
  } = useRiskSnapshot();

  const [filters, setFilters] = useState<RiskFilters>({
    severity: [],
    category: [],
    status: [],
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [remediationTarget, setRemediationTarget] = useState<{
    risk: Risk;
    mode: Exclude<RemediationMode, null>;
  } | null>(null);

  if (state.status === 'loading') {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Loading risks" />
        <Text>Loading risks…</Text>
      </Inline>
    );
  }

  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Couldn’t load risks">
        <Button onClick={reload}>Retry</Button>
      </SectionMessage>
    );
  }

  const { snapshot } = state;
  const isBusy = syncing || remediating || savingSettings || Object.keys(pending).length > 0;
  const visibleRiskItems = snapshot.risks.filter((risk) => pending[risk.id] !== 'dismissRisk');

  function toggleSeverity(severity: RiskSeverity) {
    setFilters((current) => ({
      ...current,
      severity: current.severity.includes(severity)
        ? current.severity.filter((item) => item !== severity)
        : [...current.severity, severity],
    }));
  }

  return (
    <Stack space="space.300">
      <ReadinessHero
        snapshot={snapshot}
        demoMode={demoMode}
        isBusy={isBusy}
        syncing={syncing}
        optimalPlan={extras?.optimalPlan}
        onSyncNow={syncNow}
        onReload={reload}
        onToggleDemo={toggleDemoMode}
        onIssuePassport={() => void issueReleasePassport(snapshot.projectKey)}
      />

      {actionError && (
        <SectionMessage appearance="error">
          <Text>{actionError}</Text>
        </SectionMessage>
      )}
      {actionSuccess && (
        <SectionMessage appearance="success">
          <Text>{actionSuccess}</Text>
        </SectionMessage>
      )}

      <Tabs
        id="risk-radar-tabs"
        onChange={(index) => {
          if (index > 0) {
            void loadExtras(snapshot.projectKey, demoMode);
          }
        }}
      >
        <TabList>
          <Tab>Risk Register ({visibleRiskItems.length})</Tab>
          <Tab>Analytics &amp; Trends</Tab>
          <Tab>Blast Radius</Tab>
          <Tab>Rules &amp; Settings</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.200">
            {visibleRiskItems.length > 0 && (
              <Inline space="space.050" shouldWrap>
                {SEVERITIES.map((severity) => {
                  const count = visibleRiskItems.filter((risk) => risk.severity === severity).length;
                  const selected = filters.severity.includes(severity);
                  if (count === 0 && !selected) return null;
                  return (
                    <Button
                      key={severity}
                      appearance="subtle"
                      spacing="compact"
                      isSelected={selected}
                      onClick={() => toggleSeverity(severity)}
                    >
                      {`${severity.charAt(0).toUpperCase() + severity.slice(1)}: ${count}`}
                    </Button>
                  );
                })}
              </Inline>
            )}
            <Stack space="space.050">
              <Label labelFor="risk-search">Search risks</Label>
              <Textfield
                id="risk-search"
                placeholder="Risk title, project, or issue key"
                value={searchQuery}
                onChange={(event) => setSearchQuery(readSearchValue(event))}
              />
            </Stack>
            <FilterBar filters={filters} onChange={setFilters} />
            <RiskList
              risks={visibleRiskItems}
              filters={filters}
              searchQuery={searchQuery}
              onDismiss={(id) => actOnRisk(id, 'dismissRisk')}
              onAcknowledge={(id) => actOnRisk(id, 'acknowledgeRisk')}
              onOpenRemediation={(risk, mode) => setRemediationTarget({ risk, mode })}
              onDraftRunbook={(risk) => void draftRunbookInConfluence(risk.projectKey || snapshot.projectKey)}
              onPreviewDemo={!demoMode ? toggleDemoMode : undefined}
              isAcknowledging={(id) => pending[id] === 'acknowledgeRisk'}
            />
          </Stack>
        </TabPanel>

        <TabPanel>
          <AnalyticsCharts
            snapshot={snapshot}
            history={extras?.history ?? []}
            forecast={extras?.forecast}
            ledgerEntries={extras?.ledgerEntries ?? []}
            ledgerVerification={extras?.ledgerVerification}
            preMortem={preMortem}
            runningPreMortem={runningPreMortem}
            onRunPreMortem={snapshot.source === 'unsynced' ? undefined : () => void runPreMortem(snapshot.projectKey)}
          />
        </TabPanel>

        <TabPanel>
          <BlastRadiusTab
            targets={extras?.blastTargets ?? []}
            candidates={extras?.candidates ?? []}
            optimalPlan={extras?.optimalPlan}
            simulationResult={simulationResult}
            simulating={simulating}
            shadowEdges={extras?.shadowEdges ?? []}
            remediating={remediating}
            onSimulate={(interventions) =>
              void simulatePathToGreen(snapshot.projectKey, interventions)
            }
            onPromoteShadow={(sourceKey, targetKey, relationship) =>
              void promoteShadowDependency(sourceKey, targetKey, relationship)
            }
          />
        </TabPanel>

        <TabPanel>
          <SettingsTab
            projectKey={snapshot.projectKey}
            ruleConfigs={extras?.ruleConfigs ?? []}
            mapping={extras?.mapping ?? null}
            gatePolicy={extras?.gatePolicy}
            saving={savingSettings}
            onSave={(payload) =>
              void saveSettings({ projectKey: snapshot.projectKey, ...payload })
            }
          />
        </TabPanel>
      </Tabs>

      <RemediationModal
        mode={remediationTarget?.mode ?? null}
        risk={remediationTarget?.risk ?? null}
        projectKey={snapshot.projectKey}
        submitting={remediating}
        onClose={() => setRemediationTarget(null)}
        onConfirmTask={async (summary) => {
          if (!remediationTarget) return;
          try {
            await createMitigationTask(
              remediationTarget.risk.id,
              snapshot.projectKey,
              summary,
            );
            setRemediationTarget(null);
          } catch {
            // Error banner handled by hook.
          }
        }}
        onConfirmComment={async (issueKey, body) => {
          try {
            await postRiskComment(issueKey, body);
            setRemediationTarget(null);
          } catch {
            // Error banner handled by hook.
          }
        }}
      />
    </Stack>
  );
}
