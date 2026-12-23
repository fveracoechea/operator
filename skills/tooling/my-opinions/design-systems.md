# Design systems and UI

# Tokens and components

## Use the design system token over a local preference

Consistency beats local preference, and the reason is accessibility. A token inherits verified contrast, and a one-off class inherits nothing.
Evidence: the diff colors an element with a raw color value, such as a hex in a `style` or an arbitrary color class, where a token exists.
Not a finding: a value that no token covers, filed upstream as a gap.
Strength: opinion

## File a missing component upstream, and never fake it

A one-off class is a second design system that nothing measures. File the gap upstream and keep it as the smallest className. Never fake the component.
Evidence: the diff rebuilds a design system component, such as a badge, a button or a dialog, from plain elements and classes.
Not a finding: one small `className` on a design system component, with the upstream issue cited in a `@see` tag.
Strength: opinion

## Keep semantic tokens for meaning, and label categories with their own colors

Semantic tokens carry meaning. Categorical labels get a separate color family. The test is whether a screen reader user would also need the information.
Evidence: the diff colors a category with a semantic token, or a status with a categorical color.
Not a finding: a status that the design system's component already colors through its variant.
Strength: opinion

## Treat a `dark:` class as a smell

A `dark:` class is a smell. Every token already has a light and a dark value, so the class is redundant, structural, or a missing token.
Evidence: the diff adds a `dark:` class.
Not a finding: a `dark:` class on an asset that has no token, such as an image swap, with the reason in the JSDoc sentence of its component.
Strength: opinion

## Read the compiled result, not the class name

Read the compiled result, not the class. Modifiers compose in ways the class name does not show.
Evidence: the diff combines classes or variants whose compiled CSS cancels or overrides one of them.
Not a finding: classes that apply to different properties.
Strength: opinion

## Wire a token only when a real call site paints it

Wire a token only when a real call site paints it. A custom property is not an API.
Evidence: the diff adds a token or a CSS variable that no component or call site in the diff uses.
Not a finding: a token that the design system requires for a component in the same diff.
Strength: opinion

## Put restriction in the component API

Restriction lives in the API. Closed unions start small, typography components refuse className, and a required `as` turns an outline mistake into a compile error.
Evidence: the diff adds a component prop typed as an open `string` where a closed union fits, or lets a typography component take `className`.
Not a finding: a prop that passes a value through to an element attribute, such as `id`.
Strength: opinion

## Make negative space a component, not a prop on every element

A rare tool carries discovery friction. Negative space is a component, not a prop beside `gap` on every element.
Evidence: the diff adds a margin or spacing prop to a component that already lays out with `gap`.
Not a finding: a layout component whose whole job is spacing.
Strength: opinion

## Keep geometry in the component

Geometry belongs to the component. A control that needs a different shape is a different control, which is a design conversation.
Evidence: the diff overrides the size, radius or padding of a design system control with a class.
Not a finding: a size that the component offers as a variant.
Strength: opinion

## Let code own the values when code leads

Design tools own values only while a designer maintains them. When code leads, code owns the palette, and hand-off becomes a conversation, not a pipeline.
Evidence: the diff adds a step that copies values from a design tool that no designer maintains, or changes the code's palette to match such a tool.
Not a finding: values that a designer still maintains in the design tool.
Strength: opinion

## Use the target design value, not one tuned by eye

Tuning a value by eye at the call site produces a third style that matches neither the old nor the target design.
Evidence: the diff adds an arbitrary spacing or size value, such as `mt-[13px]`, at a call site.
Not a finding: a value copied from the current design token.
Strength: opinion

# Accessibility

## Measure accessibility per WCAG criterion

Measure accessibility per WCAG criterion, never per token. The promise is AA as a target with documented exceptions.
Evidence: the diff or its docs claims accessibility for a token alone, such as a contrast pass with no background, or misses an AA criterion with no documented exception.
Not a finding: a documented exception to AA.
Strength: opinion

## Never let color carry meaning alone

Color is never the only signal. Meaning lives in text, an icon, or ARIA.
Evidence: the diff shows a status, an error or a selection through color alone.
Not a finding: decorative color that carries no meaning.
Strength: principle

# Screens and charts

## Show each fact once

Show each fact once. A repeated date, page number, or section makes the reader ask which copy is right.
Evidence: the diff renders the same value twice on one screen, such as a title in a header and again in the body.
Not a finding: a value repeated in a different form for a different task, such as a total in a sticky footer of a long list.
Strength: opinion

## Fix crowding with layout, not by hiding data

Fix crowding with layout, not by hiding data.
Evidence: the diff hides or truncates data, such as with `hidden` at a breakpoint or a cut with no way to read the rest, to make it fit.
Not a finding: truncation with the full value one interaction away, such as a tooltip or a detail view.
Strength: opinion

## Treat the visual regression diff as the design review

The visual regression golden diff is the design review. A tolerance threshold hides real changes.
Evidence: the diff raises a visual regression threshold, or updates golden images with no note of what changed.
Not a finding: new golden images for a new screen.
Strength: opinion

## Paint charts only through the token layer

Charts are declared and painted only through the token layer. More categories than slots means fewer categories drawn.
Evidence: the diff gives a chart raw colors, or generates colors for categories beyond the token slots.
Not a finding: a chart whose categories fit the slots.
Strength: opinion

## Keep the UI calm

Calm UI: foreground text over semantic color, one spacing rhythm, one heading scale, real data or nothing.
Evidence: the diff sets body text in a semantic color where foreground text over a semantic surface fits, adds a second heading scale, or shows placeholder data as if it were real.
Not a finding: an empty state that says there is no data, or a short error message that a design system component colors.
Strength: opinion
