---
name: risk-radar-release-gate
description: Pre-merge and pre-release delivery risk gate using Cross-Project Risk Radar over Atlassian MCP. Use before approving release PRs, deploying, or cutting a release branch.
---

# Cross-Project Risk Radar — IDE Pre-Merge Release Gate

Use this skill inside **Cursor**, **Claude Code**, **Windsurf**, or **Antigravity** connected to the **Risk Radar Atlassian MCP server** (`https://mcp.atlassian.com/forge/dea559b2-e6f0-41f6-b50a-a3928c607f86`).

## Pre-Release Verification Steps

1. **Run Pre-Merge Change Risk Gate (`evaluate_change_risk`)**:
   - Call `evaluate_change_risk({ projectKey, issueKeys, branchName, changedPaths, targetVersion })` before opening or approving a PR.
   - If `gateVerdict` is `BLOCK`, halt merge/release and paste the returned `prRiskMarkdown` checklist into the PR summary.
2. **Discover Monitored Projects (`list_monitored_projects`)**:
   - Call `list_monitored_projects` to view all synced Jira projects and their live `readinessScore` and `verdict` (`SHIP`, `CAUTION`, `HOLD`).
3. **Compute Shortest Path to Green (`simulate_path_to_green`)**:
   - Call `simulate_path_to_green({ projectKey, targetVerdict: 'SHIP' })` whenever a project is `HOLD` or `CAUTION` to see the minimum ranked unblock steps.
4. **Inspect Issue Blast Radius & Detailed Risks (`analyze_blast_radius` / `get_risk_report`)**:
   - Call `analyze_blast_radius({ issueKey })` to check cross-project explicit + Shadow Dependencies and affected Teamwork Graph teams.
   - Call `get_risk_report({ projectKey, severity, category })` for full evidence citations, and `create_mitigation_task` (only after user confirmation) to file follow-up tasks.
