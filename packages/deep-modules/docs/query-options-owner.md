# deep-modules/query-options-owner

Expose `queryOptions` and `mutationOptions` separately on the application interface.
Both groups come from the feature's own `query-options` group, which owns query keys, cache policy and invalidation knowledge.
The group starts as `query-options.ts` beside the entry and exports both groups.
It becomes `query-options/main.ts` when it gains a second file. Exactly those two paths own the groups.

```ts
// movie/main.ts
import { queryOptions, mutationOptions } from "./query-options";

export const Movie = {
  queryOptions,
  mutationOptions,
};
```

Named imports, renamed imports, namespace properties, syntax wrappers and immutable local aliases keep their source file.
The folder form uses the configured object entry names, such as `query-options/interface.tsx`.
Exposing only one group is valid.

## Findings

Each exposed group is checked on its own.
The rule reports a group written as an inline object, or as a local object alias.
It reports a group imported from any other file, such as `./mutation-options`, `./reads/options`, a sub-module's object, another feature or a package.
It also reports a group imported from a private file of the folder form, such as `./query-options/keys`.
Move the group into the feature's `query-options.ts`, or into `query-options/main.ts` once that group is a folder.
The rule applies to the exported objects of top-level application entries, not to every object with matching property names.

## Analysis limits

Passing this rule does not prove runtime invalidation correctness.
Review and behavior tests must check which reads a mutation invalidates, callback behavior and cache lifetimes.

The rule follows static local bindings and literal property names.
Opaque calls, parameters, runtime-computed properties, mutable aliases and unresolved values have unknown provenance.
Unknown provenance does not receive a speculative finding.
Opaque spreads or computed keys can override earlier properties, so those earlier properties no longer establish provenance.
Binding and member-alias cycles terminate without guessing an owner.
The rule does not inspect the group file's construction or follow re-export chains.

Enable this rule with the recommended configuration or set `deep-modules/query-options-owner` to `"error"`.
