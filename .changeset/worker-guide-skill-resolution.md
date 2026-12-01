---
"@fveracoechea/operator": patch
---

Fix `operator ready` after a fresh `operator install --opencode --claude`, which reported `guide_skill_unresolved` blockers for `handoff` and `resolving-merge-conflicts`.
The PR feedback guide no longer requires `resolving-merge-conflicts`, which the upstream catalog removed, and gives plain conflict guidance instead.
Research, prototype, review, and PR feedback briefs now give the absolute path of the installed `handoff` skill, and the guides read it from the brief.
Readiness now checks the same `handoff` file that the brief names, which on OpenCode is in `~/.agents/skills`.
A launch recorded before this release keeps its earlier brief without the `handoff` path; replace that worker to get the path.
