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
2. **Simulate Shortest Path to Green (`simulate_path_to_green`)**:
   - When a project is `HOLD` or `CAUTION` or the user asks how to unblock the release fastest, call `simulate_path_to_green` and list the ranked interventions with score jumps.
3. **Trace Downstream Blast Radius (`analyze_blast_radius`)**:
   - When an epic or issue key (e.g., `MOBL-2`, `PLAT-123`) is mentioned or is a top blocker, call `analyze_blast_radius` with `issueKey`.
   - Summarize `directDependents`, `transitiveDependents`, `shadowDependents`, `affectedProjects`, `affectedTeams`, and `impactedGoals`.
4. **Audit Semantic Spec Drift (`audit_spec_drift`)**:
   - When asked whether a Confluence ADR or spec contradicts current implementation, call `audit_spec_drift` and cite exact Jira mismatches.
5. **Deep-Dive Risk Questions (`ask-risk-radar`)**:
   - For category/severity filtering (`deployment_drift`, `stale_spec`, `orphaned_dependency`, `blocked_critical_path`, `team_ownership_gap`, `cross_team_bottleneck`, etc.) or risk ID lookups (`RISK-...`), call `ask-risk-radar`.
6. **Human-Confirmed Mitigation & Confluence Publishing (`create_mitigation_task` / `publish_release_passport`)**:
   - Only when the user explicitly confirms creating a follow-up task for a specific `riskId`, call `create_mitigation_task`.
   - Only when the user explicitly confirms publishing to Confluence, call `publish_release_passport` (`mode: "passport"` or `"runbook"`).
   - Never fabricate risk IDs, readiness scores, SHA-256 hashes, or Jira/Confluence citation URLs.
