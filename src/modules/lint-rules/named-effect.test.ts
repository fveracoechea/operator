import {expect, test} from 'bun:test'

import {
  consumerProject,
  fix,
  lint,
  spreadConfig,
} from '../../fixtures/lint-project.ts'

test('the shared config reports the anonymous callback in a React effect', async () => {
  const file = 'src/room.tsx'
  const source = `
import {useEffect} from 'react'

function Room() {
  useEffect(() => connect(), [])
  useEffect(function connectRoom() { connect() }, [])
}

export {Room}
`
  const project = await consumerProject({
    config: spreadConfig(),
    files: {[file]: source},
  })
  const diagnostics = await lint(project)

  expect(diagnostics).toHaveLength(1)
  const [diagnostic] = diagnostics
  expect(diagnostic?.code).toBe('operator(named-effect)')
  expect(diagnostic?.filename).toBe(file)
  expect(diagnostic?.severity).toBe('error')
  expect(diagnostic?.labels).toEqual([
    {span: {offset: 64, length: 15, line: 5, column: 13}},
  ])
  expect(diagnostic?.message).toStartWith('Is this effect necessary?')
  expect(diagnostic?.message).toContain('named function expression')
  expect(diagnostic?.message).toEndWith(
    'See the `react-best-practices` skill, topic `effects.md`.'
  )
  expect(await fix(project)).toEqual({[file]: source})
})

const FILES = {
  'src/anonymous.tsx': `
import {useEffect, useEffect as run} from 'react'
import React from 'react'
import * as Hooks from 'react'
import {default as ReactDefault} from 'react'

function Room() {
  useEffect(() => connect(), [])
  useEffect(function () { connect() }, [])
  run(() => connect(), [])
  run(function () { connect() }, [])
  React.useEffect(() => connect(), [])
  React.useEffect(function () { connect() }, [])
  Hooks.useEffect(() => connect(), [])
  Hooks.useEffect(function () { connect() }, [])
  ReactDefault['useEffect']((() => connect()) satisfies () => void, [])
}

export {Room}
`,
  'src/valid.tsx': `
import {useEffect, useEffect as run, useLayoutEffect} from 'react'
import React from 'react'
import * as Hooks from 'react'
import {useEffect as useOtherEffect} from './other'

function Relay(props) {
  const {clicked, notify} = props
  const byReference = () => connect()
  useEffect(byReference, [])
  useEffect(function notifyOnClick() {
    if (clicked) notify()
  }, [clicked, notify])
  run(function connectRoom() { connect() }, [])
  React.useEffect(function connectRoom() { connect() }, [])
  Hooks.useEffect(function connectRoom() { connect() }, [])
  useLayoutEffect(() => connect(), [])
  React.useInsertionEffect(function () { connect() }, [])
  useOtherEffect(() => connect(), [])

  const unrelated = {useEffect: useOtherEffect}
  unrelated.useEffect(function () { connect() }, [])
}

function Shadowed(props) {
  const {useEffect, React} = props
  useEffect(() => connect(), [])
  React.useEffect(function () { connect() }, [])
  {
    const run = otherHook
    const Hooks = otherObject
    run(function () { connect() }, [])
    Hooks.useEffect(() => connect(), [])
  }
}

export {Relay, Shadowed}
`,
  'src/other.tsx': `
import {useEffect} from 'preact/hooks'
import React from 'not-react'
import * as Hooks from './hooks'

useEffect(() => connect(), [])
React.useEffect(function () { connect() }, [])
Hooks.useEffect(function () { connect() }, [])
`,
  'src/wrappers.tsx': `
import {useEffect} from 'react'

function Inline() {
  (useEffect as typeof useEffect)((function () { connect() }), [])
  useEffect?.(() => connect(), [])
}

function DefaultValue(value = useEffect(() => connect(), [])) {
  const useEffect = otherHook
  useEffect(() => connect(), [])
  return value
}

export {Inline, DefaultValue}
`,
}

test('only anonymous inline callbacks to the imported React effect fail', async () => {
  const diagnostics = await lint(
    await consumerProject({config: spreadConfig(), files: FILES})
  )
  expect(new Set(diagnostics.map(item => item.code))).toEqual(
    new Set(['operator(named-effect)'])
  )
  const locations = diagnostics
    .map(item => `${item.filename}:${item.labels[0]?.span.line}`)
    .toSorted()
  expect(locations).toEqual(
    [
      'src/anonymous.tsx:8',
      'src/anonymous.tsx:9',
      'src/anonymous.tsx:10',
      'src/anonymous.tsx:11',
      'src/anonymous.tsx:12',
      'src/anonymous.tsx:13',
      'src/anonymous.tsx:14',
      'src/anonymous.tsx:15',
      'src/anonymous.tsx:16',
      'src/wrappers.tsx:5',
      'src/wrappers.tsx:6',
      'src/wrappers.tsx:9',
    ].toSorted()
  )
})

test('a Consumer Project can override just the new rule', async () => {
  const project = await consumerProject({
    config: spreadConfig({rules: {'operator/named-effect': 'off'}}),
    files: FILES,
  })
  expect(await lint(project)).toEqual([])
})
