import type {Redacted} from 'effect'

import {Context, Option} from 'effect'

/** The GitHub releases API of oxc, which a test points at a local server. */
export const ReleasesUrl = Context.Reference<string>(
  'operator/modules/oxlint/ReleasesUrl',
  {
    defaultValue: () => 'https://api.github.com/repos/oxc-project/oxc/releases',
  }
)

/**
 * The token the release fetch sends, which the entry reads from the
 * environment, and none for an anonymous call.
 */
export const GitHubToken = Context.Reference<Option.Option<Redacted.Redacted>>(
  'operator/modules/oxlint/GitHubToken',
  {defaultValue: () => Option.none()}
)
