# Return each expected failure as a value

Expected failures are outcomes callers must account for, such as a missing invoice or a payment conflict.
Return them as values so the operation's contract states how it can fail.
Keep programming defects and unexpected failures separate from those expected outcomes.

## Follow the four principles

- **Explicit contracts.** Return types describe success and expected failures, with enough information for callers to distinguish and act on them.
- **Normal return flow.** Expected failures return as values rather than escape through exceptions.
- **Checked handling.** Use available type and lint tools to detect unhandled cases and discarded failures.
- **Two expected outcomes.** An operation succeeds or returns an expected failure. Defects remain separate.

## Follow project conventions

- Use the project's existing error representation and tooling. The intent does not require a particular library or result type.
- Keep implementation details private. Describe failures in terms the module's callers understand.
- In code whose operations return Effects, the error channel carries the expected failures, as [effect.md](effect.md) describes.
- Give each expected failure a tag, a string that names it, and name the union of an operation's failures in its return type. A caller tells failures apart by the tag, never by the text of a message.

## Convert failures at boundaries

- Convert recognized dependency failures into the module's expected failures where the dependency enters the module.
- Preserve unexpected causes for the project's defect-handling path. Do not disguise them as ordinary expected failures.
- Translate module failures into the consuming framework's required behavior at that boundary, following project conventions.
- Sort a rejection at the one call where it enters the module, such as a fetch. A missing record or a conflict becomes an expected failure. A cause the caller cannot act on stays a defect, out of the union.
- Turn the outcome into the shape that crosses the wire once, at the boundary to the client, such as a server function or an HTTP handler, and log each failure there with its tag.
- Throw only at a framework edge that acts on a throw, such as the query library, the router or an error boundary. A component never receives a failure-bearing value.
- When using Effect with TanStack Query, see [Run Effect reads at the TanStack Query boundary](effect.md#run-effect-reads-at-the-tanstack-query-boundary) for rejected tagged failures and the unknown-error fallback.

## Handle or propagate every expected failure

- Handle each expected case deliberately, or propagate it to a caller that owns the decision.
- Use exhaustive checking where the project's tools support it, so new failure cases require a decision.
- Group cases that share a response explicitly. Avoid catch-all handling that silently absorbs future cases.
- Keep failure-bearing return values until they are handled or propagated. Do not silently discard them.
- Give each tag its own arm, and put tags that share a handler in one arm. A check for one tag with an `else` is a catch-all, because it takes every tag added later with no compile error.
- Annotate the return type of each function that can fail, so the contract is written once and each `return` is checked against it.
- A statement that builds a new failure-bearing value and ends there, such as a chained `map` that nothing reads, discards it. Return it or bind it.
