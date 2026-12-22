# Web platform

Judge a change by whether it uses the browser's own behaviour before a library's.

## Use the web platform, even inside React

A form, a link, a dialog and a URL already work in the browser. React code uses them before it rebuilds them.
Evidence: the diff rebuilds a platform behaviour in React, such as a click handler that navigates in place of a link, or a submit handler that reads inputs by hand in place of a form.
Not a finding: a behaviour that the platform does not offer in the browsers the app supports.
Strength: opinion

## Keep the real link and one history policy in a navigation abstraction

A navigation abstraction keeps the real `href` and the browser's own modified-click behaviour, such as open in a new tab.
The link path and the imperative path follow one history policy, so push or replace does not depend on which one the user hits.
Evidence: the diff adds a navigation component without an `href`, or an imperative navigation whose push or replace differs from the link for the same move.
Not a finding: an imperative navigation after a form submit, which has no link.
Strength: principle

## Render on the server, and enhance on the client

Progressive enhancement and server-side rendering make apps resilient and accessible.
Evidence: the diff renders content only on the client, such as behind a mounted check, that the server could render.
Not a finding: content that needs a browser-only API, such as the viewport size, or a date formatted on the viewer's clock and zone.
Strength: opinion

## Use a web standard API before an npm library

A web standard API beats an npm library, and a handful of small helpers needs no utility library.
Evidence: the diff adds a dependency for something a standard API does, such as dates with `Intl`, ids with `crypto.randomUUID` or deep copies with `structuredClone`.
Not a finding: a library for a behaviour with no standard API in the supported browsers.
Strength: opinion

## Render dates on the viewer's clock and zone

A date renders on the viewer's clock and zone, so the server never evaluates a date on the viewer's behalf.
`operator/no-time-zone` reports a formatter that pins a zone. It does not see a server that formats a date or compares one with its own clock.
Evidence: the diff formats a date for the viewer, or compares a date with the current time to decide what the viewer sees, in a loader, a server function or other server code.
Not a finding: server code that sends an ISO timestamp, which the client formats and compares on the viewer's clock.
Strength: opinion
