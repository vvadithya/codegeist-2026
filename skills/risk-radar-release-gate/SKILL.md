---
name: risk-radar-release-gate
description: Pre-merge and pre-release delivery risk gate using Cross-Project Risk Radar over Atlassian MCP. Use before approving release PRs, deploying, or cutting a release branch.
---

# Cross-Project Risk Radar — IDE Pre-Merge Release Gate

Use this skill inside **Cursor**, **Claude Code**, **Windsurf**, or **Antigravity** connected to the **Risk Radar Atlassian MCP server** (`https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`).

## Pre-Release Verification Steps

1. **Discover Monitored Projects**:
   - Call `list_monitored_projects` to view all synced Jira projects and their live `readinessScore` and `verdict` (`SHIP`, `CAUTION`, `HOLD`).
2. **Evaluate Release Gate (`get_release_readiness`)**:
   - Call `get_release_readiness({ projectKey })` for the target project (e.g., `MOBL` or `PLAT`).
   - **Gate Rule:**
     - `HOLD` (`< 50` or `>= 2` critical risks): Recommend **blocking release/merge** and list exact blocking risk IDs and Atlassian evidence URLs.
     - `CAUTION` (`50-79`): Flag high-priority risks requiring owner sign-off.
     - `SHIP` (`>= 80` and `0` critical risks): Clear to ship with confidence.
3. **Inspect Issue Blast Radius (`analyze_blast_radius`)**:
   - If the PR/branch references a Jira key (e.g., `PLAT-123`), call `analyze_blast_radius({ issueKey })` to check cross-project dependents and affected Teamwork Graph teams.
4. **Fetch Filtered Evidence (`get_risk_report`)**:
   - Call `get_risk_report({ projectKey, severity, category })` to retrieve cited Jira/Confluence URLs for the PR review checklist.
