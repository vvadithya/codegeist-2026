# Privacy Policy — Cross-Project Risk Radar

**App ID:** `ari:cloud:ecosystem::app/dea559b2-e6f0-41f6-b50a-a3928c607f86`  
**Effective Date:** December 7, 2026

## 1. Runs on Atlassian Architecture (Zero External Egress)
Cross-Project Risk Radar runs **100% natively on Atlassian Forge** (`Runs on Atlassian` eligible). All ingestion, risk evaluation, counterfactual simulation, Teamwork Graph queries, native LLM reasoning (`@forge/llm`), Rovo actions, MCP tools, workflow validation, and UI rendering (including the zero-egress `topology-map` Custom UI bundle) execute inside Atlassian's serverless cloud runtime. **No customer data is transmitted to, stored on, or processed by third-party servers.**

## 2. Data Processed
The app processes only the Atlassian workspace data required to compute delivery risks, enforce release gates, and render release readiness views:
- **Jira (`read:jira-work`, `read:jira-user`):** Project keys, epics/issues, ADF descriptions (scanned strictly for explicit Jira issue keys to detect Shadow Dependencies), statuses, `fixVersions`, assignees, issue links, and project release versions.
- **Confluence (`read:page:confluence`, `read:space:confluence`, `read:label:confluence`, `read:confluence-content.summary`):** Space keys, page IDs, titles, labels, content excerpts (when explicitly auditing Semantic Spec Drift), and update timestamps.
- **Teamwork Graph (`read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:space:confluence`, `read:graph:user:atlassian`, `read:graph:team:atlassian`):** Owning Atlassian Teams (`riskradar_userTeams`), cross-project user workload (`riskradar_userWorkItems`), linked pull requests (`riskradar_userPrs`), Atlassian Goals (`riskradar_userGoals`), Confluence page owners, and deployments—queried strictly under the interacting user's context (`api.asUser().requestTeamworkGraph`) so Atlassian permission boundaries are always enforced.
- **Native Atlassian Forge LLM (`llm` / `@forge/llm`):** Used for Release Pre-Mortem synthesis, Semantic Spec Drift auditing, Runbook drafting, and Release Passport executive summaries. Prompts and responses stay 100% inside Atlassian's managed cloud AI infrastructure with deterministic offline fallbacks.
- **Optional User-Confirmed Writes (`write:jira-work`, `write:page:confluence`, `write:label:confluence`):**
  - Jira Tasks, alert comments, and Shadow-to-Jira dependency links are written **only** when explicitly initiated and confirmed by an authenticated user via UI modals/buttons or Rovo's `CREATE` confirmation prompt.
  - Confluence Release Passports (`risk-radar-passport` label), drafted Runbooks (`runbook` label), and Spec Sync patches are created or updated **only** upon explicit user confirmation.

## 3. Storage & Retention
- Computed `RiskSnapshot` records, 14-point readiness histories, and per-project rule/gate configurations are stored inside Atlassian-hosted Forge Storage (`storage:app`).
- The `release-ledger` Forge entity records an append-only, SHA-256 hash-chained audit trail of Jira workflow Break-Glass overrides and published Confluence Release Passports (`projectKey`, timestamp, readiness score/verdict, `actorAccountId`, `issueKey`, justification, and hash links).
- Personal **Acknowledge** and **Dismiss** actions are partitioned by `context.accountId` inside the `user-dismissals` entity so viewer preferences never leak across users.
- An automated daily trigger (`nightlyRiskRecompute` / stale-snapshot cleanup) removes stale project snapshots older than **30 days**.
- Uninstalling the app from your Atlassian site removes access immediately and clears app-scoped Forge storage per Atlassian's lifecycle guarantees.

## 4. Contact & Data Requests
For privacy questions or data deletion inquiries, please open an issue at [github.com/vvadithya/codegeist-2026/issues](https://github.com/vvadithya/codegeist-2026/issues).
