# Upgrade to Operator 7

Operator 7 retires the shared `tanstack-tools` skill.
Use the app's conventions and the upstream guidance for its installed TanStack version.

## Replace `tanstack-tools` references

Remove `tanstack-tools` from project instructions, reviewer skill lists and explicit install lists.
Start with the app's own examples and use its manifest to find the installed version.
Use the project's Intent script to load a topic when the package ships it.

| Change                                 | Upstream topic                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Router search validation or navigation | `@tanstack/router-core#router-core/search-params`                                           |
| Router loader or loader dependencies   | `@tanstack/router-core#router-core/data-loading`                                            |
| Router loader backed by Query          | `@tanstack/react-router#compositions/router-query`                                          |
| SSR mode in a TanStack Start app       | [Selective SSR](https://tanstack.com/start/latest/docs/framework/react/guide/selective-ssr) |

If the installed package has no matching topic, use its types and the upstream docs for that version.
For query options, selectors and form options ownership, use `sub-modules.md` in `deep-modules`.

If your app's `MutationCache` handler implements `meta.staleOn`, document the convention beside that handler.
Query metadata alone does not invalidate anything.

## Refresh installed skills

Use the new release tag for skill installs.
The Operator sync action removes its managed copy on the next sync unless the skill is in `skip`.
For a manual install, remove the old Operator copy or link from the directory you installed it in: `.agents/skills/`, `.claude/skills/`, `~/.agents/skills/`, `~/.claude/skills/` or `~/.config/opencode/skills/`.
For a managed device install, refresh the package and reapply the configuration that links its skills.

Check the effective skill list after refreshing.
It should have `deep-modules`, `react-best-practices` and `react-composition` if you install all Operator skills, with no `tanstack-tools` entry.
If the entry still appears, inspect its source path for an older project or device copy.
