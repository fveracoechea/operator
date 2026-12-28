import {Server} from 'node:net'

/** The address a listen with no host binds instead of every interface. */
export const LOOPBACK = '127.0.0.1'

/**
 * Makes a listen with only a callback bind {@link LOOPBACK}, since Bun binds
 * such a listen, as Stryker's logging server makes, to `::`, which fails with
 * no IPv6.
 */
export function listenOnLoopback() {
  const listen: unknown = Reflect.get(Server.prototype, 'listen')
  if (typeof listen !== 'function') return
  Reflect.set(
    Server.prototype,
    'listen',
    function listenWithHost(this: Server, ...args: unknown[]) {
      const [first] = args
      Reflect.apply(
        listen,
        this,
        typeof first === 'function' ? [0, LOOPBACK, first] : args
      )
      return this
    }
  )
}
