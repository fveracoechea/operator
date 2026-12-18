# Fix `deep-modules/module-interface`

At an application object entry, export one named PascalCase object.
Expose operations and selected internal groups as its properties.
Keep caller-facing types and meaningful data constants alongside it.

```ts
import { play } from "./play";
import * as selectors from "./selectors";
import * as UI from "./ui/main";

export type MovieId = string;
export const MOVIE_TIMEOUT = 500;
export const Defaults = { autoplay: false };
export const GENRES = ["drama", "comedy"];
export const Movie = {
  play,
  selectors,
  UI,
};
```

Methods, function references, shorthand properties and nested groups are valid.
Neither freezing nor `as const` is required.
Parentheses, assertions, non-null assertions and `satisfies` do not change the classification.
Data-only objects and arrays remain constants, not additional operation interfaces.
An interface can itself contain only data.

Move a standalone function onto the object:

```ts
function play() {}
export const Movie = { play };
```

Exported function declarations, arrow functions, function expressions and known local callable aliases fail.
Local export specifiers receive the same check.
Default exports and value wildcard exports such as `export *` and `export * as Name` are not named application interface objects.
Use one application interface rather than several operation objects.

## Re-export schemas, errors and types

Callers reach a module through its entry.
The entry re-exports by name the values callers parse, encode or match from the `schemas.ts` and `errors.ts` beside it:

```ts
export { MovieId, MovieSummary } from "./schemas";
export { MovieNotFound } from "./errors";
export type { PlayInput } from "./play";
export type * from "./types";
```

Configured schema entries, such as `schemas.generated.ts`, count as schema files here.
A type re-export from any file passes, whether `export type { ... }`, `export { type ... }` or `export type *`.
A value re-exported from any other file fails once per name, including another folder's `schemas.ts`, a sub-module's `errors.ts` and a package.
Reach that value through the interface object instead.

## Analysis limits

The check follows local bindings and guards binding cycles.
It does not infer imported values or the return types of calls.
Opaque imported, computed and call-initialized constants receive no speculative callable finding.
Passing lint does not prove that an opaque constant is non-callable or that a module is deep.

The rule checks configured existing object entries directly in a module root, not missing files or sub-module entries.
Schemas, framework server-function entries and ownerless library functions keep their named exports.
The rule does not require an object entry to exist for a server-function-only module.
The pinned no-barrel rule remains enabled in the Movie command fixtures without an entry exception.

## Compose and promote capabilities

Movie can own an internal Media object, its `selectors`, `queryOptions`, `mutationOptions` and `formOptions` groups, and UI:

```ts
import { formOptions } from "./form-options";
import { Media } from "./media/main";
import { queryOptions, mutationOptions } from "./query-options/main";
import * as selectors from "./selectors";
import * as UI from "./ui/main";

export const Movie = {
  async play(id: string) {
    const video = await Media.find(id);
    return Media.play(video);
  },
  selectors,
  queryOptions,
  mutationOptions,
  formOptions,
  UI,
};
```

A group starts as a file beside the entry, `selectors.ts`, `query-options.ts` or `form-options.ts`.
It becomes `selectors/main.ts`, `query-options/main.ts` or `form-options/main.ts` when it gains a second file.
The property, the file or folder and the lint setting carry one name.

`selectors` and `ui` export named functions and components, and the parent imports them whole with `import * as selectors` and `import * as UI`.
Every other sub-module entry, such as Media, exports one object.
Curated named exports and `export * as Cast` inside the selectors group remain compatible with pinned `oxc/no-barrel-file`.
Each internal entry has its own corresponding behavior beside-test.
Other top-level features cannot import Movie's internal Media entry or its group files.

When TvShows also needs Media, promote Media into a sibling top-level module.
Movie and TvShows then import `../media/main`, not Movie's private child.
Keep the Media interface and its behavior tests together during promotion.
The packed acceptance test checks both layouts before and after this move.

For an invalid-configuration finding, correct the `settings["deep-modules"]` object.
See the [configuration contract](../README.md#consumer-configuration).
Paths resolve from the consumer command's working directory and its configured project root.
