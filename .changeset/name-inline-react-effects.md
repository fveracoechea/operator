---
'@fveracoechea/operator': minor
---

The shared Oxlint config now fails React `useEffect` calls with an inline arrow or anonymous function expression under `operator/named-effect`.

If this error appears after upgrading, start with the `react-best-practices` skill's `effects.md` to see whether the effect belongs in render, an event handler or another React primitive. If the effect needs to stay, pass a named function expression such as `function connectToRoom() { … }`. Callbacks passed by reference are accepted.
