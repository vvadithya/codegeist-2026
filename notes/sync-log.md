# Sync Log — Contract Updates, Scope Cuts & Daily Check-ins

## Format
Each entry: `## YYYY-MM-DD — Track X — [Status|Blocker|Decision|Handoff|Contract]`

---

## 2026-12-03 — Track A — Status
**Setup Complete**
- Repository initialized with `resources/`, `notes/`, `src/`
- All planning artifacts created per prompt
- Mock fixtures directory created: `resources/mocks/`
- First action: Implement `src/types/risk.ts` + `R03_deploymentDrift.ts`

## 2026-12-03 — Track B — Status
**Setup Complete**
- Repository initialized
- Planning artifacts reviewed
- First action: Create `resolvers/dashboardResolver.ts` with mock data from `resources/mocks/expected-risks.json`

## 2026-12-03 — Both — Contract
**Shared Types Frozen (v1)**
- `src/types/risk.ts` → `Risk`, `RiskEvidence`, `RiskSeverity`, `RiskCategory`, `RiskSnapshot`, `RiskSummary`
- `src/types/ingestion.ts` → `JiraEpic`, `ConfluencePage`, `BitbucketDeployment`, `GraphDependencyEdge`
- Track A owns; Track B consumes. Changes require PR review.

## 2026-12-03 — Both — Contract
**Mock Data Contract**
- `resources/mocks/expected-risks.json` = Golden master for Track B development
- Track A updates when rules change; notifies via this log
- Track B develops against mock; swaps to live resolver at CP2 (Week 2)

## 2026-12-03 — Both — Decision
**Scope Cuts Pre-Agreed** (from `parallel-split.md`)
- ❌ Real-time WebSocket updates
- ❌ Multi-project dashboard view
- ❌ Historical trend charts
- ❌ Slack/Teams notifications
- ❌ Custom rule builder UI
- ✅ Focus: Dashboard + Rovo Agent + MCP Tool + 8 risk rules

## 2026-12-03 — Both — Decision
**Category: Apps for Software Teams**
- Primary category selected for maximum bonus track alignment
- Target: 1st place ($15k) + Rovo Agent ($1.5k) + Teamwork Graph ($1.5k) + MCP ($1.5k) = $19.5k upside

## 2026-12-03 — Both — Decision
**Bonus Tracks Targeted**
1. Best Agents (Rovo) — Core to concept
2. Best Apps with Teamwork Graph Integration — Native data source
3. Best App with Atlassian MCP — Trivial exposure of risk engine
4. Best Marketplace Published App — Post-hackathon

## 2026-12-03 — Track A — Handoff
**Mock Fixtures Ready for Track B**
- `resources/mocks/expected-risks.json` created with 15 sample risks across 3 projects
- Covers all 8 categories, all 5 severities, varied evidence types
- Track B can start dashboard development immediately

## 2026-12-03 — Track B — Handoff
**Resolver Contract Defined**
- `dashboardResolver(context)` returns `{ risks: Risk[], summary: RiskSummary, computedAt: string }`
- Context includes `projectKey` from Jira project sidebar
- Track A will implement live storage read by CP2

---

## Template for Future Entries

### Status Update
```markdown
## YYYY-MM-DD — Track X — Status
**What's Done**
- 
- 

**In Progress**
- 
- 

**Next**
- 
- 
```

### Blocker
```markdown
## YYYY-MM-DD — Track X — Blocker
**Blocker**
- Description of what's blocked

**Impact**
- What can't proceed

**Proposed Resolution**
- Options being considered

**Need from Other Track**
- Specific ask (if any)
```

### Decision
```markdown
## YYYY-MM-DD — Track X — Decision
**Decision**
- What was decided

**Rationale**
- Why

**Alternatives Considered**
- 
```

### Contract Change
```markdown
## YYYY-MM-DD — Track X — Contract
**Change**
- File/interface modified

**Impact on Other Track**
- What they need to update

**Migration Path**
- How to adopt (deprecation timeline if breaking)
```

### Handoff
```markdown
## YYYY-MM-DD — Track X — Handoff
**Delivered**
- What was completed

**Location**
- File paths / branch

**Consumer Action**
- What other track should do next
```

---

## Integration Checkpoints (from `parallel-split.md`)

| Checkpoint | Target Date | Status | Notes |
|------------|-------------|--------|-------|
| CP1: Contract Freeze | End of Week 1 (Dec 5) | ⏳ | Types + mocks stable |
| CP2: Live Data Swap | Start of Week 2 (Dec 8) | ⏳ | Track B resolver → live storage |
| CP3: End-to-End Demo | Mid Week 2 (Dec 10) | ⏳ | Full flow working |
| CP4: Polish Freeze | End of Week 2 (Dec 12) | ⏳ | No new features |
| CP5: Submission | Dec 21 | ⏳ | All deliverables ready |

---

## Risk Register Updates

| Risk | Track | Status | Mitigation Progress |
|------|-------|--------|---------------------|
| Teamwork Graph API unavailable | A | ⏳ Monitoring | Mock edges ready; document limitation |
| Rovo Agent API not GA | B | ⏳ Monitoring | Function-first; thin wrapper |
| Forge storage limits | A | ✅ Mitigated | Entity per project; 30d TTL |
| Manifest merge conflicts | Both | ✅ Mitigated | Track A owns modules; Track B owns resources |
| Demo data sparsity | Both | ✅ Mitigated | 3 projects, 20 epics, 50 risks seeded |

---

## Daily Standup Template (Copy for each day)

```markdown
## YYYY-MM-DD — Track A — Status
**Done Yesterday**
- 
**Today**
- 
**Blockers**
- 

## YYYY-MM-DD — Track B — Status
**Done Yesterday**
- 
**Today**
- 
**Blockers**
- 
```