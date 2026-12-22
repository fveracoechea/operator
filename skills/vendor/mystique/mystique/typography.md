# Typography

Text goes through three components, and they carry the strongest guard in the system against one-off styling: none of them accepts `className` or `style`.
Neither do the text slots components are built from: a title, description, label or caption slot (`CardTitle`, `DialogDescription`, `FieldError`, `Label`, `TableCaption` and the rest) takes no `className` or `style` either, unlike its shadcn original.
The restriction lives in the prop type, so there is nowhere for an arbitrary text class to go.
`render` takes an element only, to swap in a component (a router `Link`, a Base UI `Title`, `Description` or `Label` primitive) with its tag, ref, ARIA and data attributes; the look still comes from the props.
`Text` and `Heading` throw on a `className` or `style` on that element outside production, and strip it in production.
Place a slot from its parent's layout, or a `Box` or `Flex` around it; a text utility that inherits goes on that wrapper.

| Component    | Element                                                   | For                                                      |
| ------------ | --------------------------------------------------------- | -------------------------------------------------------- |
| `Text`       | `span` by default; `as` takes `span`, `p`, `div`, `label` | body copy and labels                                     |
| `Heading`    | `h1`-`h6`, and `as` is required                           | headings                                                 |
| `InlineCode` | `code`                                                    | inline monospace, em-sized so it tracks its surroundings |

## Send every string through `Text`, `Heading` or `InlineCode`

A raw tag wearing text utilities sets its own size, weight, leading and tracking, and two of them written a week apart disagree on all four.
A component step bundles them, so those classes disappear.

```tsx
// Incorrect. Three recipes for what should be one voice.
<h1 className="text-4xl font-bold">{title}</h1>
<h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
<span className="text-muted-foreground text-xs">{label}</span>

// Correct.
<Heading as="h1" size="2xl">{title}</Heading>
<Heading as="h1" size="xl">{title}</Heading>
<Text size="xs" color="muted">{label}</Text>
```

`Text` takes `size`, `weight`, `color`, `wrap` and `clamp`.
`Heading` takes `size`, `color` and `wrap`, and has no `weight`, because every heading step bundles medium so that headings keep one visual voice. Two title steps bundle 400 weight instead: `size="section"` (24px) is a page's section title and `size="page"` (30px) is a page's title.
`size="figure"` is a hero-number step for values like `$6.4M`, medium like the rest, that adds tabular figures and the figure face.
`size="figure-lg"` is the larger figure step: 40px at 400 weight, for a card's key figure that the design draws above `figure`.
`Text figure` is the small numeric step, for a stat such as a `StatGroup` value: medium and tabular, overriding `size` and `weight`.
`Text numeric` sets only the number face and tabular digits, keeping `size` and `weight`; it can't be combined with `figure`.
Read the members of each from `node_modules/@terzo-ai/mystique/dist/index.d.ts`.

## Route every number to a figure step or `Text numeric`

Deciding which data is a number is the call site's job.
A featured number, one that anchors a card or a stat strip, goes in `Heading size="figure"` (or `size="figure-lg"`) or `Text figure`.
Any other number, such as a count in a list row, goes in `Text numeric`.
A column of amounts takes `numeric` on its `TableHead` and `TableCell` instead, which aligns the column to the end and sets the same face on every cell, so a `Text numeric` inside is redundant.

```tsx
// Incorrect. Body face, proportional digits: a column of amounts won't align.
<Text size="sm">{formatCurrency(amount)}</Text>

// Correct.
<Text numeric size="sm">{formatCurrency(amount)}</Text>
```

## Pick `as` from the document outline and `size` from the design

Size is decoupled from the tag, so a wrong heading level never _looks_ wrong.
Requiring `as` moves that mistake to compile time, where a screen reader defect becomes a type error instead.

```tsx
// Correct. Third level in the outline, second-largest step in the design.
<Heading as="h3" size="xl">
  {sectionTitle}
</Heading>
```

## Pass `Text` only what you are changing

`Text` has no default variants, so an omitted prop emits no class and the value arrives from the cascade.
A nested `<Text weight="semibold">` inside a `<Text size="sm">` keeps the small size.

`Heading` is the other way round, because a heading is structural rather than nested: it defaults to `size="md"`, `color="default"` and `wrap="balance"`.

## Put an unpropped text utility on a wrapper

Every text utility without a prop either inherits or paints through descendants, so an element around the component carries it.

```tsx
// Correct. `uppercase` and `text-center` have no props and need none.
<div className="text-center uppercase">
  <Text size="xs" weight="semibold" color="muted">
    {label}
  </Text>
</div>
```

An eyebrow, the capitals above a group, is `<Text size="xs" eyebrow>`: it
carries the tracking capitals need, so it takes no `tracking-*` wrapper.

A **mono eyebrow**, bare mono capitals with no box, is the same line with
`mono`: `<Text size="xs" weight="medium" color="muted" eyebrow mono>`. `mono` is
how `Text` takes the mono face, so it needs no `font-mono` wrapper, and it
can't be combined with `figure` or `numeric`, which set a face of their own. Keep
it at `xs`: 10px mono is for the boxed `MonoTag`, which is a label, not text.

The wrapper element is a `Box` (or a `Flex` / `Grid`) whenever it needs
padding, gap or placement of its own, because those are props and never
classes. A raw `<div className>` is the wrapper only when it carries nothing
the layout API covers, which in practice means text utilities alone:

```tsx
// Incorrect. Layout smuggled onto the text wrapper.
<div className="flex items-center gap-2 p-4 text-center">
  <Text size="sm">Total</Text>
</div>

// Correct. The wrapper places and pads through props; text utilities have none.
<Box p={4}>
  <div className="text-center uppercase">
    <Text size="sm">Total</Text>
  </div>
</Box>
```

Truncation and line clamping are the exceptions, because a wrapper clips where the text should ellipsize.
Those got props: `wrap="truncate"` for one line and `clamp` for several.
A line that must stay readable in full is `TruncatedText`: it adds a tooltip, and a tab stop, while the line is cut.
`wrap` also takes `balance`, `pretty` and `normal`: text wrapping inherits, but a text slot is itself the `Text` element and has no wrapper to carry it.

A need that survives both the props and a wrapper is a gap to file, and never a reason to reach for `className`.

## Style a link with `link`, `link-underlined` or `link-muted`

`link` and `link-underlined` since `@terzo-ai/mystique` 1.2.
A link is the app's own router `Link` or `<a>`, wearing one of three classes, each with the focus ring and no size or weight of its own, so it takes both from the text around it.

**A reader must see the link without hovering.**
In body text the color marks it: `link` is `--link` text, underlined on hover only, and `--link` holds 3:1 against `--foreground`.
In muted text the color cannot, because `--link` sits too close to `--muted-foreground`, so the underline marks it: `link-underlined` is the same link, underlined at rest.
Match the class to the text the link sits in: `Text color="muted"`, `text-muted-foreground`, a description, helper text or an empty state takes `link-underlined`.
`link-underlined` stays the default link in muted text.
`link-muted` is for a secondary link where the value itself is the link, such as a count or a metadata value that opens a detail view: it keeps `--muted-foreground`, is underlined at rest, and turns `--foreground` on hover.

```tsx
// Incorrect. A one-off recipe, and `text-brand` has no hover or focus state.
<Link to="/contracts/$id" params={{id}} className="text-brand hover:underline">
  View contract
</Link>

// Correct.
<Text as="p">
  Renewal is due on 1 March.{' '}
  <Link to="/contracts/$id" params={{id}} className="link">
    View contract
  </Link>
</Text>

// Correct. Muted text, so the underline marks the link.
<Text as="p" color="muted">
  Contracts renew automatically.{' '}
  <Link to="/settings/renewals" className="link-underlined">
    Change renewal settings
  </Link>
</Text>

// Correct. The count is the link, and it stays muted.
<Text as="p" size="sm" color="muted">
  <Link to="/contracts" search={{supplier}} className="link-muted">
    12 agreements
  </Link>
</Text>
```

Put the class on a link inside a `Text`, not on the element `Text`'s `render` takes, which carries no `className`.

A link that wraps an image or a logo and no text takes none of the three: they style text, and an underline and a link color have nothing to land on.
It wears `focus-visible:focus-ring` and the radius of what it wraps, so a keyboard reader sees it, and its image carries the `alt` that names the link.

```tsx
// Correct. The logo is the link; the focus ring is the only styling it needs.
<Link
  to="/suppliers/$id"
  params={{id}}
  className="focus-visible:focus-ring rounded-lg"
>
  <img src={supplier.logo} alt={supplier.name} />
</Link>
```

## Keep text on the scale

The body steps set 10/16, 12/20, 14/24, 16/28 and 18/32 from `2xs` to `lg`; prose is `md`.
`lede` (26/32, 400, -0.015em) is a card's lead sentence, such as a goal card's goal: a paragraph, so `Text as="p" size="lede"`, not a `Heading`.
The smallest body-copy step is `xs` (12px). `2xs` (10px) exists one rung below
it, but it is caption-only — figure captions, scan-line labels, and similar
micro text, never `as="p"` prose or anything read as body copy. An arbitrary
size below the scale is set by whoever typed the number, and a screen that
seems to need something smaller than `2xs` is one question for Design about a
new step rather than a decision to make per call site.

## Steps

1. Take `as` from the document outline, not from the size the text needs to look.
2. Pick `size` from the design.
3. Delete the `leading-*`, `tracking-*` and `font-*` classes. The step bundles line-height and tracking, and `Heading`, `CardTitle` and `ItemTitle` carry the display family themselves, so none of them belongs on the call site.
4. Move a surviving inheritable utility, such as `uppercase` or `text-center`, onto a wrapper.
5. File whatever is left, and leave the call site on the nearest step until the fix lands.

## Leave `italic` alone

Fonts: `font-sans` is Geist and carries body copy, `font-display` is Instrument Sans and
carries `Heading`, `CardTitle` and `ItemTitle`, `font-mono` is JetBrains Mono. The
figure steps, `Heading size="figure"` and `"figure-lg"` and `Text figure`, and `Text numeric` read `--font-figure` instead,
which defaults to the display face; redefine it on `:root` to set numbers apart without
touching headings. All self-hosted and delivered through npm. There are no italic faces,
so `italic` yields synthetic oblique. Avoid it.

An app that redefines `--font-sans` to change its typeface restyles body copy only;
headings keep Instrument Sans. Set `--font-display` to the same value for one family
everywhere, or override only `--font-sans` to have body copy differ from headings.
Instrument Sans covers Latin and Latin Extended, so a heading with glyphs outside those
falls back to the stack.

To trial a typography change app-wide, redefine the token on `:root`, not a prop or a class:
`--type-base` to scale every step at once, `--text-body-*`, `--text-heading-*` and their `--line-height`, `--font-weight` and
`--letter-spacing` sub-keys, `--text-weight-*` for `Text`'s `weight`, and `--text-code`.
Control labels read the body tokens too: `--text-body-xs` for `Button size="xs"`, a `strip` tab,
menu group labels, shortcuts, `StatusTag` and `CountPill`, `--text-body-sm` for every other `Button` size, menu and
select items, inputs at `md` and up, card body text, `CardDescription`, other tabs and tab panels.
Their weights read `--text-weight-*`. See the typography spec's Consumer
overrides section.
