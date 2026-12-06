# Project Documentation Index

All planning notes, architecture specs, competition rules, and team references live here so the repository root stays clean while preserving every reference file.

## Directory Guide

### Architecture & APIs
- [Architecture Specification](architecture/architecture.md) — System design, 8 risk rules (R01–R08), storage schema, and performance targets.
- [Forge & APIs Reference](architecture/forge-and-apis.md) — Forge endpoints, scopes, and API integration notes.

### Codegeist 2026 Competition
- [Official Rules & Constraints](competition/rules.txt) — Judging criteria, deliverables, and technical constraints.
- [Payout & Track Strategy](competition/payout-and-tracks.md) — Category selection and bonus track strategy.
- [Ideas Matrix](competition/ideas-matrix.md) — Concept scoring and why Cross-Project Risk Radar was chosen.

### Submission & Demo
- [Demo Script](submission/demo-script.md) — 5-minute YouTube demo structure and checklist.
- [Demo Write-up](submission/demo-writeup.md) — Devpost submission write-up draft and judge setup instructions.

### Team Coordination & Plans
- [Work Split Overview](team/work-split.md) — Track A (vv) vs Track B (aadit) ownership boundaries and checkpoints.
- [Parallel Split](team/parallel-split.md) — Scope cuts and parallel execution details.
- [Dev 1 Plan (Track A)](team/dev1-plan.md) — Backend, ingestion, risk engine, and storage plan.
- [Dev 2 Plan (Track B)](team/dev2-plan.md) — Dashboard UI, Rovo agent, and MCP tool plan.
- [Track A Notes](team/track-a-notes.md) — Backend engineering notes.
- [Track B Notes](team/track-b-notes.md) — Frontend & AI surfaces notes.

### Site Reference
- `reference/keys_1.jpeg`, `reference/keys_2.jpeg`, `reference/keys_3.jpeg` — Jira project keys available on `one-atlas-glbw.atlassian.net`.

## Files Kept at Original Paths
- [`../vv.md`](../vv.md) — Active Dev 1 backend handoff checklist.
- [`../notes/sync-log.md`](../notes/sync-log.md) — Shared Track A / Track B sync log and CP handoffs.
- [`../resources/mocks/`](../resources/mocks/) — Golden mock fixtures (`expected-risks.json` is imported by `src/risk/demoSnapshot.ts`).
