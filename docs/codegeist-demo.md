# Cross-Project Risk Radar | Codegeist 2026

**Recording script · Aadit and VV · 4:23 target · Apps for Software Teams**

Aadit is making the call on Mobile’s release. VV is checking the gateway work it depends on. Record it like a screen share between the two of you, with one short cut to camera. Only the lines with names are spoken.

This take uses the [three-project checkout scenario](../scripts/seed-demo.mjs) on a test site. It assumes a live Mobile HOLD, a visible gateway dependency and a simulation that leaves work outstanding. Check those first using the [recording notes](codegeist-demo-notes.md). Use the actual project keys, scores and results from your recording.

## 0:00–0:20 · The line we missed

*Start in Jira on Offline Queue \& Biometric Refresh. Highlight the gateway key in the sentence beginning “Depends on”. Show the linked issues, then cut directly to the same excerpt in Risk Radar’s Unlinked dependencies.*

**Aadit:** VV, were you expecting to see the gateway ticket down here?

**VV:** Yeah. Where’d you find it?

**Aadit:** Up here. Somebody typed it into the description. If I’m checking the links before we ship Mobile, I miss that.

**VV:** And we’re still working on the gateway.

## 0:20–0:38 · Meet the builders

*Cut to both of you in one eye-level shot. Look into the lens as you speak. Put your first names under each of you for the first few seconds. Keep the whole introduction in one take.*

**Aadit:** Hi, I’m Aadit.

**VV:** I’m VV and we're recording this from our dorm here at NIT Warangal. We built Cross-Project Risk Radar on Atlassian Forge.

**Aadit:** It helps release leads see what’s holding up a launch across Jira projects. In our case, if the gateway team needs another week, can we still ship Mobile on Friday?

## 0:38–1:06 · Follow the reference

*Cut straight back to the same excerpt in Risk Radar. Keep the issue key visible. Open the original gateway issue in a prepared tab and show its status and assignee.*

**Aadit:** Let’s start with that gateway ticket. See how Risk Radar pulled out the whole sentence around the issue key?

**VV:** I’d still read it. Sometimes you mention another issue because you’ve already worked around it.

**Aadit:** Right. This one says we need the new token contract before the offline queue can ship.

## 1:06–1:33 · Who else is waiting?

*Open Risk Radar Portfolio \& Topology. Select the gateway project on the Dependency map. In Jira’s Risk Radar → Blast Radius, select the gateway issue under Issue to inspect. Stop on the downstream list.*

**VV:** Look at checkout. That’s a separate piece of work, and it’s waiting on the same migration. If the gateway slips, I’ve got two conversations to have with Mobile.

**Aadit:** Who would you call on the other side?

**VV:** Here’s the team that comes back from Atlassian’s Teamwork Graph. I’d start with them and ask who’s taking the migration.

*Show a real team beside the dependency. If there’s no team data, use the alternative in the notes.*

## 1:33–2:00 · Check the spec

*Switch to the checkout architecture decision in Confluence. Highlight the sentence that says the migration isn’t required. Open Risk Radar Spec Status → Check for spec drift. Cut the wait. Keep the source and comparison label legible.*

**Aadit:** Hang on. The checkout spec says we can keep using the old keys. It actually says we don’t need the gateway migration for this release.

**VV:** That would change the call. Let’s check it against the Jira work.

**Aadit:** I’d take that sentence back to whoever owns the spec. Until they confirm it, I’m keeping the dependency in the plan.

## 2:00–2:33 · Try the fix

*In the Mobile project, show the live verdict. In Blast Radius → Simulate fixes, select the gateway resolution if offered. Otherwise use the matching option you rehearsed. Hold Before and Simulated together for three seconds.*

**VV:** Suppose I finish the migration today. Can you ship?

**Aadit:** Let’s try it. I’ll tick “Resolve blocker”.

**VV:** That reruns our rules on a copy of the project data. Each risk costs points based on severity and confidence. Say ten tickets miss the same release date. We cap that whole category at thirty-five points.

**Aadit:** That takes us from \[before] to \[after]. Still short. Version two point four’s overdue, and it’s still open.

*Show the overdue version risk and its evidence. Keep the live verdict distinct from the preview.*

## 2:33–3:02 · Ask for the evidence

*Open the Risk Radar agent in Rovo. Send “Can we ship MOBL right now? Show the blockers with Jira links.” Pause on the answer, then open one citation. Use the actual project key.*

**Aadit:** If I’m walking into a release meeting, this is probably where I’d start. I’ll ask Rovo if we can ship Mobile right now.

**VV:** It’s looking at the saved project results. That fix you just tried was local to the simulation.

**Aadit:** There’s the hold. And I can open the issue it’s citing. Here’s the actual ticket I’d bring to the meeting.

## 3:02–3:27 · Check the branch

*VV shares a connected MCP client. Show the actual call to evaluate\_change\_risk with the checkout branch, then enlarge the returned issue key and gateVerdict. Hide unrelated files, account details and tokens.*

**VV:** I can check this from my editor too. I’ll pass my branch name to Risk Radar through Atlassian’s MCP server. The checkout issue key’s in there.

**Aadit:** Did that pick up the right ticket?

**VV:** Yeah, there’s checkout. And it’s recommending I block the merge. I’ll leave the branch open until we’ve sorted out the gateway.

## 3:27–4:04 · Leave someone a useful ticket

*Back in Risk Register, find the checkout dependency risk. Show evidence → Create Task. Replace the summary with “Confirm whether Mobile 2.4 needs the gateway migration”. Click Create Jira Task once. Open the new Jira issue and follow one evidence link.*

**Aadit:** I could put “check with Platform” in the meeting notes. By tomorrow I’d have to go looking for that paragraph all over again.

**VV:** Can you put the question on the ticket? Specifically, do we need the new contract for two point four?

**Aadit:** Yep. I’ll create it from this risk. That brings the evidence over with it.

*Let the new issue key appear. Give the viewer time to read the summary.*

**VV:** Okay, I’ve got it. And that link takes me straight back to the work we were looking at.

## 4:04–4:23 · Make the call

*Return to the live Mobile verdict. End on the new task beside the original sentence. Leave two seconds of quiet.*

**VV:** What are you telling the release team?

**Aadit:** Hold Mobile for now. I’ll get the release date corrected. Can you check with Platform whether we still need that migration?

**VV:** Yeah. I’ll put their answer on this ticket.

