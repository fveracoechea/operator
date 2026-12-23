import {afterEach, describe, expect, test} from 'bun:test'

import {mockProvider} from './mock-provider.ts'

const CALLS = [
  {id: 'a', tool: 'shell', args: {command: 'npm install'}},
  {id: 'b', tool: 'write', args: {path: 'notes/a.md', content: '# A\n'}},
]

const started: ReturnType<typeof mockProvider>[] = []
afterEach(() => {
  for (const mock of started.splice(0)) mock.stop()
})

function start() {
  const mock = mockProvider(CALLS)
  started.push(mock)
  return mock
}

async function complete(baseURL: string, body: unknown) {
  const response = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(body),
  })
  return response.text()
}

describe('the mock provider', () => {
  test('answers the first turn offering tools with every call at once', async () => {
    const {baseURL, results} = start()
    const stream = await complete(baseURL, {
      tools: [{type: 'function'}],
      messages: [{role: 'user', content: 'go'}],
    })
    expect(stream).toContain('"id":"a","type":"function"')
    expect(stream).toContain('"id":"b","type":"function"')
    expect(stream).toContain('"finish_reason":"tool_calls"')
    expect(results.size).toBe(0)
  })

  test('records each tool result it is sent by call id, then answers done', async () => {
    const {baseURL, results} = start()
    const stream = await complete(baseURL, {
      tools: [{type: 'function'}],
      messages: [
        {role: 'tool', tool_call_id: 'a', content: 'denied'},
        {role: 'tool', tool_call_id: 'b', content: [{type: 'text'}]},
      ],
    })
    expect(stream).toContain('"content":"done"')
    expect(Object.fromEntries(results)).toEqual({
      a: 'denied',
      b: '[{"type":"text"}]',
    })
  })

  test('answers a turn without tools with done and records nothing', async () => {
    const {baseURL, results} = start()
    const stream = await complete(baseURL, {
      messages: [{role: 'user', content: 'title'}],
    })
    expect(stream).toContain('"content":"done"')
    expect(results.size).toBe(0)
  })
})
