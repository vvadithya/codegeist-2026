# Recording notes for VV and Aadit

[Two-speaker script](codegeist-demo.md) · Suggested category **Apps for Software Teams**

## Before recording

1. Use a test tenant with permission to show its data publicly. Start with this preview. It prints the intended scenario without writing anything. Replace the example project keys with projects on your site.

   ```powershell
   node scripts/seed-demo.mjs --dry-run --projects MOBL,PLAT,SECOPS
   ```

2. If those records already exist, reuse them. Otherwise review the [seeder](../scripts/seed-demo.mjs) before running it without `--dry-run` on a disposable site. It uses ATLASSIAN_SITE_URL, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN, writes issues and links, can overwrite a reused demo description and attempts to create a Confluence page. Keep credentials off camera. The first project is Mobile, second gateway, third security. These are example roles, not guaranteed site keys.
3. In Jira verify **gateway blocks checkout** from the actual link labels. Check that the offline queue description mentions the gateway key and has no direct link to it. The seeder’s intended direction alone isn’t proof. Correct the test links if needed. Leave the informal reference unlinked through the final take.
4. Map the real Confluence space under **Rules & Settings**. Sync each project, then Mobile again. Find the ADR by the checkout key. Verify the page text and the result of **Check for spec drift** separately. A new page can contradict a ticket even when its age looks fine.
5. Record the actual keys for checkout, gateway and offline queue. Check the live source, release verdict, score before and after one fix, and the risk containing the best evidence. Use the same account and data throughout. **Demo Scenario** uses separate sample data. Avoid mixing it with live Rovo or MCP results.
6. Prepare the issue pages, portfolio, project dashboard, Confluence page, Rovo and a connected MCP client. Ask the client to call `evaluate_change_risk` with `{"projectKey":"MOBL","branchName":"feat/MOBL-123-checkout"}`, replacing both keys with your actual values. Confirm the evaluated issue, source and result. This checks issue context. It does not inspect a Git diff or enforce a merge.
7. Rehearse up to the task confirmation. Record the real write once. Open the issue using the key in the success message. Verify the evidence links. A separate Jira issue link can fail independently of task creation.

## Alternate takes

Use only lines that match the screen. Keep the opening question and the final answer connected.

| What you actually see | What to say or show |
| --- | --- |
| No unlinked reference | Open the two linked issues instead. Aadit asks “VV, why’s a gateway ticket on my Mobile release?” VV replies “Open checkout. It’s waiting on our token migration.” Trace that link in Blast Radius. |
| Graph connected, no team returned | VV says “There’s no team listed here. I’ll check the gateway ticket for an owner.” For a Teamwork Graph bonus, capture a real team, goal, workload or ownership finding elsewhere before claiming the integration in the video. |
| Spec check uses fallback or misses the contradiction | Show the comparison label. Aadit says “This check didn’t settle it. I’m going to ask the author about that line.” Never credit a model for something you read yourself. |
| Gateway resolution unavailable | Pick an offered intervention. For example, VV asks “Would assigning an owner be enough?” Aadit reads the actual before and after. If there are no candidates, demonstrate the cited blocker instead. |
| Score stays flat | Aadit says “Same score. Let’s see what else is still open.” Open a remaining risk. Avoid guessing the cause of the flat score. |
| Simulation reaches SHIP | Aadit says “That would get us to Ship. Has anyone actually finished the migration?” VV answers from Jira. Return to the saved verdict. |
| MCP returns WARN or ALLOW | Read the real result and one reason. If no client is connected, cut the scene. A Rovo chat or a local test doesn’t demonstrate a client tool call. |
| Live verdict differs | For CAUTION, say “I’d get the contract confirmed before signing off.” For SHIP, say “The checks pass. I still want that answer on the ticket.” Adjust the Rovo line too. |
| Task creation unavailable | Use **Post Alert** on a test issue and open the posted comment. If neither write works, show the draft and describe it as a draft. |

## Feature inventory

This inventory covers implementation paths in the checkout. Availability depends on deployment, permissions, configuration and source data. The main cut focuses on one decision. Use the rest for the submission description or follow-up questions.

| Area | What the code provides |
| --- | --- |
| [Sources and refresh](../src/functions/ingestion/) | Jira issues, assignments, versions, links and descriptions, mapped Confluence pages, optional Bitbucket deployment data and Teamwork Graph context. Manual project and batch sync, Jira issue and Confluence page update handlers, downstream recomputation and a daily job. The [manifest](../manifest.yml) has no Bitbucket event trigger. Verify access before showing Bitbucket. |
| [Storage](../src/storage/) | Forge-backed source caches, snapshots and history, combined project graph, per-project mappings, rule and gate settings, per-user dismissals and a release ledger. Live, sample and unsynced states vary by interface. |
| [Ten configurable rules](../src/risk/rules/) | R01 orphaned dependency, R02 stale spec or ADR, R03 deployment or release drift, R04 missing runbook, R05 single point of failure, R06 blocked critical path, R07 scope creep, R08 untested integration, R09 team ownership gap, R10 overloaded contributor or threatened goal. |
| [Readiness](../src/risk/readiness.ts) | Active risks reduce 100 by confidence-weighted severity penalties, capped at 35 per category. SHIP needs at least 80 and zero criticals. Otherwise CAUTION needs at least 50 and at most one critical. Everything else is HOLD. Includes blocking counts, reasons and change since the prior score. |
| [Project dashboard](../src/ui/pages/Dashboard.tsx) | Search and filter by severity, category and status. Expand evidence, open sources, acknowledge or dismiss per user, create a mitigation task, post a Jira alert, draft a missing runbook and issue a release passport. Demo toggle, settings and recompute. |
| [Portfolio](../static/topology-map/src/main.tsx) | Interactive project map, linked and inferred dependencies, selection, focus controls, project comparison, blocker and team details, bottlenecks, map previews and link creation. The manifest loads this Custom UI. The older chart-based PortfolioPage has different controls. |
| [Dependency analysis](../src/risk/blastRadius.ts) | Direct and multi-hop impact, affected projects, teams, goals, suggested owners and unlinked dependencies. [Reference extraction](../src/risk/shadowDependencies.ts) scans descriptions, smart links and shared specs. Review the excerpt before creating a real Jira link. |
| [Simulation](../src/risk/simulator.ts) | Resolve or assign an issue, remove an epic from scope, add a runbook or sync a spec on copied inputs. Recompute the verdict, points and cleared risks. Suggested sequences and cross-project impact estimates depend on candidates. The search is heuristic, so avoid promising a globally shortest fix. |
| [Analytics](../src/ui/components/AnalyticsCharts.tsx) | Severity and category charts, score history, readiness factors, affected projects, team counts, trend-based release forecast, pre-mortem with prevention actions and ledger verification. Forecasts are estimates. |
| [Jira issue panel](../src/ui/issuePanel/IssuePanel.tsx) and [gadget](../src/ui/gadget/ReadinessGadget.tsx) | In-issue readiness, impact, cross-project benefit, related risks, evidence, available PR links and actions. Dashboard gadget with project switcher, score, counts, top reasons and navigation. |
| [Confluence](../src/ui/confluence/) | Spec status byline and page action, freshness, ownership, related risks, semantic comparison and appendable updates. Release gate macro with score, suggested fixes and teams. [Publishing](../src/functions/confluence/publishArtifacts.ts) supports runbooks and release passports. [Forge LLM](../src/functions/ai/forgeLlmClient.ts) has rule or template fallbacks. |
| [Rovo](../src/functions/rovo/) | Help, ranked risk answers, single-risk lookup and citations, readiness, blast radius, simulated fixes, spec audit, mitigation tasks and passport or runbook publishing. A reusable [release gate skill](../src/skills/release-readiness-gate/SKILL.md) is registered. |
| [MCP](../manifest.yml) | Seven tools — list_monitored_projects, get_risk_report, get_release_readiness, analyze_blast_radius, simulate_path_to_green, evaluate_change_risk and create_mitigation_task. Includes structured filtering, branch-key evaluation and suggested next steps. A [client skill](../skills/risk-radar-release-gate/SKILL.md) is also supplied. |
| [Workflow](../src/functions/validators/releaseGateValidator.ts) and [Automation](../src/functions/automation/evaluateReleaseGate.ts) | Configured Jira transitions can check verdict and minimum score, with an audited override label. Automation actions evaluate readiness and blast radius. [Hash-linked ledger](../src/storage/releaseLedger.ts) records overrides and passports. It is separate from MCP advice. |

## Direction and research

- **Open on the discrepancy.** [Devpost’s demo guide](https://info.devpost.com/blog/6-tips-for-making-a-hackathon-demo-video) recommends showing the product early and matching narration to the screen. The first question gives the judge something specific to look for. Use one restrained zoom on the issue key.
- **Leave room for the product.** [Decision Memory](https://www.youtube.com/watch?v=HvDUz2l6HQY) opens with title and problem slides. Around 0:15, a browser prompt, cookie notice and large lower caption compete with Confluence. Clear notifications and crop browser chrome. [Incident Lens](https://www.youtube.com/watch?v=gd6jnSNqpjM) shows six tool cards together around 1:17. When player captions are enabled, two subtitle tracks overlap. Upload one corrected caption track and show one tool result at readable size.
- **Take the useful part of earlier demos.** [Pipeline Forms (2024)](https://www.youtube.com/watch?v=HQ0ATDkeLWM) opens on a physical office scene. Here the screen itself sets the scene. The [Test Case Architect (2025) description](https://www.youtube.com/watch?v=O2Z8y2eRgxM) follows a requirement into actual test cases. Borrow that clear input and output. The [NexusTwin (2026) description](https://www.youtube.com/watch?v=9xYdDPa3ROs) lists ten capabilities. Keep that level of detail in writing. These observations concern presentation, not how anyone produced their footage.
- **Read it together.** [Pangram’s writing analysis](https://www.pangram.com/signs-of-ai-writing) and [Proofed’s editing checklist](https://proofed.com/knowledge-hub/ai-editing-checklist-how-to-spot-and-fix-ai-writing-patterns/) informed the edit. Cut vague superlatives, repeated sentence patterns, stock transitions and slogan endings. Let each person paraphrase. Record the screen first, talk through it together and leave a beat when a result changes. If a line races the cursor, shorten it. Avoid speeding up voices.
- **Check the export.** The [2026 rules](https://codegeist2026.devpost.com/rules) give equal weight to implementation, design, impact, innovation and presentation. The question, missing link, recalculation, real tool response and saved task give judges evidence across those criteria. Show each bonus integration you claim. Use English, original or permitted materials, no unlicensed music or third-party marks, and remove sensitive data. Keep the export under five minutes, publish it **publicly on YouTube** and check playback signed out. Supply the installation link, setup instructions and any bonus evidence separately as required by [Codegeist](https://codegeist2026.devpost.com/).
