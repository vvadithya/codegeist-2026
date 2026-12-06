# Security Policy

## Architecture & Data Residency

Cross-Project Risk Radar is built to qualify for **Atlassian Runs on Atlassian**:

- **Zero external hosting or egress**: All compute and persistence run inside Atlassian Forge (`nodejs22.x` runtime, Forge KV, and Forge Custom Entities).
- **No external secrets in source**: Atlassian API authentication uses Forge `api.asApp()` with tenant-approved OAuth scopes. Optional Bitbucket integration reads `BITBUCKET_ACCESS_TOKEN` exclusively from encrypted Forge environment variables (`forge variables set --encrypt`).
- **Least-privilege manifest scopes**:
  - `storage:app`
  - `read:jira-work`, `read:jira-user`
  - `read:page:confluence`, `read:space:confluence`, `read:label:confluence`, `read:confluence-content.summary`

## Application Security Controls

- **Input validation & JQL safety**: Project keys (`/^[A-Z][A-Z0-9_]{0,19}$/`), issue keys (`/^[A-Z][A-Z0-9_]{0,19}-\d+$/`), and Bitbucket repository slugs (`/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/` with path-segment checks) are validated prior to constructing Jira JQL queries or API routes.
- **Evidence URL sanitization**: All clickable links rendered in the UI Kit Dashboard (`RiskCard`) and Rovo Agent responses pass through `toSafeHttpsUrl()`, rejecting non-HTTPS protocols such as `javascript:` and `data:`.
- **Viewer-scoped actions**: User dismissals and acknowledgments are keyed by the authenticated Forge `context.accountId` (`user-dismissals` custom entity), never trusting client-supplied account IDs.
- **Snapshot integrity**: Failed Jira API fetches never overwrite an existing valid `RiskSnapshot`.

## Reporting a Vulnerability

If you discover a security issue, please open a private security advisory on GitHub (`vvadithya/codegeist-2026`) or contact the maintainers directly rather than posting exploit details in a public issue.
