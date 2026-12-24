---
'@fveracoechea/operator': patch
---

Claude Code grants ADR editing only after the authoring Skill succeeds in the current session.
Update the `adr-gate` settings wherever you registered it: change the `PreToolUse` matcher from `Skill|Write|Edit|MultiEdit|NotebookEdit` to `Write|Edit|MultiEdit|NotebookEdit`, add a `PostToolUse` group with matcher `Skill` and command `operator claude-hooks adr-gate`, and keep the `SessionEnd` group without a matcher.
Run `operator claude-hooks list` for the settings fragment. OpenCode needs no configuration change.
