# Architecture

Judge where the functionality landed before you judge any line.
A change can obey every line rule and still put the use case in the wrong module.
The `deep-modules` skill and the `codebase-design` skill hold the words used here: module, interface, implementation, seam, depth and the deletion test.

## Name the use case the change delivers, then the module that owns it

Say in one sentence what use case the diff ships, then name the module whose interface delivers it.
When you cannot say that sentence, the change has no owner, and each later change to the use case must find all of its parts again.
Evidence: one use case spreads across files in two or more modules, and no single module's interface states it.
Not a finding: a change that grows one module's implementation for a use case that the module already delivers.
Strength: opinion

## Read a new helper file as a module that nobody named

A new `utils`, `helpers`, `lib` or `shared` file is a module whose name nobody chose, and a function added to one of those files is the same thing.
When a second caller wants the behaviour, the answer is the capability that owns it, not a function they both import.
Evidence: the diff adds a function to a helper file, or gives a helper function a second caller in place of the capability that owns the behaviour.
Not a finding: a second caller that reaches the behaviour through the interface object of the module that owns it.
Strength: opinion

## Write a one-line expression inline where it is used

A one-line helper hides one line behind a name that the reader must look up.
Such helpers multiply, and two of them soon do the same thing under two names.
Evidence: the diff adds a function whose body is one expression, and it has one or two callers.
Not a finding: a one-line function that names a domain rule, such as `isOverdue`, and has callers in more than one file.
Strength: opinion

## Name a folder for the capability it delivers, not for a technical layer

A folder carries the name of the capability it delivers, such as `invoices` or `auth`.
A folder named for a layer, such as `hooks`, `services`, `server` or `api`, splits one use case across every layer folder and loses its locality.
In an isomorphic framework the server and client seam is per file, so a `server` folder is the wrong axis too.
Evidence: the diff adds a folder whose name is a layer, and one use case lands in two of them.
Not a finding: a layer name that the framework itself requires, such as `routes` in a file-based router.
Strength: principle

## Count what the diff adds to a module's interface

Each member of a module's interface object is a fact that every future caller must learn.
A member that repeats another with one input fixed, such as `listUnpaid` and `listOverdue` beside `list`, adds a fact and hides nothing.
One member that takes the variant as input keeps the count, and the next variant costs a caller nothing new to learn.
Evidence: the diff adds interface members that each repeat another member with one input fixed, where one member that takes that input would do.
Not a finding: members that deliver different use cases, or implementation that grows behind an interface that did not change.
Strength: opinion

## Ship the finished use case from the module that owns it

A capability module ships the finished use case: the state rules, the link policy and the UI together.
A caller that wires the parts holds the module's state switches, so every caller repeats the wiring and the seam is in the wrong place.
Evidence: the diff adds a caller that imports a provider, a hook and the parts from one module, and arranges them itself.
Not a finding: a design system component whose parts are its public interface.
Strength: principle

## Apply the deletion test to new machinery

Imagine that the new file is deleted.
Complexity that comes back in each caller earned its place. Complexity that vanishes did not, because the file only passed its arguments through.
Evidence: the new file forwards what it receives, or groups existing exports under one name, and no caller knows less than before.
Not a finding: a file whose deletion puts the same rule back into each of its callers.
Strength: opinion

## Keep one implementation of a shared policy

When a link and an imperative action do one job, both call one implementation of its policy.
Search preservation, push or replace, scroll behaviour and current-item rules written twice give two answers, and both copies typecheck.
Evidence: the diff writes a policy again that a function in the codebase already applies, for example a second way to build the same URL with its search params.
Not a finding: two code paths that look alike and answer different questions.
Strength: principle

## Delete the old update path when the new one lands

Two paths that update the same state drift, and each fix lands in only one of them.
Evidence: the diff adds a new way to update some state, and the old way stays with callers or with no callers.
Not a finding: an old path kept behind a flag for a staged rollout, with a ticket that removes it.
Strength: opinion

## Import from the file that defines the code, not through a barrel

A barrel file re-exports other files, so a reader cannot see the real dependency, and a bundler may load more than the caller uses.
Evidence: the diff adds an `index.ts` that only re-exports, or an import through such a file.
Not a finding: a module's entry file that holds its interface object, which `operator/module-entry-imports` requires.
Strength: opinion

## Build from the use case down

Name the interface and write the line the caller will contain first, then the implementation behind it.
Code written from the bottom up produces helpers and exports that no module owns, and no caller asked for.
Evidence: the diff adds exported functions or types that no caller in the diff or the codebase uses yet.
Not a finding: a public package API that the pull request documents for callers outside the repository.
Strength: opinion

## Render one concept one way across the app

One concept, such as a status, an amount or a person's name, has one rendering, app-wide.
Two files that agree on a signature and disagree on the answer typecheck, and the user sees two answers for one fact.
Evidence: the diff formats or renders a concept that a function or component in the codebase already renders, and the two give different output.
Not a finding: a second rendering for a different context, such as a compact table cell beside a detail page, that both come from one function.
Strength: opinion

## Mark server-only and generated code in its name

Server-only code carries a `$` prefix, and a generated file carries `.generated.ts` or lives in a `generated` folder.
The name shows where the code runs and where it came from at the call site, so nobody imports server code into the client or hand-edits generated code.
Evidence: the diff adds a server-only function with no `$` prefix, or a generated file with neither the suffix nor the folder.
Not a finding: a function that runs on both the server and the client.
Strength: opinion

## Keep local development the same for the whole team

Local development scales to the whole team with no machine-specific hacks, and connects to real tenant environments instead of running the full stack.
A setup that works on one machine, or that needs every service running, fails the next person who clones the repository.
Evidence: the diff adds an absolute path, a user name or a machine-specific value to a dev script or config, or adds a local copy of a backend service to run in development.
Not a finding: a value that each developer sets in an ignored local env file, read through the app's env schema.
Strength: opinion

## Declare the interface object directly

A factory whose arguments are all static imports exists only for a test. Declare the object directly, and fake at the module boundary.
No lint rule reports it, because a `create*` name alone does not make a factory needless, and an Effect service's `make` is a real constructor.
Evidence: the diff adds a function that builds a module's interface object from arguments that every caller fills with the same static imports.
Not a finding: a function whose arguments are runtime values, such as the session of one request.
Strength: opinion
