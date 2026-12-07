# Documentation Index

All architecture specs, competition strategy notes, submission materials, and team logs live here.

## Architecture & APIs
- [Architecture Specification](architecture/architecture.md) — System design, 9 risk rules (`R01`–`R09`), storage schema, and latency targets.
- [Forge & APIs Reference](architecture/forge-and-apis.md) — Forge endpoints, scopes, and API integration notes.

## Submission & Demo
- [Devpost & Marketplace Copy-Paste Pack](submission/devpost-copy-paste.md) — Ready-to-paste Devpost story, bonus track proof, Marketplace copy, and judge setup steps.
- [Demo Script & Checklist](submission/demo-script.md) — 4:15 word-for-word YouTube teleprompter script and pre-submission checklist.
- [Submission Write-Up](submission/demo-writeup.md) — Devpost submission write-up, architecture overview, and judge setup guide.
- **1-Command Live Demo Seeder:** `npm run seed:demo -- --dry-run` (`scripts/seed-demo.mjs`) seeds multi-project epics, 3-hop blockers, overdue versions, and a linked Confluence ADR.

## Codegeist 2026 Strategy
- [Winning Master Strategy & Roadmap](../resources/winning-plan/00-master-strategy.md) — 6-pillar Codegeist 2026 winning strategy, gap audit, technical blueprint, and execution schedule.
- [Official Rules & Constraints](competition/rules.txt) — Judging criteria, deliverables, and technical rules.
- [Payout & Track Strategy](competition/payout-and-tracks.md) — Main category and stackable bonus track strategy.
- [Ideas Matrix](competition/ideas-matrix.md) — Concept scoring and selection rationale.

## Team Coordination
- [Backend Handoff Checklist](team/backend-handoff.md) — Track A backend verification checklist.
- [Sync Log](team/sync-log.md) — Shared Track A / Track B contracts and milestone handoffs.
- [Work Split Overview](team/work-split.md) — Track A vs Track B directory ownership and checkpoints.
- [Parallel Split](team/parallel-split.md) — Scope boundaries and parallel execution plan.
- [Dev 1 Plan](team/dev1-plan.md) · [Dev 2 Plan](team/dev2-plan.md)
- [Track A Notes](team/track-a-notes.md) · [Track B Notes](team/track-b-notes.md)

## Fixtures
- [`../fixtures/`](../fixtures/) — Golden sample fixtures (`expected-risks.json`, `jira-epics.json`, `confluence-pages.json`, `bitbucket-deployments.json`, `graph-edges.json`).
