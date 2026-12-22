# Shape and size

A control's geometry belongs to the component.
The shape sits on the variants base, the height comes from a prop, and the padding is coupled to both.

## Let the control keep its shape

A control's radius sits on the **base** of its variants function, so no size overrides it and no call site restates it.
A control that needs a different shape is a different control, which is a Design conversation.

`Button` (all sizes, including the square `size-*` icon sizes), `ButtonGroup`
(the two outer end caps), `ButtonGroupText` and the `Tabs` `default` list draw
`rounded-lg`, which is `--radius`: the same corner as the cards, inputs and
popups around them. A tab inside that list draws `rounded-md`, the tighter
inner corner.

Still a pill (`rounded-full`): `Toggle`, `ToggleGroup`. Leave them as they are and file it, rather
than squaring one at a call site.

Two shapes are deliberate rather than broken:

- A joined `ButtonGroup` or `ToggleGroup` squares the seams between adjacent segments, so the row reads as one continuous shape instead of a line of controls with gaps. The child needs no radius override.
- `Tabs` `variant="line"` keeps a squared trigger (`rounded-md`), because it draws an underline rather than an enclosing shape.

Do not put a radius class on a `Button`, a `Toggle`, or a tab, whether to round
it further or to square it off. If a control needs a different shape, it is a
different control, and that is a Design conversation.
The one exception lives inside the library: a component that seats a `Button`
inside another control's frame, like `InputGroupButton`, sets the tighter
inner corner itself, on the radius scale.

## Take height from the `size` prop

A control's height comes from its `size` prop, never from a class.
A layout that fills its parent or the viewport is `height` on `Box`, `Flex` or `Grid` ([layout.md](layout.md)); that prop has no numbered steps, so the two never overlap.

| Size      | `Button` / `Toggle` height | Icon-only                |
| --------- | -------------------------- | ------------------------ |
| `2xs`     | —                          | `size-5` (`Button` only) |
| `xs`      | `h-6`                      | `size-6`                 |
| `sm`      | `h-7`                      | `size-7`                 |
| `default` | `h-8`                      | `size-8`                 |
| `lg`      | `h-9`                      | `size-9`                 |
| `xl`      | `h-12` (`Button` only)     | —                        |

`icon-2xs` is a compact box whose hit target pads out to 24px: 20px with a 14px icon on `Button`, for the actions inside a dense list row, and 16px on `InputGroupButton`, for a chip's remove control. The pad reaches past each edge, so space neighbours by at least its width on both sides, never in a `ButtonGroup`: `gap-1` for `Button` (2px pad), `gap-2` for `InputGroupButton` (4px pad).

`InputGroup` takes `default` (`h-8`) and `xl` (`h-12`), a list row's height, for a field that opens in place of a row.
At `xl` the input keeps `body-md` text and an addon's button sits at the addon's padding, so neither takes a class.

Horizontal padding is coupled to the size step (12px at `default`), and to the icon side via `data-icon`.
`link` is the one variant with none, and a 20px box rather than the size's height.
Overriding `px-*` on a control therefore breaks its spacing at every size, not just the one you looked at.

```tsx
// Incorrect. A height class and a padding class fight the size prop.
<Button className="h-7 px-2">Save</Button>

// Correct.
<Button size="sm">Save</Button>
```

## Set a control's width with `width`, `full` or `fit`

`width` since `@terzo-ai/mystique` 1.18.
`Input`, `Textarea`, `InputGroup`, `SelectTrigger`, `NativeSelect`, `ComboboxInput` and `ComboboxChips` take `width="full"` or `width="fit"`, and nothing else on the width axis: `full` fills the parent, `fit` is the content's own width.
Omitted, a text control fills and a select fits, which is what each did before the prop.
There is no numbered step: a control that must hold a fixed width is a gap to file with its call site, not a `w-48`.
A `Field` fills a control that states no width and leaves a stated one alone, so `width="fit"` holds inside a field too.

```tsx
// Incorrect. A width class on a control, which no guard measures.
<SelectTrigger className="w-full">

// Correct. The select fills its grid cell.
<SelectTrigger width="full">

// Correct. A short code takes its own width in a row of controls.
<Input width="fit" size={6} aria-label="Postcode" />
```

## Use the radius scale

Cards, alerts, popups, inputs and buttons take `rounded-lg`.

| Utility        | Value                                                      |
| -------------- | ---------------------------------------------------------- |
| `rounded-xs`   | `calc(var(--radius) - 6px)`                                |
| `rounded-sm`   | `calc(var(--radius) - 4px)`                                |
| `rounded-md`   | `calc(var(--radius) - 2px)`                                |
| `rounded-lg`   | `var(--radius)` = `0.5rem`                                 |
| `rounded-xl`   | `calc(var(--radius) + 4px)`                                |
| `rounded-2xl`  | `calc(var(--radius) + 8px)`                                |
| `rounded-3xl`  | `calc(var(--radius) + 16px)`                               |
| `rounded-4xl`  | `calc(var(--radius) + 24px)`                               |
| `rounded-full` | the pill: avatars, switches, and the controls listed above |

Every step runs off the single `--radius` knob, so an arbitrary value such as `rounded-[10px]` leaves the scale behind and stops moving when the knob turns.

## Let the component size its own icons

An icon as a direct child is sized and spaced by the component.
Tag a leading or trailing icon with `data-icon="inline-start"` or `data-icon="inline-end"` to get the tightened padding on that side.

```tsx
// Incorrect. `size-4` and `gap-1` restate what the component already applies.
<Button className="gap-1">
  <Save className="size-4" />
  Save
</Button>

// Correct.
<Button>
  <Save />
  Save
</Button>
```

An icon-only control has no visible text, so give it an accessible name with `aria-label`, not a `VisuallyHidden` span.

## Import every lucide icon as its `Icon` variant

`lucide-react` publishes each icon under two names. Mystique uses the `<Name>Icon` form everywhere, so a call site that writes the bare name reads as a different library.

```tsx
// Incorrect.
import {Check, ChevronDown} from 'lucide-react'

// Correct.
import {CheckIcon, ChevronDownIcon} from 'lucide-react'
```

## Reach for `Card` for a static container

`Card` owns the surface, the radius, the edge and the spacing scale that `CardHeader` and `CardContent` inherit, so its padding cannot drift from every other card in the app.
A hand-rolled `div` carrying a background, a border and a radius is that component, rebuilt by hand.

Anchored popups already carry their own surface: `PopoverContent`, `DropdownMenuContent`, `SelectContent` and the rest wear `popover-surface`, so consuming one you write no surface class.
`popover-surface` is scoped to anchored popups. On a static panel it paints the wrong tint and leaves the card see-through over the page, and nothing catches it, because the class compiles.
Modal surfaces stay opaque, since they sit over their own scrim.

Two knobs, if a popup genuinely needs its own: `--popover-surface-opacity`
(default `70%`) and `--popover-surface-blur` (default `12px`).

## Size a popover with `size` and `bleed`, not width or padding classes

`PopoverContent` is `w-72` with its own padding and gap.
`size` sets the width: `fit` is the content's own width, for content with an intrinsic width, not prose.
`size="lg"` is the roomy, opaque popup for a small form: `w-100`, wider padding and gap, a solid fill, and an 18px `PopoverTitle`. Don't wrap the title in `Text size="lg"`, and don't set `--popover-surface-opacity` for it.
`bleed` drops the padding and gap and clips, for content that brings its own padding; no `PopoverHeader` inside one.
A date picker is both.

```tsx
// Incorrect. The width and padding overrides restate what `size` and `bleed` apply.
<PopoverContent className="w-auto p-0">
  <Calendar mode="range" numberOfMonths={2} />
</PopoverContent>

// Correct.
<PopoverContent size="fit" bleed>
  <Calendar mode="range" numberOfMonths={2} />
</PopoverContent>
```

`fit` is capped at the collision room, and a `Calendar` can't reflow, so it clips when the room is narrower.
Inside a drawer, pick `collisionBoundary` and `collisionPadding` so the room is at least the content's width.
There is no width scale: a list picker is a `Combobox`, and a wide panel is a side `Drawer` with a `size`.

## Size a side drawer or sheet with `size`, not a width class

A left or right `Drawer` is 75% of the viewport under `sm`, and from `sm` up its width comes from `DrawerContent size`.
`sm` (24rem, the default) is for a short list, `md` (28rem) for a form, `lg` (32rem) for a detail panel, and `2xl` (42rem) for document text such as a contract's OCR.
Each name is the `max-w-*` step of its width.
`size` has no effect on a top or bottom drawer.

```tsx
// Incorrect. The class repeats the drawer's internal custom property and variant stack.
<Drawer swipeDirection="right">
  <DrawerContent className="data-[swipe-axis=x]:sm:[--drawer-content-width:32rem]">
    <DrawerTitle>Contract family</DrawerTitle>
  </DrawerContent>
</Drawer>

// Correct.
<Drawer swipeDirection="right">
  <DrawerContent size="lg">
    <DrawerTitle>Contract family</DrawerTitle>
  </DrawerContent>
</Drawer>
```

A width between the steps lands on the nearest step, not on its own value.

A left or right `Sheet` takes the same steps on `SheetContent size`.
Under `sm` it is `w-3/4`, and from `sm` up `size` caps it at `max-w-sm`, `max-w-md`, `max-w-lg` or `max-w-2xl`.
`size` on a top or bottom sheet is a type error.

```tsx
// Incorrect. The class repeats the sheet's variant stack.
<SheetContent className="data-[side=right]:sm:max-w-[22rem]">

// Correct. 22rem lands on the nearest step.
<SheetContent size="sm">
```

A side panel that sits in the page when there is room and is a modal sheet when there is not is an `InlineSheet`, not a `Sheet` beside a hand-rolled panel.
`InlineSheetContent size` takes the same steps, as its inline width and as the width cap of the modal sheet.
`inlineFrom` names the breakpoint, and an `@` key needs a `<Container query>` above it.
A panel the user drags wider is `InlineSheetContent resizable`, not a `ResizablePanelGroup` around the page and the panel.
To keep the width, observe `panelRef` and pass the stored value back as `defaultWidth`.

```tsx
<InlineSheet inlineFrom="@3xl">
  <Flex>
    <Flex grow minWidth={0}>
      …
    </Flex>
    <InlineSheetContent size="md">…</InlineSheetContent>
  </Flex>
</InlineSheet>
```

## Treat a half-migrated component as unmigrated

Color reached across the library ahead of geometry, so a control whose radius or density reads a step off its surroundings is queued rather than wrong.

Leave it, and file it with the component name and the Figma node if you have one.
Adjusting it by eye at the call site produces a third style that matches neither the current design nor the target, and it will fight the real rework when that lands.
Reworking it in passing without the node in front of you does the same thing.

## Reach for `scroll-fade-b` or `scroll-fade-x` at a scrolling edge

Scroll-edge fades: `scroll-fade-b` on the bottom edge (used by
`MessageScrollerViewport`), `scroll-fade-x` on both inline edges (used by
`AttachmentGroup`).

They are a `mask-image`, so the fade needs no knowledge of the surface
underneath, and they are **scroll-driven**, so the fade is absent at the edge it
points to rather than permanently dimming the newest message. Size knob:
`--scroll-fade-size` (default `2rem`).

Degrades to no fade when the box does not overflow or the browser lacks
scroll-driven animations. Known limit: an inactive timeline holds its last
value, so a scroller that shrinks below overflow while scrolled keeps its fade
until it can scroll again.

`scroll-fade-x` handles RTL correctly. Do not hand-roll an overlay gradient
instead: an overlay has to guess the surface it sits on and is wrong when the
surface changes.

## The brand gradient is `Button`'s `default` variant

The brand gradient (`--brand-gradient`) fills the primary `Button`. There is no
separate gradient variant and no gradient border or beam utility: a hero action
is `<Button>`, and a non-button element that needs the brand fill is a gap to
file, not a class to compose, with one exception. A band whose gradient spans
more than the content on it, such as a page head with a `Card` overlapping the
band, takes `bg-(image:--brand-gradient)` on the band and `on-brand` (the brand
card's roles, no fill) on the head alone, so the `Card` keeps its own ink. Use
that pair only for this band, never to hand-roll a brand card.

A panel on the gradient is `<Card variant="brand">`. It points the roles its
children read at on-brand values, so `Text color="muted"`, `Heading`,
a neutral `MonoTag`, a muted `StatusTag`, `AgentBadge`, a `link`, `Input`, `Textarea`
and the `secondary`, `ghost` and `link` Buttons inside it take no class. The
primary `Button` is the gradient already, so the card's actions are `secondary`
and `ghost`.

```tsx
// Incorrect. A hand-rolled surface, with every child recolored by hand.
<Card className="text-brand-foreground bg-(image:--brand-gradient)">
  <Text className="text-brand-foreground/65">Project goal</Text>
</Card>

// Correct.
<Card variant="brand">
  <CardContent>
    <Text size="xs" color="muted">Project goal</Text>
  </CardContent>
</Card>
```

A link row on the gradient, such as a promoted insight under a brand card, is
`<Item variant="brand">`: the same surface and roles at `Card`'s radius and
padding, with the hover gradient on a link or button row.

```tsx
// Incorrect. The surface composed onto a plain row.
<Item className="brand-surface hover:brand-surface-hover" render={<Link to="/insights" />}>

// Correct.
<Item variant="brand" render={<Link to="/insights" />}>
  <ItemContent>
    <ItemTitle>Sentinel Air prices 8% above its peers</ItemTitle>
  </ItemContent>
</Item>
```
