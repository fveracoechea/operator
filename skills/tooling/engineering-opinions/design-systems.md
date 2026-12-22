# Design systems and UI

Judge a UI change against the design system first, and against taste last.
The `mystique` skill holds the component, color and layout mechanics that these opinions assume.

## Use the design system token over a local preference

Consistency beats local preference, and the reason is accessibility.
A token inherits verified contrast, and a one-off class inherits nothing.
`operator/no-numbered-palette` and `operator/alpha-steps` report a numbered palette class and an alpha step that the app does not allow. They do not see a raw color in a style or an arbitrary value.
Evidence: the diff colors an element with a raw color value, such as a hex in a `style` or an arbitrary color class, where a token exists.
Not a finding: a value that no token covers, filed upstream as a gap.
Strength: opinion

## File a missing component upstream, and never fake it

A one-off class is a second design system that nothing measures.
File the gap upstream, keep the workaround as the smallest `className`, and never rebuild the component by hand.
`operator/badge-variant` reports a `MonoTag`, a `StatusTag`, a `CountPill` or a `Badge` colored through `className`. It does not see a component rebuilt from plain elements.
Evidence: the diff rebuilds a design system component, such as a badge, a button or a dialog, from plain elements and classes.
Not a finding: one small `className` on a design system component, with the upstream issue cited in a `@see` tag.
Strength: opinion

## Keep semantic tokens for meaning, and label categories with their own colors

A semantic token, such as `success` or `destructive`, carries meaning. A categorical label, such as a project tag, gets a separate color family.
The test is whether a screen reader user would also need the information: if so, it is meaning.
Evidence: the diff colors a category with a semantic token, or a status with a categorical color.
Not a finding: a status that the design system's component already colors through its variant.
Strength: opinion

## Treat a `dark:` class as a smell

Every token already has a light and a dark value, so a `dark:` class is redundant, structural, or a sign of a missing token.
Evidence: the diff adds a `dark:` class.
Not a finding: a `dark:` class on an asset that has no token, such as an image swap, with the reason in the JSDoc sentence of its component.
Strength: opinion

## Read the compiled result, not the class name

Modifiers compose in ways that a class name does not show, such as a variant that overrides a later class.
Judge what the browser applies, not what the class says.
Evidence: the diff combines classes or variants whose compiled CSS cancels or overrides one of them.
Not a finding: classes that apply to different properties.
Strength: opinion

## Wire a token only when a real call site paints it

A custom property is not an API. A token exists because a real call site paints it.
Evidence: the diff adds a token or a CSS variable that no component or call site in the diff uses.
Not a finding: a token that the design system requires for a component in the same diff.
Strength: opinion

## Put restriction in the component API

A component restricts its use through its API: a closed union starts small, a typography component refuses `className`, and a required `as` turns an outline mistake into a compile error.
A rule that lives only in a document is a suggestion.
Evidence: the diff adds a component prop typed as an open `string` where a closed union fits, or lets a typography component take `className`.
Not a finding: a prop that passes a value through to an element attribute, such as `id`.
Strength: opinion

## Make negative space a component, not a prop on every element

A rare tool carries discovery friction, so a rare spacing need gets its own component.
Negative space is a component, not a prop beside `gap` on every element.
Evidence: the diff adds a margin or spacing prop to a component that already lays out with `gap`.
Not a finding: a layout component whose whole job is spacing.
Strength: opinion

## Keep geometry in the component

A component owns its geometry: its height, radius and padding.
A control that needs a different shape is a different control, and that is a conversation with design.
Evidence: the diff overrides the size, radius or padding of a design system control with a class.
Not a finding: a size that the component offers as a variant.
Strength: opinion

## Use the target design value, not one tuned by eye

A value tuned by eye at the call site is a third style that matches neither the old nor the target design.
Design tools own values only while a designer maintains them. When code leads, code owns the palette, and a hand-off becomes a conversation, not a pipeline.
Evidence: the diff adds an arbitrary spacing or size value, such as `mt-[13px]`, at a call site.
Not a finding: a value copied from the current design token.
Strength: opinion

## Never let color carry meaning alone

Color is never the only signal. Meaning also lives in text, an icon or ARIA.
Accessibility is measured per WCAG criterion, never per token, with AA as the target and documented exceptions.
Evidence: the diff shows a status, an error or a selection through color alone.
Not a finding: decorative color that carries no meaning.
Strength: principle

## Show each fact once

A repeated date, page number or section title makes the reader ask which copy is right.
Evidence: the diff renders the same value twice on one screen, such as a title in a header and again in the body.
Not a finding: a value repeated in a different form for a different task, such as a total in a sticky footer of a long list.
Strength: opinion

## Fix crowding with layout, not by hiding data

When a screen is crowded, change the layout. Hiding data hides what the user came for.
Evidence: the diff hides or truncates data, such as with `hidden` at a breakpoint or a cut with no way to read the rest, to make it fit.
Not a finding: truncation with the full value one interaction away, such as a tooltip or a detail view.
Strength: opinion

## Treat the visual regression diff as the design review

The golden image diff of a visual regression test is the design review. A tolerance threshold hides real changes.
Evidence: the diff raises a visual regression threshold, or updates golden images with no note of what changed.
Not a finding: new golden images for a new screen.
Strength: opinion

## Paint charts only through the token layer

A chart is declared and painted only through the token layer.
When there are more categories than color slots, the chart draws fewer categories, such as the top ones and "Other".
Evidence: the diff gives a chart raw colors, or generates colors for categories beyond the token slots.
Not a finding: a chart whose categories fit the slots.
Strength: opinion

## Keep the UI calm

Calm UI is foreground text over semantic color, one spacing rhythm, one heading scale, and real data or nothing.
Evidence: the diff sets body text in a semantic color where foreground text over a semantic surface fits, adds a second heading scale, or shows placeholder data as if it were real.
Not a finding: an empty state that says there is no data, or a short error message that a design system component colors.
Strength: opinion
