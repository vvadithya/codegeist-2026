# Privacy Policy — Cross-Project Risk Radar

**App ID:** `ari:cloud:ecosystem::app/dea559b2-e6f0-41f6-b50a-a3928c607f86`  
**Effective Date:** December 7, 2026

## 1. Runs on Atlassian Architecture (Zero External Egress)
Cross-Project Risk Radar runs **100% natively on Atlassian Forge** (`Runs on Atlassian` eligible). All ingestion, risk evaluation, Teamwork Graph queries, Rovo actions, MCP tools, and UI rendering execute inside Atlassian's serverless cloud runtime. **No customer data is transmitted to, stored on, or processed by third-party servers.**

## 2. Data Processed
The app processes only the Atlassian workspace data required to compute delivery risks and render release readiness gates:
- **Jira (`read:jira-work`, `read:jira-user`):** Project keys, epics/issues, statuses, `fixVersions`, assignees, issue links, and project release versions.
- **Confluence (`read:page:confluence`, `read:space:confluence`, `read:label:confluence`, `read:confluence-content.summary`):** Space keys, page IDs, titles, labels, and update timestamps.
- **Teamwork Graph (`read:graph:*`):** Owning Atlassian Teams, team-owned spaces, Confluence page owners, and linked pull requests/deployments, queried strictly under the interacting user's context (`api.asUser().requestTeamworkGraph`) so Atlassian permission boundaries are always enforced.
- **Optional User-Confirmed Writes (`write:jira-work`):** Jira Tasks, issue links, and alert comments are created **only** when explicitly initiated and confirmed by an authenticated user via the UI confirmation modal or Rovo's `CREATE` confirmation prompt.

## 3. Storage & Retention
- Computed `RiskSnapshot` records, 14-point readiness histories, and rule configurations are stored inside Atlassian-hosted Forge Storage (`storage:app`).
- Personal **Acknowledge** and **Dismiss** actions are partitioned by `context.accountId` inside the `user-dismissals` entity so viewer preferences never leak across users.
- An automated daily trigger (`cleanupStaleSnapshots`) removes stale project snapshots older than **30 days**.
- Uninstalling the app from your Atlassian site removes access immediately and clears app-scoped Forge storage per Atlassian's lifecycle guarantees.

## 4. Contact & Data Requests
For privacy questions or data deletion inquiries, please open an issue at [github.com/vvadithya/codegeist-2026/issues](https://github.com/vvadithya/codegeist-2026/issues).
