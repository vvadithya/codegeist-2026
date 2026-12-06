# Forge CLI, Scopes & API Reference — Quick Reference

## Forge CLI Commands

### Project Lifecycle
```bash
forge create                    # Create new app (interactive)
forge register                  # Register app ID with Atlassian
forge deploy [-e <env>]         # Deploy to environment (development|staging|production)
forge install [-e <env>]        # Generate installation link
forge tunnel                    # Start dev tunnel (hot reload)
forge logs [-e <env>] [-f]      # View function logs (follow with -f)
forge variables:set KEY=VALUE   # Set runtime variables (secrets)
forge variables:list            # List variables
forge lint                      # Run ESLint on src/
forge lint:fix                  # Auto-fix lint issues
```

### Development Workflow
```bash
# Start dev (terminal 1)
forge tunnel

# Run tests (terminal 2)
npm test

# Typecheck
npm run typecheck

# Deploy to staging
forge deploy -e staging
forge install -e staging  # Share link with team
```

---

## Manifest.yml — Module Reference

### UI Modules
```yaml
jira:projectSidebar:
  - key: risk-radar-dashboard
    name: Risk Radar
    resource: dashboard
    resolver: dashboardResolver
    conditions:
      - condition: user_is_project_admin
```

### Function Modules
```yaml
function:
  - key: nightlyRiskRecompute
    handler: nightlyRiskRecompute.handler
  - key: jiraIssueUpdatedWebhook
    handler: jiraIssueUpdatedWebhook.handler
  - key: rovoAgentFunction
    handler: rovoAgentFunction.handler
  - key: mcpGetRiskReport
    handler: mcpGetRiskReport.handler
```

### Trigger Modules
```yaml
triggers:
  - key: nightly-risk-recompute
    schedule: "0 2 * * *"  # Cron: 2 AM daily
    function: nightlyRiskRecompute
```

### Webhook Modules
```yaml
webhook:
  - key: jira-issue-updated
    events:
      - jira:issue_updated
    function: jiraIssueUpdatedWebhook
  - key: confluence-page-updated
    events:
      - confluence:page_updated
    function: confluencePageUpdatedWebhook
  - key: bitbucket-deployment
    events:
      - bitbucket:deployment_created
      - bitbucket:deployment_updated
    function: bitbucketDeploymentWebhook
```

### Rovo Agent Module
```yaml
rovo:agent:
  - key: risk-radar-agent
    name: Risk Radar Agent
    description: Answers "What's at risk?" with cited evidence
    function: rovoAgentFunction
    permissions:
      scopes:
        - read:jira-work
        - read:confluence-content.all
        - read:bitbucket-pipeline
        - storage:app
```

### Storage Modules
```yaml
storage:
  - key: risk-snapshots
    type: entity
    entity: RiskSnapshot
  - key: user-dismissals
    type: entity
    entity: UserDismissal
  - key: risk-config
    type: key-value
```

### Resource Modules
```yaml
resources:
  - key: dashboard
    path: static/dashboard/build
  - key: dashboardResolver
    path: src/resolvers/dashboardResolver.ts
```

---

## Permissions (Scopes)

### Required for Cross-Project Risk Radar
```yaml
permissions:
  scopes:
    - read:jira-work              # Epics, issues, fixVersions, custom fields
    - write:jira-work             # Optional: write risk custom fields back to issues
    - read:confluence-content.all # ADRs, specs, runbooks (all spaces)
    - read:bitbucket-pipeline     # Deployments, repositories, commits
    - storage:app                 # Forge KV + Entity storage
  external:
    fetch:
      backend:
        - 'api.atlassian.com'     # Teamwork Graph GraphQL
        - '*.atlassian.net'       # Jira/Confluence/Bitbucket REST
```

### Scope Descriptions
| Scope | Access | Used By |
|-------|--------|---------|
| `read:jira-work` | Read issues, projects, boards, sprints, custom fields | Ingestion, Risk Engine, Dashboard |
| `write:jira-work` | Write custom fields, transitions | Optional: push risk scores to issues |
| `read:confluence-content.all` | Read pages, blogs, spaces, labels, versions | Ingestion, Risk Engine |
| `read:bitbucket-pipeline` | Read deployments, pipelines, repos, commits | Ingestion, Risk Engine |
| `storage:app` | Forge KV, Entity, SQL storage | All modules |

---

## Atlassian REST APIs (via Forge `fetch`)

### Jira Cloud REST API v3
```typescript
// Base: https://{domain}.atlassian.net/rest/api/3
// Auth: Forge fetch (asApp or asUser)

GET    /project/{projectKeyOrId}              # Project details
GET    /search?jql=project=PROJ+type=Epic     # Epics via JQL
GET    /issue/{issueIdOrKey}                  # Issue details + changelog
GET    /issue/{issueIdOrKey}/changelog        # Field history
POST   /webhook                               # Register webhook (admin)
```

### Confluence Cloud REST API v2
```typescript
// Base: https://{domain}.atlassian.net/wiki/rest/api/v2
GET    /spaces                                # List spaces
GET    /pages?space-key=SPACE&label=adr       # Pages by label
GET    /pages/{id}?version=true&body-format=storage  # Page content
GET    /pages/{id}/versions                   # Version history
```

### Bitbucket Cloud REST API v2
```typescript
// Base: https://api.bitbucket.org/2.0
GET    /repositories/{workspace}/{repo}       # Repo details
GET    /repositories/{workspace}/{repo}/deployments  # Deployments
GET    /repositories/{workspace}/{repo}/deployments/{id}  # Deployment details
GET    /repositories/{workspace}/{repo}/commits/{hash}    # Commit details
```

### Teamwork Graph (GraphQL)
```typescript
// Endpoint: https://api.atlassian.com/ex/graphql
// Query example:
const GRAPH_DEPENDENCIES = `
  query GetDependencies($projectKeys: [String!]!) {
    dependencyEdges(filter: { projectKeys: $projectKeys }) {
      edges {
        source { type id projectKey }
        target { type id projectKey }
        relationship
        createdAt
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
```

---

## Forge Runtime APIs

### Storage
```typescript
import { storage } from '@forge/api';

// Key-Value
await storage.set('key', 'value');
const value = await storage.get('key');
await storage.delete('key');

// Entity (requires entity definition in manifest)
const entity = storage.entity('RiskSnapshot');
await entity.set('PROJ', { projectKey: 'PROJ', risks: [...], ... });
const snapshot = await entity.get('PROJ');
await entity.delete('PROJ');
const all = await entity.query().where('projectKey', 'equals', 'PROJ').getMany();
```

### Fetch (Authenticated)
```typescript
import { fetch } from '@forge/api';

// asApp (app-level permissions)
const res = await fetch('https://api.atlassian.com/ex/graphql', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: GRAPH_DEPENDENCIES, variables: { projectKeys: ['PROJ'] } })
});

// asUser (user context - for UI resolver)
const res = await fetch.asUser('requestJira', '/rest/api/3/myself');
```

### Custom UI Resolver
```typescript
// src/resolvers/dashboardResolver.ts
import { ResolverContext } from '@forge/custom-ui-resolver';

export async function dashboardResolver(context: ResolverContext) {
  const { projectKey } = context.requestJira.context;
  // Fetch RiskSnapshot from storage
  // Return typed data for UI Kit components
  return { risks: [], summary: {}, computedAt: '' };
}
```

### Function Handler Signature
```typescript
// src/functions/ingestion/jiraIssueUpdated.ts
export async function handler(payload: JiraWebhookPayload) {
  // Process webhook
  // Return void (fire-and-forget)
}
```

---

## Webhook Payloads (Key Fields)

### Jira: `jira:issue_updated`
```json
{
  "webhookEvent": "jira:issue_updated",
  "timestamp": 1701567890123,
  "issue": { "id": "12345", "key": "PROJ-456", "fields": { ... } },
  "changelog": {
    "items": [
      { "field": "fixVersions", "fromString": "v2.1", "toString": "v2.3" },
      { "field": "status", "fromString": "In Progress", "toString": "Done" }
    ]
  }
}
```

### Confluence: `confluence:page_updated`
```json
{
  "event": "page_updated",
  "timestamp": 1701567890123,
  "page": { "id": "78901", "title": "ADR-001", "version": { "number": 5 }, "space": { "key": "ARCH" } }
}
```

### Bitbucket: `bitbucket:deployment_created`
```json
{
  "eventKey": "deployment_created",
  "date": "2026-12-03T10:00:00Z",
  "deployment": {
    "id": "deploy-789",
    "environment": { "name": "PROD", "type": "production" },
    "version": { "name": "v2.1" },
    "state": { "name": "SUCCESSFUL" },
    "repository": { "full_name": "workspace/mobile-app" }
  }
}
```

---

## Environment Variables (Forge Variables)

```bash
# Set secrets (never commit)
forge variables:set GRAPH_API_ENDPOINT=https://api.atlassian.com/ex/graphql
forge variables:set JIRA_WEBHOOK_SECRET=xxxx
forge variables:set CONFLUENCE_WEBHOOK_SECRET=xxxx
forge variables:set BITBUCKET_WEBHOOK_SECRET=xxxx

# Access in code
const endpoint = process.env.GRAPH_API_ENDPOINT;
```

---

## Testing Commands

```bash
# Unit tests (Vitest)
npm test                    # Run all
npm test -- --watch         # Watch mode
npm test -- --coverage      # Coverage report

# Typecheck
npm run typecheck           # tsc --noEmit

# Lint
npm run lint                # eslint
npm run lint:fix            # auto-fix

# Forge-specific
forge tunnel                # Dev tunnel (hot reload)
forge logs -e development -f # Follow logs
```

---

## Common Patterns

### Idempotent Webhook Handler
```typescript
async function handler(payload: WebhookPayload) {
  const dedupeKey = `webhook:${payload.webhookEvent}:${payload.timestamp}:${payload.issue?.id}`;
  const seen = await storage.get(dedupeKey);
  if (seen) return; // Already processed
  
  await processPayload(payload);
  await storage.set(dedupeKey, '1', { expiration: 86400 }); // 24h TTL
}
```

### Paginated API Fetch
```typescript
async function fetchAllPages(url: string, params: Record<string, string>) {
  const results = [];
  let nextUrl = url;
  
  while (nextUrl) {
    const res = await fetch(nextUrl);
    const data = await res.json();
    results.push(...data.values || data);
    nextUrl = data._links?.next ? `https://api.atlassian.com${data._links.next}` : null;
  }
  
  return results;
}
```

### Error Boundary Pattern (UI Kit)
```tsx
import { ErrorBoundary } from '@forge/react';

<ErrorBoundary fallback={<ErrorFallback />}>
  <Dashboard />
</ErrorBoundary>
```

---

## Deployment Checklist

- [ ] `forge lint` passes
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes (≥85% coverage)
- [ ] `forge deploy -e staging` succeeds
- [ ] `forge install -e staging` → test in real Jira site
- [ ] Rovo Agent responds in Jira/Confluence
- [ ] MCP tool callable from Cursor/Claude
- [ ] Nightly trigger fires (check logs)
- [ ] Webhooks receive events (check logs)
- [ ] `forge deploy -e production`
- [ ] `forge install -e production` → generate marketplace link