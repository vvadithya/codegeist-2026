# Cross-Project Risk Radar

Codegeist 2026 submission — Atlassian Forge app that correlates Jira, Confluence, Bitbucket, and Teamwork Graph data to surface cross-project delivery risks in real-time.

## Features

- **Dashboard** (Jira Project Sidebar): Visual risk list with filters, evidence citations, dismiss/acknowledge actions
- **Rovo Agent**: Conversational queries — "What's at risk in PLATFORM?" → cited answers
- **MCP Tool**: `get_risk_report({projectKey})` → structured JSON for AI agents (Cursor, Claude)
- **8 Heuristic Risk Rules**: Deployment drift, stale specs, orphaned dependencies, missing runbooks, SPOF, blocked paths, scope creep, untested integrations
- **Teamwork Graph Integration**: Cross-project dependency edges as primary risk signals

## Local Checks, Staging & Production Deployment

Use Node.js 22+ and the Forge CLI (`forge login`).

```bash
npm ci
npm run typecheck
npm run lint
npm test
forge lint --environment production
forge deploy -e staging
forge deploy -e production
forge eligibility -e production
forge install -e production --product jira --site one-atlas-glbw.atlassian.net --non-interactive --confirm-scopes
forge install -e production --product confluence --site one-atlas-glbw.atlassian.net --non-interactive --confirm-scopes
```

Live backend ingestion runs natively on Atlassian Forge (**Runs on Atlassian** eligible) via `avi:jira:updated:issue`, `avi:confluence:updated:page`, a daily `scheduledTrigger` (`nightly-recompute` with 30-day retention cleanup), and in-app **Sync now** (`syncProjectSnapshot`), writing `RiskSnapshot` records to the `risk-snapshots` Forge custom entity (`by-project` index). See [docs/README.md](docs/README.md) for architecture, competition rules, work split, and submission docs, and [notes/sync-log.md](notes/sync-log.md) for the live CP2/CP3/CP4 log.

## Run the mock dashboard in Jira

Use an up-to-date Node.js 22 and the Forge CLI. From the repository root, run `forge login` and set `app.id` in `manifest.yml` to the shared app ID. The app owner needs to add you as a contributor. For a separate personal sandbox app, run `forge register` after login to create its own ID. Replace `your-site.atlassian.net` below with your Jira development site.

```bash
npm ci
npm run typecheck
npm run lint
forge lint
forge deploy -e development
forge install -e development --product jira --site your-site.atlassian.net
```

Open any Jira project on that site and select **Risk Radar** in the project navigation. The page starts with seven `PLATFORM` sample risks, regardless of the current Jira project key. Check that the severity, category, and status filters work and that **Show evidence** expands the source links. The fixture includes sample URLs. **Acknowledge** changes the risk’s status for your account. **Dismiss** hides it for your account, including after refresh.

After the initial deploy and install, run `forge tunnel -e development` for local development. If you already installed the app on the site, use `forge install --upgrade` with the same environment, product, and site flags after changing the manifest. The dashboard, Rovo, and MCP share the checked-in sample snapshot.

The dashboard actions need the `storage:app` scope. Redeploy and upgrade an existing Jira installation to grant it. To measure dashboard component coverage, run `npm run test:ui -- --coverage --coverage.include=src/ui/components/*.tsx`.

## Try Rovo and MCP

- In Rovo Chat, select the **Risk Radar** agent. Try “What can you do?”, “Show critical risks”, or “Explain RISK-001”. The response should include the risk ID and citations from the `PLATFORM` sample snapshot.
- In Rovo Studio you can add **Get risk report** to a custom agent. For an external client, a site or organization admin must first enable the tool under **Atlassian Administration → Apps → Sites → your site → Connected apps**, in the Forge app’s settings. Set the client’s remote MCP URL to `https://mcp.atlassian.com/forge/<appId>`, using the UUID from `app.id`, then complete OAuth for the Jira site. [Rovo MCP connection docs](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)
- Invoke `get_risk_report` with `{"projectKey":"PLATFORM","limit":5}`. `PLAT` is also accepted. Optional filters are `severity`, `category`, and `timeframe` (e.g. `P30D`, measured from today). The response summary covers the full snapshot. Filters and limits apply to `risks`. Evidence URLs are sample links.

## Architecture

```
src/
├── functions/
│   ├── ingestion/      # Webhooks + scheduled fetch (Jira, Confluence, Bitbucket, Graph)
│   ├── rovo/           # Rovo agent function
│   ├── mcp/            # MCP tool function
│   └── triggers/       # Nightly risk recomputation
├── risk/
│   ├── engine.ts       # Orchestrates all rules
│   └── rules/          # 8 pure-TS heuristic rules (R01–R08)
├── storage/            # Forge Entity/KV wrappers
├── resolvers/          # Dashboard resolver for UI Kit
├── ui/
│   ├── components/     # RiskList, RiskCard, FilterBar, SeverityBadge, EmptyState
│   ├── hooks/          # useRiskSnapshot, useDismissRisk
│   └── pages/          # Dashboard page
└── types/              # Shared TypeScript interfaces
```

## Bonus Tracks Targeted

- ✅ Best Agents (Rovo) — Native `rovo:agent` module
- ✅ Teamwork Graph Integration — Graph edges drive 3/8 rules
- ✅ Atlassian MCP — `get_risk_report` tool exposure
- 🎯 Marketplace Published — Post-hackathon

## License

MIT
