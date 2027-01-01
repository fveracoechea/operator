---
'@fveracoechea/operator': patch
---

Keep bounded, redacted stdout and stderr diagnostics in a private file when a code-review gate fails or times out.
The CLI and OpenCode tool link to the file and identify the commits and project environment needed to rerun the gate.
