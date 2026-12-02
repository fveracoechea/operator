---
"@fveracoechea/operator": patch
---

Make a local mutation campaign run its admitted tooling copy when the caller names the repository root through a symbolic link, such as the default macOS temporary directory under `/var`.
Before this fix, the campaign ran the live checkout's mutation worker inside the admitted snapshot.
The worker now receives the physical repository root.
