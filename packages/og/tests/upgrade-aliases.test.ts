import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { upgradeProject } from '../src/upgrade.js'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-upgrade-'))

  await writeFile(path.join(root, 'package.json'), '{"dependencies":{"@santi020k/og":"catalog:"}}')
})

afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

const upgrade = async (workspace: string) => {
  const file = path.join(root, 'pnpm-workspace.yaml')

  await writeFile(file, workspace)

  const { changes } = await upgradeProject({ root, version: '2.0.0' })

  return { changes: changes.length, workspace: await readFile(file, 'utf8') }
}

describe('workspace aliases', () => {
  test('updates one mapping shared by several catalogs without touching its other entries', async () => {
    const workspace = `packages: []
overrides: &versions
  '@santi020k/og': '1.2.2'
  other: '1.2.2'
catalog: *versions
catalogs:
  tools: *versions
`

    expect(await upgrade(workspace)).toEqual({
      changes: 1,
      workspace: workspace.replace('og\': \'1.2.2\'', 'og\': \'2.0.0\'')
    })
  })

  test('keeps the old version for other entries that alias the OG version', async () => {
    const workspace = `packages: []
catalog:
  '@santi020k/og': &shared '1.2.2' # Current
  other: *shared
  another: *shared
catalogs:
  tools:
    '@santi020k/og': *shared
`

    expect(await upgrade(workspace)).toEqual({
      changes: 2,
      workspace: `packages: []
catalog:
  '@santi020k/og': '2.0.0' # Current
  other: &shared "1.2.2"
  another: *shared
catalogs:
  tools:
    '@santi020k/og': '2.0.0'
`
    })
  })

  test('moves the anchor itself when a comment repeats its name', async () => {
    const { workspace } = await upgrade(`catalog:
  '@santi020k/og': &shared # &shared
    '1.2.2'
  other: *shared
`)

    expect(workspace).toBe(`catalog:
  '@santi020k/og': # &shared
    '2.0.0'
  other: &shared "1.2.2"
`)
  })

  test.each(['\n', '\r\n'])('keeps the entry after a block scalar on its own line (%j)', async lineBreak => {
    const source = `versions: &versions
  '@santi020k/og': |-
    1.2.2
  other: 1.2.2
catalog: *versions
`

    const { workspace } = await upgrade(source.replaceAll('\n', lineBreak))

    expect(workspace).toBe(`versions: &versions
  '@santi020k/og': "2.0.0"
  other: 1.2.2
catalog: *versions
`.replaceAll('\n', lineBreak))
  })
})
