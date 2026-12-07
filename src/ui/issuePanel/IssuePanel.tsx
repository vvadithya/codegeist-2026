/**
 * @fileoverview Jira Issue Panel (`jira:issuePanel`): Context-aware risk & blast radius inspector inside any Jira issue.
 */
import { useCallback, useEffect, useState } from 'react';
import { makeInvoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tag,
  TagGroup,
  Text,
  xcss,
} from '@forge/react';
import type { DashboardFunctions, IssueRiskContext } from '../../resolvers/dashboardResolver';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import type { Risk } from '../../types';
import { RemediationModal, type RemediationMode } from '../components';
import { VERDICT_LOZENGE_APPEARANCE } from '../components/chartColors';
import { SeverityBadge } from '../components/SeverityBadge';

const invoke = makeInvoke<DashboardFunctions>();

const cardStyle = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.small',
  padding: 'space.150',
});

const impactAppearance = {
  critical: 'removed',
  high: 'moved',
  medium: 'inprogress',
  low: 'default',
} as const;

export function IssuePanel() {
  const [ctx, setCtx] = useState<IssueRiskContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [remediating, setRemediating] = useState(false);
  const [remediationTarget, setRemediationTarget] = useState<{
    risk: Risk;
    mode: Exclude<RemediationMode, null>;
  } | null>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getIssueRiskContext');
      setCtx(data);
    } catch (err) {
      console.error('Failed to load issue risk context', err);
      setError('Couldn’t load risk context for this issue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  if (loading && !ctx) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner label="Checking issue risk" />
        <Text>Checking cross-project risk &amp; blast radius…</Text>
      </Inline>
    );
  }

  if (error && !ctx) {
    return (
      <SectionMessage appearance="error" title="Couldn’t load issue risks">
        <Button onClick={() => void loadContext()}>Retry</Button>
      </SectionMessage>
    );
  }

  if (!ctx) return null;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" space="space.100" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={VERDICT_LOZENGE_APPEARANCE[ctx.readiness.verdict]}>
            {ctx.projectKey} {ctx.readiness.verdict} ({ctx.readiness.score}/100)
          </Lozenge>
          <Lozenge appearance={ctx.source === 'live' ? 'success' : 'default'}>
            {ctx.source === 'live' ? 'Live data' : 'Sample data'}
          </Lozenge>
        </Inline>
        <Button appearance="subtle" onClick={() => void loadContext()}>
          Refresh
        </Button>
      </Inline>

      {actionBanner && (
        <SectionMessage appearance="success">
          <Text>{actionBanner}</Text>
        </SectionMessage>
      )}
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {ctx.blastRadius && (
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={impactAppearance[ctx.blastRadius.impactLevel]}>
                {ctx.blastRadius.impactLevel.toUpperCase()} BLAST RADIUS
              </Lozenge>
              <Text>
                {ctx.blastRadius.transitiveDependents.length} downstream items (depth {ctx.blastRadius.maxDepth})
              </Text>
            </Inline>
            <Text color="color.text.subtle">
              Direct dependents:{' '}
              {ctx.blastRadius.directDependents.length > 0
                ? ctx.blastRadius.directDependents.join(', ')
                : 'None'}
            </Text>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text color="color.text.subtle">Affected Projects:</Text>
              <TagGroup>
                {ctx.blastRadius.affectedProjects.map((proj) => (
                  <Tag key={proj} text={proj} color="blue" />
                ))}
              </TagGroup>
            </Inline>
            {ctx.blastRadius.affectedTeams.length > 0 && (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Text color="color.text.subtle">Teams:</Text>
                <TagGroup>
                  {ctx.blastRadius.affectedTeams.map((team) => (
                    <Tag key={team} text={team} color="purple" />
                  ))}
                </TagGroup>
              </Inline>
            )}
            {ctx.blastRadius.shadowDependents && ctx.blastRadius.shadowDependents.length > 0 && (
              <Text color="color.text.subtle">
                Shadow (unlinked) dependents: {ctx.blastRadius.shadowDependents.join(', ')}
              </Text>
            )}
            {ctx.blastRadius.impactedGoals && ctx.blastRadius.impactedGoals.length > 0 && (
              <Text color="color.text.subtle">
                Impacted Atlassian Goals: {ctx.blastRadius.impactedGoals.join(', ')}
              </Text>
            )}
            {ctx.blastRadius.crossProjectLeverage && ctx.blastRadius.crossProjectLeverage.length > 0 && (
              <Box xcss={cardStyle}>
                <Stack space="space.075">
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance="moved">CROSS-PROJECT LEVERAGE</Lozenge>
                    <Text>
                      Resolving {ctx.blastRadius.rootKey} unblocks{' '}
                      {ctx.blastRadius.crossProjectLeverage
                        .map(
                          (l) =>
                            `${l.projectKey} +${l.scoreDelta} pts (${l.currentVerdict} ${l.currentScore} → ${l.projectedVerdict} ${l.projectedScore})`,
                        )
                        .join(' · ')}
                    </Text>
                  </Inline>
                  {ctx.blastRadius.suggestedUnblockOwners &&
                    ctx.blastRadius.suggestedUnblockOwners.length > 0 && (
                      <Text color="color.text.subtle">
                        Suggested Teamwork Graph backup owner:{' '}
                        {ctx.blastRadius.suggestedUnblockOwners
                          .map((o) => `${o.displayName}${o.teamName ? ` (${o.teamName})` : ''}`)
                          .join(', ')}
                      </Text>
                    )}
                </Stack>
              </Box>
            )}
          </Stack>
        </Box>
      )}

      {ctx.relatedRisks.length === 0 ? (
        <Box xcss={cardStyle}>
          <Text>
            No active delivery risks directly reference {ctx.issueKey || ctx.projectKey}.
          </Text>
        </Box>
      ) : (
        <Stack space="space.150">
          <Heading as="h3" size="small">
            Active Risks ({ctx.relatedRisks.length})
          </Heading>
          {ctx.relatedRisks.map((risk) => (
            <Box key={risk.id} xcss={cardStyle}>
              <Stack space="space.100" alignInline="start">
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <SeverityBadge severity={risk.severity} />
                  <Text color="color.text.subtle">
                    {risk.category.replace(/_/g, ' ')} · {risk.confidence}% confidence
                  </Text>
                </Inline>
                <Heading as="h4" size="xsmall">{risk.title}</Heading>
                <Text>{risk.description}</Text>
                <Inline space="space.100" shouldWrap>
                  <Button appearance="subtle" onClick={() => setRemediationTarget({ risk, mode: 'task' })}>
                    Create Task
                  </Button>
                  {risk.affectedEpics.length > 0 && (
                    <Button appearance="subtle" onClick={() => setRemediationTarget({ risk, mode: 'comment' })}>
                      Post Alert
                    </Button>
                  )}
                </Inline>
                {risk.evidence.slice(0, 3).map((ev) => {
                  const safeUrl = toSafeHttpsUrl(ev.url);
                  return safeUrl ? (
                    <Link key={`${ev.type}:${ev.id}`} href={safeUrl} openNewTab>
                      {ev.title}
                    </Link>
                  ) : (
                    <Text key={`${ev.type}:${ev.id}`}>{ev.title}</Text>
                  );
                })}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}

      {ctx.linkedPullRequests.length > 0 && (
        <Box xcss={cardStyle}>
          <Stack space="space.075">
            <Heading as="h4" size="xsmall">Teamwork Graph Linked PRs</Heading>
            {ctx.linkedPullRequests.map((pr) => {
              const safeUrl = toSafeHttpsUrl(pr.url);
              return safeUrl ? (
                <Link key={pr.id} href={safeUrl} openNewTab>
                  {pr.title} ({pr.status || 'Linked'})
                </Link>
              ) : (
                <Text key={pr.id}>{pr.title}</Text>
              );
            })}
          </Stack>
        </Box>
      )}

      <RemediationModal
        mode={remediationTarget?.mode ?? null}
        risk={remediationTarget?.risk ?? null}
        projectKey={ctx.projectKey}
        submitting={remediating}
        onClose={() => setRemediationTarget(null)}
        onConfirmTask={async (summary) => {
          if (!remediationTarget) return;
          setRemediating(true);
          setError(null);
          try {
            const res = await invoke('createMitigationTask', {
              riskId: remediationTarget.risk.id,
              projectKey: ctx.projectKey,
              summary,
            });
            setActionBanner(`Created mitigation task ${res.issueKey}.`);
            setRemediationTarget(null);
          } catch {
            setError('Couldn’t create mitigation task.');
          } finally {
            setRemediating(false);
          }
        }}
        onConfirmComment={async (issueKey, body) => {
          setRemediating(true);
          setError(null);
          try {
            const res = await invoke('postRiskComment', { issueKey, body });
            setActionBanner(`Posted cited risk alert on ${res.issueKey}.`);
            setRemediationTarget(null);
          } catch {
            setError('Couldn’t post alert comment.');
          } finally {
            setRemediating(false);
          }
        }}
      />
    </Stack>
  );
}
