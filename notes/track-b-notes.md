# Track B Notes — Dashboard UI + Rovo Agent + MCP Tool

## Progress Log

### 2026-12-03 — Day 1 Setup
- [ ] Dashboard resolver returning mock data from `resources/mocks/expected-risks.json`
- [ ] RiskList + RiskCard components rendering in `forge tunnel`
- [ ] UI Kit project sidebar mounts correctly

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
| 2026-12-03 | UI Kit (not Custom UI) | Faster dev, mobile-responsive, no iframe complexity |
| 2026-12-03 | React 18 + TypeScript + @forge/ui | Standard Forge stack |
| 2026-12-03 | Mock-first development | Unblocked from Track A; swap resolver in Week 2 |
| 2026-12-03 | Evidence citations as clickable links | Core "Build with Context" UX — traceable to source |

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

## UI/UX Notes

### Dashboard Layout (Jira Project Sidebar)
```
┌─────────────────────────────────────┐
│ Risk Radar                    [⚙]   │  ← Header with project key
├─────────────────────────────────────┤
│ [Filter ▼] [Severity ▼] [Status ▼]  │  ← Filter bar (sticky)
├─────────────────────────────────────┤
│ 🔴 Critical  ▸ 3                    │  ← Severity summary chips
│ 🟠 High      ▸ 7                    │
│ 🟡 Medium    ▸ 12                   │
│ 🟢 Low       ▸ 5                    │
├─────────────────────────────────────┤
│ ┌─────────────────────────────────┐ │
│ │ 🔴 Deployment drift detected    │ │  ← RiskCard (expanded)
│ │ PROJ-456 → PROD v2.1 ≠ v2.3     │ │
│ │ ▸ Evidence:                     │ │
│ │   [Jira: PROJ-456]              │ │  ← Clickable links
│ │   [Bitbucket: deploy-789]       │ │
│ │   [Graph: PROJ-456→INFRA-123]   │ │
│ │ [Dismiss] [Acknowledge]         │ │
│ └─────────────────────────────────┘ │
│ ┌─────────────────────────────────┐ │
│ │ 🟠 Stale spec: ARCH-001         │ │  ← RiskCard (collapsed)
│ │ Last updated 45d ago...         │ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ Last computed: 2h ago  [Refresh]    │  ← Footer
└─────────────────────────────────────┘
```

### Component Hierarchy
```
Dashboard (page)
├── Header
├── FilterBar
├── SeveritySummary
├── RiskList (virtualized)
│   └── RiskCard[] (memoized)
│       ├── SeverityBadge
│       ├── Title + Meta
│       ├── EvidenceCitations (expandable)
│       └── ActionButtons (Dismiss, Acknowledge)
└── Footer
```

### State Management
- **Server state**: `useRiskSnapshot` hook → calls resolver → caches with `stale-while-revalidate`
- **Optimistic updates**: `useDismissRisk` → immediate UI → background sync → rollback on error
- **Local state**: Filter selections, expanded risk IDs (URL-synced for shareability)

---

## Rovo Agent Design

### Supported Queries (v1)
| Intent | Example Utterance | Response |
|--------|-------------------|----------|
| Top risks | "What's at risk in PLATFORM?" | Top 5 by severity×confidence |
| By severity | "Show critical risks for MOBILE" | Filtered list |
| By category | "Any deployment drift?" | Category filter |
| Single risk | "Explain RISK-789" | Detail + all evidence |
| Help | "What can you do?" | Capability list |

### Response Format
```
**Top 5 Risks in PLATFORM** (computed 2h ago)

🔴 **Deployment drift** — PROJ-456
   PROD running v2.1 but Jira fixVersion is v2.3
   📎 [Jira: PROJ-456](url) | [Bitbucket: deploy-789](url)

🟠 **Stale spec** — ARCH-001
   Architecture decision not updated in 45 days while epic active
   📎 [Confluence: ARCH-001](url) | [Jira: PLAT-123](url)

...
```

### Implementation
- Parse intent → map to filter params → call `getRiskSnapshot` → format top N
- Citations: Markdown links (Rovo renders clickable)
- Timeout: 25s max; return partial with "Still computing..." if needed

---

## MCP Tool Design

### Tool Definition
```json
{
  "name": "get_risk_report",
  "description": "Get cross-project risk report for a Jira project",
  "inputSchema": {
    "type": "object",
    "properties": {
      "projectKey": { "type": "string", "description": "Jira project key (e.g., PLATFORM)" },
      "severity": { "type": "string", "enum": ["critical", "high", "medium", "low", "info"] },
      "category": { "type": "string", "enum": ["orphaned_dependency", "stale_spec", "deployment_drift", "missing_runbook", "single_point_of_failure", "blocked_critical_path", "scope_creep", "untested_integration"] },
      "timeframe": { "type": "string", "description": "ISO 8601 duration (e.g., P7D, P30D)" },
      "limit": { "type": "integer", "default": 50, "maximum": 200 }
    },
    "required": ["projectKey"]
  }
}
```

### Response Format
```json
{
  "projectKey": "PLATFORM",
  "computedAt": "2026-12-03T10:00:00Z",
  "summary": { "total": 27, "bySeverity": {...}, "byCategory": {...}, "trend": "stable" },
  "risks": [
    {
      "id": "risk-uuid",
      "title": "Deployment drift detected",
      "category": "deployment_drift",
      "severity": "critical",
      "confidence": 92,
      "evidence": [
        { "type": "jira_issue", "id": "PROJ-456", "title": "Mobile release v2.3", "url": "..." },
        { "type": "bitbucket_deployment", "id": "deploy-789", "title": "PROD v2.1", "url": "..." }
      ],
      "affectedEpics": ["PLAT-123"],
      "affectedProjects": ["PLATFORM", "MOBILE"],
      "status": "open"
    }
  ]
}
```

---

## Code Quality

### Lint/Typecheck Commands
```bash
npm run lint      # eslint src/**/*.tsx src/**/*.ts
npm run typecheck # tsc --noEmit
npm run test:ui   # vitest run src/ui/**/*.test.tsx
```

### Test Coverage Targets
- Components: 80% (focus on RiskCard, FilterBar interactions)
- Hooks: 90% (useRiskSnapshot, useDismissRisk)
- Rovo/MCP functions: 85% (integration-style with mock storage)
- Overall: ≥80%

---

## Next Actions (Priority Order)
1. [ ] Create `resolvers/dashboardResolver.ts` returning mock data
2. [ ] Build `ui/components/RiskCard.tsx` + `RiskList.tsx`
3. [ ] Implement `ui/hooks/useRiskSnapshot.ts` with mock mode
4. [ ] Wire Dashboard page in `manifest.yml` → test in `forge tunnel`
5. [ ] Implement `functions/rovo/agent.ts` with mock data
6. [ ] Implement `functions/mcp/getRiskReport.ts` with mock data
7. [ ] Add dismiss optimistic update flow