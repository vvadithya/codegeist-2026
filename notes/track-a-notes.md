# Track A Notes — Ingestion + Risk Engine + Storage

## Progress Log

### 2026-12-03 — Day 1 Setup
- [ ] Repository initialized with Forge app
- [ ] Directory structure created per `parallel-split.md`
- [ ] Mock fixtures created in `resources/mocks/`
- [ ] First risk rule (R03_deploymentDrift) implemented and tested

### 2026-12-04 — Day 2
- [ ] 
- [ ] 

### 2026-12-05 — Day 3
- [ ] 
- [ ] 

---

## Decisions

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-12-03 | Use Vitest for unit tests | Fast, TypeScript-native, Forge-compatible |
| 2026-12-03 | Pure TS risk engine (no Forge deps) | Testable, portable, no tunnel needed for unit tests |
| 2026-12-03 | Entity storage for snapshots | Queryable, supports pagination, TTL via scheduled cleanup |

---

## Blockers

| Date | Blocker | Status | Resolution |
|------|---------|--------|------------|
|  |  |  |  |

---

## Discoveries

| Date | Discovery | Impact |
|------|-----------|--------|
|  |  |  |

---

## API/Integration Notes

### Teamwork Graph
- Endpoint: `https://api.atlassian.com/ex/graphql`
- Auth: Forge `fetch` with `asApp` (no user context needed)
- Query: `query($projectKeys: [String!]!) { dependencyEdges(filter: {projectKeys: $projectKeys}) { ... } }`
- Rate limit: 100 req/min (observed) — implement backoff

### Jira Webhooks
- `jira:issue_updated` fires on ALL field changes → filter to `status`, `fixVersions`, `assignee`, `customfield_*`
- Dedupe key: `webhookEvent` + `issue.id` + `timestamp`
- Payload includes `changelog` — parse for relevant field transitions

### Confluence Webhooks
- `confluence:page_updated` fires on version increment
- Need to fetch full page for labels/excerpt (webhook has minimal data)
- Filter to spaces with `adr`, `spec`, `runbook` labels

### Bitbucket Webhooks
- `bitbucket:deployment_created` + `deployment_updated`
- Deployment object includes `environment.name`, `version.name`, `state.name`
- Map repository → Jira project via naming convention or config

---

## Code Quality

### Lint/Typecheck Commands
```bash
npm run lint      # eslint src/**/*.ts
npm run typecheck # tsc --noEmit
npm run test      # vitest run
```

### Test Coverage Targets
- Risk rules: 100% (each rule = pure function)
- Ingestion normalizers: 90%
- Storage layer: 80% (integration-style)
- Overall: ≥85%

---

## Next Actions (Priority Order)
1. [ ] Create `src/types/risk.ts` + `src/types/ingestion.ts`
2. [ ] Implement `R03_deploymentDrift.ts` with Vitest
3. [ ] Create `resources/mocks/bitbucket-deployments.json`
4. [ ] Implement `bitbucketDeployment.ts` webhook handler
5. [ ] Implement `storage/riskSnapshots.ts` entity wrapper
6. [ ] Implement `risk/computeSnapshot.ts` orchestrator
7. [ ] Implement `triggers/nightlyRiskRecompute.ts`