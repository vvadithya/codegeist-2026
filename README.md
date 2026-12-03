# Cross-Project Risk Radar

Codegeist 2026 submission — Atlassian Forge app that correlates Jira, Confluence, Bitbucket, and Teamwork Graph data to surface cross-project delivery risks in real-time.

## Features

- **Dashboard** (Jira Project Sidebar): Visual risk list with filters, evidence citations, dismiss/acknowledge actions
- **Rovo Agent**: Conversational queries — "What's at risk in PLATFORM?" → cited answers
- **MCP Tool**: `get_risk_report({projectKey})` → structured JSON for AI agents (Cursor, Claude)
- **8 Heuristic Risk Rules**: Deployment drift, stale specs, orphaned dependencies, missing runbooks, SPOF, blocked paths, scope creep, untested integrations
- **Teamwork Graph Integration**: Cross-project dependency edges as primary risk signals

## Quick Start

```bash
# Install dependencies
cd src && npm ci

# Run tests
npm test

# Typecheck
npm run typecheck

# Lint
npm run lint

# Start development tunnel
forge tunnel

# Deploy to staging
forge deploy -e staging

# Deploy to production
forge deploy -e production
```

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