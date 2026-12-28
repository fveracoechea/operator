import {describe, expect, test} from 'bun:test'
import {createServer} from 'node:net'

import {listenOnLoopback, LOOPBACK} from './loopback.ts'

listenOnLoopback()

interface Host {
  readonly host?: string
}

async function boundAddress(input: Host) {
  const {host} = input
  const server = createServer()
  const {promise, resolve, reject} = Promise.withResolvers<string>()
  server.on('error', reject)
  function listening() {
    const address = server.address()
    server.close()
    if (address === null || typeof address === 'string')
      reject(new Error('The server has no TCP address.'))
    else resolve(address.address)
  }
  if (host === undefined) server.listen(listening)
  else server.listen(0, host, listening)
  return promise
}

describe('listenOnLoopback', () => {
  test('binds loopback when listen gets only a callback', async () => {
    expect(await boundAddress({})).toBe(LOOPBACK)
  })

  test('keeps the host a caller names', async () => {
    expect(await boundAddress({host: '0.0.0.0'})).toBe('0.0.0.0')
  })
})
