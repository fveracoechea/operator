---
name: deep-modules
description: 'Use for TypeScript feature and module boundaries, Effect services and Layers, Effect reads in TanStack Query, state machines, retries and interruption, error handling, or a module test’s caller-facing seam and real or fake collaborators.'
---

# Deep modules

Sort code by feature and capability, never by technical layer or by page.
Each feature and each capability is one folder under `src/modules/<name>/` that holds every file it needs, whatever layer or environment the file belongs to.

- A **feature** is a domain concept the product names, such as invoices, payments or customers. Its module owns the calls to the backend, the reads, the transforms, the cache rules and the UI. In Domain-Driven Design it is a core or supporting subdomain.
- A **capability** is what features use and users never see, such as auth, the HTTP client for a backend, or a cache. It is a generic subdomain. A capability exposes no `queryOptions`, `mutationOptions`, `formOptions` or `selectors`: a read, a selector, a form and a cache rule belong to a feature.
- A **page** is a route. It owns the URL, the loader and the layout, and places the `UI` members of the features it shows. A page owns no selectors, and a function over router state that no feature owns stays in the route's `-` folder.
- A **layer** is a technical role, such as query options, selectors, hooks or an API client. It is not a top-level feature or capability.

Each module is a deep module: it pulls complexity down into itself, so each caller knows less.
The `codebase-design` skill holds the words for this: depth, seam, leverage, locality and the deletion test.

## Name the feature first

Do this before you write code, on every task.

1. Name the domain noun the change is about. Take it from the glossary (`GLOSSARY.md`), the ticket, the wire schemas or the words on the screen. A page or a backend service is not a feature.
2. Search `src/` for the noun in file names, types, functions and strings, and list each place it appears.
3. Finish when you can name the owning module, or propose a new module named by a glossary term, with its interface object.

When the noun is spread across routes and layers with no module, the feature is missing its module.
[finding-features.md](finding-features.md) has the signs of a missing module, a worked example, and what to do with the old code.

## Reach a module through its public entry files

A route, handler or another module reaches a module through its public entry files.
[module-shape.md](module-shape.md) owns application interface objects, constant and type exports, and functional implementation.

Each level hides its parts from the level above.
[sub-modules.md](sub-modules.md) owns internal object or namespace interfaces, selectors, and the query, mutation and form options groups.

## Build from the call site down

Write the line the caller will contain first, such as `<Invoices.UI.OverdueList />` or `Auth.requireSession()`, then write the implementation behind it.
Code written from the bottom up produces helpers that no module owns.

## Know the environment

The entry files differ, and [module-shape.md](module-shape.md) lists the set for each environment.

- **Full-stack**, such as TanStack Start: one module owns both sides of the server boundary and its UI. The framework draws that boundary per file.
- **SPA**: a module owns its UI, its reads and its client state rules. The server is another team's contract, reached through wire schemas.
- **Server only**, such as `Bun.serve` or a Node server: a module owns one capability or feature, and the HTTP routes are its callers.

## Pick the task

- **Creating a module, adding a file to one, placing a helper, or checking import direction**: [module-shape.md](module-shape.md).
- **Adding a sub-module, selectors, or query, mutation or form options**: [sub-modules.md](sub-modules.md).
- **Reading environment variables, storing shared data, or owning request, transient or listener-lifecycle state**: [server-state.md](server-state.md).
- **Designing or reviewing an interface, a function's parameter, or deciding whether a module earns its place**: [interface-design.md](interface-design.md).
- **Choosing a module test seam or wiring a test adapter**: [module-tests.md](module-tests.md). For collaborator choices use `testing`, topic `collaborators.md`.
- **Defining expected failures, converting dependency failures, or handling failures at a caller or framework boundary**: [errors-as-values.md](errors-as-values.md).
- **Writing a module whose operations return Effects: its service class, `make`, Layers, errors or settings**: [effect.md](effect.md).
- **Effect reads in TanStack Query**: [effect-query.md](effect-query.md) for outcomes and the client runtime. Use [effect-query-start.md](effect-query-start.md) when the query makes one Start server call.
- **Modeling state, events and transitions**: [State machines](effect.md#step-a-lifecycle-with-an-exhaustive-nested-match-in-a-private-machinets).
- **Bounding an Effect retry, scoping interrupted work, or synchronizing a concurrent Effect test**: [effect-retries.md](effect-retries.md).
- **Naming a module from the glossary, drawing a bounded context, or choosing a Repository, Aggregate or Domain Event**: [domain-driven-design.md](domain-driven-design.md).

To prove that a finished test catches a break, use `testing`, topic `writing-tests.md`.
