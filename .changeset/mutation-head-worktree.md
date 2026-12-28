---
'@fveracoechea/operator': patch
---

`code-review --pr` outside CI runs mutation testing on the pull request's head worktree, not on the developer's checkout, so it no longer mutates and reports code that `main` gained after the pull request's base. Each shard installs into that worktree with `mutation-install` first, so a rerun after an interrupted run still has its dependencies.
