<div align="center">

# Cross-Project Risk Radar

**Turn fragmented Jira, Confluence, and Teamwork Graph context into an actionable `SHIP / CAUTION / HOLD` Release Readiness Gate — 100% natively on Atlassian Forge.**

*Codegeist 2026 · Apps for Software Teams · "Build with Context. Ship with Confidence."*

[![CI](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml/badge.svg)](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml)
![Tests: 85 Passing](https://img.shields.io/badge/Tests-85_passing-2ea44f)
![Forge Lint: 0 Warnings](https://img.shields.io/badge/Forge_Lint-0_warnings-2ea44f)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC?logo=atlassian&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178C6?logo=typescript&logoColor=white)
![Atlassian Forge](https://img.shields.io/badge/Atlassian_Forge-Node_22-0052CC)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

</div>

---

## Why Risk Radar?

Engineering leads rarely miss delivery risks because the data is missing — they miss them because signals live in disconnected silos:

- An **active epic** in Jira depends on an **unassigned blocker** three hops away in another project.
- An **architecture spec** in Confluence goes stale while implementation races ahead.
- Two **disjoint Teamwork Graph teams** share a critical dependency with no clear spec owner.
- A **target release** ships without a runbook or drifts behind its `fixVersion`.

**Cross-Project Risk Radar** correlates those signals automatically into a deterministic **Release Readiness Score (`0–100`)**, a **`SHIP` / `CAUTION` / `HOLD`** verdict, and a transitive **Downstream Blast Radius** graph across **5 native UI surfaces** and **3 agentic surfaces** — with **zero external servers**.

---

## Screenshots (Live Production `v3.8.0` on Atlassian Cloud)

| Surface | Live Capture |
|---|---|
| **Rovo Agent + Project Command Center** (`HOLD 23/100`, `Teamwork Graph: Connected`, cited blockers) | ![Rovo Agent and Project Command Center](assets/screenshots/05-rovo-chat.png) |
| **Portfolio Risk Radar** (Unified `HOLD`/`CAUTION`/`SHIP` colors across 22 live projects) | ![Portfolio Risk Radar](assets/screenshots/01-portfolio-radar.png) |
| **Analytics & Trends** (Severity Donut, `R01–R09` Category Bars, Readiness Trend Line) | ![Analytics and Trends](assets/screenshots/02-command-center-analytics.png) |
| **Jira Issue Panel** (`MOBL-2` Blast Radius, Active Risks & Mitigation Modals) | ![Jira Issue Panel](assets/screenshots/03-issue-panel-blast-radius.png) |
| **Confluence Spec Freshness Byline** (`Risk Radar Spec Status`) | ![Confluence Spec Byline](assets/screenshots/04-confluence-spec-byline.png) |

---

## 5 Native Atlassian UI Surfaces (`render: native`)

| Surface | Forge Module | Capabilities |
|---------|--------------|--------------|
| **Release Risk Command Center** | `jira:projectPage` | **Readiness Hero** (`SHIP`/`CAUTION`/`HOLD` + `ProgressBar` + Demo Scenario toggle), 4-tab layout: **Risk Register** (search, `FilterBar`, **Create Task** & **Post Alert** remediation modals, per-user **Acknowledge**/**Dismiss**), **Analytics & Trends** (`DonutChart`, `HorizontalBarChart`, `LineChart`), **Blast Radius** (`DynamicTable` + Epic Inspector), and **Rules & Settings** (`R01–R09` toggles & space mappings). |
| **Portfolio Risk Radar** | `jira:globalPage` | Org-wide readiness `BarChart`, Portfolio Risk Matrix `DynamicTable`, auto-discovered unsynced projects alert, and 1-click **Sync All Projects**. |
| **Issue Risk & Blast Radius** | `jira:issuePanel` | Embedded inside every Jira issue: downstream blast radius, affected Teamwork Graph teams, issue-specific risks, linked PRs, and 1-click mitigation modals. |
| **Release Readiness Widget** | `jira:dashboardGadget` | Configurable Jira Dashboard widget with live project switcher, readiness gauge, severity counts, and top blockers. |
| **Spec Freshness Byline** | `confluence:contentBylineItem` | Embedded in Confluence page headers: flags **`DRIFT DETECTED`** when an ADR/spec trails active Jira epics, shows Teamwork Graph page owner, and links directly to drifting epics. |

---

## 3 Agentic & MCP Surfaces

| Surface | Forge Module | Capabilities |
|---------|--------------|--------------|
| **Rovo Agent (`Risk Radar`)** | `rovo:agent` | 4 actions: `ask-risk-radar`, `get_release_readiness`, `analyze_blast_radius`, and human-confirmed `create_mitigation_task` (`actionVerb: CREATE`). |
| **Rovo Skill (`Release Readiness Gate`)** | `rovo:skill` | Reusable deterministic workflow packaged at [`src/skills/release-readiness-gate/SKILL.md`](src/skills/release-readiness-gate/SKILL.md) for any Rovo Studio custom agent. |
| **Atlassian MCP Server + IDE Skill** | `rovo:mcp` | Exposes 4 structured tools (`get_risk_report`, `get_release_readiness`, `analyze_blast_radius`, `list_monitored_projects`), paired with open-source [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md) for Cursor, Claude Code, and Windsurf pre-merge gates. |

---

## Architecture

```mermaid
flowchart TB
  J["Jira REST v3\nEpics, Children, 3-Hop Links,\nVersions, Auto-Discovery"] --> ING["Forge Ingestion & Events"]
  C["Confluence REST v2\nSpaces, Pages & Labels"] --> ING
  TWG["Teamwork Graph API (asUser)\nTeams, Page Owners, PRs & Deploys"] --> ING
  ING --> ENG["Pure-TS 9-Rule Engine (R01-R09)\n+ Readiness Gate + Blast Radius"]
  ENG --> ENT[("Forge Storage\nrisk-snapshots · user-dismissals\n14-pt history · risk-config")]
  ENT --> UI["5 Native UI Kit Surfaces"]
  ENT --> ROVO["Rovo Agent + rovo:skill"]
  ENT --> MCP["4-Tool Atlassian MCP"]
```

### 9 Deterministic Risk Rules (`R01`–`R09`)

All rules live in [`src/risk/rules/`](src/risk/rules/) as pure, side-effect-free TypeScript functions with zero `@forge/*` runtime dependencies:

| Rule | Category | Signal Detected | Default Severity |
|------|----------|-----------------|------------------|
| **R01** | `orphaned_dependency` | Cross-project `depends_on` / `blocks` edge pointing to an unassigned, unresolved work item | High |
| **R02** | `stale_spec` | Spec/ADR Confluence page stale (`>30d`) while linked or mentioned active epic moved recently (`<=14d`) | Medium |
| **R03** | `deployment_drift` | Production deployment version differs from active epic `fixVersion`, or overdue/released version drift | High |
| **R04** | `missing_runbook` | Production-deployed repo or active release lacks a Confluence `runbook` page | Medium |
| **R05** | `single_point_of_failure` | Single contributor owns `>=80%` of commits or active project epics | High |
| **R06** | `blocked_critical_path` | Cycle-safe multi-hop unresolved blocking chain (`>3` critical, or cross-project chain) | Critical / High |
| **R07** | `scope_creep` | Active epic child-issue count grew `>50%` in rolling `14d` window without matching assignee capacity | Medium |
| **R08** | `untested_integration` | Cross-project dependency lacks shared integration-test evidence or labels | Medium |
| **R09** | `team_ownership_gap` | Teamwork Graph shows unowned project space or disjoint cross-team handoff lacking spec/issue owner | Medium / High |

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
1. **Portfolio & Project Command Center**: Open **Apps → Risk Radar Portfolio** or open any Jira project → **Risk Radar** → click **Sync now** (or **Demo Scenario** on a fresh sandbox).
2. **Issue Panel & Confluence Byline**: Open any Jira issue to inspect its **Downstream Blast Radius**, or open a Confluence spec to check its **Risk Radar Spec Status** byline.
3. **Rovo Agent**: Open **Rovo Chat** → select **Risk Radar** → ask *"Can we ship MOBL right now?"* or *"What breaks if MOBL-2 slips?"*.
4. **IDE MCP Gate**: Enable `Risk Radar MCP` under **Atlassian Administration → Apps → Connected apps**, connect to `https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`, and use [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md).

---

## Security, Privacy & Support

- **Runs on Atlassian Eligible**: Zero external compute servers or egress (`forge eligibility -e production`).
- **Trust Docs**: [PRIVACY.md](PRIVACY.md) · [SUPPORT.md](SUPPORT.md) · [SECURITY.md](SECURITY.md) · [LICENSE](LICENSE)
- **Viewer Isolation**: Personal **Acknowledge** and **Dismiss** actions are scoped to `context.accountId` inside `user-dismissals`; Jira Tasks and alert comments require explicit human confirmation (`api.asUser()`).

---

## Project Structure

```text
├── .github/workflows/ci.yml  # Typecheck, ESLint, Vitest CI
├── assets/marketplace/       # Marketplace icon & hero banner assets
├── docs/                     # Architecture, Codegeist rules, demo script & write-up
├── fixtures/                 # Deterministic JSON fixtures for offline engine & UI tests
├── resources/winning-plan/   # Codegeist 2026 winning strategy, gap audit, blueprint & roadmap
├── skills/                   # Open-source IDE skill (Cursor/Claude/Windsurf MCP gate)
├── src/
│   ├── functions/
│   │   ├── ingestion/        # Jira, Confluence, Teamwork Graph client & live sync pipeline
│   │   ├── mcp/              # Atlassian MCP tools (get_risk_report, list_monitored_projects)
│   │   ├── rovo/             # Rovo Agent actions (ask, readiness, blast radius, create task)
│   │   └── triggers/         # Daily auto-discovered recompute + 30-day retention cleanup
│   ├── resolvers/            # Resolvers for all 5 UI surfaces & Jira remediation writes
│   ├── risk/                 # Pure-TS 9-rule engine, Readiness Gate & Blast Radius analyzer
│   ├── skills/               # Forge rovo:skill (release-readiness-gate SKILL.md)
│   ├── storage/              # Forge KV, Entities & 14-point readiness history
│   ├── types/                # Shared TypeScript contracts
│   └── ui/                   # 5 native UI Kit surfaces (projectPage, globalPage, issuePanel, gadget, byline)
├── manifest.yml              # Forge modules, entities, triggers & granular scopes
├── PRIVACY.md                # Marketplace Privacy Policy
├── SUPPORT.md                # Marketplace Support Guide
└── SECURITY.md               # Security posture & controls
```

For full documentation, see [docs/README.md](docs/README.md) and the [Codegeist 2026 Winning Plan & Roadmap](resources/winning-plan/00-master-strategy.md).
