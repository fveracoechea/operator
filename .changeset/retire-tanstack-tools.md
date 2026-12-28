---
'@fveracoechea/operator': major
---

Retire `tanstack-tools`.
TanStack's installed packages and upstream docs cover API usage.
`deep-modules` still covers feature ownership.

Replace the old skill reference in a TanStack project's `CODE_STYLE.md` with:

```md
- TanStack API changes: Start with the closest example in the app.
  Use the matching topic from the installed package if available, or read the installed types and upstream docs for the pinned version.
```

See the [Operator 7 upgrade guide](https://github.com/fveracoechea/operator/blob/main/docs/upgrading-to-7.md) for topic IDs and install cleanup.
