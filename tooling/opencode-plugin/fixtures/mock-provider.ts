import {appendFileSync} from 'node:fs'

const command = process.env.MOCK_COMMAND ?? 'npm install'
const tool = process.env.MOCK_TOOL ?? 'shell'
const args =
  process.env.MOCK_ARGS ?? JSON.stringify({command, description: 'install'})

function chunk(delta: unknown, finish: string | null) {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{index: 0, delta, finish_reason: finish}],
  })}\n\n`
}

function stream(body: string) {
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
    },
  })
}

const toolCall =
  chunk(
    {
      tool_calls: [
        {
          index: 0,
          id: 'call_1',
          type: 'function',
          function: {
            name: tool,
            arguments: args,
          },
        },
      ],
    },
    null
  ) +
  chunk({}, 'tool_calls') +
  'data: [DONE]\n\n'

const answer =
  chunk({content: 'done'}, null) + chunk({}, 'stop') + 'data: [DONE]\n\n'

/**
 * A stand-in for an LLM that asks for the `MOCK_TOOL` call, a `shell` call by
 * default, and then answers, deciding from the request because OpenCode also
 * asks this provider for a session title and a turn counter would answer that
 * instead.
 *
 * @see tooling/README.md, section `opencode-plugin/fixtures/mock-provider.ts`
 */
const server = Bun.serve({
  port: Number(process.env.MOCK_PORT ?? 0),
  async fetch(request) {
    const url = new URL(request.url)
    if (!url.pathname.endsWith('/chat/completions'))
      return new Response('not found', {status: 404})

    const body = (await request.json()) as {
      tools?: {function?: {name?: string}}[]
      messages?: {role?: string; content?: unknown}[]
    }
    const offersTool = (body.tools ?? []).some(
      offered => offered.function?.name === tool
    )
    const results = (body.messages ?? []).filter(
      message => message.role === 'tool'
    )
    for (const message of results)
      appendFileSync(
        'tool-results.jsonl',
        `${JSON.stringify(message.content)}\n`
      )
    return stream(offersTool && results.length === 0 ? toolCall : answer)
  },
})

await Bun.write('mock.port', String(server.port))
console.log(server.url.toString())
