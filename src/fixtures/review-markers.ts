import type {Conversation, PullRequest} from '../modules/github/main.ts'

import fixture from '../../tooling/contract/fixtures/review-markers.json' with {type: 'json'}
import {Sha} from '../modules/git/main.ts'

/** The bot login the step-0 marker fixture was written as. */
export const BOT = fixture.bot

/** The author who answered the fixture's findings. */
export const AUTHOR = fixture.author

/** The commit every Round of the fixture reviewed. */
export const REVIEWED = Sha.make('c0ffee5e9d2c4e1fa7b3605d8e14c2b9f0a61d37')

/** The file and first line each fixture thread names, in the fixture's order. */
const PLACES = [
  {path: 'src/view.tsx', line: 2},
  {path: 'src/view.tsx', line: 2},
  {path: 'src/view.tsx', line: 4},
] as const

/** The first comment id of the fixture thread at an index. */
export function threadComment(index: number) {
  return 100 * (index + 1)
}

/**
 * The reviewed pull request of the step-0 marker fixture as GitHub lists it:
 * two Rounds by the bot, and three finding threads with their answers.
 */
export function reviewedConversation(): Conversation {
  return {
    reviews: fixture.reviewed.reviews.map(({state, body}, index) => ({
      id: index + 1,
      state,
      author: BOT,
      body,
    })),
    threads: fixture.reviewed.threads.map((thread, index) => {
      const place = PLACES[index] ?? {path: 'src/view.tsx', line: 1}
      return {
        id: `PRRT_${index + 1}`,
        resolved: thread.resolved,
        ...('resolvedBy' in thread ? {resolvedBy: thread.resolvedBy} : {}),
        path: place.path,
        line: place.line,
        comments: thread.comments.map(({author, body}, at) => ({
          id: threadComment(index) + at,
          author,
          body,
          url: `https://github.com/terzo-ai/cerebro/pull/42#discussion_r${threadComment(index) + at}`,
        })),
      }
    }),
    labels: [],
    labelEvents: [],
  }
}

/** The refused pull request of the fixture, with only its refusal review. */
export function refusedConversation(): Conversation {
  return {
    reviews: fixture.refused.reviews.map(({state, body}, index) => ({
      id: index + 1,
      state,
      author: BOT,
      body,
    })),
    threads: [],
    labels: [],
    labelEvents: [],
  }
}

/** Pull request 7 as a Round reads it, by `author`. */
export function pullRequest(author = AUTHOR): PullRequest {
  return {
    number: 7,
    title: 'Add sum',
    url: 'https://github.com/o/r/pull/7',
    author,
    headSha: Sha.make('f'.repeat(40)),
    baseBranch: 'main',
    viewerDidAuthor: false,
  }
}
