# Documentation Index

Architecture specs, submission materials, demo guides, and deterministic test fixtures live here.

## Architecture & APIs
- [Architecture Specification](architecture/architecture.md) — System design, 9 risk rules (`R01`–`R09`), storage schema, and latency targets.
- [Forge & APIs Reference](architecture/forge-and-apis.md) — Forge endpoints, scopes, and API integration notes.

## Submission & Demo
- [Winning Execution Plan](submission/winning-execution-plan.md) — Product polish priorities and milestone calendar leading up to Codegeist 2026 submission.
- [Devpost & Marketplace Copy-Paste Pack](submission/devpost-copy-paste.md) — Visual Devpost story, bonus track alignment, Marketplace copy, and judge setup steps.
- [Demo Script & Checklist](submission/demo-script.md) — 4:15 word-for-word YouTube teleprompter script and pre-submission checklist.
- [Submission Write-Up](submission/demo-writeup.md) — Concise architecture and judge clean-site verification guide.
- **1-Command Live Demo Seeder:** `npm run seed:demo -- --dry-run` (`scripts/seed-demo.mjs`) seeds multi-project epics, 3-hop blockers, overdue versions, and a linked Confluence ADR.

## Fixtures
- [`../fixtures/`](../fixtures/) — Golden sample fixtures (`expected-risks.json`, `jira-epics.json`, `confluence-pages.json`, `bitbucket-deployments.json`, `graph-edges.json`).
