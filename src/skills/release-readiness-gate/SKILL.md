---
name: release-readiness-gate
description: Evaluate cross-project delivery risk, release readiness verdict (SHIP/CAUTION/HOLD), downstream blast radius, and create human-confirmed Jira mitigation tasks.
---

# Release Readiness Gate Skill

Use this skill whenever a user asks whether a project or release is safe to ship, asks what breaks if a Jira issue slips, or requests risk mitigation across Jira, Confluence, and Teamwork Graph.

## Workflow

1. **Check Release Readiness (`get_release_readiness`)**:
   - Call `get_release_readiness` with `projectKey` (if specified).
   - Report the exact `verdict` (`SHIP`, `CAUTION`, or `HOLD`), `score` (`0-100`), `blockingCount`, and top cited blockers with links.
2. **Trace Downstream Blast Radius (`analyze_blast_radius`)**:
   - When an epic or issue key (e.g., `MOBL-2`, `PLAT-123`) is mentioned or is a top blocker, call `analyze_blast_radius` with `issueKey`.
   - Summarize `directDependents`, `transitiveDependents`, `affectedProjects`, and `affectedTeams`.
3. **Deep-Dive Risk Questions (`ask-risk-radar`)**:
   - For category/severity filtering (`deployment_drift`, `stale_spec`, `orphaned_dependency`, `blocked_critical_path`, `team_ownership_gap`, etc.) or risk ID lookups (`RISK-...`), call `ask-risk-radar`.
4. **Human-Confirmed Mitigation (`create_mitigation_task`)**:
   - Only when the user explicitly confirms creating a follow-up task for a specific `riskId`, call `create_mitigation_task`.
   - Never fabricate risk IDs, readiness scores, or Jira/Confluence citation URLs.
