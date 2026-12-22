import type {ReleaseNotes} from './schemas.ts'

import {ReleaseReport} from './schemas.ts'

/**
 * The oxlint-release-reader's agent id, the name of its file in
 * `opencode/agents/`.
 */
export const RELEASE_READER = 'oxlint-release-reader'

const OPEN = '<release-notes>'
const CLOSE = '</release-notes>'

/**
 * One oxlint-release-reader session on one release, whose notes sit between
 * markers they cannot close early.
 */
export function releaseSession(release: ReleaseNotes) {
  return {
    agent: RELEASE_READER,
    report: ReleaseReport,
    prompt: [
      `Read the notes of oxlint ${release.version}, the \`${release.tag}\` release of oxc-project/oxc, which follow between ${OPEN} and ${CLOSE}.`,
      '',
      OPEN,
      release.notes.replaceAll(CLOSE, '</release-notes >'),
      CLOSE,
    ].join('\n'),
  }
}
