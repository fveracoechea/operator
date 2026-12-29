---
'@fveracoechea/operator': minor
---

- Existing TanStack `useQueries` calls can now fail `operator/suspending-query` under the same shared config. Switch to `useSuspenseQueries` when the reads can share a Suspense boundary, or keep `useQueries` with an `oxlint-disable-next-line operator/suspending-query -- <reason>` at the call site when the UI needs independent loading, partial results, or local recovery.
- The React skill points to loading guidance for both initial loads and changes to visible data through filtering, sorting, pagination, or refresh.
- The Effect query guidance uses one tagged outcome schema for client runtime reads and TanStack Start server functions. It shows how to forward cancellation, validate Start input, return valid answers as cached data, and handle rejected reads on initial load and refresh.
