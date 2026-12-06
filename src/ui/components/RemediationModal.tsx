import { useEffect, useState } from 'react';
import {
  Button,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { toSafeHttpsUrl } from '../../risk/rules/shared';
import type { Risk } from '../../types';

export type RemediationMode = 'task' | 'comment' | null;

interface RemediationModalProps {
  mode: RemediationMode;
  risk: Risk | null;
  projectKey: string;
  submitting: boolean;
  onClose: () => void;
  onConfirmTask: (summary: string) => void;
  onConfirmComment: (issueKey: string, body: string) => void;
}

function readInputValue(event: unknown): string {
  if (typeof event === 'string') return event;
  const target = (event as { target?: { value?: unknown } } | undefined)?.target;
  return typeof target?.value === 'string' ? target.value : '';
}

export function RemediationModal({
  mode,
  risk,
  projectKey,
  submitting,
  onClose,
  onConfirmTask,
  onConfirmComment,
}: RemediationModalProps) {
  const defaultSummary = risk ? `[Risk Mitigation] ${risk.title}`.slice(0, 200) : '';
  const defaultIssueKey = risk?.affectedEpics[0] || '';
  const defaultComment = risk
    ? [
        `[Risk Radar Alert — ${risk.severity.toUpperCase()} · ${risk.confidence}% confidence]`,
        risk.title,
        '',
        risk.description,
        '',
        ...risk.evidence
          .slice(0, 3)
          .map((e) => `• ${e.title}: ${toSafeHttpsUrl(e.url) || e.id}`),
      ].join('\n')
    : '';

  const [taskSummary, setTaskSummary] = useState(defaultSummary);
  const [issueKey, setIssueKey] = useState(defaultIssueKey);
  const [commentBody, setCommentBody] = useState(defaultComment);

  useEffect(() => {
    setTaskSummary(defaultSummary);
    setIssueKey(defaultIssueKey);
    setCommentBody(defaultComment);
  }, [defaultSummary, defaultIssueKey, defaultComment]);

  return (
    <ModalTransition>
      {mode && risk && (
        <Modal onClose={onClose} width="medium">
          <ModalHeader>
            <ModalTitle>
              {mode === 'task' ? 'Create Mitigation Jira Task' : 'Post Cited Risk Alert Comment'}
            </ModalTitle>
          </ModalHeader>
          <ModalBody>
            {mode === 'task' ? (
              <Stack space="space.150">
                <Text color="color.text.subtle">
                  Target project: {projectKey}
                  {defaultIssueKey ? ` · Linked to ${defaultIssueKey}` : ''}
                </Text>
                <Label labelFor="mitigation-task-summary">Task Summary</Label>
                <Textfield
                  id="mitigation-task-summary"
                  value={taskSummary}
                  onChange={(event) => setTaskSummary(readInputValue(event))}
                />
                <Text color="color.text.subtle">
                  All {risk.evidence.length} evidence citations will be attached to the Jira Task description.
                </Text>
              </Stack>
            ) : (
              <Stack space="space.150">
                <Label labelFor="risk-comment-issue">Target Jira Issue Key</Label>
                <Textfield
                  id="risk-comment-issue"
                  value={issueKey}
                  onChange={(event) => setIssueKey(readInputValue(event).toUpperCase())}
                />
                <Label labelFor="risk-comment-body">Alert Comment</Label>
                <TextArea
                  id="risk-comment-body"
                  minimumRows={5}
                  value={commentBody}
                  onChange={(event) => setCommentBody(readInputValue(event))}
                />
              </Stack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" onClick={onClose} isDisabled={submitting}>
              Cancel
            </Button>
            {mode === 'task' ? (
              <Button
                appearance="primary"
                isDisabled={submitting || taskSummary.trim().length < 3}
                onClick={() => onConfirmTask(taskSummary.trim())}
              >
                {submitting ? 'Creating…' : 'Create Jira Task'}
              </Button>
            ) : (
              <Button
                appearance="primary"
                isDisabled={submitting || !issueKey.trim() || !commentBody.trim()}
                onClick={() => onConfirmComment(issueKey.trim(), commentBody.trim())}
              >
                {submitting ? 'Posting…' : 'Post Alert Comment'}
              </Button>
            )}
          </ModalFooter>
        </Modal>
      )}
    </ModalTransition>
  );
}
