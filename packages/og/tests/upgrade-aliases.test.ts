import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
      workspace: workspace.replace("og': '1.2.2'", "og': '2.0.0'")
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

    expect(workspace).toBe(
      `versions: &versions
  '@santi020k/og': "2.0.0"
  other: 1.2.2
catalog: *versions
`.replaceAll('\n', lineBreak)
    )
  })
})

describe('workspace catalogs', () => {
  test('reads an unquoted version that YAML parses as a number', async () => {
    await writeFile(
      path.join(root, 'pnpm-workspace.yaml'),
      `catalog:
  '@santi020k/og': 1.0 # Pinned
  other: 1.0
`
    )

    const { changes } = await upgradeProject({ root, version: '2.0.0' })

    expect(changes).toEqual([{ file: 'pnpm-workspace.yaml', from: '1.0', to: '2.0.0' }])

    expect(await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8')).toBe(`catalog:
  '@santi020k/og': 2.0.0 # Pinned
  other: 1.0
`)
  })

  test('keeps a numeric version as written for other entries that alias it', async () => {
    expect(
      await upgrade(`catalog:
  '@santi020k/og': &old 1.0
  other: *old
`)
    ).toEqual({
      changes: 1,
      workspace: `catalog:
  '@santi020k/og': 2.0.0
  other: &old 1.0
`
    })
  })

  test('accepts a current numeric version', async () => {
    const workspace = `catalog:
  '@santi020k/og': 2
`

    await writeFile(path.join(root, 'pnpm-workspace.yaml'), workspace)

    await expect(upgradeProject({ root, version: '2' })).resolves.toMatchObject({ changes: [] })

    expect(await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8')).toBe(workspace)
  })
})

describe('dependency specs', () => {
  test.each([
    'workspace:*',
    'workspace:^1.2.2',
    'link:../og',
    'file:../og',
    'portal:../og',
    'patch:@santi020k/og@npm%3A1.2.2#./og.patch',
    'npm:@fork/og@1.2.2',
    'github:santi020k/og#v1.2.2',
    'git+https://github.com/santi020k/og.git',
    'santi020k/og',
    '../og'
  ])('leaves %s alone and reports nothing to upgrade', async spec => {
    const manifest = JSON.stringify({ dependencies: { '@santi020k/og': spec } })

    await writeFile(path.join(root, 'package.json'), manifest)

    await expect(upgradeProject({ root, version: '2.0.0' })).resolves.toMatchObject({ changes: [] })

    expect(await readFile(path.join(root, 'package.json'), 'utf8')).toBe(manifest)
  })

  test('upgrades registry ranges next to local links', async () => {
    const linked = JSON.stringify({ devDependencies: { '@santi020k/og': 'workspace:*' }, workspaces: ['apps/*'] })

    await writeFile(path.join(root, 'package.json'), linked)

    await mkdir(path.join(root, 'apps', 'site'), { recursive: true })

    await writeFile(path.join(root, 'apps', 'site', 'package.json'), '{"dependencies":{"@santi020k/og":"^1.2.2"}}')

    const { changes } = await upgradeProject({ root, version: '2.0.0' })

    expect(changes).toEqual([{ file: 'apps/site/package.json', from: '^1.2.2', to: '2.0.0' }])

    expect(await readFile(path.join(root, 'package.json'), 'utf8')).toBe(linked)
  })
})

describe('package.json formatting', () => {
  test.each([
    ['tabs', '\t', '\n', '\n'],
    ['four spaces with CRLF', '    ', '\r\n', '\r\n'],
    ['no final line break', '  ', '\n', ''],
    ['one line', '', '\n', '\n']
  ])('keeps %s', async (_, indent, lineBreak, end) => {
    const format = (manifest: object) => `${JSON.stringify(manifest, null, indent).replaceAll('\n', lineBreak)}${end}`

    const project = (version: string) =>
      format({
        dependencies: { '@santi020k/og': version },
        name: 'root',
        workspaces: ['apps/*']
      })

    const site = (version: string) => format({ name: 'site', devDependencies: { '@santi020k/og': version } })
    const member = path.join(root, 'apps', 'site', 'package.json')

    await mkdir(path.dirname(member), { recursive: true })

    await writeFile(path.join(root, 'package.json'), project('1.2.2'))

    await writeFile(member, site('1.2.2'))

    await upgradeProject({ root, version: '2.0.0' })

    expect(await readFile(path.join(root, 'package.json'), 'utf8')).toBe(project('2.0.0'))

    expect(await readFile(member, 'utf8')).toBe(site('2.0.0'))
  })
})
