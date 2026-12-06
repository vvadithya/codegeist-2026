export interface JiraEpic {
  key: string;
  summary: string;
  status: string;
  fixVersions: string[];
  assignee?: { accountId: string; displayName: string };
  updated: string;
  created?: string;
  labels?: string[];
  issueType?: string;
  url?: string;
  customFields: Record<string, unknown>;
}

export interface ConfluencePage {
  id: string;
  title: string;
  spaceKey: string;
  version: number;
  updatedAt: string;
  labels: string[];
  excerpt: string;
  url: string;
}

export interface BitbucketDeployment {
  id: string;
  environment: string;
  version: string;
  status: 'SUCCESSFUL' | 'FAILED' | 'IN_PROGRESS';
  completedAt: string;
  repository: string;
  commitHash: string;
  url?: string;
}

export interface GraphDependencyEdge {
  source: { type: 'issue' | 'page'; id: string; projectKey: string };
  target: { type: 'issue' | 'page'; id: string; projectKey: string };
  relationship: 'depends_on' | 'relates_to' | 'duplicates' | 'blocks';
  createdAt: string;
}

export interface JiraIssueUpdatedPayload {
  webhookEvent: 'jira:issue_updated';
  timestamp: number;
  issue: {
    id: string;
    key: string;
    fields: Record<string, unknown>;
  };
  changelog?: {
    items: Array<{
      field: string;
      fromString?: string;
      toString?: string;
      from?: unknown;
      to?: unknown;
    }>;
  };
}

export interface ConfluencePageUpdatedPayload {
  event: 'page_updated';
  timestamp: number;
  page: {
    id: string;
    title: string;
    version: { number: number };
    space: { key: string };
  };
}

export interface BitbucketDeploymentPayload {
  eventKey: 'deployment_created' | 'deployment_updated';
  date: string;
  deployment: {
    id: string;
    environment: { name: string; type: string };
    version: { name: string };
    state: { name: 'SUCCESSFUL' | 'FAILED' | 'IN_PROGRESS' };
    repository: { full_name: string };
  };
}