# Resolve `eslint/max-lines`

## Keep a file-based route at its path when splitting it

A `createFileRoute` file participates in the URL convention: moving it to an arbitrary folder can change the URL. Keep `Route` and its wiring in place and move the extracted files to the existing `-`-prefixed sibling folder that TanStack Router excludes from route discovery.

## Keep the existing import path when splitting a component file

Keep an entry at the old path (for example, `chart/index.ts` in place of `chart.tsx` if callers use extensionless imports and the resolver supports index files). Preserve its exports. Use `react-composition` to choose component boundaries and `deep-modules`, topic `module-shape.md`, for module boundaries.
