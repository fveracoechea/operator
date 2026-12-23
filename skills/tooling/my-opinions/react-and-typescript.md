# React and TypeScript

# React

## Remove the effect that does not need to exist

Most effects are unnecessary. Derive during render, put interaction logic in the handler, fetch through the query layer, and use `useSyncExternalStore` for the outside world.
Evidence: the diff adds a `useEffect` that sets state from props or other state, fetches data, or reacts to a user event.
Not a finding: an effect that syncs with a system outside React, such as a third-party widget or a subscription that `useSyncExternalStore` cannot express.
Strength: opinion

## Name each needed effect as a function declaration

A needed effect is a named function declaration.
Evidence: the diff adds a `useEffect` with an anonymous arrow function.
Not a finding: an effect that passes a named function declaration.
Strength: opinion

## Compose parts instead of adding a mode

Compose parts instead of adding a mode. A boolean prop that selects what renders is a mode, and three of them make eight states. A boolean that reports one state or attribute is not a mode.
Evidence: the diff adds a prop, boolean or nullable, that switches which elements or children a component renders.
Not a finding: a boolean that maps to one attribute or one state of the same elements, or a nullable prop whose value fills one slot of the same elements.
Strength: opinion

## Split a compound component only for shared state

Shared state between parts justifies a compound component. File size and dot notation do not, and one fixed, tightly coupled control does not split into parts that no caller asks for.
Evidence: the diff splits a component into dot-notation parts that share no state, or that every caller arranges the same way.
Not a finding: parts that read one shared state and that callers arrange differently.
Strength: opinion

## Ship a compound's provider beside its parts

The compound namespace ships its provider beside its parts, and the provider wraps its consumers and nothing else. The provider is the only place that reads the state source, so parts never know it.
Evidence: the diff adds a compound whose parts read a store or a query directly, or a provider that wraps much more than its parts.
Not a finding: a part that reads only the compound's own context.
Strength: opinion

## Give each part a narrow context, not props through the frame

A part reads a narrow context of state, actions, and meta through `use()`. Shared state never travels down through a layout frame and a prop on each part, but per-item identity stays a prop.
Evidence: the diff passes shared state through a layout component to each part as props.
Not a finding: an item id or index passed as a prop in a list.
Strength: opinion

## Keep a capability's compound parts private

A capability keeps its internal compounds private and exposes the finished UI. An app caller that assembles the capability's provider and parts holds its implementation. A reusable design-system compound is different: its parts are the public interface.
Evidence: the diff exports a capability's provider and parts from its entry file, or a caller outside the module assembles them.
Not a finding: a design-system compound, whose parts are its public interface.
Strength: opinion

## Let the React Compiler memoise

The React Compiler memoises. Manual `useMemo`, `useCallback`, or `React.memo` is a lint error that gets fixed, never suppressed.
Evidence: the diff adds `useMemo`, `useCallback` or `React.memo`, or a disable comment for a React Compiler error.
Not a finding: a value derived during render with no manual memo, which the compiler memoises.
Strength: opinion

# TypeScript

## Declare functions, not named arrows (Enforced by: `func-style`)

Function declarations over named const arrows. Arrows are for one-off inline callbacks.

## Give each named function one parameter

A named function or component takes at most one parameter, an object, and destructures it in the body, never in the signature. The call site names each value, like React props, and the signature stays one line. A callback whose arity someone else fixes, such as an `Array.map` callback or a DOM handler, is exempt.
Evidence: the diff adds or changes a named function or component so that it takes two or more parameters, or destructures its parameter in the signature.
Not a finding: a function written inline as a call argument, or a callback whose arity someone else fixes.
Strength: opinion

## Name an object type as an interface beside its function

An object type in a named function's parameter or result, or in a service shape, is a named interface such as `MergeBaseInput`, declared beside its function. An inline object type repeats in every signature that uses it, and a name gives callers something to import.
Evidence: the diff writes an inline object type in a named function's parameter or result, or in a service shape.
Not a finding: an object type in a one-off inline callback.
Strength: opinion

## Use functions and plain objects, not classes

Avoid classes and `this`. A class adds inheritance and binding complexity that functions and plain objects do not need.
Evidence: the diff adds a class, or code that relies on `this`.
Not a finding: a subclass that a platform or a library API requires, such as `Error` or a custom element.
Strength: opinion

## Replace an unsafe type assertion with a check

No unsafe type assertions. `satisfies`, predicates that check what they claim, and a typed `reduce` replace the cast.
Evidence: the diff adds `as` to a type that the value is not checked to be.
Not a finding: `as const`, or `satisfies` in place of a cast.
Strength: opinion

## Do not mutate a value you do not own

Do not mutate a value you do not own. `toSorted` over `sort`, Map and Set for repeated reads, `for...of` for real logic, `Object.keys` in place of `for...in`.
Evidence: the diff calls `sort`, `reverse` or `splice` on an argument or on state, or assigns to a property of one.
Not a finding: a mutation of an array or object that the function itself created.
Strength: opinion

## Keep a comment only for an outside constraint, a contract or an `@see`

A comment stays only for a constraint from outside our code, a public export's contract, or an `@see` to an ADR or upstream source. A surprise in our own code is reshaped with a rename, an extraction, a type, a test or a lint rule, not explained. When in doubt, delete the comment.
Evidence: the diff adds a comment that explains a surprise in its own code, or restates the name or the body of what it documents.
Not a finding: a comment that names a constraint from outside the code, states a public export's contract, or is an `@see` to an ADR or an upstream source.
Strength: opinion
