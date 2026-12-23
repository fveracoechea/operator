# Web platform

## Use the web platform, even inside React

Use the web platform, even inside React.
Evidence: the diff rebuilds a platform behaviour in React, such as a click handler that navigates in place of a link, or a submit handler that reads inputs by hand in place of a form.
Not a finding: a behaviour that the platform does not offer in the browsers the app supports.
Strength: opinion

## Keep the real link and one history policy in a navigation abstraction

A navigation abstraction keeps the real link href and the browser's own modified-click behaviour. The link path and the imperative path follow one history policy, so push or replace does not depend on which one the operator hits.
Evidence: the diff adds a navigation component without an `href`, or an imperative navigation whose push or replace differs from the link for the same move.
Not a finding: an imperative navigation after a form submit, which has no link.
Strength: principle

## Render on the server, and enhance on the client

Progressive enhancement and server-side rendering make apps resilient and accessible.
Evidence: the diff renders content only on the client, such as behind a mounted check, that the server could render.
Not a finding: content that needs a browser-only API, such as the viewport size, or a date formatted on the viewer's clock and zone.
Strength: opinion

## Use a web standard API before an npm library

Web standard APIs over npm libraries. No utility library for a handful of small helpers.
Evidence: the diff adds a dependency for something a standard API does, such as dates with `Intl`, ids with `crypto.randomUUID` or deep copies with `structuredClone`.
Not a finding: a library for a behaviour with no standard API in the supported browsers.
Strength: opinion

## Render dates on the viewer's clock and zone

Dates render on the viewer's clock and zone. The server never evaluates a date on the viewer's behalf.
Evidence: the diff formats a date for the viewer, or compares a date with the current time to decide what the viewer sees, in a loader, a server function or other server code.
Not a finding: server code that sends an ISO timestamp, which the client formats and compares on the viewer's clock.
Strength: opinion
