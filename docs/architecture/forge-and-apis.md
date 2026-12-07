# Forge Manifest, Scopes & API Reference (v4.0)

**App ID:** `ari:cloud:ecosystem::app/dea559b2-e6f0-41f6-b50a-a3928c607f86`  
**Runtime:** `nodejs22.x` · **Eligibility:** Runs on Atlassian (zero `permissions.external.fetch` egress)

---

## Manifest Modules (`manifest.yml`)

- **Jira & Confluence UI:** `jira:projectPage` (`risk-radar-dashboard`), `jira:globalPage` (`risk-radar-portfolio` → `static/topology-map/dist`), `jira:issuePanel` (`risk-radar-issue-panel`), `jira:dashboardGadget` (`risk-radar-gadget`), `confluence:contentBylineItem` (`risk-radar-spec-byline`), `confluence:contentAction` (`risk-radar-spec-action`), `macro` (`risk-radar-macro`).
- **Governance & Automation:** `jira:workflowValidator` (`risk-radar-gate-check`), `automation:actionProvider` (`auto-eval-readiness`, `auto-blast-radius`).
- **AI, Rovo & MCP:** `llm` (`risk-radar-llm` / `claude`), `rovo:agent` (`risk-radar-agent` — 7 actions), `rovo:skill` (`release-readiness-gate-skill`), `rovo:mcp` (`risk-radar-mcp` — 7 tools).
- **Triggers:** `avi:jira:updated:issue`, `avi:confluence:updated:page`, daily `nightly-risk-recompute`.

## Granular OAuth Scopes (`permissions.scopes`)

| Scope Category | Scopes Declared |
|---|---|
| **Storage** | `storage:app` |
| **Jira REST v3** | `read:jira-work`, `write:jira-work`, `read:jira-user` |
| **Confluence REST v2** | `read:page:confluence`, `write:page:confluence`, `read:space:confluence`, `read:label:confluence`, `write:label:confluence`, `read:confluence-content.summary` |
| **Teamwork Graph (`asUser`)** | `read:graph:issue:jira`, `read:graph:project:jira`, `read:graph:page:confluence`, `read:graph:space:confluence`, `read:graph:user:atlassian`, `read:graph:team:atlassian` |

## Useful Local & Forge Commands

```bash
npm run build:topology
npm run typecheck
npm run lint
npm test

forge lint --environment staging
forge deploy -e staging
forge deploy -e production
forge eligibility -e production
```
