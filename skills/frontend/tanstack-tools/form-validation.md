# Build a form from the feature's form options

**Every form that posts to a server validates with the feature's boundary Schema**, so the values parse before they leave the client.
A form that writes only local state or local storage needs none.
TanStack Form (`@tanstack/react-form`) owns the form state, and field errors come from the Schema.

## Put defaults and validators in the feature's `formOptions`

The feature owns its forms' options as a `formOptions` group, in `form-options.ts`, reached from outside as `Contact.formOptions.create()`.
Each entry is a function with at most one object parameter, such as `create()` or `edit({contact})`, and returns TanStack Form's `formOptions()`.
An entry holds `defaultValues`, `validators` and, when needed, the `onSubmitMeta` default.

The validators reference the Schema in the feature's `schemas.ts`, the one its server function parses with, so the form and the server never drift.
A feature on zod passes the zod Schema:

```ts
// modules/contacts/schemas.ts
export const ContactInput = z.object({
  name: z.string().min(1),
  seats: z.int().min(1),
})
export type ContactValues = z.infer<typeof ContactInput>

// modules/contacts/form-options.ts
export const formOptions = {
  create() {
    const defaultValues: ContactValues = {name: '', seats: 1}
    return tanstackFormOptions({
      defaultValues,
      validators: {onSubmit: ContactInput},
    })
  },
}
```

A feature on Effect passes `Schema.toStandardSchemaV1` of its Effect Schema, and the rest of the group stays the same:

```ts
// modules/contacts/schemas.ts
export const ContactInput = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1)),
  seats: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
})
export type ContactValues = typeof ContactInput.Type

// modules/contacts/form-options.ts
export const formOptions = {
  create() {
    const defaultValues: ContactValues = {name: '', seats: 1}
    return tanstackFormOptions({
      defaultValues,
      validators: {onSubmit: Schema.toStandardSchemaV1(ContactInput)},
    })
  },
}
```

`tanstackFormOptions` is TanStack Form's `formOptions`, imported under that name so it does not clash with the group.
The Schema on `validators.onSubmit` gates submission: the submit does not fire until the values parse.
For inline errors, bind the same Schema, or a subset of it, to `validators.onChange` or `validators.onBlur` on `form.Field`.
A field-level validator adds to the experience and replaces nothing; `onSubmit` stays the gate.

The `deep-modules` skill, topic `sub-modules.md`, owns the group's file, its folder and the interface object.

## Pair the options with the feature's mutation in the form component

Form options never hold `onSubmit`.
The form is a component in the feature's `ui/`, such as `<Contact.UI.CreateForm />`.
It spreads the options into the app's `useAppForm` and adds `onSubmit` with the feature's mutation:

```tsx
import {Form} from '@/modules/form/main'

// modules/contacts/ui/create-form.tsx
import {useMutation} from '@tanstack/react-query'

import {formOptions} from '../form-options'
import {mutationOptions} from '../query-options'

export function CreateForm() {
  const create = useMutation(mutationOptions.create())
  const form = Form.useAppForm({
    ...formOptions.create(),
    onSubmit: ({value}) => create.mutateAsync(value),
  })
  // ...
}
```

The write then has one owner, the feature's `mutationOptions`, and its `mutationKey` keeps another feature's `meta.staleOn` working.
The component owns the submit, the navigation after it and the error display, and the route only renders it.
`useAppForm` and `withForm` come from the `form` capability module.

## Type `defaultValues` from the Schema

`z.infer<typeof ContactInput>` or `typeof ContactInput.Type` cannot drift from the shape the server accepts, and the project's typecheck script names every value that does.
Write no values `interface`.

## Send the validated `value`

`onSubmit` receives the parsed `value`.
Send it; do not re-parse or read `form.state.values`.

## Validate on the server with the server function's validator

The server function parses the same Schema in its `.validator()`, as [start-server-functions.md](start-server-functions.md) teaches.
That is the server's one validation path for every caller, so `createServerValidate` stays unused.

## Reuse the Schema on the response

When the response mirrors the request, parse it with the same Schema.
