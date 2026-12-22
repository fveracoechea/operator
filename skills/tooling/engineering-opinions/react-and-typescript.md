# React and TypeScript

Judge a component by its API and its state first, and by its lines last.
The `react-best-practices` and `react-composition` skills hold the mechanics that these opinions assume.

## Remove the effect that does not need to exist

Most effects are unnecessary.
Derive a value during render, put interaction logic in the event handler, fetch through the query layer, and read the outside world with `useSyncExternalStore`.
Evidence: the diff adds a `useEffect` that sets state from props or other state, fetches data, or reacts to a user event.
Not a finding: an effect that syncs with a system outside React, such as a third-party widget or a subscription that `useSyncExternalStore` cannot express.
Strength: opinion

## Name each needed effect as a function declaration

A needed effect passes a named function declaration, so the reader knows what it syncs without reading its body.
Evidence: the diff adds a `useEffect` with an anonymous arrow function.
Not a finding: an effect that passes a named function declaration.
Strength: opinion

## Compose parts instead of adding a mode

A prop that selects what renders is a mode, and three modes make eight states.
A nullable prop is a mode too when its null case renders other elements than its value, such as `answered: Answer | null` that swaps a bubble for a card.
Compose parts instead. A boolean that reports one state or one attribute, such as `disabled`, is not a mode.
Evidence: the diff adds a prop, boolean or nullable, that switches which elements or children a component renders.
Not a finding: a boolean that maps to one attribute or one state of the same elements, or a nullable prop whose value fills one slot of the same elements.
Strength: opinion

## Split a compound component only for shared state

Shared state between parts justifies a compound component. File size and dot notation do not.
One fixed, tightly coupled control does not split into parts that no caller asks for.
Evidence: the diff splits a component into dot-notation parts that share no state, or that every caller arranges the same way.
Not a finding: parts that read one shared state and that callers arrange differently.
Strength: opinion

## Ship a compound's provider beside its parts

The compound namespace ships its provider beside its parts, and the provider wraps its consumers and nothing else.
The provider is the only place that reads the state source, so the parts never know it.
Evidence: the diff adds a compound whose parts read a store or a query directly, or a provider that wraps much more than its parts.
Not a finding: a part that reads only the compound's own context.
Strength: opinion

## Give each part a narrow context, not props through the frame

A part reads a narrow context of state, actions and meta through `use()`.
Shared state never travels down through a layout frame and a prop on each part, but per-item identity stays a prop.
Evidence: the diff passes shared state through a layout component to each part as props.
Not a finding: an item id or index passed as a prop in a list.
Strength: opinion

## Keep a capability's compound parts private

A capability keeps its internal compounds private and exposes the finished UI.
An app caller that assembles the capability's provider and parts holds its implementation.
A reusable design-system compound is different: its parts are its public interface.
Evidence: the diff exports a capability's provider and parts from its entry file, or a caller outside the module assembles them.
Not a finding: a design-system compound, whose parts are its public interface.
Strength: opinion

## Let the React Compiler memoise

The React Compiler memoises. A manual `useMemo`, `useCallback` or `React.memo` gets removed, and a React Compiler lint error gets fixed, never suppressed.
Evidence: the diff adds `useMemo`, `useCallback` or `React.memo`, or a disable comment for a React Compiler error.
Not a finding: a value derived during render with no manual memo, which the compiler memoises.
Strength: opinion

## Declare functions, not named arrows (Enforced by: `func-style`)

The lint message says how: arrows are for one-off inline callbacks.

## Use functions and plain objects, not classes

A class adds inheritance and `this` binding that functions and plain objects do not need.
Evidence: the diff adds a class, or code that relies on `this`.
Not a finding: a subclass that a platform or a library API requires, such as `Error` or a custom element.
Strength: opinion

## Replace an unsafe type assertion with a check

No unsafe type assertions. `satisfies`, a predicate that checks what it claims, and a typed `reduce` replace the cast.
`typescript/no-non-null-assertion` already reports a non-null assertion.
Evidence: the diff adds `as` to a type that the value is not checked to be.
Not a finding: `as const`, or `satisfies` in place of a cast.
Strength: opinion

## Do not mutate a value you do not own

Use `toSorted` over `sort`.
The `collections-and-iteration` skill holds the rest of the bullet: a Map or Set for repeated reads, `for...of` for real logic, and `Object.keys` in place of `for...in`.
A mutation of a value that a caller owns changes the caller's data behind its back.
Evidence: the diff calls `sort`, `reverse` or `splice` on an argument or on state, or assigns to a property of one.
Not a finding: a mutation of an array or object that the function itself created.
Strength: opinion

## Write a comment that says why, not what

A comment says why, never what, in one short sentence on a top-level declaration, and only for a business rule, a trap or a contract.
A trap inside a function body moves into the JSDoc sentence of the function, where the next reader of the function finds it, or into a named top-level constant with its own JSDoc sentence.
Evidence: the diff adds a prose comment that is not a JSDoc block on a top-level declaration, such as a `//` comment inside a function body. This holds also when the comment states a trap. Or the diff adds a JSDoc sentence that restates the name or the body of the code it documents.
Not a finding: a JSDoc sentence above a top-level declaration that states a business rule, a trap or a contract that the code cannot show, or a directive that a tool reads, such as `oxlint-disable` or `@ts-expect-error`.
Strength: opinion
