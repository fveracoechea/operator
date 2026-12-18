# deep-modules/form-options-owner

A feature owns its forms' options as a `formOptions` group.
The group starts as `form-options.ts` beside the feature's entry.
It becomes `form-options/main.ts` when it gains a second file. Exactly those two paths own the group.

Each entry is a function, such as `create()` or `edit({ contact })`, that returns TanStack Form's `formOptions()` with `defaultValues` and `validators`.
`onSubmit` stays out: the form component pairs the options with the feature's mutation, so the write has one owner.

```ts
// contacts/form-options.ts
import { formOptions as tanstackFormOptions } from "@tanstack/react-form";
import { ContactInput } from "./schemas";

export const formOptions = {
  create() {
    return tanstackFormOptions({
      defaultValues: { name: "", email: "" },
      validators: { onChange: ContactInput },
    });
  },
};
```

```tsx
// contacts/ui/create-form.tsx
import { formOptions } from "../form-options";
import { mutationOptions } from "../query-options";

export function CreateForm() {
  const create = useMutation(mutationOptions.create());
  const form = useAppForm({
    ...formOptions.create(),
    onSubmit: ({ value }) => create.mutateAsync(value),
  });
  return <form.AppForm>...</form.AppForm>;
}
```

The parent exposes the group as `Contact.formOptions`, so a caller outside the feature spreads `Contact.formOptions.create()`.

## Findings

The rule reports a `formOptions()` call from a TanStack Form package outside the group.
It recognizes `@tanstack/form-core`, `@tanstack/form` and the framework packages such as `@tanstack/react-form`, through named, renamed and namespace imports.
It reports a `defaultValues` property written inline in the options object of a `useForm` or `useAppForm` call.
Move the defaults into an entry of the group and spread that entry into the hook beside `onSubmit`.

Test files are not checked.
A `useForm` imported from another package, such as `react-hook-form`, is not TanStack Form and is not checked.
A `useForm` or `useAppForm` from a project file, such as the app's form capability, is checked.
Explicitly excluded files are not checked.
A `form-options.ts` directly in a module root belongs to no feature and does not own a group.
The folder form uses the configured object entry names, so `form-options/interface.tsx` owns the group when `objectEntries` names `interface.tsx`.

## Analysis limits

The rule reads import declarations and call syntax in the linted file.
It does not follow a `formOptions` value through local aliases, re-exports or calls.
A computed member name or a spread options object is not inspected.
Passing this rule does not prove the form validates with the server's schema or that the submit has one owner.

Enable this rule with the recommended configuration or set `deep-modules/form-options-owner` to `"error"`.
