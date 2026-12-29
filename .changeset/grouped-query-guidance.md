---
'@fveracoechea/operator': minor
---

- Existing TanStack `useQueries` calls can now fail `operator/suspending-query` under the same shared config. Switch to `useSuspenseQueries` when the reads can share a Suspense boundary, or keep `useQueries` with an `oxlint-disable-next-line operator/suspending-query -- <reason>` at the call site when the UI needs independent loading, partial results, or local recovery.
- The React skill points to loading guidance for both initial loads and changes to visible data through filtering, sorting, pagination, or refresh.
- Projects using Effect and TanStack Query together get a shared example for running cancellable queries through an app-owned runtime and handling tagged failures and outcomes.
- The Effect query guidance shows how to call a TanStack Start server function from Query, validate its input, forward cancellation, and return valid outcomes while rejecting failed reads.
