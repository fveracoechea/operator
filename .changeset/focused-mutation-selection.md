---
'@fveracoechea/operator': major
---

Focus `operator mutate` and code-review Mutation Testing on decisions, arithmetic and block removal by default. An existing command can now exit 0 instead of 2 when only mutants outside the focused selection survived.

To retain the previous mutation selection, merge this into `package.json`:

```json
{
  "operator": {
    "mutate": {
      "selection": "broad"
    }
  }
}
```

For code review, upgrade Operator first, then merge this into `.github/agent-review.json` on the base branch:

```json
{
  "mutation-selection": "broad"
}
```

Keep any existing mutation and enforcement settings when merging these keys.
