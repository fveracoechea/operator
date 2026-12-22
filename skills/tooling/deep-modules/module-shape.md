# Shape a deep module

## Give the module a few named entry files, and keep every other file private

The rest of the app imports a module only through its entry files.
Every other file is private, and files inside the module import each other with relative paths.
An application module's `main.ts` or `main.server.ts` exports one named PascalCase object, such as `Movie`, `Auth` or `Cache`.
Its members expose operations and selected sub-modules, while functions behind the object implement the behavior.
An exported arrow-function constant is still an operation, so it belongs behind that object.
A module whose operations return Effects exports a service class in its place, as [effect.md](effect.md) describes.
Use the caller's knowledge and the deletion test in [interface-design.md](interface-design.md) to judge depth.

A meaningful constant value, such as `export const MOVIE_TIMEOUT = 500`, may sit beside the object.
Caller-facing types may also have named exports.
These exports do not make the module shallow merely by increasing its export count.
Neither `as const` nor runtime freezing is mandatory.
Keep mutable application state under the ownership rules in [server-state.md](server-state.md).

The wire schemas and the module's expected failures live in private `schemas.ts` and `errors.ts`, and the entry file re-exports by name the ones callers parse, encode or match.
Framework-required server functions keep their named exports in `$functions.ts`.
Internal sub-modules have their own export choices in [sub-modules.md](sub-modules.md).

`operator/module-interface` reports a top-level module's entry that exports a function alone, a default export, `export *`, an unnamed or second interface, or a value re-exported from a file other than `schemas.ts` and `errors.ts`.
A type re-export from any file passes, such as `export type {MergeBaseInput} from './make.ts'`.

| File                   | Holds                                                                                      | Environment                                     |
| ---------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `main.ts`              | one interface object, plus meaningful constants, caller-facing types and re-exports        | a module that callers import                    |
| `main.server.ts`       | one server-only interface object, plus constants, types and re-exports                     | full-stack                                      |
| `schemas.generated.ts` | the wire shapes a generator writes, and the types inferred from them                       | a module whose wire shapes come from a contract |
| `$functions.ts`        | the server functions and server-function middleware                                        | TanStack Start                                  |
| `schemas.ts`           | private: the wire shapes in the project's schema library, and the types inferred from them | a module whose data crosses a wire              |
| `errors.ts`            | private: the module's expected failures                                                    | a module whose operations can fail              |

A module has only the entry files its callers need.
A server-only module is usually `main.ts`, because the HTTP routes that call it live outside the module.
An SPA module is `main.ts`, with a private `schemas.ts` for the responses it parses.
`schemas.generated.ts` stays an entry file, because a generator writes it and nobody re-exports by hand.

`operator structure` reports a folder under a module root that holds code and no object or framework entry as `missing-entry`, and a folder that holds only Schema entries passes.
It reports code that no module, library, caller, route or tooling root of `settings.operator` holds as `misplaced-file`, such as a file directly in `src/modules/`, and `allowedFiles` lists an entry that sits outside them all, such as a bin.

### Let `$functions.ts` be the interface when every caller crosses the RPC

In a full-stack app, a module that only the browser calls, through its server functions, has no `main.ts` or `main.server.ts`.
Its interface is `$functions.ts` and the wire schemas it parses.
The server-side code behind the server functions is private, and its file is named after what it does, such as `invoices.server.ts`, so the name does not read as an entry file.

Add `main.server.ts` when another module's server code must call the module, such as the `Auth.requireSession()` that every other module's server code calls.
Add `main.ts` when a route places the module's UI or calls it in the browser.

### Put `main.ts` beside `main.server.ts` when the module has callers on each side

This applies to a full-stack app, where one module holds code for both sides.

- `main.ts` holds the isomorphic or browser interface object, such as `{UI, queryOptions}`.
- `main.server.ts` holds the server interface that other modules' server code calls. It is named `Server<Noun>`, such as `ServerChat`, so it never shares a name with the object in `main.ts`.
- A server half that only the module's own server functions call stays private behind `$functions.ts`, with no `main.server.ts`.
- There is no `main.client.ts`. TanStack Start renders every component in the route tree on the server, even under `ssr: 'data-only'`, so module code that imports a `.client.ts` entry also runs in the server graph, where import protection rejects it.

Splitting the two halves into two modules would sort one feature by environment, and this skill sorts code by feature and capability.

The file name tells where code runs.
`.server.ts` and `.client.ts` mark a file that belongs to one environment, and a plain `.ts` file runs on both.
A `$` prefix marks a server function or middleware.
A `.generated.ts` suffix marks generated output, which nobody edits by hand.

## Keep `src/lib` to ownerless plain objects

A `src/lib/` file owns nothing.
It has no glossary noun, no Layer, no setting, no workflow step and no Schema that another file decodes, and it imports nothing from `src/modules/`.
Anything with one of those is a module.
`operator/lib-imports` reports a library file that imports any project file outside the library, a type import too.
It skips a library's test file, and an import of a file that holds no code, such as `package.json`.

Each lib file exports one plain object, such as `Files` or `Subprocess`, the same shape a module's interface object has.
A wrapper over a runtime API, such as one over `Bun.spawn`, is a lib file when it has one implementation, and its callers fake the module that uses it.

## Compose functions around mostly pure application logic

Prefer functions and composition over application classes and inheritance.
Keep decisions pure where practical, and compose reads, policy and effects in procedural operations.
Import ordinary collaborators directly, or pass a dependency to the function that needs it.
An application-operation factory solely for dependency injection or test convenience is not the default.
Avoid factories that only receive static imports and return methods around them.

Construct genuine effect/IO adapters and initialize necessary data state where their ownership requires it.
A database client constructor, a library class, or a `create`/`prepare` name is not itself a problem.
The `operator/no-module-factory` lint rule that once banned every exported `create*` is retired for that reason, and an Effect service's `make` is this kind of constructor.
[server-state.md](server-state.md) owns state lifetime and cleanup.
[module-tests.md](module-tests.md) owns test seams.

### Write policy as a pure function of concrete inputs and outputs

This policy uses ISO calendar dates, `YYYY-MM-DD`.
It has no clock, database or mail dependency.

```ts
export interface Invoice {
  id: string
  email: string
  dueOn: string
  balanceCents: number
}

interface ReminderDecisionInput {
  invoice: Invoice
  today: string
}

function reminderDecision(input: ReminderDecisionInput) {
  const {invoice, today} = input
  if (invoice.balanceCents <= 0) {
    return {status: 'skip', reason: 'settled'} as const
  }
  if (invoice.dueOn >= today) {
    return {status: 'skip', reason: 'not-due'} as const
  }
  return {
    status: 'ready',
    to: invoice.email,
    subject: `Invoice ${invoice.id} is overdue`,
  } as const
}

const invoice = {
  id: 'inv-42',
  email: 'ada@example.com',
  dueOn: '2026-11-20',
  balanceCents: 12500,
}

reminderDecision({invoice, today: '2026-11-21'})
// {status: 'ready', to: 'ada@example.com', subject: 'Invoice inv-42 is overdue'}
reminderDecision({invoice: {...invoice, balanceCents: 0}, today: '2026-11-21'})
// {status: 'skip', reason: 'settled'}
```

### Inject a dependency into the function that needs it

Inject only the dependency the operation needs, without constructing an application object.
Production callers use the real store by default.
The preview owns the lookup and missing-invoice policy.

```ts
import {InvoiceStore} from '@/modules/invoice-store/main.server'

interface ReminderPreviewInput {
  invoiceId: string
  today: string
  readInvoice?: (id: string) => Promise<Invoice | undefined>
}

async function reminderPreview(input: ReminderPreviewInput) {
  const {invoiceId, today, readInvoice = InvoiceStore.find} = input
  const invoice = await readInvoice(invoiceId)
  if (!invoice) return {status: 'missing'} as const
  return reminderDecision({invoice, today})
}

await reminderPreview({
  invoiceId: 'inv-42',
  today: '2026-11-21',
  readInvoice: async () => invoice,
})
// {status: 'ready', to: 'ada@example.com', subject: 'Invoice inv-42 is overdue'}
await reminderPreview({
  invoiceId: 'absent',
  today: '2026-11-21',
  readInvoice: async () => undefined,
})
// {status: 'missing'}
```

### Sequence the server operation as one procedure

The server operation reads stored invoice data through `reminderPreview`, applies its policy, and sends mail through a collaborator.
The caller asks for the finished use case rather than sequencing those steps.

```ts
import {Mailer} from '@/modules/mailer/main.server'

interface SendReminderInput {
  invoiceId: string
  today: string
}

async function sendReminder(input: SendReminderInput) {
  const decision = await reminderPreview(input)
  if (decision.status !== 'ready') return decision
  const receipt = await Mailer.send({
    to: decision.to,
    subject: decision.subject,
  })
  return {status: 'sent', messageId: receipt.id} as const
}

export const InvoiceReminders = {
  preview: reminderPreview,
  send: sendReminder,
}
```

With the stored `invoice` above, `InvoiceReminders.send({invoiceId: 'inv-42', today: '2026-11-21'})` sends one mail to `ada@example.com`.
If the mailer returns `{id: 'mail-7'}`, the operation returns `{status: 'sent', messageId: 'mail-7'}`.
A settled invoice returns `{status: 'skip', reason: 'settled'}` without sending mail.

The caller sees the object, while the functions remain private implementation details.
The hidden lookup, policy and effect sequence provide its depth.

## Expose the UI as finished use cases on a `UI` object

This applies to an SPA or a full-stack module that has a UI.

```ts
// invoices/ui/main.ts
export {OverdueListRoot as OverdueList} from './overdue-list'

// invoices/main.ts
import * as UI from './ui/main'

export const Invoices = {UI}
```

The route places the member whole: `<Invoices.UI.OverdueList />`.
Components decide what they show from their own state.
UI-only hooks can also be members, such as `Movie.UI.useWatchTime()`.
Keep the module's `.tsx` files under its `ui/` folder.
The internal compound, its provider and its parts, follows the `react-composition` skill.

## Point every import downward

- A feature module uses infrastructure modules, such as `Http`, `Cache` and `Auth`.
- An infrastructure module never imports a feature module.
- A module imports the shared library (`src/lib`) and the app's shared components (`src/components`).
- A module never imports a route or a handler. Routes and handlers are the callers.
- A caller imports module entry files only, and never another caller. Operator's callers are its Commands, Hooks and Workflows, and only the CLI and OpenCode server targets import a Workflow.
- A caller is one file. Every file under a caller root counts as its own caller, so code that a Command, a Hook or a Workflow shares with a second file moves into a module.

`operator/caller-imports` holds the caller direction over the `callerRoots`, `workflowRoots` and `workflowCallers` that `settings.operator` lists, and a project that lists none gets no finding.
A type import counts as an import, and so does a bare import of a root's folder, such as `import './workflows'`.

`operator structure` reports a cycle between two modules, or between sibling sub-modules, as `module-cycle`, and names the import on each edge.
