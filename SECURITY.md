# Security Policy

## Architecture & Data Residency

Cross-Project Risk Radar is built to qualify for **Atlassian Runs on Atlassian**:

- **Zero external hosting or egress**: All compute, persistence, and UI assets run inside Atlassian Forge (`nodejs22.x` runtime, `@forge/kvs`, Forge Custom Entities, native `@forge/react` UI Kit, and a self-contained static Custom UI bundle in `static/topology-map/dist/` with zero external CDNs or network requests).
- **Native Forge LLM (`llm` / `@forge/llm`)**: AI Pre-Mortems, Semantic Spec Drift audits, Runbook drafts, and Release Passport summaries run through Atlassian's hosted Claude capability with schema-validated (`zod`) parsing and deterministic fallbacks—never third-party AI endpoints.
- **No external secrets in source**: Atlassian API authentication uses Forge `api.asApp()` / `api.asUser()` with tenant-approved OAuth scopes. Optional Bitbucket integration reads `BITBUCKET_ACCESS_TOKEN` exclusively from encrypted Forge environment variables (`forge variables set --encrypt`).
- **Least-privilege manifest scopes**:
  - `storage:app`
  - `read:jira-work`, `write:jira-work`, `read:jira-user`
  - `read:page:confluence`, `write:page:confluence`, `read:space:confluence`, `read:label:confluence`, `write:label:confluence`, `read:confluence-content.summary`
  - `read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:space:confluence`, `read:graph:user:atlassian`, `read:graph:team:atlassian`

## Application Security Controls

- **Input validation & JQL safety**: Project keys (`/^[A-Z][A-Z0-9_]{0,19}$/`), issue keys (`/^[A-Z][A-Z0-9_]{0,19}-\d+$/`), Confluence content IDs, and Bitbucket repository slugs (`/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/` with path-segment checks) are validated prior to constructing Jira JQL queries or API routes.
- **Strict Confluence XHTML & optimistic concurrency**: Every user-confirmed Confluence page write passes through `escapeConfluenceXhtml()` to prevent markup injection and uses optimistic concurrency (`version.number + 1`) with HTTP 409 conflict handling.
- **Evidence URL sanitization**: All clickable links rendered in the UI and Rovo Agent responses pass through `toSafeHttpsUrl()`, rejecting non-HTTPS protocols such as `javascript:` and `data:`.
- **Tamper-evident Release Ledger (`release-ledger`)**: Every Break-Glass workflow override and published Release Passport is linked via `node:crypto` SHA-256 hash chaining (`prevHash` -> `entryHash`) and verifiable via `verifyLedgerChain()`.
- **Fail-open Workflow Validator (`jira:workflowValidator`)**: Transition blocking applies only when configured policy requires it and projects are synced; Break-Glass overrides require an explicit Jira label and are recorded in the hash-chained ledger.
- **Viewer-scoped actions**: User dismissals and acknowledgments are keyed by the authenticated Forge `context.accountId` (`user-dismissals` custom entity), never trusting client-supplied account IDs.
- **Snapshot integrity**: Failed Jira API fetches never overwrite an existing valid `RiskSnapshot`.

## Reporting a Vulnerability

If you discover a security issue, please open a private security advisory on GitHub (`vvadithya/codegeist-2026`) or contact the maintainers directly rather than posting exploit details in a public issue.
