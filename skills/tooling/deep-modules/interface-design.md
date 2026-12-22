# Design a module's interface

Measure each rule against the caller.
The interface is deeper only when the caller has less to know, so moving exports to a new file or grouping functions under one name adds no depth.

Design a new interface twice, and a contested one too.
The `codebase-design` skill, topic `DESIGN-IT-TWICE.md`, compares two or three shapes on depth, locality and seam placement.

## Keep a module only when its deletion would spread complexity to its callers

Imagine you delete the module.
When the same logic would come back in its call sites, the module earns its place.
When nothing would come back, the module is a pass-through, so delete it.
The test measures what the module hides, not how many callers it has, so a feature with one route can pass it.

Apply the same test to each operation on the interface object, and to each server function.
A selector or constant can express a small domain rule without orchestrating IO.
Judge such members by the knowledge they centralize, rather than adding machinery to make them look deep.
A same-process pass-through goes: `Invoices.remove` that calls `Store.delete` with the same arguments hides nothing, so give it more work, such as the cache refresh every caller does next, or remove it.
A method that is the feature's public operation over a transport, such as an RPC or an HTTP call, stays even when it is one line.
It names one call the feature allows, and the depth sits in the transport those methods share.
The transport is a capability, and its interface is general: a request method that any feature's operation calls.

## Ship the finished use case, not the steps

A caller that calls `load`, then `validate`, then `save` knows the module's order of operations.
Make that sequence one method, and keep the order inside.
A UI member is a finished screen part for the same reason, never a set of parts with the wiring left to the route, because a caller that assembles parts holds the module's state switches.

## Give each named function one parameter, and destructure it in the body

Every function the code names takes at most one parameter: a function declaration, an object-literal method, a React component and a private helper alike.
The parameter is a plain name, such as `input` or `props`, and the body destructures it or reads its fields.

```ts
function decide(input: DecideInput) {
  const {state, event, facts} = input
  // ...
}

function ReviewList(props: ReviewListProps) {
  const {items, state} = props
  // ...
}
```

- A bare single value is one parameter too, as in `Invoices.get(id)`.
- A rest parameter counts, so `(...args)` alone is not allowed. A list is an array field or an array parameter.
- A parameter has no initializer. An optional argument is `input?: Input`, and its defaults go in the body, as in `const {limit = 10} = input ?? {}`.
- A function written inline as a call argument is exempt, such as `.map(({id}) => id)` or `.toSorted((a, b) => a.rank - b.rank)`.
- So is a callback in an object that is an array element or a returned value, such as a table column's `cell: ({row}) => row.id` or `return {onSuccess: ({id}) => id}`.
- A callback whose arity someone else fixes keeps that arity when it is named too: an array method's callback, a sort comparator, a DOM listener or observer, and a render prop. Its signature still has no destructuring. A factory that only adapts a callback's arity, such as `toTitleFor()`, is never the fix.

```ts
function toTitle(item: Item, index: number) {
  return `${index + 1}. ${item.title}`
}

items.map(toTitle)
```

`operator/no-parameter-destructuring` reports a destructured parameter in a named signature, and `oxlint --fix` moves the pattern into the body.
The parameter count is a standard that review checks.

## Name each object type in a signature `<Operation>Input` or `<Operation>Result`

An object type in a named function's parameter or result, or in a method of a module's shape interface, is a named interface, such as `MergeBaseInput` or `MergeBaseResult`.
Primitive and Schema types stay as they are.

- The name carries no module prefix. A caller rarely names it, and an import alias settles a clash.
- Declare it in the file that declares its function. The entry file re-exports the public ones with `export type {MergeBaseInput} from './make'`, and a private helper's input stays unexported.
- An input decoded from outside data, such as flags, JSON or a wire format, is a Schema in `schemas.ts`, with its type inferred from the Schema.

`operator/no-inline-object-type` reports an object type literal in a named function's parameter and in a method of an interface whose name ends in `Shape`. It has no autofix, because the name is the author's choice.
A named function's result type is a standard that review checks.

## Pull decisions down into the module

The module owns the base URL, the credentials, the retry policy, the cache key and the default page size.
A parameter that every caller sets to the same value belongs inside the module as the default.
A configuration option pushes a decision onto every caller, so add one only when two real callers need different values.

## Give each piece of knowledge one owner

When two modules both know a wire format, a cookie name or a query key shape, a change to it must touch both, and the two drift.
Pick the owner, and let the other module ask it.
For example, a write seeds the query cache through the read's own key, `invoices.detail({invoiceId}).queryKey`, so the key shape lives in one member.

## Split by knowledge, not by order of operations

Files named after the steps of one job, such as fetch, parse and render, all know the same format.
They belong to one module, or to one sub-module.
Draw a line where one side can change without the other side knowing.

## Define errors out of the interface where you can

Each error a caller must handle is part of the interface.
Remove the ones the module can absorb.
An end-session call on a session that is gone succeeds, and a list with no items returns an empty list.
Return the errors that remain as data in the result type, such as a `{ok: false, status}` branch, so the caller sees them in the signature.
An error thrown across a network boundary reaches the caller as an opaque transport failure.

## Name the module once

The folder, the interface object and every named part of the module elsewhere, such as a server function, carry one name: `invoices`, `Invoices`, `$invoices`.
A reader who searches for that one word finds every part of the module.
A folder named `billing-api` behind an `Invoices` object and a `$billing` server function needs a second search.

## Review a module against its callers

Review is done when each of these holds for every public operation and server function.
Judge constants and nested groups by their domain knowledge and ownership, as described above.

- The member passes the deletion test above.
- Each caller uses it in one call, with no sequence of calls that the module could own.
- No caller passes a value that every other caller passes too.
- The member takes one parameter, and each object type in its signature has a name.
- No caller reads a file of the module other than an entry file.
- The member's comment, when it has one, states a business rule, a trap or a contract, in one line.
