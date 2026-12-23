/**
 * A stand-in for an LLM that answers the first turn offering tools with every
 * call at once, records each tool result it is sent by call id, and then
 * answers `done`, served from the test process itself because `bun test` kills
 * every child process when any test times out.
 *
 * @see tooling/README.md, section `contract/fixtures/mock-provider.ts`
 */
export interface MockCall {
  id: string
  tool: string
  args: unknown
}

function chunk(delta: unknown, finish: string | null) {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{index: 0, delta, finish_reason: finish}],
  })}\n\n`
}

function toolCallsStream(calls: readonly MockCall[]) {
  return (
    chunk(
      {
        tool_calls: calls.map(({id, tool, args}, index) => ({
          index,
          id,
          type: 'function',
          function: {name: tool, arguments: JSON.stringify(args)},
        })),
      },
      null
    ) +
    chunk({}, 'tool_calls') +
    'data: [DONE]\n\n'
  )
}

const ANSWER =
  chunk({content: 'done'}, null) + chunk({}, 'stop') + 'data: [DONE]\n\n'

interface CompletionRequest {
  tools?: unknown[]
  messages?: {role?: string; tool_call_id?: string; content?: unknown}[]
}

/** Starts the mock on a free loopback port; `stop` closes it. */
export function mockProvider(
  calls: readonly MockCall[],
  onRequest?: (body: string) => void
) {
  const results = new Map<string, string>()
  const toolCalls = toolCallsStream(calls)
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      if (!new URL(request.url).pathname.endsWith('/chat/completions'))
        return new Response('not found', {status: 404})
      const body = (await request.json()) as CompletionRequest
      onRequest?.(JSON.stringify(body))
      const sent = (body.messages ?? []).filter(m => m.role === 'tool')
      for (const {tool_call_id: id = '', content} of sent)
        results.set(
          id,
          typeof content === 'string' ? content : JSON.stringify(content)
        )
      const offersTools = (body.tools ?? []).length > 0
      return new Response(
        offersTools && sent.length === 0 ? toolCalls : ANSWER,
        {headers: {'content-type': 'text/event-stream'}}
      )
    },
  })
  return {
    baseURL: `http://127.0.0.1:${server.port}/v1`,
    results,
    stop: () => {
      server.stop(true)
    },
  }
}
