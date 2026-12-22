/**
 * The GitHub logins whose pull requests a Round may approve, compared without
 * case, which ship inside operator so a pull request can never add its author.
 *
 * @see docs/adr/0018-the-code-review-workflow-runs-the-review-and-its-ci-jobs-keep-a-trust-split.md
 */
export const APPROVAL_AUTHORS: readonly string[] = [
  'dustinryerson',
  'fveracoechea',
  'niranjanterzo',
  'aaron-terzo',
]

/** Whether the approval list names a pull request's author. */
export function listedAuthor(author: string) {
  const login = author.toLowerCase()
  return APPROVAL_AUTHORS.some(listed => listed.toLowerCase() === login)
}
