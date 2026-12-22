import {describe, expect, test} from 'bun:test'

import {Review} from '../../src/modules/review/main.ts'
import {BOT, OPINION, answer, finding, pull, thread} from './fixture.ts'
import {outcomeOf} from './outcomes.ts'
import {linkedOnly} from './rules.ts'

const stillOpen = {
  author: BOT,
  url: 'https://github.com/terzo-ai/cerebro/pull/1#discussion_r3',
  body: `The blocker stays open. The loop still retries a 404.\n\n${Review.REPLY_MARKER}`,
}

describe('count a fixed answer', () => {
  test('a fixed answer that a later round rejected is not a fix', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [finding(), answer('fixed'), stillOpen],
    })
    expect(outcomeOf(open, pull(1, [open]), BOT, linkedOnly)?.fixed).toBe(false)
  })

  test('a rejected fix that a later round resolved counts as a fix', () => {
    const resolved = thread(1, {
      comments: [finding(), answer('fixed'), stillOpen],
    })
    expect(
      outcomeOf(resolved, pull(1, [resolved]), BOT, linkedOnly)?.fixed
    ).toBe(true)
  })

  test('a fixed answer after a rejected one counts as a fix again', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [finding(), answer('fixed'), stillOpen, answer('fixed')],
    })
    expect(outcomeOf(open, pull(1, [open]), BOT, linkedOnly)?.fixed).toBe(true)
  })

  test('an escalation fixed and merged open is a fix, not decided for the author', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [finding(OPINION, {escalation: 'principle'}), answer('fixed')],
    })
    const outcome = outcomeOf(open, pull(1, [open]), BOT, linkedOnly)
    expect(outcome?.fixed).toBe(true)
    expect(outcome?.forAuthor).toBe(false)
    expect(outcome?.disputed).toBe(false)
  })
})

describe('count an ignored finding', () => {
  test('a rejected fix on a pull request that merged with the thread open is ignored', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [finding(), answer('fixed'), stillOpen],
    })
    expect(outcomeOf(open, pull(1, [open]), BOT, linkedOnly)).toMatchObject({
      fixed: false,
      disputed: false,
      ignored: true,
    })
  })

  test('an author reply after the rejection is not ignored', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [
        finding(),
        answer('fixed'),
        stillOpen,
        {...stillOpen, author: 'author', body: 'I will fix it in a follow-up.'},
      ],
    })
    expect(outcomeOf(open, pull(1, [open]), BOT, linkedOnly)?.ignored).toBe(
      false
    )
  })

  test('a rejected fix on a pull request that is still open is not ignored', () => {
    const open = thread(1, {
      resolved: false,
      resolvedBy: undefined,
      comments: [finding(), answer('fixed'), stillOpen],
    })
    const pending = pull(1, [open], {merged: false, closed: false})
    expect(outcomeOf(open, pending, BOT, linkedOnly)?.ignored).toBe(false)
  })
})
