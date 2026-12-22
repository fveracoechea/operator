# React and TypeScript

## React

- Most effects are unnecessary. Derive during render, put interaction logic in the handler, fetch through the query layer, and use `useSyncExternalStore` for the outside world.
- A needed effect is a named function declaration.
- Compose parts instead of adding a mode. A boolean prop that selects what renders is a mode, and three of them make eight states. A boolean that reports one state or attribute is not a mode.
- Shared state between parts justifies a compound component. File size and dot notation do not, and one fixed, tightly coupled control does not split into parts that no caller asks for.
- The compound namespace ships its provider beside its parts, and the provider wraps its consumers and nothing else. The provider is the only place that reads the state source, so parts never know it.
- A part reads a narrow context of state, actions, and meta through `use()`. Shared state never travels down through a layout frame and a prop on each part, but per-item identity stays a prop.
- A capability keeps its internal compounds private and exposes the finished UI. An app caller that assembles the capability's provider and parts holds its implementation. A reusable design-system compound is different: its parts are the public interface.
- The React Compiler memoises. Manual `useMemo`, `useCallback`, or `React.memo` is a lint error that gets fixed, never suppressed.

## TypeScript

- Function declarations over named const arrows. Arrows are for one-off inline callbacks.
- A named function or component takes at most one parameter, an object, and destructures it in the body, never in the signature. The call site names each value, like React props, and the signature stays one line. A callback whose arity someone else fixes, such as an `Array.map` callback or a DOM handler, is exempt.
- An object type in a named function's parameter or result, or in a service shape, is a named interface such as `MergeBaseInput`, declared beside its function. An inline object type repeats in every signature that uses it, and a name gives callers something to import.
- Avoid classes and `this`. A class adds inheritance and binding complexity that functions and plain objects do not need.
- No unsafe type assertions. `satisfies`, predicates that check what they claim, and a typed `reduce` replace the cast.
- Do not mutate a value you do not own. `toSorted` over `sort`, Map and Set for repeated reads, `for...of` for real logic, `Object.keys` in place of `for...in`.
- A comment stays only for a constraint from outside our code, a public export's contract, or an `@see` to an ADR or upstream source. A surprise in our own code is reshaped with a rename, an extraction, a type, a test or a lint rule, not explained. When in doubt, delete the comment.
