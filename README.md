![Cross-Project Risk Radar](assets/diagrams/hero-showcase.png)

# Cross-Project Risk Radar
Link to the demo video: https://www.youtube.com/watch?v=rhzQV9mkoIg
<br>A native Atlassian Forge app for software teams that turns scattered Jira dependencies (explicit and hidden "shadow" references), Confluence specs, Teamwork Graph ownership/goals, and release versions into a deterministic `SHIP` / `CAUTION` / `HOLD` readiness gate, counterfactual **Path to Green** simulator, and tamper-evident release governance engine—inside Jira, Confluence, Jira Automation, Rovo Chat, and IDE coding agents.

[![CI](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml/badge.svg)](https://github.com/vvadithya/codegeist-2026/actions/workflows/ci.yml)
![Tests: 122 passing](https://img.shields.io/badge/Tests-122_passing-2ea44f)
![Forge Lint: 0 warnings](https://img.shields.io/badge/Forge_Lint-0_warnings-2ea44f)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

<p><img src="https://api.visitorbadge.io/api/visitors?path=https%3A%2F%2Fgithub.com%2Fvvadithya%2Fcodegeist-2026&label=REPOSITORY%20VIEWS&labelColor=%2316243D&countColor=%230052CC&style=for-the-badge" height="34" alt="Repository Views" /></p>

> Built for **Codegeist 2026** (*Apps for Software Teams* · *"Build with context. Ship with confidence."*).  
> Forge App ID: `ari:cloud:ecosystem::app/dea559b2-e6f0-41f6-b50a-a3928c607f86` · Production version: `v4.2.0` (`Runs on Atlassian` Eligible)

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

## What's inside (v4.0)

### 6 Interactive Jira & Confluence Surfaces (`@forge/react` + Zero-Egress Custom UI)

| Surface | Module | What it does |
|---|---|---|
| **Risk Radar Command Center** | `jira:projectPage` | Readiness Hero (`SHIP`/`CAUTION`/`HOLD`, score delta strip, optimal **Path to Green**, 1-click **Issue Release Passport**), **Risk Register** (with **Draft Runbook in Confluence** & Task/Alert modals), **Analytics & Trends** (Predictive Release Forecast, AI Release Pre-Mortem, SHA-256 Audit Ledger), **Blast Radius** (inline counterfactual What-If simulator, Shadow Dependencies + 1-click **Promote to Jira Link**), and **Rules & Settings** (`R01–R10` + Gate Policy). |
| **Portfolio & Interactive Topology** | `jira:globalPage` | Zero-egress static Custom UI SVG dependency graph (`static/topology-map`), Org KPI strip, **Sync All Projects**, **Org-Wide Bottleneck Leaderboard**, live Red→Green **Simulate Path to Green on Map**, 1-click Shadow Link promotion, and **Portfolio Release Risk Matrix**. |
| **Issue Risk & Cross-Project Leverage** | `jira:issuePanel` | Shows bidirectional downstream blast radius, cross-project leverage points (`+X` portfolio pts), Teamwork Graph backup owners/goals/PRs, and issue-scoped risks inside Jira issues. |
| **Release Readiness Radar** | `jira:dashboardGadget` | Compact Jira Dashboard widget with live project switcher and top gate blockers. |
| **Spec Freshness & AI Drift Byline** | `confluence:contentBylineItem` / `contentAction` | Checks Confluence spec staleness (`DRIFT DETECTED`) and runs `@forge/llm` **Audit Semantic Drift** + **Append Sync Update to Page**. |
| **Confluence `/risk radar` Live Macro** | `macro` | Embeddable live Readiness Gate & shortest **Path to Green** block inside Confluence release pages (`config: true`). |

### Autonomous Governance, Native AI & Agentic Surfaces

- **Jira Workflow Release Gate (`jira:workflowValidator`):** Zero-config transition guard (`risk-radar-gate-check`) enforcing per-project `HOLD` / threshold policy with fail-open safety on unsynced projects and audited Break-Glass label overrides (`release-ledger` SHA-256 hash chain).
- **Jira Automation (`automation:actionProvider`):** Two native actions (`auto-eval-readiness`, `auto-blast-radius`) exporting Smart Values (`readinessScore`, `readinessVerdict`, `pathToGreenSummary`, `downstreamCount`, `impactedTeams`) into no-code Jira Automation rules.
- **Native Forge LLM (`llm` / `@forge/llm` GA):** Powers **Release Pre-Mortem**, **Semantic Spec Drift Auditor**, **Runbook Auto-Drafts**, and **Signed Release Passports** inside Atlassian's cloud runtime with Zod schema validation and deterministic fallbacks.
- **7-Action Rovo Agent (`Risk Radar`):** `ask-risk-radar`, `get_release_readiness`, `analyze_blast_radius`, `simulate_path_to_green`, `audit_spec_drift`, `create_mitigation_task`, and `publish_release_passport` + reusable **`rovo:skill`** ([`src/skills/release-readiness-gate/SKILL.md`](src/skills/release-readiness-gate/SKILL.md)).
- **7-Tool Atlassian MCP (`Risk Radar MCP`) + IDE Skill:** `get_risk_report`, `get_release_readiness`, `analyze_blast_radius`, `list_monitored_projects`, `evaluate_change_risk`, `simulate_path_to_green`, and `create_mitigation_task` paired with [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md).

---

## Architecture & 10 Deterministic Risk Rules

![Cross-Project Risk Radar Architecture Blueprint](assets/diagrams/architecture-blueprint.png)

![Release Readiness Gate and Deterministic Rules](assets/diagrams/readiness-scoring-matrix.png)

<details>
<summary>Mermaid source diagram (v4.0 architecture)</summary>

```mermaid
flowchart TB
  J["Jira REST v3\nEpics, ADF Shadow Refs, 3-Hop Links,\nVersions, Issue Webhooks"] --> ING["Forge Ingestion, Shadow Discovery\n& Cross-Project Fan-Out"]
  C["Confluence REST v2\nSpaces, Pages, Labels & Drift Check"] --> ING
  TWG["Teamwork Graph API (asUser)\nTeams, Workload, PRs, Goals & Deploys"] --> ING
  ING --> ENG["Pure-TS 10-Rule Engine (R01-R10)\nSimulator, Forecast & Blast Radius"]
  ENG --> KVS[("@forge/kvs\nrisk-snapshots · release-ledger (SHA-256)\nuser-dismissals · history · risk-config")]
  KVS --> UI["6 UI Surfaces\n(UI Kit + Zero-Egress SVG Topology)"]
  KVS --> GOV["jira:workflowValidator\n+ automation:actionProvider"]
  KVS --> AI["Native @forge/llm + 7-Action Rovo\n+ 7-Tool Atlassian MCP"]
```

</details>

All ten rules live in [`src/risk/rules/`](src/risk/rules/) as pure TypeScript functions with zero `@forge/*` runtime imports:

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
| **R10** | `cross_team_bottleneck` | Same contributor overloaded across multiple projects, or cross-project blocker threatens active Atlassian Goals | High |

---

## Design notes & tradeoffs

1. **Keeping the rules, simulator, and forecast engines Forge-free:** `src/risk/` has zero `@forge/*` dependencies. Every rule (`R01–R10`), shadow dependency extractor, counterfactual Path-to-Green search, release forecast, and cycle-safe blast radius traversal runs in Node/Vitest in milliseconds.
2. **Staying 100% Runs on Atlassian Eligible with rich UI & AI:** Interactive topology visualization uses a zero-egress `esbuild`-bundled SVG Custom UI (`static/topology-map`) with `view.theme.enable()`, while AI Pre-Mortems and Semantic Spec Drift use native Forge `@forge/llm` (lazily imported at runtime so CLI/unit tests never touch `__getRuntime()`)—preserving zero third-party egress.
3. **Working around `asUser()` Teamwork Graph & workflow validator constraints:** `api.asUser().requestTeamworkGraph` only executes during interactive calls, so syncs cache Teamwork Graph teams, workloads, PRs, and Goals in `@forge/kvs`. Similarly, `jira:workflowValidator` reads per-project policy from KVS (configured in **Rules & Settings**) and inspects both `modifiedFields.labels` and Jira REST labels for Break-Glass overrides.
4. **Resolving Forge 422s & 25s resolver limits on large sites:** Batched `syncAllProjects` (4-project prioritized chunks with a 15-second soft budget), strict Confluence XHTML escaping (`escapeConfluenceXhtml`), optimistic `version.number + 1` updates, and explicit `risk-snapshots` + `release-ledger` entity schemas in `manifest.yml` keep large-tenant syncs reliable.

---

## Running locally & deploying

### Prerequisites
- Node.js 22.x (Forge CLI prints a harmless warning on newer Node versions)
- `@forge/cli` installed and logged in (`forge login`)

### Local verification

```bash
npm ci
npm run build:topology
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

Upgrade an existing installation (required when approving the `llm` and Confluence write scopes) or install fresh on Jira + Confluence:

```bash
forge install -e production --upgrade --confirm-scopes --non-interactive --site your-site.atlassian.net --product jira
forge install -e production --upgrade --confirm-scopes --non-interactive --site your-site.atlassian.net --product confluence
```

### Seed a live cross-project demo scenario (optional)

[`scripts/seed-demo.mjs`](scripts/seed-demo.mjs) creates an overdue release version, single-owner epics, a 3-hop unassigned blocker chain, an unlinked **Shadow Dependency** mention in Jira ADF, and a contradicting Confluence ADR for instant AI Semantic Drift demos:

```bash
node scripts/seed-demo.mjs --dry-run
npm run seed:demo
```

### Try Rovo & IDE MCP
- **Rovo Chat:** Select **Risk Radar** and ask *"Can we ship MOBL right now?"*, *"What's the shortest path to get MOBL to SHIP?"*, or *"Publish a signed Release Passport for MOBL"*.
- **IDE MCP:** Enable **Risk Radar MCP** in **Atlassian Administration → Apps → Connected apps**, connect to `https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`, and load [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md).

---

## Privacy, security & support

- **Runs on Atlassian Eligible:** Verified with `forge eligibility -e production` (zero external compute servers, zero outbound web egress, native `@forge/llm`).
- **Tamper-evident release ledger:** Break-Glass workflow overrides and signed Release Passports are linked via SHA-256 hash chains in `release-ledger`.
- **Per-user isolation:** Acknowledgments and dismissals are keyed by `context.accountId` inside `user-dismissals`. Jira Tasks, links, comments, and Confluence pages only write after explicit user confirmation.
- **Docs:** [PRIVACY.md](PRIVACY.md) · [SUPPORT.md](SUPPORT.md) · [SECURITY.md](SECURITY.md) · [LICENSE](LICENSE)

---

## Project structure

```text
├── .github/workflows/ci.yml        # Topology build, Typecheck, ESLint, Vitest CI
├── assets/
│   ├── diagrams/                   # High-DPI hero showcase, architecture blueprint & scoring matrix
│   ├── marketplace/                # App icon (144x144) & hero banner (1840x900)
│   └── screenshots/                # Live production screenshots across Atlassian surfaces
├── docs/                           # Architecture & Forge API documentation
├── fixtures/                       # Deterministic JSON fixtures for offline tests & Demo Scenario
├── scripts/
│   ├── build-topology.mjs          # Zero-egress esbuild bundler for static Custom UI canvas
│   └── seed-demo.mjs               # 1-command Jira + Confluence + Shadow Dependency demo seeder
├── skills/                         # Open-source IDE Agent Skill (Cursor / Claude / Windsurf)
├── static/topology-map/            # Zero-egress Interactive SVG Topology + Portfolio UI
├── src/
│   ├── functions/
│   │   ├── ai/                     # Lazy @forge/llm client + Zod validation + fallbacks
│   │   ├── automation/             # Jira Automation actionProvider (Smart Values)
│   │   ├── confluence/             # XHTML-safe Confluence Passport, Runbook & Spec Sync writes
│   │   ├── ingestion/              # Jira, Confluence, Teamwork Graph & fan-out webhook sync
│   │   ├── mcp/                    # 7 Atlassian MCP tool handlers
│   │   ├── rovo/                   # 7 Rovo Agent actions
│   │   ├── triggers/               # Daily auto-discovered recompute + 30d cleanup
│   │   └── validators/             # Zero-config Jira Workflow Release Gate validator
│   ├── resolvers/                  # UI resolvers, simulation, promotion & Confluence triggers
│   ├── risk/                       # Pure-TS R01-R10 engine, Shadow Deps, Simulator & Forecast
│   ├── skills/                     # Forge rovo:skill (SKILL.md)
│   ├── storage/                    # @forge/kvs KV, Entities, Org Graph & SHA-256 Release Ledger
│   ├── types/                      # Shared TypeScript interfaces
│   └── ui/                         # Native UI Kit surfaces (Dashboard, Issue, Gadget, Byline, Macro)
└── manifest.yml                    # Forge modules, entities, triggers, llm & granular scopes
```

More docs: [docs/README.md](docs/README.md) · [Architecture](docs/architecture/architecture.md) · [Forge & APIs](docs/architecture/forge-and-apis.md)
