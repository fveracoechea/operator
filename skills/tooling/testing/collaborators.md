# Choose collaborators

## Keep rules independent and use real deterministic collaborators

Pass a due date and a return date to a fee rule. Exercise the real calendar arithmetic. When the risk is a database query, run the real adapter against an isolated database. A fake cannot catch a wrong column name.

## Replace only a public boundary and share the relevant contract

When the real service is slow, nondeterministic or unavailable, use a small behavioral fake. An in-memory loan store saves and reads loans by ID. It can handle different request sequences without scripting calls. Assert the receipt and the balance a borrower can read.

Where drift would hide a defect, run one contract against both the fake and the real adapter. For example, give each run an empty store, save a loan, return it twice with the same request ID and assert that both receipts agree and only one fee appears on the account. Use a disposable real store for the integration run.

For Effect, run that contract through `EffectTest.run` once with the test Layer and once with the isolated live Layer. Build each Layer afresh per case, allocating the fake's state inside its constructor so a prior return cannot satisfy the next test. See `deep-modules`, topic `module-tests.md`, for adapter wiring.

## Reserve stubs for impractical responses and mocks for required interactions

A **stub** supplies a chosen response. Use one for a provider outage that is impractical to trigger, taking the error shape from the provider's contract or a recorded response. Assert the recovery the user sees.

A **mock** checks an interaction. Use one only when the interaction itself is required and neither a real collaborator nor a fake exposes the outcome. For a write-only gateway with no delivery history, verify a required cancellation signal carries the agreed ID. Private call order is not a delivery guarantee.

When the need is unclear, explain in review which response is impractical or which required interaction would otherwise be invisible. Judge the behavior of the double, not the name of the runner API.
