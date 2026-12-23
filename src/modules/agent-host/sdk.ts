import {Effect} from 'effect'

/**
 * The OpenCode SDK, loaded when a host starts, so a program that only imports
 * AgentHost, such as the server part inside OpenCode, which serves a plugin
 * none of the `@opencode/plugin` internals the SDK loads, loads none of it.
 */
export const loadSdk = Effect.promise(() => import('@opencode/sdk/effect'))

export type Sdk = Effect.Success<typeof loadSdk>
