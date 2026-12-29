# Data and the server boundary

# Server functions and schemas

For a TanStack Query read backed by Effect in a Start server function, open the installed `deep-modules` skill and read `effect-query-start.md`, "Run Effect reads in a TanStack Start server function."

## Call a server function, not an internal API route

Server functions, not internal API routes. A route exists only for callers outside the bundle.
Evidence: the diff adds an API route that only the app's own code calls.
Not a finding: a route that a third party, a webhook or another app calls.
Strength: opinion

## Give each operation its own named server function

One named server function per operation. Its validator is the browser's allowlist by construction.
Evidence: the diff adds a server function that takes an operation, a path or a method as input and dispatches on it.
Not a finding: one server function with an optional filter for one read.
Strength: principle

## Use one schema library, and generate only schemas from a contract

One schema library per codebase. Generate only schemas from a contract. The generated schema is the only committed projection and is never hand-edited.
Evidence: the diff adds a second schema library, edits a generated schema file by hand, or commits generated types or clients beside the generated schemas.
Not a finding: a schema the app writes for its own input, such as a form, with the codebase's one schema library.
Strength: principle

## Parse at the boundary, then trust the types

Parse at the boundary, trust the types after it. Types flow from handler to call site with no assertion.
Evidence: the diff casts data from a fetch, a server function or storage with `as`, or parses the same data again after the boundary.
Not a finding: a type predicate that checks what it claims.
Strength: principle

## Decode a foreign model once, and return only domain types

A capability that wraps a foreign system decodes its model once and returns only domain types. A wire shape that leaks past it ties every caller to the other system.
Evidence: the diff returns a wire shape of another system from the capability that wraps it, or decodes the same foreign data again in a caller.
Not a finding: a capability that maps the wire shape to a domain type at its edge.
Strength: opinion

## Brand an ID that crosses modules

An ID that crosses modules is a branded type, so one ID never passes for another.
Evidence: the diff passes an ID between modules as a plain `string` or `number`.
Not a finding: an ID that stays inside one module.
Strength: opinion

## Infer types from schemas

Infer types from schemas. A hand-written interface beside a schema is a copy that drifts.
Evidence: the diff adds an interface or type that repeats the fields of a schema in the codebase.
Not a finding: a type for a shape that no schema describes, such as component props.
Strength: opinion

## Validate configuration at startup, with no silent fallback

Validate configuration at startup and fail loudly. No silent fallbacks.
Evidence: the diff gives a configuration field a default, a catch or an optional mark that the code then fills with a guess.
Not a finding: a required field with no default, which fails at startup when it is missing.
Strength: opinion

# Working with a backend team

## Keep app and UX logic in the full-stack app

App and UX logic belongs to the full-stack app, not to backend services, so both teams move in parallel.
Evidence: the diff or its description moves app or UX logic, such as display text or view state, into a backend service, or waits on a backend change for it.
Not a finding: a domain rule that the backend owns, such as billing or permissions.
Strength: opinion

## Negotiate a looser contract with the backend, not with a schema override

Tolerance for what a service really sends is a contract change negotiated with the backend, not a schema override.
Evidence: the diff loosens a generated schema in app code, such as making a contract field optional or catching its parse error, to accept what a service sends.
Not a finding: a schema change that comes from a new generation of the contract.
Strength: opinion

## Grow a protocol through a standard with extension points

A protocol grows through a standard with extension points, not one new field per need. Each field is a permanent contract change on both teams.
Evidence: the diff or its spec adds a one-off field to a shared protocol for one need, where the standard has an extension point for it.
Not a finding: a field that the standard itself defines.
Strength: opinion

## Tell another team what is missing, not how to build it

Tell another team what is missing, not how to build it. They own the design of their part.
Evidence: an issue or a pull request for another team prescribes their implementation, such as a table, an endpoint shape or a library.
Not a finding: a description of the data or the behaviour that the app needs.
Strength: opinion

## Name a known backend defect at its workaround

A known backend defect gets a workaround with a comment that names it, and an issue the backend team can read.
Evidence: the diff adds code that corrects or ignores a value from a backend service, with no comment that names the defect and no issue link.
Not a finding: a normal parse that rejects invalid input.
Strength: opinion
