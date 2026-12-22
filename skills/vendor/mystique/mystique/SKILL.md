---
name: mystique
description: 'Use when building, changing or reviewing UI with @terzo-ai/mystique: a component variant, a color, a tag, badge or count, a heading, body text or a link, a layout, an animation, or a className on a Mystique component.'
---

# Mystique

This skill owns how an app consumes `@terzo-ai/mystique`: which prop, variant or token carries a visual need, and what to do when none of them does.
It says nothing about authoring the library itself.

**Floor: `@terzo-ai/mystique` 0.26.**
Read the installed version from `node_modules/@terzo-ai/mystique/package.json`, which is what actually resolved: a caret on a `0.x` range pins the minor, so the project's declared range can sit whole minors behind the floor.
Below the floor these rules describe a library the project does not have, so say so and stop, rather than improvising a substitute for a component that is not there.

**Pull from Mystique. A one-off class is a second design system that no guard measures and no designer reviews.**
The cost lands later, when the token layer moves underneath the class and nothing tells you.

**A gap is named, not worked around.**
When no prop, variant or token expresses it, say so and name the call site, rather than reaching for a hex or a local class.
A value that is wrong, including one that fails WCAG, is fixed in the file it lives in, in a PR whose contrast report says what the change did to the ratios.

## The decision order

Work down this list. Stop at the first step that answers the need.

| #   | Step                                                         | Example                                                           |
| --- | ------------------------------------------------------------ | ----------------------------------------------------------------- |
| 1   | A **component prop**                                         | `<Button variant="outline" size="sm">`                            |
| 2   | A **variant member** on the right axis                       | `<StatusTag status="warning">`                                    |
| 3   | A **token utility**                                          | `bg-muted`, `text-muted-foreground`, `rounded-lg`                 |
| 4   | A **repo utility** defined in `design-system.css`            | `popover-surface`, `scroll-fade-b`, `link`, `focus-ring`          |
| 5   | A **layout component** around the component                  | `<Flex gap={2}>` around two `<Text>`, `<Box p={4}>` around a form |
| 6   | A **wrapper class** for a text utility no layout prop covers | a `<div className="text-center">` around `<Text>`                 |
| 7   | **File a gap.** Ask first, then sync with Design             | a color that no token expresses                                   |

Step 5 is `Box`, `Flex`, `Grid`, `Container` and `Bleed`: the five components
that _are_ the wrapper. Padding, gap, alignment, columns, width limits,
relational height and negative space are all props on them, so a
`<div className="flex gap-2">` or a `<div className="h-full">` is now the thing
step 5 replaces, not an example of it. Step 6 survives only for
what the layout API has no prop for and the typography components inherit
through a parent: `text-center`, `uppercase`. When you reach
step 6 for anything else (a margin, a width, a position), that is step 7.

Step 7 is a real step, not a failure. It is how the system evolves.

## What is never a step

- A raw color value (`#a855f7`, `oklch(...)`, `rgb(...)`) anywhere in `src/`.
- A hand-picked Tailwind palette color (`bg-purple-500`, `text-red-600`) in a
  component. The palette is the token layer's _source_, not its API.
- A `style={{...}}` color, radius, or font.
- A color added to `src/styles/tokens.css` to work around a value in
  `tokens.light.css` or `tokens.dark.css`. Those two hold the palette; fix the
  value where it lives rather than layering over it.

## Step 7: say what is missing, and do not ship a workaround

This is the path that keeps the system evolving instead of eroding.

1. **Check again** that no prop, variant, token, layout component or wrapper
   covers it. Most "gaps" are step 5 or 6 of the decision order.
2. **Ask the user whether they want you to open a GitHub issue** on
   `terzo-ai/mystique`. Say what you are building, what is missing, and the
   call site.
3. **Do not ship a workaround in the Consumer.** A Cerebro-local
   `bg-[#a855f7]` becomes permanent and invisible.
4. **Sync with Design** if the gap is a value, a color, a state, or a shape.
   The judgment is theirs; the change lands in the token CSS, in a PR whose
   contrast report says what it did to the ratios (ADR 0012).
5. **Land the addition in Mystique**, with a playground, barrel export, sidebar
   category, docs, and tests. Then consume it.

Known open gaps, so you do not re-file them: `--input` used as both a boundary and a fill (#165); the border layer below 3:1 (#173); `--primary` as the checked-control border in dark (#220); state tokens for hover on `ghost` in dark (#243); `destructive`'s old tint failed 4.5:1 on hover in both themes and at rest in dark (#251, addressed by the ramp fill pending the contrast report); and no playground opens any anchored popup surface (#271), so those go unreviewed.

**The Take 2 adoption backlog is not a gap to file in general**, only per
component. One issue naming a specific component, ideally with its Figma node,
is useful. One issue saying the library is half-migrated is not, because that is
already known and tracked as the adoption effort.

## When you cannot close the gap today

Content that is not chrome, such as a preview of printed output, should not
follow the app theme. That argument makes it a **named surface** with a reason
attached, not anonymous hex literals scattered through JSX.

Then file the token ask. Until it lands, keep the pinned values in **one**
module with that comment, so the exception is countable and the follow-up is
findable.

A local constants module is the best available shape for a gap you cannot close
today, when every value is a **token**, the constants are centralized instead of
copied, and each one carries the reason it exists.

What it still is: a second design system, in a Consumer, that no Mystique guard
compiles and no playground renders. Each constant is a filed issue waiting to
happen.

Filing them turns a permanent local layer into a temporary one.

## Most components have not been reworked yet

Color is systematic today, geometry is not yet.
Treat every rule in this skill as the target state and the direction of travel, and treat a component that does not match it as unmigrated rather than as license to improvise.
What to do when you hit one is in [shape-and-size.md](shape-and-size.md).

## Pick the task

- **A color, or whether one carries meaning**: [color-and-variants.md](color-and-variants.md).
- **Which variant a component takes, text that only a screen reader reads, rows the user reorders, a bar for a held selection's bulk actions, or a value that edits in place**: [components.md](components.md).
- **Any text, or a link inside it**: [typography.md](typography.md).
- **A layout, a gap, a padding, a height that fills a parent or the viewport, a flex row child that must truncate, or something that must reach its parent's edges**: [layout.md](layout.md).
- **A radius, a control's height or width, a padding override, a container, or the width of a side drawer or sheet, or a side panel that is inline from a breakpoint**: [shape-and-size.md](shape-and-size.md).
- **A transition, a duration or a curve, a value that moves on each frame, or reduced motion**: [animation.md](animation.md).

## Before you open the pull request

- [ ] Every color, radius, and font comes from a prop, a variant, or a token
      utility.
- [ ] No raw hex, no `oklch()`, no palette class, no `style` color.
- [ ] A small label is a `MonoTag` (a kind), a `StatusTag` (a state) or a
      `CountPill` (a count). No new `Badge`: it is deprecated.
- [ ] Text goes through `Text` / `Heading` / `InlineCode`. No `className` on
      them, or on a component's title, description, label or caption slot.
- [ ] Text cut by `wrap="truncate"` or `clamp` can still be read in full:
      `TruncatedText` for one line, or the full text elsewhere on screen. A
      `title` alone reaches only mouse users. Inside a menu item, where a
      tooltip can't sit, a `title` is today's fallback; keyboard access is
      tracked in terzo-ai/mystique#520.
- [ ] `Heading`'s `as` matches the document outline, independent of `size`.
- [ ] Layout goes through `Box` / `Flex` / `Grid` / `Container` / `Bleed`. No
      `flex`, `gap-*`, `p-*`, `grid-cols-*`, `h-full`, `h-svh`, `min-h-0` or
      `min-w-0` wrapper; no half-step spacing.
- [ ] Every `@` breakpoint key (`{'@md': 2}`) has a `<Container query>` above it
      in the tree. Without one the rule matches nothing, silently.
- [ ] Every icon-only control has an accessible name.
- [ ] Color is never the only signal. A link in muted text wears
      `link-underlined`, or `link-muted` when the value itself is the link.
- [ ] Controls keep their shape. No radius or `px-*` override.
- [ ] Edge-to-edge content uses `Bleed` outside a `Card` and `CardContent bleed`
      inside one, and `PopoverContent bleed` in a popover. No `Bleed` inside a
      `CardContent` or `PopoverContent`, no negative margin class. A list row
      whose fill passes the card's content edge is `Item bleed`.
- [ ] Anchored popups come from Mystique popup components. Modals stay opaque.
- [ ] `dark:` classes justified in a comment, or removed.
- [ ] Every duration and curve is a motion token. CSS first, `Animation.useFrames` only for control, state coordination or a value that CSS cannot express. No animation library, no own `requestAnimationFrame` loop.
- [ ] Any gap is an issue, not a local workaround.
