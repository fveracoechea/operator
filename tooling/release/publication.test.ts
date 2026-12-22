import {describe, expect, test} from 'bun:test'

import {Publication} from './publication.ts'

describe('Publication.plan', () => {
  test('holds while a changeset is pending, since the version pull request has not merged', () => {
    expect(
      Publication.plan({pending: ['big-fork.md'], onJsr: false, tagged: false})
    ).toEqual({status: 'held', pending: ['big-fork.md']})
  })

  test('publishes to JSR before it cuts the tag, so a tag never names a version nobody can install', () => {
    expect(
      Publication.plan({pending: [], onJsr: false, tagged: false})
    ).toEqual({status: 'publish', steps: ['jsr', 'tag']})
  })

  test('a retry after JSR took the version only cuts the tag', () => {
    expect(Publication.plan({pending: [], onJsr: true, tagged: false})).toEqual(
      {status: 'publish', steps: ['tag']}
    )
  })

  test('a version JSR holds under its tag is released, and nothing is sent', () => {
    expect(Publication.plan({pending: [], onJsr: true, tagged: true})).toEqual({
      status: 'released',
    })
  })
})
