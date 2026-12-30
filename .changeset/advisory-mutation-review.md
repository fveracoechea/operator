---
'@fveracoechea/operator': minor
---

Set `mutation-enforcement` to `advisory` in `.github/agent-review.json` to report survivors without requesting changes. Mutation testing remains opt-in and strict by default. Incomplete runs still prevent approval.

Review now checks the unit beside a test-only edit. Both review and `operator mutate --since` detect removed assertions.
