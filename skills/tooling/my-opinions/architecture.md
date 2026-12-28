# Architecture

## Shape an application interface object as module-shape.md says

For application interface objects, constant exports and functional implementations, use [module-shape.md](../deep-modules/module-shape.md).
Evidence: the diff adds an application interface object, a constant export or a functional implementation in a shape that `module-shape.md` does not give.
Not a finding: an internal object or namespace interface, which `sub-modules.md` covers.
Strength: opinion

## Shape an internal interface as sub-modules.md says

For internal object or namespace interfaces, use [sub-modules.md](../deep-modules/sub-modules.md).
Evidence: the diff adds an internal object or namespace interface in a shape that `sub-modules.md` does not give.
Not a finding: an application interface object, which `module-shape.md` covers.
Strength: opinion

## Name a folder for the capability it delivers, not for a technical layer

Structure top-level modules by feature or capability, never by technical layer. A `server/` folder is the wrong axis in an isomorphic framework. The server-client seam is per file.
Evidence: the diff adds a folder whose name is a layer, such as `hooks`, `services`, `server` or `api`, and one use case lands in two of them.
Not a finding: a layer name that the framework itself requires, such as `routes` in a file-based router.
Strength: principle

## Name a feature module with a glossary term

Use the strategic half of Domain-Driven Design. The glossary is the ubiquitous language, a feature module's folder name is a glossary term, and a capability is a generic subdomain listed in config. A module that is neither has no owner who speaks for it.
Evidence: the diff adds a top-level module whose folder name is neither a glossary term nor a capability listed in config.
Not a finding: a sub-module inside a feature module, or a new module whose term the diff adds to the glossary.
Strength: opinion

## Make a bounded context one app or workspace package

A bounded context is one app or workspace package, with its own glossary, ADRs and modules. Contexts meet only through package exports. A context nested under `src/modules/` mixes the context seam with the sub-module seam.
Evidence: the diff nests a second context, with its own glossary or ADRs, under `src/modules/`, or imports another context's files past its package exports.
Not a finding: an import of another package through its exports.
Strength: opinion

## Adopt a tactical DDD pattern only when its trigger holds

Adopt a tactical DDD pattern only when its trigger holds. A Repository waits for a real store, an Aggregate for an invariant across several records, and a Domain Event for a second module that reacts to a fact the writer must not know. Layer folders such as `domain/` or `infrastructure/` never earn a place.
Evidence: the diff adds a Repository with no real store behind it, an Aggregate with no invariant across records, a Domain Event with no second module that reacts to it, or a `domain/` or `infrastructure/` folder.
Not a finding: a tactical pattern whose trigger the diff or the codebase shows.
Strength: opinion

## Inject dependencies the way the code's own model does

Inject dependencies the way the code's own model does. In Effect, that is services and Layers. In plain TypeScript, it is imports and function arguments, and a container is a framework nobody asked for.
Evidence: the diff adds a dependency injection container to plain TypeScript code, or passes dependencies by hand in code that uses Effect services and Layers.
Not a finding: a function argument that carries a runtime value, such as the session of one request.
Strength: opinion

## Write steps with strict transitions as a state machine

Steps with several states and strict transitions are a state machine: tagged states and events, with one pure transition that matches states exhaustively. That puts the order in one place for both a UI reducer and a server workflow. See the state-machine section of [effect.md](../deep-modules/effect.md#step-a-lifecycle-with-an-exhaustive-nested-match-in-a-private-machinets) in `deep-modules`.
Evidence: the diff encodes a lifecycle with strict transitions as independent flags, or spreads its transition policy across callers.
Not a finding: two states that one boolean holds with no transition rule.
Strength: opinion

## Read every CI difference as an explicit input

A script that runs in CI and locally reads every difference as an explicit input, never a CI environment variable. The same script then runs unchanged in any later host.
Evidence: the diff reads a CI environment variable, such as `CI` or a `GITHUB_*` variable, in a script that also runs locally.
Not a finding: a workflow that passes the value to the script as a flag or an argument.
Strength: opinion

## Ship the finished use case from the module that owns it

A capability module ships a finished use case, not parts. It owns the state rules, the link policy, and the UI together, and a caller that assembles parts holds the module's state switches.
Evidence: the diff adds a caller that imports a provider, a hook and the parts from one module, and arranges them itself.
Not a finding: a design system component whose parts are its public interface.
Strength: principle

## Count what the diff adds to a module's interface

Each member of an interface object is a fact every caller must learn. A member that repeats another with one input fixed, such as `listOverdue` beside `list`, adds a fact and hides nothing, so the variant is an input of the one member.
Evidence: the diff adds interface members that each repeat another member with one input fixed, where one member that takes that input would do.
Not a finding: members that deliver different use cases, or implementation that grows behind an interface that did not change.
Strength: opinion

## Keep feature policy with the feature that owns it

Keep feature policy with the feature or capability that owns it. A second caller does not make that policy ownerless.
Evidence: the diff moves a feature's policy to a shared or helper file because a second caller wants it.
Not a finding: a second caller that reaches the policy through the interface of the feature that owns it.
Strength: opinion

## Write a one-line expression inline where it is used

Inline a one-line expression used once unless its name captures a tested domain rule. Otherwise, the extra lookup buys no meaning.
Evidence: the diff adds a function whose body is one expression, and it has one caller.
Not a finding: a one-line function whose name captures a tested domain rule, such as `isOverdue`.
Strength: opinion

## Build from the use case down

Build from the use case down. Name the interface and write the call site first, because code written from the bottom up produces helpers that no module owns.
Evidence: the diff adds exported functions or types that no caller in the diff or the codebase uses yet.
Not a finding: a public package API that the pull request documents for callers outside the repository.
Strength: opinion

## Keep one implementation of a shared policy

Shared policy lives in one implementation that the link and the imperative action both call. Search preservation, push or replace, scroll behaviour, and current-item resolution written twice answer differently.
Evidence: the diff writes a policy again that a function in the codebase already applies, for example a second way to build the same URL with its search params.
Not a finding: two code paths that look alike and answer different questions.
Strength: principle

## Apply the deletion test to new machinery

Membership passes the deletion test. Machinery whose deletion costs nothing is not ported.
Evidence: the new file forwards what it receives, or groups existing exports under one name, and no caller knows less than before.
Not a finding: a file whose deletion puts the same rule back into each of its callers.
Strength: opinion

## Render one concept one way across the app

One concept, one rendering, app-wide. Two files that agree on a signature and disagree on the answer typecheck perfectly.
Evidence: the diff formats or renders a concept that a function or component in the codebase already renders, and the two give different output.
Not a finding: a second rendering for a different context, such as a compact table cell beside a detail page, where both come from one function.
Strength: opinion

## Delete the old update path when the new one lands

Two update paths drift. Delete the old one when the new one lands.
Evidence: the diff adds a new way to update some state, and the old way stays with callers or with no callers.
Not a finding: an old path kept behind a flag for a staged rollout, with a ticket that removes it.
Strength: opinion

## Mark server-only and generated code in its name

A server function carries a `$` prefix, and a server-only module file ends in `.server.ts`. Generated files carry `.generated.ts` or live in a `generated` folder, so provenance is visible at the call site.
Evidence: the diff adds a server function with no `$` prefix, a server-only module file that does not end in `.server.ts`, or a generated file with neither the suffix nor the folder.
Not a finding: a function that runs on both the server and the client.
Strength: opinion

## Keep local development the same for the whole team

Local development scales to the whole team with no machine-specific hacks, and connects to real tenant environments instead of running the full stack.
Evidence: the diff adds an absolute path, a user name or a machine-specific value to a dev script or config, or adds a local copy of a backend service to run in development.
Not a finding: a value that each developer sets in an ignored local env file, read through the app's env schema.
Strength: opinion
