---
'@fveracoechea/operator': patch
---

Mutation testing no longer hangs on a machine with no IPv6, such as a Claude Code cloud session: Stryker's logging server now listens on 127.0.0.1 instead of `::`.
