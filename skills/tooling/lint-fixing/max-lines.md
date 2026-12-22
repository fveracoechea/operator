# Resolving `max-lines` violations

Split the file, instead of trimming it or raising the limit.
Where the split goes depends on whether the file is a route.

## Route files

A file that calls `createFileRoute` is a TanStack Router route, and its path _is_ the route.
A folder of the same name resolves to a different route than the file did, so the split below would move the page.
The router skips a path segment that starts with `-`, which is where the parts of a route live, so leave the route file in place and extract into that sibling folder.

- Extend the `-` folder the route already has, which is the name of the route with a `-` prefix, instead of starting a new one
- Name and shape each new module after the ones already in that folder
- Keep in the route file whatever the `Route` definition wires up: its component, and the referents of the other options

## Component files

Split a component into a folder of the same name:

- Create a folder of the same name where the single component file was
- Create an `index.ts` barrel file in that folder, which exports everything the single file exported
- Break the component into individual component files in that folder
- Extract each shared constant, type, context, hook, and helper function into its own file in the folder
- Add every export to the `index.ts` barrel file

Example, for a long `chart.tsx` file:

```
components/chart/
  chart-container.tsx
  chart-tooltip.tsx
  chart-legend.tsx
  chart-context.tsx   # shared context + hook
  chart-utils.ts      # shared constants, types, helpers
  index.ts            # re-exports the original public surface
```

## Either split

- Each file the split creates must obey the `max-lines` rule itself
- This is a structural refactor only, so the runtime behaviour stays the same
