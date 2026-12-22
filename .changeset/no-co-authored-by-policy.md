---
'@fveracoechea/operator': minor
---

Add the `no-co-authored-by` Policy: the Claude Code Hook of that name and the OpenCode Plugin deny a `git commit` whose message carries a Co-authored-by trailer, read from `-m`, `--trailer`, a heredoc, or a `-F` message file. Turn it off in OpenCode with `options.disable: ["no-co-authored-by"]`.
