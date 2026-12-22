# Layout

Five components carry every layout: `Box`, `Flex`, `Grid`, `Container` and `Bleed`.
They _are_ the wrapper the typography rules push spacing and placement onto, so text has no layout props, layout has no text props, and composing the two needs no `className`.

Since `@terzo-ai/mystique` 0.26.

## Reach for `Flex`, `Grid`, `Container` and `Bleed` before `Box`

`Box` is the escape hatch, not the default.
It exists for a padded semantic element, or a grid or flex child that needs placement props. Nothing common should require it.

```tsx
// Correct. A vertical stack is a Flex; there is no separate Stack.
<Flex direction="column" gap={4}>
  <Heading as="h2" size="lg">
    {title}
  </Heading>
  <Text color="muted">{summary}</Text>
</Flex>
```

The page grid is `<Container><Grid columns={12}>`: `Container` caps the width, `Grid` carries the columns.

## Pass layout through props, because these components refuse `className`

They accept no `className` and no `style`, anywhere, and a value is a union member or it is not a prop.
There are no `string` escape hatches, no `enum | string`, no arbitrary lengths.
`Box`, `Flex` and `Grid` take `render` for a component that needs layout props (a router `Link`), under the same no-class rule as typography: the element brings its tag, ref, ARIA and data attributes, never a `className` or `style`, and the layout still comes from the props; `Container` and `Bleed` do not take it.

A layout the API cannot express is an API gap: file an issue against Mystique.
Adding a member to a union is non-breaking, so the unions start small on purpose.

## Take spacing from the closed scale

One scale is shared by `gap`, padding and `Bleed`: `0 1 2 3 4 5 6 8 10 12 16 20`.
Numbers are Tailwind's spacing multiplier (1 step = 0.25rem = 4px), so the prop value and the emitted class agree and no translation table exists.

Half steps (`0.5`, `1.5`, `2.5`) are deliberately absent: they belong to control internals, such as an icon-to-label gap, which a component writes as a raw utility inside itself.
A half step in app code is a sign the spacing belongs to a component.

`Bleed` takes the lower half only, `1 2 3 4 6`. A larger bleed is a sign the parent should not be padding.

## Take height from `height`, `minHeight` or a square `size`, width from `minWidth`, and let `grow` fill a column

`Box`, `Flex` and `Grid` take two base-only height props, both relational: `height` is `full` or `screen`, `minHeight` is `0`, `full` or `screen`.
`screen` is the small viewport (`svh`), the measure `SidebarProvider` already uses, so a shell and the sidebar inside it agree.
Free numbered heights are deliberately absent: a free fixed height belongs to a component's `size` prop.
The one carve-out (2026-11-13) is `Box`'s own square `size` — a reserved icon slot that sets a fixed width and height together at a single step (`size={5}` today, a closed union of used steps, not the whole scale). Reach for it when you need an icon-sized square, as `FamilyGlyph` does; it is not a general width, and `size` cannot combine with `height` or `minHeight`.
There is no free `width` twin: a block element already fills its parent's width, so the fill is omission, and width is otherwise `colSpan`, `grow`, `Container size` or a form control's own `width` (`full` or `fit`, [shape-and-size.md](shape-and-size.md)).
The one prop on the width axis besides the square `size` is `minWidth={0}`, its only value, the horizontal twin of `minHeight={0}`: it lifts a flex row child's `min-width: auto` floor so a title truncates instead of pushing its parent past the viewport.
`overflow="hidden"` is not a substitute; it clips, and a ring drawn outside a child's box goes missing behind it.

Most of what looks like a height need is `grow`.
A flex column child also defaults to `min-height: auto` and will not shrink below its content, so `<Box grow overflow="auto">` inside a column overflows instead of scrolling until `minHeight={0}` lets it shrink.

| Need                                                                             | Reach for                                             |
| -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Child fills the remaining space in a column                                      | `grow`, not `height="full"`                           |
| Child fills a parent with a definite height (a `ResizablePanel`, a sidebar body) | `height="full"`                                       |
| App shell fills the viewport, document-style page                                | `minHeight="screen"`                                  |
| App shell fills the viewport, fixed with internal scrolling                      | `height="screen"` plus `overflow="hidden"`            |
| Scroll region inside a column                                                    | `grow` plus `minHeight={0}` plus `overflow="auto"`    |
| Truncating child in a flex row                                                   | `minWidth={0}` on that child, not `overflow="hidden"` |

A scroll region whose content holds nothing focusable, such as a tray of page thumbnails or a read-only log, is a `ScrollArea` with that `Box` around it, not a `Box overflow="auto"` alone: `ScrollArea` puts its viewport in the Tab order while it overflows and draws the focus ring on it, so a keyboard reader can reach and scroll it, which a plain overflowing box fails (axe's scrollable-region-focusable rule).
`Box overflow="auto"` is for a region whose content is itself reachable by keyboard.

```tsx
// BAD: the shell and the scroll region are classes no guard measures.
<div className="flex flex-col h-svh">
  <Header />
  <div className="flex-1 min-h-0 overflow-auto">{body}</div>
</div>

// GOOD: the same shell as props. minHeight={0} is what lets the row shrink
// below its content, so it scrolls instead of pushing the shell past the
// viewport.
<Flex direction="column" height="screen" overflow="hidden">
  <Header />
  <Box grow minHeight={0} overflow="auto">
    {body}
  </Box>
</Flex>
```

```tsx
// BAD: a raw div for min-w-0, or an overflow="hidden" wrapper that clips a
// child's outside ring.
<div className="flex min-w-0 flex-1 flex-col">
  <Text wrap="truncate">{title}</Text>
</div>

// GOOD: the row child lifts its own floor, so the title truncates and the
// action cluster beside it keeps its width.
<Flex align="center" gap={3}>
  <Flex direction="column" grow minWidth={0}>
    <Text wrap="truncate">{title}</Text>
  </Flex>
  <Box shrink={false}>{actions}</Box>
</Flex>
```

## Anchor an absolutely placed child with `position="relative"` on its pane

`Box`, `Flex` and `Grid` take a base-only `position`, and `relative` is its only value.
It makes the pane the containing block of an absolutely placed child, such as a control floated into a corner, which a `className`-free layout component cannot do otherwise.
`absolute` and `sticky` are not props, because they are half-useful without inset and z-index props.

```tsx
// The strip is placed against this pane's corner, not the page's.
<Flex direction="column" grow minWidth={0} position="relative">
  {viewer}
  <ReopenStrip />
</Flex>
```

## Give an `@` key a `<Container query>` to resolve against

`@` keys resolve against the nearest `<Container query>`.
With none above them the rules never match, **silently**: nothing throws, nothing warns, and the element stays at its `initial` value at every width.

```tsx
// Incorrect. No <Container query> above it, so the @md rule never fires.
<Grid columns={{initial: 1, '@md': 2}} gap={2}>

// Correct. A sizeless Container is not a no-op; it is still the query root.
<Container query>
  <Grid columns={{initial: 1, '@md': 2}} gap={2}>
```

When a responsive prop does nothing, check in this order:

1. Are the keys `@` keys? If so, is there a `<Container query>` above the
   element - not a `Card`, a `CardHeader` or a `FieldGroup`, which are
   containers with other names?
2. Is the container actually past the step? The `@` values are small: `@md` is
   448px, not 768px.
3. Is the prop responsive at all? A base-only prop under an object is a compile
   error, so this one shows up in the editor.

The query is named (`@md/layout:`, not `@md:`) because the library already declares containers of its own: an anonymous `@md:` resolves to the nearest ancestor with any container-type, so a `Flex` inside a card header would measure the header rather than the page.

## Keep one breakpoint family per value and per element

Viewport keys (`md`) and container keys (`@md`) never mix.
Both rules are compile errors, not runtime warnings, because the other family's keys are typed `never` on every responsive object.

```tsx
// Incorrect. One family per value: `@lg` is typed never under viewport keys.
<Grid columns={{initial: 1, md: 2, '@lg': 4}} />

// Incorrect. One family per element: `gap` is checked against the family
// `columns` picked.
<Grid columns={{'@lg': 3}} gap={{md: 4}} />
```

The rule is per element, not per tree, so two sibling elements may use different families.
Read the tail of the error chain: the prop it names is the one on the wrong family.

Not every prop is responsive. A base-only prop takes a plain value only (`pt={4}`); a responsive prop takes either.

## Match a `Bleed` to its parent's padding, and use `CardContent bleed` inside a `Card`

Sometimes a child must reach its parent's edges instead of sitting inside the
padding: a status band, a divider, an image, a row of chips that scrolls under
the edge. Never write a negative margin class for this. Mystique has exactly
two layout tools, and which one you reach for depends on one question: **is the
padded parent a `Card`?** A list row whose content stays on the card's edge
while only its fill reaches past it takes a third, `<Item bleed>`. A popover is not a layout parent: content that
reaches its edges takes `<PopoverContent bleed>` (see `shape-and-size.md`).

| The padded parent is…                                                   | Reach for                                                            | Why                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `Box`, `Flex` or `Grid` you padded with a step                        | `<Bleed horizontal={n}>` with `n` equal to the parent's padding step | You typed the padding, so you can type the matching bleed. The two numbers must agree.                                                                                                                                                                                                             |
| A `Card`                                                                | `<CardContent bleed>` on its own row. **Not `Bleed`.**               | `Card` pads with `--card-spacing`, not a step the consumer typed, so no `Bleed` step can be guaranteed to match it. The card owns its bleed: `Card` itself carries no horizontal padding, so `<CardContent bleed>` just drops the row's own `px` and is flush at every size with nothing to match. |
| A `Card`, and only a list row's hover fill should pass the content edge | `<Item bleed>` in a plain `CardContent`                              | The row's content stays on the card's content edge, in line with the title; the fill reaches one step past it. `CardContent bleed` would put the content flush with the card's edge.                                                                                                               |

```tsx
// GOOD: outside a Card, the bleed step equals the parent's padding step
<Box p={4}>
  <Text>Body copy.</Text>
  <Bleed horizontal={4}>
    <StatusBand />
  </Bleed>
</Box>

// GOOD: inside a Card, the card owns the bleed. Nothing to match.
<Card size="sm">
  <CardContent>Body copy.</CardContent>
  <CardContent bleed>
    <StatusBand />
  </CardContent>
</Card>

// BAD: a Bleed inside a Card. Flush in a default card, 4px over the edge in a
// small one, and wrong again the moment the card's size changes.
<Card size="sm">
  <CardContent>
    <Bleed horizontal={4}>
      <StatusBand />
    </Bleed>
  </CardContent>
</Card>
```

A bleeding row has no inline padding. For a scrolling chip row inside a card,
nest a plain `CardContent` inside the bleeding one to put the card's padding
back and make it the scroll container.
