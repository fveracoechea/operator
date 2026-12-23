---
'@fveracoechea/operator': major
---

Remove the `adr` Skill. Invoke `domain-modeling` to grant edits under `docs/adr/`, and read the shared ADR guide before writing. Direct and Workflow reviews use the trusted guide from the Operator installation. See [Upgrading to Operator 6](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md#replace-adr-with-domain-modeling) for Skill, guide and Hook setup.

Remove `setup-ts-deep-modules` and add `implement-spec` and `retro`. The scheduled vendor sync now follows `main` for Matt Pocock's skills as well as pstack.

Replace references to `setup-ts-deep-modules` with `deep-modules` for TypeScript module design and testing. Update any explicit skill selections and remove stale installations. See [Upgrading to Operator 6](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-6.md#replace-setup-ts-deep-modules).
