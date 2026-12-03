import React from 'react';
import { Box, Text, Badge, Flex, Inline, Tooltip, Button } from '@forge/ui';
import { DashboardRisk, RiskSeverity, RiskCategory } from '../../resolvers/dashboardResolver';

interface RiskCardProps {
  risk: DashboardRisk;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onDismiss: () => void;
  onAcknowledge: () => void;
  currentUserAccountId: string;
}

const SEVERITY_COLORS: Record<RiskSeverity, string> = {
  critical: 'danger',
  high: 'warning',
  medium: 'warning',
  low: 'success',
  info: 'neutral',
};

const CATEGORY_LABELS: Record<RiskCategory, string> = {
  orphaned_dependency: 'Orphaned Dependency',
  stale_spec: 'Stale Spec',
  deployment_drift: 'Deployment Drift',
  missing_runbook: 'Missing Runbook',
  single_point_of_failure: 'Single Point of Failure',
  blocked_critical_path: 'Blocked Critical Path',
  scope_creep: 'Scope Creep',
  untested_integration: 'Untested Integration',
};

export const RiskCard: React.FC<RiskCardProps> = ({
  risk,
  isExpanded,
  onToggleExpand,
  onDismiss,
  onAcknowledge,
  currentUserAccountId,
}) => {
  const canDismiss = risk.status === 'open' || risk.status === 'acknowledged';

  return (
    <Box
      border="border.neutral"
      borderRadius="medium"
      padding="space.100"
      marginBottom="space.050"
      background={isExpanded ? 'background.neutral-subtle' : 'background.default'}
    >
      <Flex alignItems="flex-start" gap="space.100">
        <Box flex="1" minWidth="0">
          <Flex alignItems="center" gap="space.050" wrap>
            <Badge appearance={SEVERITY_COLORS[risk.severity]}>
              {getSeverityEmoji(risk.severity)} {risk.severity.toUpperCase()}
            </Badge>
            <Badge appearance="neutral">{CATEGORY_LABELS[risk.category]}</Badge>
            <Badge appearance={risk.status === 'dismissed' ? 'removed' : 'neutral'}>
              {risk.status}
            </Badge>
            {risk.confidence < 100 && (
              <Tooltip content={`Confidence: ${risk.confidence}%`}>
                <Badge appearance="neutral">🎯 {risk.confidence}%</Badge>
              </Tooltip>
            )}
          </Flex>
          <Text weight="bold" marginTop="space.050" marginBottom="space.025">
            {risk.title}
          </Text>
          <Text color="color.text.subtle" fontSize="small">
            {risk.description}
          </Text>
        </Box>

        <Flex direction="column" gap="space.025" alignItems="flex-end">
          <Button
            appearance="subtle"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-controls={`evidence-${risk.id}`}
          >
            {isExpanded ? 'Hide Evidence' : 'Show Evidence'}
          </Button>
          {canDismiss && (
            <Flex gap="space.025">
              <Button
                appearance="subtle"
                onClick={onAcknowledge}
                disabled={risk.status !== 'open'}
              >
                Acknowledge
              </Button>
              <Button appearance="danger" onClick={onDismiss} isPrimary={false}>
                Dismiss
              </Button>
            </Flex>
          )}
        </Flex>
      </Flex>

      {isExpanded && risk.evidence.length > 0 && (
        <EvidenceCitations riskId={risk.id} evidence={risk.evidence} />
      )}
    </Box>
  );
};

const EvidenceCitations: React.FC<{
  riskId: string;
  evidence: DashboardRisk['evidence'];
}> = ({ riskId, evidence }) => (
  <Box
    id={`evidence-${riskId}`}
    marginTop="space.100"
    paddingTop="space.100"
    borderTop="border.neutral"
  >
    <Text weight="bold" marginBottom="space.050">
      Evidence ({evidence.length})
    </Text>
    <Box>
      {evidence.map((e, i) => (
        <Flex key={i} alignItems="center" gap="space.050" marginBottom="space.025">
          <Badge appearance="neutral" size="small">
            {e.type.replace(/_/g, ' ')}
          </Badge>
          <Inline>
            <a href={e.url} target="_blank" rel="noopener noreferrer">
              {e.title}
            </a>
          </Inline>
          {e.excerpt && (
            <Tooltip content={e.excerpt}>
              <Text color="color.text.subtle" fontSize="small">📄</Text>
            </Tooltip>
          )}
        </Flex>
      ))}
    </Box>
  </Box>
);

function getSeverityEmoji(severity: RiskSeverity): string {
  switch (severity) {
    case 'critical':
      return '🔴';
    case 'high':
      return '🟠';
    case 'medium':
      return '🟡';
    case 'low':
      return '🟢';
    default:
      return '⚪';
  }
}