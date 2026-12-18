# deep-modules/synchronous-selectors

Selectors have a synchronous contract. This rule rejects explicit asynchronous syntax, not impurity.
It reports async functions, awaited selector values, awaits in implementations and explicit `Promise` return contracts.
It also checks the predicate and projection functions a selector returns.
A selector with no parameter that returns a function hides nothing, and the rule reports it too.

## Recognized selectors

A feature's `selectors` group starts as `selectors.ts` beside its entry.
It becomes `selectors/main.ts` when it gains a second file.
The rule checks the exports of `selectors.ts` in any module folder and of every file below a `selectors/` folder.
The shared `settings["deep-modules"]` configuration has `selectorSubmodules: ["selectors"]` by default.
These names are file stems and folder names, not paths or globs.
Set another list to declare your project's selector group names. An empty list disables file and folder recognition.
Shared module roots, library-root precedence, production-file discovery and exclusions still apply.
Tests, declaration files and files directly in a module root are not selectors.

The rule also checks statically traceable `selectors` groups on exported objects, including nested groups.
The parent imports the group whole and exposes it under that exact name:

```ts
import * as selectors from "./selectors";

export const Movie = {
  async play(id: string) {
    return loadAndPlay(id);
  },
  selectors,
};
```

`Movie.play` is not a selector. The retired `selector` property is not a selector group.

## Valid selectors

A direct selector takes the domain value as its parameter, so it fits `select`, `map` and `filter` alike.
A higher-order selector takes at least one parameter that is not the data and returns a function over the data.

```ts
export function isReleased(movie: MovieSummary) {
  return movie.status === "released";
}

export function budgetIsBiggerThan(minimum: number) {
  return function hasBudget(movie: MovieSummary) {
    return movie.budget > minimum;
  };
}

export function toCast(predicate: (person: Person) => boolean) {
  return function selectCast(movie: MovieSummary) {
    return movie.cast.filter(predicate);
  };
}
```

Methods, function references and curated objects also pass.

## Findings

Making the returned `hasBudget` or `selectCast` function async fails.
Direct `Promise<T>` and `globalThis.Promise<T>` return annotations fail, including unions and returned function signatures.
Explicit function annotations on selector variables and syntax assertions receive the same check.

A selector with no parameter that returns a function fails, such as `export const isReleased = () => (movie) => ...`.
Take the data as the parameter, or a value that is not the data.
Only the exported selector is checked; a function a higher-order selector returns can take any parameters.
When the returned function is asynchronous, the rule reports the asynchronous contract instead.

## Static tracing

The rule follows named imports, namespace imports and properties, immutable local aliases, named re-exports and syntax wrappers.
It uses the package's shared project-relative, configured-alias and package-self import resolution.
It parses local dependencies without executing them.
Imported violations point to the exposing selector group in the linted file.
Binding and export cycles stop tracing.

Computed properties, mutable aliases, destructuring aliases, call-initialized values and opaque dependencies can stop tracing.
Type aliases are not a type-checker substitute.
An opaque value receives no invented synchrony or purity finding.
An unused async function elsewhere in the module does not become a selector.

## Behavioral limits

Passing this rule does not prove purity, absence of IO, unchanged inputs or hidden promise behavior.
Behavioral tests and review own those properties.
Do not replace those tests with a lint assertion or silence this rule by hiding async behavior behind an opaque factory.
