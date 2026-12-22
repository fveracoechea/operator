# Color and variants

Two token families sit behind every color in the library.
Picking the wrong one is the mistake that survives review, because both compile and both look deliberate.

## Ask whether the color carries meaning

Semantic tokens mean meaning: `destructive` is bad, `warning` needs attention, `success` worked, `info` is informational.
A color on a label never names a category.
A category is told apart by its word, in a neutral `MonoTag`.

One question decides it: **does the color carry something a screen reader user would also need?**
If it does, it is semantic, and the meaning belongs in the text or an ARIA label as well, because color alone is never the information.
If it does not, the label takes no color of its own.

```tsx
type Status = NonNullable<StatusTagProps['status']>

// Incorrect. These are workflow stages, so a caution color says something the copy does not.
const STAGE_STATUS: Record<Stage, Status> = {
  New: 'info',
  'In review': 'warning',
  Actioned: 'success',
}

// Correct. A stage with no severity is a kind, and every kind is the same grey.
<MonoTag tone="neutral">{stage}</MonoTag>
```

`Badge`'s eight color variants (`purple`, `green` and the rest) are deprecated with `Badge`.
Do not reach for one to tell categories apart, and do not map one to a semantic role.
Which label a value takes is in [components.md](components.md).

## Reach for a token utility, and read which ones exist from the installed package

A token utility is the whole color surface.
A raw hex, an `oklch()`, a Tailwind palette class such as `bg-green-500`, and a `style` color all sit outside it, and none of them tracks the theme.
The palette is the token layer's source, not its API.

The installed package is the authority on what compiles, and it answers for the version the project actually has:

- **Token utilities**: search `node_modules/@terzo-ai/mystique/dist/styles.css` for the custom property, for example `--muted` or `--tag-neutral-foreground`.
- **Variant unions**: read `node_modules/@terzo-ai/mystique/dist/index.d.ts`, which carries the members of `MonoTag`, `StatusTag`, `Button` and the rest.

Check there before you assume a utility or a variant name exists.

## The wired color surface

Every one of these compiles. Nothing else does.

**Surfaces and text**

`bg-background` / `text-foreground` (the page), `bg-card` / `text-card-foreground`,
`bg-popover` / `text-popover-foreground`, `bg-muted` / `text-muted-foreground`,
`bg-accent` / `text-accent-foreground`, `bg-primary` / `text-primary-foreground`,
`bg-secondary` / `text-secondary-foreground`.

**Semantic**

| Token           | Utility                                                    | Says                  |
| --------------- | ---------------------------------------------------------- | --------------------- |
| `--destructive` | `bg-destructive`, `text-destructive`, `border-destructive` | this is bad           |
| `--warning`     | `bg-warning`, `text-warning`, `border-warning`             | this needs attention  |
| `--success`     | `bg-success`, `text-success`, `border-success`             | this worked           |
| `--info`        | `bg-info`, `text-info`, `border-info`                      | this is informational |

**Labels**

`text-tag-neutral-foreground` is the one grey of a neutral `MonoTag` and a
`muted` `StatusTag`, on `bg-muted` or bare; the grey `CountPill` paints
`--secondary` instead. `bg-tag-brand` and `bg-tag-notice` are `MonoTag`'s two plum fills
under `text-brand-foreground`. `MonoTag`, `StatusTag` and `CountPill` paint
these; you rarely write them yourself.

**Badge colors (deprecated)**

`--badge-{color}-{background,foreground,border}` for eight colors still
compile while `Badge` exists. New code does not use them.

**Brand**

`text-brand` / `border-brand` for plum text, borders, icons and links;
`bg-brand-fill` / `text-brand-foreground` for a solid that carries white text;
`bg-brand-soft` for a tinted chip, avatar fill or selected pill. In dark mode
`--brand` is lilac and `--brand-fill` is a deeper plum, so a component that
writes `bg-brand-fill text-brand-foreground` picks the right one automatically.
Never put `text-brand-foreground` on `bg-brand`.

**Tinted status fills**

A tag or chip that carries `text-success` and friends sits on the role's own
translucent tint: `bg-success/10 text-success`, the pairing the contrast
report measures. There is no opaque soft fill; the `*-soft` roles were deleted
unused, and the 100 and 950 steps of each status ramp are where one would come
from if it returns.

**Solid status fills**

Text on a solid `bg-success`, `bg-warning` or `bg-info` is
`text-success-foreground`, `text-warning-foreground` or `text-info-foreground`:
white in light, near-black in dark. Not `text-background` or `text-white`,
which only happen to work in one theme.

**Boundaries and focus**

`border-border`, `border-input`, `ring-ring`, `outline-ring`.

Focus on an element you build is `focus-visible:focus-ring`, and nothing else:
the utility draws the 2px `--ring-contrast` outline that clears 3:1 and the
soft `--ring` halo under it, at `ring-focus` width, so a hand-written chain
(`focus-visible:ring-focus focus-visible:ring-ring/50`, `focus-visible:ring-2`,
`focus-visible:outline-ring`) is a second, weaker focus ring. Every Mystique
control already wears it. Written under the state that shows it, like
`hover-layer` under `hover:`, so a container that draws focus for a control
inside it writes its own variant: `focus-within:focus-ring`. Never write a
ring width out (`ring-3`, `ring-[3px]`); `ring-focus` reads
`--focus-ring-width`, so every state ring stays the same width.

```tsx
// Incorrect. A copied chain, with the halo dimmed to 1.5:1 and no outline.
<a href={supplier.url} className="focus-visible:ring-focus focus-visible:ring-ring/50 outline-none rounded-lg">
  <img src={supplier.logo} alt={supplier.name} />
</a>

// Correct.
<a href={supplier.url} className="focus-visible:focus-ring rounded-lg">
  <img src={supplier.logo} alt={supplier.name} />
</a>
```

**The app frame**

`bg-background` is the one ground: the page, and what shows behind the rail
and around every panel. `bg-sidebar` is the rail, and references the ground.
A content panel is a `Card`, so it paints `bg-card`. There is no stage or
shell token; a panel that wants its own ground is a card on the page.

**Overlay and thumb**

`bg-overlay`, the scrim behind a modal (Dialog, AlertDialog, Sheet,
Drawer). It is 28% black in light and 28% `gray-500` in dark, with no backdrop blur.
In dark it makes the page behind a modal lighter than the modal surface. That is intended, so do not darken it.
`bg-thumb` is the Slider's own knob, there for Slider rather than your markup. Not `bg-black/10` or
`bg-white`: those are palette classes and skip the roles.

**Primitive ramps (`tokens.css`, `@theme`)**

`gray-50`…`gray-950`, `plum-50`…`plum-950`, `sand-50`…`sand-200` and the four
status ramps `destructive-50`…`destructive-950`, `info-*`, `success-*`,
`warning-*` compile as ordinary Tailwind colors (`bg-plum-100`,
`text-gray-700`). `gray` **replaces** Tailwind's cool gray. These are
primitives, not roles: reach for a role first, and treat a color no role
expresses as a token gap to file (step 7), not a reason to paint `plum-500` or
`success-500` in a component. A status ramp shares its name with a role, so
`bg-success` is the role and `bg-success-700` is the step it points at in
light; write the role.

**Hover and pressed states**

`bg-hover` / `bg-pressed` for a control with no fill of its own (a ghost
button, a menu row, a table row), `bg-hover-subtle` for a filled card that
is also a link (an attachment chip),
`bg-primary-hover` / `bg-primary-pressed`, `bg-secondary-hover` /
`bg-secondary-pressed`, `bg-destructive-hover` / `bg-destructive-pressed` (with
`text-destructive-hover-foreground` / `text-destructive-pressed-foreground`, the
ink that holds 4.5:1 on each fill),
`bg-card-hover`, `bg-sidebar-pressed`, and the `hover-layer` utility, which
tints any colored fill from above. Write `hover:bg-primary-hover`, not
`hover:bg-primary/80`: the tokens carry their dark values, so a state needs no
`dark:` restatement. Don't pair `hover:bg-*` with a resting `dark:bg-*` on
the same element: the `dark` variant is emitted later at the same
specificity, so it hides the hover in dark. Use `bg-control` for an
outlined control's resting fill instead, and `bg-field` for a text field's
(`Input`, `Textarea`, `SelectTrigger`).

**Sidebar**

`bg-sidebar`, `text-sidebar-foreground`, `bg-sidebar-accent`,
`text-sidebar-accent-foreground`, `border-sidebar-border`, `ring-sidebar-ring`,
`bg-sidebar-pressed`.

**Charts**

Mystique ships no chart component. Draw the chart with TanStack Charts and paint its marks with the
tokens below.

Two series, and the chart's own sentence picks between them. One chart takes one series and nothing
else, because mixing them makes a rank look like a category.

`--color-chart-categorical-1` through `-4` for series that are different things: products, regions,
suppliers. Slot 1 is plum; slots 2 to 4 are the warning, success and info tones, so a series that
**means** at-risk, healthy or informational gets the tone the word carries everywhere else. Give a
series a tone it does not mean and the color asserts what the data does not. The four part by hue
and not by weight (light warning against success is 1.07:1, and amber against green is the common
color-blind confusion pair), so the legend and the accessible name carry the series, never the fill.

`--color-chart-plum-1` through `-5` for ranked parts of one measure: a share, a spend mix, a funnel.
Deep to soft in light, lifted in dark. Slot 5 is the tail and is faint against the surface on
purpose (1.43:1 on `--card` in light, 1.24:1 in dark), so a band drawn in it needs its neighbors or
a label. Do not give it a series that has to stand alone.

There is no unnamed numbered series. `--color-chart-1` through `--color-chart-5` were exactly that,
and a slot that says nothing about which kind of chart it draws is what let a rank and a category
swap places, so the names are retired rather than re-pointed at the ramp.

Each series is capped at what it declares: more categories than slots means fewer categories drawn,
never one more color picked at the call site. A chart library with a longer default range is not a
reason to fill it. Pass the series as an explicit range of its own length, so the library cannot
reach past the last slot for a color Mystique did not choose.

`--color-chart-muted` is the neutral step, for a band that carries **no** category, such as an
`other` bucket folding the tail of a long list. Never hand it out by position. It sits under
1.4.11's 3:1 as a documented exception (#341), so the band's share must also be in the legend, the
tooltip and the chart's accessible name.

### Destructive fills from the destructive ramp

There is no `--destructive-foreground` and no `text-destructive-foreground`.
`Button`'s destructive treatment is a ramp fill (destructive-100 / 200 / 300 in
light, 950 / 900 / 800 in dark) under `text-destructive`, and that is the
design, not a stopgap. Do not paint `bg-destructive` behind text.

The one exception is `Timeline`'s filled destructive indicator, a 24px disc
that marks a term that has ended. It paints `bg-destructive text-background`,
and the token-set test measures `--background` on `--destructive` in both
themes, so the one-theme caveat above does not apply to it. Do not copy the
pattern: a second solid destructive fill is the call site that earns
`--destructive-foreground`, and it adds the token rather than `text-background`.

## Build a color map from static literals

Tailwind's scanner only sees class names that appear literally in the source, so an interpolated class generates no CSS and fails silently.

```ts
// Incorrect. Nothing generates these classes.
const toneClass = (tone: Tone) => `text-${tone}`

// Correct. The type derives the class name; the value is still written out,
// because the scanner reads source, not types.
const TONE_CLASS: {[K in Tone]: `text-${K}`} = {
  success: 'text-success',
  warning: 'text-warning',
}
```

## Let the token layer switch the theme

`.dark` on `<html>` activates the dark theme. Mystique ships the CSS. Toggling
the class is the Consumer's job.

Every token already carries a light value and a dark value, so a `dark:` class means one of three things:
the token is right and the class is redundant, the two themes need different **structure** rather than different values, or a token is missing.
Keep it for the middle case, with a comment naming the structure that differs. File the third.

`MonoTag`'s five tones carry no `dark:` classes at all. That is the model.

## Check the token's own alpha before you add `/N`

Tailwind's `/N` compiles to a `color-mix` that multiplies the token's existing alpha rather than replacing it, and several dark tokens are themselves translucent.

Dark `--ring` is `#c493d1` at 45%. The library wrote `ring-ring/50` on it for its focus ring until `focus-ring` replaced the chain:

| Class          | What it looks like it does | What it actually paints |
| -------------- | -------------------------- | ----------------------- |
| `ring-ring/50` | `#c493d1` at 50%           | `#c493d1` at **22.5%**  |

You cannot reason about the result by reading the class.

The number in the class is not the alpha you get, so read the token's value in the shipped CSS before you trust it.
Prefer a token that already holds the intended value over a modifier that derives one.
When a state needs a color no token expresses, that is a designer ask rather than a number to tune by eye.
