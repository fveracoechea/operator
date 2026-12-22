import type {Diagnostic} from '../../fixtures/lint-project.ts'

import {beforeAll, describe, expect, test} from 'bun:test'

import {
  codesFor,
  consumerProject,
  lint,
  messagesFor,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

const ROUTE = 'operator(no-route-import-in-module)'
const CLIENT = 'operator(no-client-module-entry)'
const UI = 'operator(no-server-functions-in-ui)'

describe('the module boundary rules, in the default layout', () => {
  let diagnostics: Diagnostic[] = []

  beforeAll(async () => {
    const project = await consumerProject({
      config: spreadConfig(),
      files: {
        'src/modules/chat/uses-route.ts':
          "import {Route} from '@/routes/chat'\nimport {Other} from '../../routes/other'\nexport {Route, Other}\n",
        'src/modules/chat/main.client.ts': 'export const Chat = {}\n',
        'src/routes/-server-call.tsx':
          "import {$send} from '@/modules/chat/$functions'\nimport type {Send} from '../modules/chat/$functions'\nexport function Row(props: {send: Send}) {\n  return <p>{String($send ?? props.send)}</p>\n}\n",
        'src/modules/chat/query.ts':
          "import {$send} from './$functions'\nexport {$send}\n",
      },
    })
    diagnostics = await lint(project)
  })

  test('a module that imports a route fails, by alias and by path', () => {
    expect(
      codesFor(diagnostics, 'src/modules/chat/uses-route.ts', ROUTE)
    ).toEqual([ROUTE, ROUTE])
  })

  test('a main.client entry fails', () => {
    expect(
      codesFor(diagnostics, 'src/modules/chat/main.client.ts', CLIENT)
    ).toEqual([CLIENT])
  })

  test('a UI file that imports server functions fails, and a type import passes', () => {
    expect(codesFor(diagnostics, 'src/routes/-server-call.tsx', UI)).toEqual([
      UI,
    ])
    expect(codesFor(diagnostics, 'src/modules/chat/query.ts', UI)).toEqual([])
  })

  test('each message ends with the topic that explains its fix', () => {
    for (const [file, code] of [
      ['src/modules/chat/uses-route.ts', ROUTE],
      ['src/modules/chat/main.client.ts', CLIENT],
    ] as const)
      expect(messagesFor(diagnostics, file, code).at(0)).toEndWith(
        'See the `deep-modules` skill, topic `module-shape.md`.'
      )
    expect(
      messagesFor(diagnostics, 'src/routes/-server-call.tsx', UI).at(0)
    ).toEndWith(
      'See the `tanstack-tools` skill, topic `start-server-functions.md`.'
    )
  })
})

describe('a project with its own layout in settings.operator', () => {
  test('the rules read its modules root and routes root', async () => {
    const project = await consumerProject({
      config: spreadConfig({
        settings: {
          operator: {
            modulesRoot: 'app/features',
            routesRoot: 'app/pages',
            aliases: {'~/': 'app/'},
          },
        },
      }),
      files: {
        'app/pages/home.tsx':
          "import {Rows} from '~/features/billing/ui/rows'\nexport {Rows}\n",
        'app/features/billing/main.ts':
          "import {Home} from '~/pages/home'\nexport {Home}\n",
        'src/modules/chat/main.client.ts': 'export const Chat = {}\n',
      },
    })
    const diagnostics = await lint(project)
    expect(
      codesFor(diagnostics, 'app/features/billing/main.ts', ROUTE)
    ).toEqual([ROUTE])
    expect(
      codesFor(diagnostics, 'src/modules/chat/main.client.ts', CLIENT)
    ).toEqual([])
  })
})
