# Data and the server boundary

Judge where data crosses a boundary, and what checks it there.
The `tanstack-tools` skill, topic `start-server-functions.md`, holds the server function mechanics.

## Call a server function, not an internal API route

A server function is the call from the app to its own server. An API route exists only for callers outside the bundle, such as a webhook.
App and UX logic belongs to the full-stack app, not to a backend service, so the app team and the backend team move in parallel.
Evidence: the diff adds an API route that only the app's own code calls.
Not a finding: a route that a third party, a webhook or another app calls.
Strength: opinion

## Give each operation its own named server function

One named server function serves one operation, and its validator is the browser's allowlist by construction.
A generic function that takes an operation name or a path lets the browser call anything it can name.
Evidence: the diff adds a server function that takes an operation, a path or a method as input and dispatches on it.
Not a finding: one server function with an optional filter for one read.
Strength: principle

## Generate the Zod schemas from the contract, and never edit them

Generate only Zod schemas from a backend contract. The generated schema is the only committed projection of the contract.
A hand edit is lost on the next generation, and a second projection drifts from the first.
Evidence: the diff edits a generated schema file by hand, or commits generated types or clients beside the generated schemas.
Not a finding: a schema the app writes for its own input, such as a form.
Strength: principle

## Parse at the boundary, then trust the types

Data is parsed once, where it enters the app, and its types flow from the handler to the call site with no assertion.
A cast after the boundary claims a shape that nothing checked.
Evidence: the diff casts data from a fetch, a server function or storage with `as`, or parses the same data again after the boundary.
Not a finding: a type predicate that checks what it claims.
Strength: principle

## Infer types from schemas

A type comes from its schema with `z.infer`, so the two cannot disagree.
A hand-written interface beside a schema is a copy that drifts.
Evidence: the diff adds an interface or type that repeats the fields of a schema in the codebase.
Not a finding: a type for a shape that no schema describes, such as component props.
Strength: opinion

## Validate configuration at startup, with no silent fallback

Configuration is validated at startup and fails loudly, with no silent fallback.
`operator/env-through-schema` makes the app read env through its schema. It does not see a schema that hides a missing or bad value.
Evidence: the diff gives an env schema field a `.default()`, a `.catch()` or an `.optional()` that the code then fills with a guess.
Not a finding: a required field with no default, which fails at startup when it is missing.
Strength: opinion

## Negotiate a looser contract with the backend, not with a schema override

Tolerance for what a service really sends is a contract change that the backend team agrees to, not a local override of the generated schema.
A protocol grows through a standard with extension points, not one new field for each need, because each field is a permanent contract change on both teams.
Tell the other team what is missing, not how to build it, because they own the design of their part.
Evidence: the diff loosens a generated schema in app code, such as `.passthrough()`, `.optional()` or `.catch()` on a contract field, to accept what a service sends.
Not a finding: a schema change that comes from a new generation of the contract.
Strength: opinion

## Name a known backend defect at its workaround

A workaround for a known backend defect carries a JSDoc sentence that names the defect, and an issue that the backend team can read.
Without both, nobody removes the workaround when the backend fixes the defect.
Evidence: the diff adds code that corrects or ignores a value from a backend service, with no sentence that names the defect and no issue link.
Not a finding: a normal parse that rejects invalid input.
Strength: opinion
