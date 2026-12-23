# Resolve `eslint/complexity`

## Remove paths before extracting them

The rule counts decision points per function, including short-circuit operators. Moving the same branches into an unnamed helper can clear the diagnostic while leaving the caller just as hard to follow.

If the branches only map a closed set of values to labels, use a lookup. For example, `Record<Status, string>` makes missing labels a type error when `Status` gains a member.

For a real split, use the `deep-modules` skill, topic `module-shape.md`, to find the owning module, or `react-composition` to split a component into parts. For an unavoidable suppression, see `no-comments`, section `Directives`.
