# Use Domain-Driven Design for its strategic half

This skill takes Domain-Driven Design's strategic half whole: one shared language, subdomains, and bounded contexts that meet at a seam.
It takes its tactical half only where the table below says, because most of those patterns are folders and classes a deep module does not need.

## Name every feature module by a term in `GLOSSARY.md`

`GLOSSARY.md` is the Ubiquitous Language: the words the people who own the product use, defined once.
A feature is a core or supporting subdomain, and its module's folder is a glossary term in kebab case, singular or plural, such as `review` or `mutation-testing`.
A capability is a generic subdomain, such as `git` or `http`, and the project lists its folder name among its capabilities, so a reader can tell the two apart.
A module that is neither has no owner who speaks for it, and the structure check reports it as `module-name`.

When the noun a change needs is not in the glossary, add the term first, with the `domain-modeling` skill, and then name the module.

## Decode a foreign model once, in the capability that wraps it

A capability that reads a foreign model, such as a REST API, a linter's config or a tool's event payload, is an Anti-Corruption Layer.
It decodes the foreign shape where it enters and returns only the domain's own Schemas, so no feature learns the wire shape.
A `GitHub` capability over the REST API and an `Oxlint` capability over the linter's config are such capabilities.

## Draw a bounded context around one app or workspace package

A bounded context is one app or one workspace package in a monorepo.
Each has its own `GLOSSARY.md`, `docs/adr/` and `src/modules/`, and a `GLOSSARY-MAP.md` at the repo root points to each glossary.
Contexts meet only through package exports, which the workspace manager already enforces, and a repo with one package is one context.

## Adopt the tactical patterns the table marks "always", and the rest only on their trigger

| DDD                     | With Effect                                                      | Without Effect                                  | Adopt when                                                                |
| ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| Value Object, Entity ID | `Schema.Class`, or a branded Schema, in `schemas.ts`             | a zod schema with `.brand()` in `schemas.ts`    | always                                                                    |
| Domain error            | `Schema.TaggedError` in `errors.ts`, tag qualified by module     | a tagged error value from `errors-as-values.md` | always                                                                    |
| Domain Service          | the module's `Context.Service`                                   | the module's interface object                   | always                                                                    |
| Application Service     | a caller: a command, a hook, a workflow or a server function     | a route or a server function                    | always                                                                    |
| Process Manager         | a Workflow's state machine                                       | a `machine.ts` reducer                          | always                                                                    |
| Anti-Corruption Layer   | a capability that decodes the foreign model once                 | the same                                        | always                                                                    |
| Repository              | the module's own service, named for the collection (`Invoices`)  | the same                                        | a module owns persistence in a real store                                 |
| Aggregate               | a Schema class plus a pure `decide` in the module's `machine.ts` | a zod schema plus `decide`                      | one write must keep an invariant across several records                   |
| Domain Event            | the reader owns the rule, as a query's `meta.staleOn` does       | the same                                        | a second module reacts to a fact the writer must not know about           |
| Layer folders           | never                                                            | never                                           | never: no `domain/`, `application/`, `infrastructure/` or `repositories/` |

The "With Effect" column follows [effect.md](effect.md), and the "Without Effect" column follows the rest of this skill.
A UI component library has no domain of its own and skips the table.

## Keep a module's files flat by concept, with no layer folders

A module never holds `domain/`, `application/`, `infrastructure/` or `repositories/` folders, because they sort its code by technical layer.
A module that grows splits by concept into sub-modules, as [sub-modules.md](sub-modules.md) describes.
