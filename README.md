<div align="center">

# Cross-Project Risk Radar

**Correlate Jira, Confluence, Bitbucket, and cross-project dependency links into real-time, evidence-backed delivery risk intelligence — natively on Atlassian Forge.**

*Codegeist 2026 · Apps for Software Teams · "Build with Context. Ship with Confidence."*

[![CI](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml/badge.svg)](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC?logo=atlassian&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6?logo=typescript&logoColor=white)
![Atlassian Forge](https://img.shields.io/badge/Atlassian_Forge-Node_22-0052CC)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

</div>

---

## Why Risk Radar?

Engineering leads rarely miss delivery risks because the data doesn't exist — they miss them because the signals are fragmented across tools:

- An **active epic** in Jira depends on an **unassigned blocker** in another project.
- An **architecture spec** in Confluence has gone stale while implementation accelerates.
- A **production deployment** drifts behind a Jira `fixVersion`, or ships without a runbook.

**Cross-Project Risk Radar** connects those dots automatically and surfaces identical, auditable risk snapshots across **three native Atlassian surfaces** — with zero external servers.

---

## Three Surfaces, One Deterministic Engine

| Surface | Forge Module | Capabilities |
|---------|--------------|--------------|
| **Jira Project Sidebar** | `jira:projectPage` (`render: native`) | `Live data` / `Sample data` badge, clickable severity summary chips, multi-select `FilterBar`, expandable source evidence links, in-app **Sync now**, and per-user **Acknowledge** / **Dismiss**. |
| **Rovo Agent** | `rovo:agent` + `ask-risk-radar` | Natural-language Q&A (*"What's at risk in MOBL?"*, *"Show high risks"*, *"Explain RISK-..."*) with markdown source citations. |
| **Atlassian MCP Server** | `rovo:mcp` + `get_risk_report` | Exposes structured JSON risk reports (`projectKey`, `severity`, `category`, `timeframe`, `limit`) to Rovo Studio, Cursor, or Claude. |

---

## Architecture

```mermaid
flowchart LR
  J["Jira Issues & Links"] --> ING["Forge Ingestion & Events"]
  C["Confluence Spaces, Pages & Labels"] --> ING
  B["Bitbucket Deployments (Optional)"] --> ING
  ING --> ENG["Pure-TS Risk Engine (R01-R08)"]
  ENG --> ENT[("Forge Entities: risk-snapshots & user-dismissals")]
  ENT --> UI["Jira UI Kit Dashboard"]
  ENT --> ROVO["Rovo Agent"]
  ENT --> MCP["Atlassian MCP Tool"]
```

### 8 Deterministic Risk Rules (`R01`–`R08`)

All rules live in [`src/risk/rules/`](src/risk/rules/) as pure, side-effect-free TypeScript functions with zero `@forge/*` runtime dependencies:

| Rule | Category | Signal Detected | Default Severity |
|------|----------|-----------------|------------------|
| **R01** | `orphaned_dependency` | Cross-project `depends_on` / `blocks` edge pointing to an unassigned, unresolved work item | High |
| **R02** | `stale_spec` | Spec/ADR Confluence page stale (`>30d`) while linked active epic was updated recently (`<=14d`) | Medium |
| **R03** | `deployment_drift` | Latest successful production deployment version differs from active epic `fixVersion` | High |
| **R04** | `missing_runbook` | Production-deployed repository lacks a mapped Confluence `runbook` page | Medium |
| **R05** | `single_point_of_failure` | Single contributor owns `>=80%` of commits or active project epics | High |
| **R06** | `blocked_critical_path` | Cycle-safe unresolved blocking dependency chain of length `>3` ending in an open blocker | Critical |
| **R07** | `scope_creep` | Active epic issue count grew `>50%` in rolling `14d` window without matching assignee capacity | Medium |
| **R08** | `untested_integration` | Cross-project dependency lacks shared integration-test evidence or labels | Medium |

---

## Quick Start

### Prerequisites
- **Node.js 22.x** (recommended by Forge CLI)
- **Atlassian Forge CLI** (`npm install -g @forge/cli` and `forge login`)

### 1. Local Development & Verification

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

### 2. Deploy & Install on Your Atlassian Site

```bash
forge lint --environment staging
forge deploy -e staging
forge install -e staging --product jira --site your-site.atlassian.net --non-interactive --confirm-scopes
forge install -e staging --product confluence --site your-site.atlassian.net --non-interactive --confirm-scopes
```

For production distribution:

```bash
forge deploy -e production
forge eligibility -e production
```

### 3. Try It Live
1. **Jira Dashboard**: Open any Jira project → click **Risk Radar** in the sidebar → click **Sync now** to ingest live Jira & Confluence data immediately.
2. **Rovo Agent**: Open **Rovo Chat** → select **Risk Radar** → ask *"What's at risk in MOBL?"* or *"Show high risks"*.
3. **MCP Tool**: Enable **Get risk report** under **Atlassian Administration → Apps → Connected apps**, then connect your MCP client to `https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`.

---

## Security & Privacy

- **Runs on Atlassian Eligible**: Zero external compute servers or egress (`forge eligibility -e production`).
- **Least-Privilege Scopes**: `storage:app`, `read:jira-work`, `read:jira-user`, `read:page:confluence`, `read:space:confluence`, `read:label:confluence`, `read:confluence-content.summary`.
- **Viewer Isolation**: Personal **Acknowledge** and **Dismiss** actions are scoped to `context.accountId` inside `user-dismissals` and applied at read time.
- See [SECURITY.md](SECURITY.md) for input sanitization, JQL validation, and reporting guidelines.

---

## Project Structure

```text
├── .github/workflows/ci.yml  # Typecheck, ESLint, Vitest CI
├── docs/                     # Architecture, Codegeist rules, demo script & write-up
├── fixtures/                 # Deterministic JSON fixtures for offline engine & UI tests
├── src/
│   ├── functions/
│   │   ├── ingestion/        # Jira & Confluence event handlers + live sync pipeline
│   │   ├── mcp/              # Atlassian MCP tool (get_risk_report)
│   │   ├── rovo/             # Rovo Agent action handler (ask-risk-radar)
│   │   └── triggers/         # Daily locked recompute + 30-day retention cleanup
│   ├── resolvers/            # Jira UI Kit dashboard resolver & per-user actions
│   ├── risk/                 # Pure-TS risk engine + rules R01-R08
│   ├── storage/              # Forge KV & Custom Entity wrappers + live snapshot resolver
│   ├── types/                # Shared TypeScript contracts
│   └── ui/                   # Forge UI Kit components, hooks & Dashboard page
├── manifest.yml              # Forge modules, entities, triggers & scopes
├── SECURITY.md               # Security posture & controls
└── LICENSE                   # MIT License
```

For full documentation, see [docs/README.md](docs/README.md).
