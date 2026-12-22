import type {VendorSource} from './vendor-sources.ts'
import type {RunContext, SlugChange} from './vendor-sync-pr.ts'

import {describe, expect, it} from 'bun:test'

import {
  changesetFile,
  parseNameStatus,
  pullRequestBody,
} from './vendor-sync-pr.ts'

const CONTEXT: RunContext = {
  trigger: 'schedule',
  actor: 'terzo-frontend-automation',
  runUrl: 'https://github.com/fveracoechea/operator/actions/runs/1',
}

const NAME_STATUS = [
  'M\tskills/vendor/pstack/unslop/SKILL.md',
  'A\tskills/vendor/pstack/unslop/reference.md',
  'M\tskills/vendor/mystique/mystique/SKILL.md',
  'M\tskills/vendor/README.md',
].join('\n')

describe('parseNameStatus', () => {
  it('groups the diff by slug and names the skills that moved', () => {
    expect(parseNameStatus(NAME_STATUS)).toEqual([
      {slug: 'mystique', skills: ['mystique'], files: 1},
      {slug: 'pstack', skills: ['unslop'], files: 2},
    ])
  })

  it('leaves out the generated index, which names no source', () => {
    expect(parseNameStatus('M\tskills/vendor/README.md')).toEqual([])
  })

  it('counts the attribution copy toward the slug and calls it no skill', () => {
    expect(parseNameStatus('M\tskills/vendor/mattpocock/LICENSE')).toEqual([
      {slug: 'mattpocock', skills: [], files: 1},
    ])
  })

  it('reads a rename by its destination', () => {
    expect(
      parseNameStatus(
        'R100\tskills/vendor/pstack/old/SKILL.md\tskills/vendor/pstack/new/SKILL.md'
      )
    ).toEqual([{slug: 'pstack', skills: ['new'], files: 1}])
  })

  it('ignores a path outside the vendor tree', () => {
    expect(parseNameStatus('M\tskills/frontend/adr/SKILL.md')).toEqual([])
  })

  it('is empty on an empty diff', () => {
    expect(parseNameStatus('')).toEqual([])
  })
})

const CHANGES: SlugChange[] = [
  {slug: 'mystique', skills: ['mystique'], files: 4},
  {slug: 'pstack', skills: ['unslop'], files: 2},
]

/**
 * Pinned rather than read from the live manifest: every ref bump would
 * otherwise fail this test, and surfacing ref bumps is what the job is for.
 *
 * @see tooling/README.md, section `vendor-sync-pr.test.ts`
 */
const SOURCES: VendorSource[] = [
  {slug: 'mystique', repo: 'terzo-ai/mystique', ref: 'v9.9.9', skills: []},
  {slug: 'pstack', repo: 'cursor/plugins', ref: 'main', skills: []},
]

describe('pullRequestBody', () => {
  const body = pullRequestBody(CHANGES, CONTEXT, SOURCES)

  it('names each source with the ref the manifest pins', () => {
    expect(body).toContain('`terzo-ai/mystique` at `v9.9.9`')
    expect(body).toContain('`cursor/plugins` at `main`')
  })

  it('says so when a slug has no manifest entry', () => {
    expect(
      pullRequestBody([{slug: 'gone', skills: [], files: 1}], CONTEXT, SOURCES)
    ).toContain('no manifest entry')
  })

  it('falls back to the live manifest, which holds every slug it syncs', () => {
    expect(pullRequestBody(CHANGES, CONTEXT)).not.toContain('no manifest entry')
  })

  it('names the skills that moved, so a reviewer knows which to read', () => {
    expect(body).toContain('4 files: mystique')
    expect(body).toContain('2 files: unslop')
  })

  it('carries the run it came from and what triggered it', () => {
    expect(body).toContain(CONTEXT.runUrl)
    expect(body).toContain('schedule')
  })

  it('says the branch is force-updated, so an old review thread may be stale', () => {
    expect(body).toContain('force-updated on every run')
  })
})

describe('changesetFile', () => {
  it('is a patch for the one package this repo publishes', () => {
    expect(changesetFile(CHANGES)).toStartWith(
      "---\n'@fveracoechea/operator': patch\n---"
    )
  })

  it('names the sources in its summary', () => {
    expect(changesetFile(CHANGES)).toContain('mystique, pstack')
  })
})
