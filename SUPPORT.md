# Support Guide — Cross-Project Risk Radar

Thank you for using **Cross-Project Risk Radar**!

## Getting Support
- **Bug Reports & Feature Requests:** [GitHub Issues](https://github.com/vvadithya/codegeist-2026/issues)
- **Target Response Time:** Within 1–2 business days for Marketplace & hackathon inquiries.
- **Security Vulnerabilities:** See [SECURITY.md](SECURITY.md) for responsible disclosure guidelines.

---

## Quick Troubleshooting

### 1. Dashboard shows "Sample data" or "No risks found"
- Open **Risk Radar** in your Jira project sidebar and click **Sync now**. This runs live Jira, Confluence, and Teamwork Graph ingestion as your authenticated Atlassian account.
- If you are evaluating the app on a brand-new sandbox with no cross-project epics yet, click **Demo Scenario** in the Readiness Hero banner to explore a populated multi-project scenario interactively.

### 2. Teamwork Graph shows "Ready on Sync"
- Teamwork Graph queries execute via `api.asUser().requestTeamworkGraph(...)`. Ensure you accepted the updated app scopes (`read:graph:*`) during installation/upgrade and click **Sync now** (or **Sync All Projects** in **Risk Radar Portfolio**).

### 3. Enabling Atlassian MCP (`Risk Radar MCP`) for Cursor / Claude Code
1. Open **Atlassian Administration → Apps → Connected apps**.
2. Enable the **Risk Radar MCP** tools (`get_risk_report`, `get_release_readiness`, `analyze_blast_radius`, `list_monitored_projects`).
3. Connect your MCP client to `https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86` and optionally drop [`skills/risk-radar-release-gate/SKILL.md`](skills/risk-radar-release-gate/SKILL.md) into your workspace.

### 4. Confluence Byline or Issue Panel not visible
- Verify the app is installed for **both Jira and Confluence** on your Atlassian site (`forge install --product jira` and `--product confluence`).
