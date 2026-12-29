---
'@fveracoechea/operator': patch
---

- `operator/suspending-query` now covers `useQueries`. Use `useSuspenseQueries` when the reads can share a Suspense boundary, or document why the grouped read needs to stay non-suspending at its call site.
- The React skill points to loading guidance for both initial loads and changes to visible data through filtering, sorting, pagination, or refresh.
- Projects using Effect and TanStack Query together get a shared example for running cancellable queries through an app-owned runtime and handling tagged failures and outcomes.
