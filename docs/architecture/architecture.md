# Cross-Project Risk Radar — v4.0 Architecture Specification

## Overview

Cross-Project Risk Radar runs **100% natively on Atlassian Forge** (`nodejs22.x`, **Runs on Atlassian** eligible, zero third-party egress). All ingestion, rule evaluation, counterfactual simulation, workflow enforcement, Teamwork Graph lookups, native `@forge/llm` reasoning, Rovo/MCP handlers, and UI rendering run inside Atlassian Cloud.

---

## Core Modules

### 1. Pure-TypeScript Risk & Simulation Core (`src/risk/`)
Zero `@forge/*` runtime imports so all domain logic executes deterministically in Node and Vitest (`117` automated tests):
- **10 Detection Rules (`src/risk/rules/R01`–`R10`):**
  - `R01_orphanedDependency`: Open cross-project dependency (explicit link or ADF **Shadow Dependency**) targeting an unassigned issue.
  - `R02_staleSpec`: Confluence ADR/spec unchanged `>30d` while a linked Jira epic moved within `14d`.
  - `R03_deploymentDrift`: Production deploy differs from `fixVersion` or release version is overdue/released while epic stays open.
  - `R04_missingRunbook`: Active release or production-deployed service lacks a `runbook`-labeled Confluence page.
  - `R05_singlePointOfFailure`: Single contributor owns `>=80%` of commits or active project epics.
  - `R06_blockedCriticalPath`: Cycle-safe BFS detecting blocking chains (`>3` hops `critical`, cross-project `high`).
  - `R07_scopeCreep`: Child issues under an active epic grew `>50%` over 14d without assignee growth.
  - `R08_untestedIntegration`: Cross-project dependency lacks shared test coverage or Confluence test plan.
  - `R09_teamOwnershipGap`: Teamwork Graph reports no owning Atlassian Team or unowned cross-team handoffs.
  - `R10_crossTeamBottleneck`: Teamwork Graph workload & Atlassian Goals show a contributor overloaded across multiple projects or blocking goal delivery.
- **Shadow Dependencies (`src/risk/shadowDependencies.ts`):** Scans Jira ADF descriptions for unlinked cross-project issue references and supports 1-click promotion into real Jira `Blocks` links.
- **Release Readiness Gate (`src/risk/readiness.ts`):** Deterministic `0–100` score (`Critical -25`, `High -12`, `Medium -5`, `Low -2`, per-category cap `-35`, confidence-weighted) → `SHIP` (`>=80`), `CAUTION` (`50–79`), `HOLD` (`<50`).
- **Counterfactual Path to Green Simulator (`src/risk/simulator.ts`):** Computes exact delta per candidate fix/link/descope and the minimal sequence to reach `SHIP` or `CAUTION`.
- **Predictive Release Forecast (`src/risk/forecast.ts`):** Projects ship likelihood and velocity trajectory from snapshot history.
- **Cycle-Safe Blast Radius (`src/risk/blastRadius.ts`):** Computes hop tiers (`hopLevels`), downstream dependents, affected projects/teams, and cross-project leverage.

### 2. Ingestion, Teamwork Graph & Fan-Out (`src/functions/ingestion/`)
- Fetches paginated Jira REST v3 issues/links/versions, Confluence REST v2 pages/labels, and `api.asUser().requestTeamworkGraph(...)` GraphQL context (`atlassianTeamsBySpace`, `spacesByAtlassianTeam`, `confluencePageOwners`, `jiraWorkItemLinkedExternalDeployments`, `jiraWorkItemLinkedExternalPullRequests`, multi-project user workloads, and Atlassian Goals).
- Caches source payloads in `@forge/kvs` so background triggers (`avi:jira:updated:issue`, `avi:confluence:updated:page`, daily `nightlyRiskRecompute` with 30-day retention cleanup) and fan-out recomputes remain consistent.

### 3. `@forge/kvs` Custom Entities (`manifest.yml`)
- **`risk-snapshots`** (`by-project` index): `projectKey`, `computedAt`, `risks`, `summary`, `readiness`, `teamworkGraph`, `changeDelta`.
- **`user-dismissals`** (`by-user` partition+range index): Viewer-isolated acknowledge/dismiss records keyed by `context.accountId`.
- **`release-ledger`** (`by-project` partition+range index): Append-only SHA-256 hash-chained (`prevHash` → `entryHash`) audit log for Break-Glass overrides and published Release Passports.

### 4. Surfaces, Native AI & Governance
- **6 UI Surfaces:** `jira:projectPage` Command Center, `jira:globalPage` Zero-Egress Custom UI SVG Topology (`static/topology-map`), `jira:issuePanel`, `jira:dashboardGadget`, `confluence:contentBylineItem` / `contentAction`, and Confluence `/risk radar` `macro`.
- **Native `@forge/llm` (`src/functions/ai/forgeLlmClient.ts`):** Lazy-imported Atlassian-hosted Claude client with Zod schema validation and deterministic offline fallbacks.
- **7-Action Rovo Agent + `rovo:skill` + 7-Tool `rovo:mcp`** (`src/functions/rovo/`, `src/functions/mcp/`).
- **`jira:workflowValidator` + `automation:actionProvider`** (`src/functions/validators/`, `src/functions/automation/`).
