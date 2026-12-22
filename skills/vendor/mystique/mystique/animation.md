# Animation

Every animation takes its timing from the motion tokens, and every animation snaps to its end state under reduced motion.
`Animation` needs `@terzo-ai/mystique` 0.51 or later.

| Need                                                                  | Use                                                         |
| --------------------------------------------------------------------- | ----------------------------------------------------------- |
| An animation that a state change starts: a hover, a press, open/close | CSS: the token utilities, or the `--motion-*` properties    |
| Control, state coordination, or a value that CSS cannot express       | `Animation.useFrames`                                       |
| A TanStack chart                                                      | the chart's own animation, with the timing from `Animation` |

## Take the timing from the tokens

| Duration | ms  | Utility           | CSS               | JS                          |
| -------- | --- | ----------------- | ----------------- | --------------------------- |
| fast     | 200 | `duration-fast`   | `--motion-fast`   | `Animation.duration.fast`   |
| base     | 300 | `duration-base`   | `--motion-base`   | `Animation.duration.base`   |
| slow     | 400 | `duration-slow`   | `--motion-slow`   | `Animation.duration.slow`   |
| slower   | 500 | `duration-slower` | `--motion-slower` | `Animation.duration.slower` |

The ten curves are `ease-in-quint`, `ease-out-quint`, `ease-in-out-quint`, `ease-in-cubic`, `ease-out-cubic`, `ease-in-out-cubic`, `ease-in-back`, `ease-out-back`, `ease-in-out-back` and `ease-linear`.
Each one is also a custom property (`--motion-ease-out-quint`) and a JS function (`Animation.easing.outQuint`).
Out-quint is the default: `--motion-ease`, and the curve of a bare `transition` class.
It covers 90% of the distance in the first 37% of the time, so the feedback is fast, and the rest of the time is a slow settle that the eye can follow.
A bare `transition` also gets `duration-fast`.
Controls, menus and popovers use `fast` or `base`.
`slow` and `slower` are for drawers, sheets and page-level motion.

Tailwind's stock `ease-in`, `ease-out` and `ease-in-out` do not compile in Mystique.

```tsx
// Incorrect. A duration tuned by eye and a copied curve.
<div className="transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]" />

// Correct. A bare transition already gets `fast` and out-quint.
<div className="transition-opacity" />
<div className="transition-opacity duration-base" />
```

A timing that no token expresses is a gap to file, not a literal.

## Use CSS first, and `useFrames` for control

Animate in CSS by default: a transition or a keyframe animation that a class or a data attribute starts.
A layout property animates in CSS too, when CSS knows both sizes: a fixed value, or a size that the primitive measures, such as Base UI's `--accordion-panel-height`.
When the user can interrupt the animation, use a transition: it continues from the value it reached, and a keyframe animation starts again from its first frame.

- Prefer `transform` and `opacity`: the compositor runs them off the main thread.
- Name the properties that move, such as `transition-[color,background-color,translate]`.

Use `useFrames` when the animation needs one of these:

- **Control:** JS starts, stops or waits for the run, such as work that must follow a complete run.
- **State coordination:** several elements, or the app's state, move in step.
- **A complex animation:** the value is not CSS, such as a counter or an SVG attribute, or a size comes from content and no primitive measures it.

Use `useFrames` in place of an animation library.
For a layout property, choose on control, not speed: CSS and the frame loop each cost one layout for each frame (ADR 0019).

## Set a value on each frame with `useFrames`

`const {ref, run, stop} = Animation.useFrames<T>()` gives the element's ref and its controls, each stable across renders.
Pass `ref` to the element, and call `run` from a handler.
`T` is `HTMLElement` by default; give the element type to narrow it, such as `useFrames<HTMLDivElement>()`.
`run(input, onFrame)` calls `onFrame(value, element)` with an eased number on each browser frame, so you write ordinary code in your handler and no loop.
A component that animates two elements calls `useFrames` twice.

- `input` is `{from, to, duration, easing, signal}`.
  `from` is 0 and `to` is 1 by default.
- `duration` is a token name: `'fast'`, `'base'`, `'slow'` or `'slower'`.
  It takes no milliseconds.
- `easing` is one of the `Animation.easing` functions, out-quint by default.
- The first value is `from`, and the last value is exactly `to`.
- `run` returns a promise: `true` when the run reached `to`, `false` when it stopped.
  It gives `false` at once when no element holds the ref.

```tsx
import {Animation, Button} from '@terzo-ai/mystique'

import type {ReactNode} from 'react'

function Fold({children}: {children: ReactNode}) {
  const {ref, run} = Animation.useFrames<HTMLDivElement>()

  async function open() {
    const node = ref.current
    if (!node) return
    const finished = await run(
      {from: node.offsetHeight, to: node.scrollHeight, duration: 'base'},
      (height, element) => {
        element.style.height = `${height}px`
      }
    )
    // Open, the panel follows its content again.
    if (finished) node.style.height = 'auto'
  }

  return (
    <>
      <Button onClick={() => void open()}>Show more</Button>
      <div ref={ref} className="h-0 overflow-hidden">
        {children}
      </div>
    </>
  )
}
```

Follow these rules in `onFrame`:

- Measure before the run, and only write in `onFrame`.
  A read in `onFrame` forces a layout on each frame.
- Write to the element that `onFrame` gets.
  Never set React state in `onFrame`, because each value then re-renders the tree.
- Prefer `transform` and `opacity` where the design allows them.
  A layout property such as `height` costs one layout for each frame.

The React Compiler knows a ref by its name: `ref`, or a name that ends in `Ref`.
To rename `ref`, keep that form, such as `{ref: panelRef}`.
With another name, a write to the element outside `onFrame` fails `react(immutability)`.

## Stop a run

`useFrames` stops its runs for you.
A new run stops the previous run, an unmount stops the current run, and a run stops when its element leaves.
To stop a run yourself, call `stop()`, or pass `signal` from an `AbortController`.
A stop is immediate: `onFrame` gets no more values, and the promise gives `false`.
Do the work that must follow a complete run only when the promise gives `true`.

## Pick a curve

Use out-quint for UI motion, on enter and on exit.
An `in-*` curve starts slow, so the UI responds late: keep it out of UI motion.
Use linear only for motion whose speed must stay constant: several values moving in step, such as chart bars of different heights rising at one rate, or a part that must start the moment another reaches a point.
Linear is not a default, so keep it out of everyday UI motion.
Keep back for rare, playful moments, such as a success mark, not for everyday controls.

`ease-in-back` dips under its start value by about 10%, `ease-out-back` overshoots its end value by about 10%, and `ease-in-out-back` does both.
A negative `height` is dropped by the browser, and a negative `scale` mirrors the element.
Never use a back curve for a layout property.
For a `scale` from 0, use `ease-out-back` only.

## Snap under reduced motion

Under `prefers-reduced-motion: reduce`, a run calls `onFrame` once with `to`, with no frame to wait for.
No animation has an opt-out, and a shorter duration is not the reduced-motion behavior.
In your own CSS, add `motion-reduce:transition-none` or `motion-reduce:animate-none` to the animation.
For any other branch on the request, read `Animation.useReducedMotion()`.
It is `false` on the server, because no animation plays before the user acts.

## Give a chart the same timing

A chart does not use `useFrames`.
TanStack Charts runs its own animation, so set it once for each app:

```ts
svgAnimation: {duration: Animation.duration.slow, easing: Animation.easing.outQuint}
```

with `respectReducedMotion: true`.
A chart whose bars must rise in step takes `Animation.easing.linear` instead.

## What is never a step

- A literal duration or curve: `duration-300`, `duration-[0.35s]`, `ease-[cubic-bezier(...)]`, `transition: 200ms`.
- `var(--motion-out)`.
  It is a deprecated alias of `--motion-ease`, and a later release removes it.
- The `motion` or `framer-motion` package, or another animation library.
  CSS and `Animation` replace it.
- `transition-all`.
  It also animates a property that changes by accident, such as a size. Name the properties that move.
- `element.animate()`.
  Animate in CSS, or on `useFrames` for control. The Web Animations API would be a third mechanism (ADR 0019).
  A Mystique component that unmounts after its own CSS exit may await `getAnimations().finished`; that reads a CSS run and starts none.
- A `requestAnimationFrame` loop of your own.
  Use `Animation.useFrames`. An animation that it cannot write is a gap: file it on Mystique.
