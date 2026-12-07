![Cross-Project Risk Radar](assets/diagrams/hero-showcase.png)

# Cross-Project Risk Radar

A native Atlassian Forge app for software teams that turns scattered Jira dependencies, Confluence specs, release versions, and Teamwork Graph ownership into a deterministic `SHIP` / `CAUTION` / `HOLD` readiness score—inside Jira, Confluence, Rovo Chat, and IDE coding agents.

[![CI](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml/badge.svg)](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml)
![Tests: 87 passing](https://img.shields.io/badge/Tests-87_passing-2ea44f)
![Forge Lint: 0 warnings](https://img.shields.io/badge/Forge_Lint-0_warnings-2ea44f)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

<p><img src="https://api.visitorbadge.io/api/visitors?path=https%3A%2F%2Fgithub.com%2Fvvadithya%2Fcodegeist-2026&label=REPOSITORY%20VIEWS&labelColor=%2316243D&countColor=%230052CC&style=for-the-badge" height="34" alt="Repository Views" /></p>

> Built for **Codegeist 2026** (*Apps for Software Teams* · *"Build with context. Ship with confidence."*).  
> Forge App ID: `ari:cloud:ecosystem::app/dea559b2-e6f0-41f6-b50a-a3928c607f86` · Production version: `v3.9.0`

---

## Why we built this

Anyone who ships across more than one Jira project has seen the same Friday afternoon surprise: your team's sprint board looks green, so everyone assumes the release is ready to go. Meanwhile, three clicks away:

- An active epic in your release is waiting on an unassigned blocker in another project.
- A Confluence ADR hasn't been touched in over a month while implementation moved ahead.
- Your `fixVersion` release date already passed—or there's no runbook linked anywhere in the space.
- Nobody noticed that two different teams share a dependency with no clear spec owner.

All of that information already sits inside Jira, Confluence, and Atlassian Teamwork Graph. We built Risk Radar to connect those signals automatically, score release readiness from `0` to `100`, trace downstream blast radius, and let teams turn findings into tracked Jira tasks without leaving their workflow.

---

## Screenshots (Live on Atlassian Cloud)

### 1. Rovo Agent + Project Command Center (`MOBL · HOLD 23/100 · Teamwork Graph Connected`)
Ask Rovo whether a project can ship and get the exact same score, verdict, trend delta (`27 → 23`), and cited Jira issues shown in the dashboard.

![Rovo Agent and Project Command Center](assets/screenshots/05-rovo-chat.png)

### 2. Portfolio Risk Radar (`jira:globalPage`)
Org-wide view across **22 live Jira projects** with aligned verdict colors (`HOLD` red, `CAUTION` amber, `SHIP` green) and Teamwork Graph connection status.

![Portfolio Risk Radar](assets/screenshots/01-portfolio-radar.png)

### 3. Visual Blast Radius Cascade (`jira:projectPage` — Blast Radius Tab)
Impact-colored hotspot bars paired with a step-by-step multi-hop dependency cascade (`ROOT BLOCKER` → `Hop 1` → `Hop 2`, shown live on `LEO-9 → LEO-10 → MOBL-5`) and **Primary gate blockers** right under the Readiness Hero.

![Visual Blast Radius Cascade](assets/screenshots/06-blast-radius-cascade.png)

### Every Live Surface in Action (5/5 Native UI Kit Modules)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Risk Register &amp; Human-Confirmed Mitigation Modal</strong><br />
      <sub>Searchable filter bar + confirmation modal attaching evidence links before writing a Jira Task.</sub><br /><br />
      <img src="assets/screenshots/07-risk-register-remediation.png" alt="Risk Register and Create Mitigation Task Modal" />
    </td>
    <td width="50%" valign="top">
      <strong>Analytics &amp; 14-Point Trend History</strong><br />
      <sub>Severity breakdown, <code>R01</code>–<code>R09</code> rule hotspots (including <code>R09 Team Ownership Gap</code>), and score trend.</sub><br /><br />
      <img src="assets/screenshots/02-command-center-analytics.png" alt="Analytics and Trends" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Jira Issue Panel (<code>jira:issuePanel</code>)</strong><br />
      <sub>Downstream blast radius, active risks, and 1-click <b>Create Task</b> / <b>Post Alert</b> right inside <code>MOBL-2</code>.</sub><br /><br />
      <img src="assets/screenshots/03-issue-panel-blast-radius.png" alt="Jira Issue Panel" />
    </td>
    <td width="50%" valign="top">
      <strong>Jira Dashboard Gadget (<code>jira:dashboardGadget</code>)</strong><br />
      <sub>Live <b>Release Readiness Radar</b> widget on a Jira Dashboard with project switcher and top gate signals.</sub><br /><br />
      <img src="assets/screenshots/09-dashboard-gadget.png" alt="Jira Dashboard Gadget" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Confluence Spec Freshness Byline (<code>confluence:contentBylineItem</code>)</strong><br />
      <sub>Checks live Confluence REST v2 + Teamwork Graph page status to flag stale specs (<code>DRIFT DETECTED · 1278d</code>).</sub><br /><br />
      <img src="assets/screenshots/04-confluence-spec-byline.png" alt="Confluence Spec Freshness Byline" />
    </td>
    <td width="50%" valign="top">
      <strong>Per-Project Rules (<code>R01–R09</code>) &amp; Space Mapping</strong><br />
      <sub>Toggle rules individually, map Confluence space keys / Bitbucket repos, and recompute snapshots on demand.</sub><br /><br />
      <img src="assets/screenshots/08-rules-settings.png" alt="Rules and Settings Tab" />
    </td>
  </tr>
</table>

---

## What's inside

### 5 Native Forge UI Kit surfaces (`@forge/react`, `render: native`)

| Surface | Module | What it does |
|---|---|---|
| **Risk Radar Command Center** | `jira:projectPage` | Per-project Readiness Hero (`SHIP`/`CAUTION`/`HOLD`, progress bar, 1-click **Demo Scenario** toggle), searchable **Risk Register** with **Create Task** & **Post Alert** modals, **Analytics & Trends** charts, **Blast Radius** inspector, and **Rules & Settings** (`R01`–`R09` configuration). |
| **Portfolio Risk Radar** | `jira:globalPage` | Org-wide readiness bar chart + risk matrix table, auto-discovery of all site projects, and batched **Sync All Projects**. |
| **Issue Risk & Blast Radius** | `jira:issuePanel` | Shows downstream dependents, Teamwork Graph teams/linked PRs, and issue-scoped risks directly inside Jira issues. |
| **Release Readiness Radar** | `jira:dashboardGadget` | Compact Jira Dashboard widget with a live project selector and top blockers. |
| **Spec Freshness Byline** | `confluence:contentBylineItem` | Confluence page header popup flagging `DRIFT DETECTED`, `SPEC UP TO DATE`, or `SYNC REQUIRED`, with links to drifting Jira epics. |

### 3 Agentic & MCP surfaces

- **Rovo Agent (`Risk Radar`):** Four actions—`ask-risk-radar`, `get_release_readiness`, `analyze_blast_radius`, and `create_mitigation_task` (`actionVerb: CREATE` with explicit user confirmation before creating & linking a Jira Task).
- **Rovo Skill (`Release Readiness Gate`):** Packaged at [`src/skills/release-readiness-gate/SKILL.md`](src/skills/release-readiness-gate/SKILL.md) so Rovo Studio custom agents can reuse the gate workflow.
- **Atlassian MCP (`Risk Radar MCP`) + IDE Skill:** Exposes four MCP tools (`get_risk_report`, `get_release_readiness`, `analyze_blast_radius`, `list_monitored_projects`) paired with [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md) for Cursor, Claude Code, and Windsurf pre-merge checks.

---

## Architecture & Risk Rules

![Cross-Project Risk Radar Architecture Blueprint](assets/diagrams/architecture-blueprint.png)

![Release Readiness Gate and 9 Deterministic Rules](assets/diagrams/readiness-scoring-matrix.png)

<details>
<summary>Mermaid source diagram (text version)</summary>

```mermaid
flowchart TB
  J["Jira REST v3\nEpics, Children, 3-Hop Links,\nVersions, Project Discovery"] --> ING["Forge Ingestion & Event Triggers"]
  C["Confluence REST v2\nSpaces, Pages & Labels"] --> ING
  TWG["Teamwork Graph API (asUser)\nTeams, Page Owners, PRs & Deploys"] --> ING
  ING --> ENG["Pure-TS 9-Rule Engine (R01-R09)\nReadiness Gate + Blast Radius"]
  ENG --> KVS[("@forge/kvs\nrisk-snapshots · user-dismissals\n14-pt history · risk-config")]
  KVS --> UI["5 Native UI Kit Surfaces"]
  KVS --> ROVO["Rovo Agent + rovo:skill"]
  KVS --> MCP["4-Tool Atlassian MCP"]
```

</details>

All nine rules live in [`src/risk/rules/`](src/risk/rules/) as pure TypeScript functions with zero `@forge/*` runtime imports:

| Rule | Category | What triggers it | Default severity |
|---|---|---|---|
| **R01** | `orphaned_dependency` | Cross-project `depends_on` / `blocks` edge pointing to an unassigned open item | High |
| **R02** | `stale_spec` | Confluence ADR/spec unchanged (`>30d`) while a linked or mentioned epic moved recently (`<=14d`) | Medium |
| **R03** | `deployment_drift` | Prod deploy version differs from epic `fixVersion`, or Jira release version is overdue/released while epic stays open | High |
| **R04** | `missing_runbook` | Prod-deployed repo or active release target has no Confluence `runbook` page in project spaces | Medium |
| **R05** | `single_point_of_failure` | One contributor holds `>=80%` of commits or active project epics | High |
| **R06** | `blocked_critical_path` | Cycle-safe blocking chain (`>3` hops critical, or multi-project chain high) | Critical / High |
| **R07** | `scope_creep` | Child issues under an active epic grew `>50%` over 14 days without matching assignee growth | Medium |
| **R08** | `untested_integration` | Cross-project dependency with no shared integration-test signal or Confluence test plan | Medium |
| **R09** | `team_ownership_gap` | Teamwork Graph shows no owning Atlassian Team for an active cross-project space, or unowned cross-team handoffs | Medium / High |

---

## Design notes & tradeoffs

A few practical decisions shaped how this app is built:

1. **Keeping the rules engine Forge-free:** `src/risk/` has zero `@forge/*` dependencies. Every rule, readiness score calculation, and cycle-safe blast radius traversal runs directly under Node/Vitest in milliseconds without mocking cloud storage or HTTP layers.
2. **Working around `asUser()` Teamwork Graph limits:** `api.asUser().requestTeamworkGraph` only works during interactive user calls (not background `asApp()` triggers), and Atlassian's GraphQL gateway enforces `[company]_[operation]` names and Relay union inline fragments. Interactive syncs populate Teamwork Graph context (`riskradar_*` queries) and cache it in `@forge/kvs` so background recomputes, Rovo, and MCP all read consistent data.
3. **Native fallbacks when CI isn't connected:** Many Jira sites don't have Bitbucket Pipelines wired up yet. Rather than letting `R03` and `R04` go silent, both rules fall back to Jira `projectVersions` (`fixVersions` + release dates) and Confluence spaces automatically.
4. **Resolving Forge 422s & 25s resolver limits on large sites:** On our test tenant (22 Jira projects), syncing too many projects sequentially hit Forge's 25-second resolver timeout. We parallelized Confluence label fetches, added a 15-second soft budget with prioritized 4-project batches (`PLAT`, `MOBL`, `MPLAT`, `SECOPS` first), and declared every snapshot field explicitly in `manifest.yml`'s `risk-snapshots` entity schema.

---

## Running locally & deploying

### Prerequisites
- Node.js 22.x (Forge CLI warns on newer Node versions)
- `@forge/cli` installed and logged in (`forge login`)

### Local verification

```bash
npm ci
npm run typecheck
npm run lint
npm test
```

### Deploy & install on Atlassian Cloud

```bash
forge lint --environment staging
forge deploy -e staging
forge deploy -e production
forge eligibility -e production
```

Install on your own Jira + Confluence site:

```bash
forge install -e production --product jira --site your-site.atlassian.net --non-interactive --confirm-scopes
forge install -e production --product confluence --site your-site.atlassian.net --non-interactive --confirm-scopes
```

### Seed a live cross-project demo scenario (optional)

[`scripts/seed-demo.mjs`](scripts/seed-demo.mjs) creates an overdue release version, single-owner epics, a 3-hop unassigned blocker chain, and a linked Confluence ADR via Jira/Confluence REST APIs:

```bash
node scripts/seed-demo.mjs --dry-run
npm run seed:demo
```

### Try Rovo & IDE MCP
- **Rovo Chat:** Select **Risk Radar** and ask *"Can we ship MOBL right now?"* or *"Create a mitigation task for the top risk in MOBL"*.
- **IDE MCP:** Enable **Risk Radar MCP** in **Atlassian Administration → Apps → Connected apps**, connect to `https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`, and load [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md).

---

## Privacy, security & support

- **Runs on Atlassian Eligible:** Verified with `forge eligibility -e production` (zero external compute servers, zero outbound web egress).
- **Per-user isolation:** Acknowledgments and dismissals are keyed by `context.accountId` inside `user-dismissals`. Jira Tasks and comments only run via `api.asUser()` after explicit user confirmation.
- **Docs:** [PRIVACY.md](PRIVACY.md) · [SUPPORT.md](SUPPORT.md) · [SECURITY.md](SECURITY.md) · [LICENSE](LICENSE)

---

## Project structure

```text
├── .github/workflows/ci.yml        # Typecheck, ESLint, Vitest CI
├── assets/
│   ├── diagrams/                   # High-DPI hero showcase, architecture blueprint & scoring matrix
│   ├── marketplace/                # App icon (144x144) & hero banner (1840x900)
│   └── screenshots/                # 9 live production screenshots (all 5 UI Kit surfaces + Rovo)
├── docs/                           # Architecture & Forge API documentation
├── fixtures/                       # Deterministic JSON fixtures for offline tests & Demo Scenario
├── scripts/seed-demo.mjs           # 1-command Jira + Confluence demo seeder
├── skills/                         # Open-source IDE Agent Skill (Cursor / Claude / Windsurf)
├── src/
│   ├── functions/
│   │   ├── ingestion/              # Jira, Confluence, Teamwork Graph client & sync pipeline
│   │   ├── mcp/                    # Atlassian MCP handlers
│   │   ├── rovo/                   # Rovo Agent actions
│   │   └── triggers/               # Daily auto-discovered recompute + 30d cleanup
│   ├── resolvers/                  # UI Kit resolvers & Jira remediation writes
│   ├── risk/                       # Pure-TS 9-rule engine, Readiness Gate & Blast Radius
│   ├── skills/                     # Forge rovo:skill (SKILL.md)
│   ├── storage/                    # @forge/kvs KV, Entities & 14-point readiness history
│   ├── types/                      # Shared TypeScript interfaces
│   └── ui/                         # 5 native UI Kit surfaces
└── manifest.yml                    # Forge modules, entities, triggers & granular scopes
```

More docs: [docs/README.md](docs/README.md) · [Architecture](docs/architecture/architecture.md) · [Forge & APIs](docs/architecture/forge-and-apis.md)
