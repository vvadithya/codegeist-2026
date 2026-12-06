# Cross-Project Risk Radar — Architecture Specification

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         CROSS-PROJECT RISK RADAR                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐  │
│  │    Jira      │   │  Confluence  │   │  Bitbucket   │   │Teamwork Graph│  │
│  │  (Epics,     │   │  (ADRs,      │   │  (Deployments│   │ (Dependencies│  │
│  │   Issues,    │   │   Specs,     │   │   PRs,       │   │  Cross-proj, │  │
│  │   Webhooks)  │   │   Pages)     │   │   Envs)      │   │  Content)    │  │
│  └──────┬───────┘   └──────┬───────┘   └──────┬───────┘   └──────┬───────┘  │
│         │                  │                  │                  │           │
│         └──────────────────┼──────────────────┼──────────────────┘           │
│                            ▼                                                  │
│                   ┌──────────────────┐                                       │
│                   │  INGESTION LAYER │                                       │
│                   │  (Forge Functions│                                       │
│                   │   + Webhooks +   │                                       │
│                   │  Scheduled Trig) │                                       │
│                   └────────┬─────────┘                                       │
│                            ▼                                                  │
│                   ┌──────────────────┐                                       │
│                   │  RISK ENGINE     │                                       │
│                   │  (Pure TS Logic, │                                       │
│                   │   No Forge Deps) │                                       │
│                   └────────┬─────────┘                                       │
│                            ▼                                                  │
│                   ┌──────────────────┐                                       │
│                   │  STORAGE LAYER   │                                       │
│                   │  (Forge Storage: │                                       │
│                   │   KV + Entity)   │                                       │
│                   └────────┬─────────┘                                       │
│                            ▼                                                  │
│         ┌─────────────────┼─────────────────┐                               │
│         ▼                 ▼                 ▼                               │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐                           │
│  │  Dashboard  │ │  Rovo Agent │ │   MCP Tool  │                           │
│  │  (UI Kit)   │ │  (Function) │ │  (Function) │                           │
│  └─────────────┘ └─────────────┘ └─────────────┘                           │
│         │                 │                 │                               │
│         └─────────────────┼─────────────────┘                               │
│                           ▼                                                 │
│                  ┌──────────────────┐                                       │
│                  │  FORGE MANIFEST  │                                       │
│                  │  (Permissions,   │                                       │
│                  │   Modules, UI)   │                                       │
│                  └──────────────────┘                                       │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Data Models (TypeScript Interfaces)

### Core Domain Types

```typescript
// src/types/risk.ts

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type RiskCategory = 
  | 'orphaned_dependency'      // Epic depends on work in another project with no owner
  | 'stale_spec'               // Confluence spec not updated in N days while code changes
  | 'deployment_drift'         // Deployed version ≠ Jira fixVersion
  | 'missing_runbook'          // Service has no Confluence runbook
  | 'single_point_of_failure'  // Only one person knows critical component
  | 'blocked_critical_path'    // Dependency chain blocks release
  | 'scope_creep'              // Epic growing without capacity adjustment
  | 'untested_integration';    // Cross-project integration lacks test coverage

export interface RiskEvidence {
  type: 'jira_issue' | 'confluence_page' | 'bitbucket_deployment' | 'graph_edge' | 'webhook_event';
  id: string;                    // Issue key, page ID, deployment ID, edge ID
  title: string;
  url: string;
  timestamp: string;             // ISO 8601
  excerpt?: string;              // Relevant snippet for citation
}

export interface Risk {
  id: string;                    // UUID
  projectKey: string;            // Jira project key (primary)
  title: string;
  description: string;
  category: RiskCategory;
  severity: RiskSeverity;
  confidence: number;            // 0–100, heuristic score
  evidence: RiskEvidence[];      // Cited sources for Rovo/MCP
  affectedEpics: string[];       // Jira epic keys
  affectedProjects: string[];    // Project keys
  owner?: string;                // Account ID of suggested owner
  status: 'open' | 'acknowledged' | 'mitigating' | 'resolved' | 'dismissed';
  createdAt: string;             // ISO 8601
  updatedAt: string;             // ISO 8601
  dismissedBy?: string;          // Account ID
  dismissedAt?: string;          // ISO 8601
}

export interface RiskSnapshot {
  projectKey: string;
  computedAt: string;
  risks: Risk[];
  summary: RiskSummary;
}

export interface RiskSummary {
  total: number;
  bySeverity: Record<RiskSeverity, number>;
  byCategory: Record<RiskCategory, number>;
  trend: 'improving' | 'stable' | 'worsening';
  previousComputedAt?: string;
}
```

### Ingestion Types

```typescript
// src/types/ingestion.ts

export interface JiraEpic {
  key: string;
  summary: string;
  status: string;
  fixVersions: string[];
  assignee?: { accountId: string; displayName: string };
  updated: string;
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
}

export interface GraphDependencyEdge {
  source: { type: 'issue' | 'page'; id: string; projectKey: string };
  target: { type: 'issue' | 'page'; id: string; projectKey: string };
  relationship: 'depends_on' | 'relates_to' | 'duplicates' | 'blocks';
  createdAt: string;
}
```

---

## Risk Detection Rules (Heuristic Engine)

All rules are pure TypeScript functions in `src/risk/rules/` — no Forge dependencies, fully unit-testable.

| Rule ID | Category | Trigger Condition | Severity | Confidence Base |
|---------|----------|-------------------|----------|-----------------|
| R01 | orphaned_dependency | Graph edge exists where target project has no assignee on target epic | high | 85 |
| R02 | stale_spec | Confluence page labeled `adr` or `spec` updated >30d ago AND linked Jira epic updated <7d ago | medium | 75 |
| R03 | deployment_drift | Bitbucket deployment version ≠ Jira fixVersion for epic in `In Progress` | high | 90 |
| R04 | missing_runbook | Service (from Bitbucket repo) has no Confluence page with label `runbook` | medium | 70 |
| R05 | single_point_of_failure | Epic assignee is only person with commits to >80% of linked repo files in 90d | high | 80 |
| R06 | blocked_critical_path | Dependency chain length >3 ending in unresolved blocker issue | critical | 95 |
| R07 | scope_creep | Epic issue count grew >50% in 14d without capacity increase (new assignees) | medium | 65 |
| R08 | untested_integration | Graph shows `depends_on` between projects but no shared integration test repo/job | medium | 60 |

**Confidence Calculation**: `base ± modifiers` (recency, evidence count, user dismissals)

---

## Forge Modules (manifest.yml)

```yaml
modules:
  # UI Entry Points
  jira:projectSidebar:
    - key: risk-radar-dashboard
      name: Risk Radar
      resource: dashboard
      resolver: dashboardResolver
      conditions:
        - condition: user_is_project_admin
  
  # Rovo Agent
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
  
  # MCP Tool Exposure
  function:
    - key: mcpGetRiskReport
      name: MCP Get Risk Report
      handler: mcpGetRiskReport.handler
  
  # Scheduled Risk Recomputation
  triggers:
    - key: nightly-risk-recompute
      schedule: "0 2 * * *"  # 2 AM daily
      function: nightlyRiskRecompute
  
  # Webhooks for Real-Time Updates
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

  # Storage
  storage:
    - key: risk-snapshots
      type: entity
      entity: RiskSnapshot
    - key: risk-config
      type: key-value
    - key: user-dismissals
      type: entity
      entity: UserDismissal

resources:
  - key: dashboard
    path: static/dashboard/build
  - key: dashboardResolver
    path: src/resolvers/dashboardResolver.ts

permissions:
  scopes:
    - read:jira-work
    - write:jira-work
    - read:confluence-content.all
    - read:bitbucket-pipeline
    - storage:app
  external:
    fetch:
      backend:
        - 'api.atlassian.com'
        - '*.atlassian.net'
```

---

## Function Signatures

### Ingestion Functions

```typescript
// src/functions/ingestion/jiraIssueUpdated.ts
export async function jiraIssueUpdatedWebhook(payload: JiraIssueUpdatedPayload): Promise<void>

// src/functions/ingestion/confluencePageUpdated.ts
export async function confluencePageUpdatedWebhook(payload: ConfluencePageUpdatedPayload): Promise<void>

// src/functions/ingestion/bitbucketDeployment.ts
export async function bitbucketDeploymentWebhook(payload: BitbucketDeploymentPayload): Promise<void>
```

### Risk Engine Functions

```typescript
// src/functions/risk/nightlyRecompute.ts
export async function nightlyRiskRecompute(): Promise<void>

// src/functions/risk/recomputeProject.ts
export async function recomputeProject(projectKey: string): Promise<RiskSnapshot>

// src/functions/risk/getRiskSnapshot.ts
export async function getRiskSnapshot(projectKey: string): Promise<RiskSnapshot | null>
```

### UI Resolver

```typescript
// src/resolvers/dashboardResolver.ts
export async function dashboardResolver(context: CustomUIResolverContext): Promise<DashboardData>
```

### Rovo Agent Function

```typescript
// src/functions/rovo/agent.ts
export async function rovoAgentFunction(
  request: RovoAgentRequest
): Promise<RovoAgentResponse>
```

### MCP Tool Function

```typescript
// src/functions/mcp/getRiskReport.ts
export async function mcpGetRiskReport(
  params: { projectKey?: string; timeframe?: string; severity?: RiskSeverity }
): Promise<MCPToolResult>
```

---

## Storage Schema

### Entity: RiskSnapshot
```typescript
// Forge Entity definition
{
  id: string;           // projectKey
  projectKey: string;
  computedAt: string;
  risks: Risk[];        // JSON blob
  summary: RiskSummary;
}
```

### Entity: UserDismissal
```typescript
{
  id: string;           // `${userAccountId}:${riskId}`
  userAccountId: string;
  riskId: string;
  dismissedAt: string;
  reason?: string;
}
```

### Key-Value: risk-config
```typescript
{
  [`project:${projectKey}:rules`]: RuleConfig[];  // Enabled/disabled rules per project
  [`global:settings`]: GlobalSettings;
}
```

---

## Shared Contracts (Mock Fixtures)

**Location**: `resources/mocks/`

| File | Purpose |
|------|---------|
| `jira-epics.json` | Sample epics across 3 projects |
| `confluence-pages.json` | ADRs, specs, runbooks |
| `bitbucket-deployments.json` | Recent deployments per env |
| `graph-edges.json` | Cross-project dependencies |
| `expected-risks.json` | Golden master for unit tests |

Both Track A and Track B import from `resources/mocks/` — **zero coupling**.

---

## Data Flow Summary

1. **Ingestion** (Webhooks + Scheduled) → Normalize → Store raw in Forge KV
2. **Nightly Trigger** → Load raw data → Run pure-TS risk rules → Produce `RiskSnapshot` → Store entity
3. **Dashboard Resolver** → Load `RiskSnapshot` → Transform for UI Kit components
4. **Rovo Agent** → Parse query → Load `RiskSnapshot` → Format cited response
5. **MCP Tool** → Load `RiskSnapshot` → Filter/format → Return structured JSON

---

## Security & Permissions

- **Scopes**: Minimum viable (`read:jira-work`, `read:confluence-content.all`, `read:bitbucket-pipeline`, `storage:app`)
- **No external secrets** — all Atlassian APIs via Forge `fetch`
- **User dismissals** scoped to account ID — no cross-user leakage
- **Project-level isolation** — `projectKey` partition in all storage

---

## Error Handling & Observability

- All functions wrap in `try/catch` → log to `console.error` (Forge logs)
- Ingestion webhooks: **idempotent** (dedupe by event ID)
- Nightly trigger: **checkpoint** progress per project; resume on failure
- Dashboard: **fallback to last snapshot** if recompute in progress
- Rovo/MCP: **timeout 25s** → return partial with `incomplete: true`

---

## Deployment Targets

| Environment | Purpose |
|-------------|---------|
| `forge deploy -e development` | Dev tunnel for both tracks |
| `forge deploy -e staging` | Shared integration env |
| `forge deploy -e production` | Marketplace submission |

---

## Assumptions & Constraints

1. **Teamwork Graph API** available via `fetch` to `api.atlassian.com/ex/graphql` (or REST)
2. **Rovo Agent** function invoked via `rovo:agent` module — no separate hosting
3. **MCP Tool** exposed as Forge function — Atlassian MCP gateway calls it
4. **Confluence parsing** limited to labeled pages (`adr`, `spec`, `runbook`) to avoid noise
5. **Bitbucket** only for deployment + commit metadata; no code analysis v1
6. **Single Forge app** — all modules in one manifest
7. **No custom UI iframe** — UI Kit only (faster, simpler, mobile-ready)