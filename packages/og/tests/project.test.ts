import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, test } from 'vitest'

import { generateProject } from '../src/project.js'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })))
})

const project = async (): Promise<string> => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-project-'))

  roots.push(root)

  return root
}

const config = (title: string, imports = '') => `${imports}
export default {
  cards: [{ data: ${title}, output: 'card.svg' }],
  outputDirectory: 'out',
  renderer: title => '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><title>' + title + '</title></svg>'
}`

describe('generateProject', () => {
  test('renders a config edited after an earlier run in the same process', async () => {
    const root = await project()
    const card = path.join(root, 'out/card.svg')

    await writeFile(path.join(root, 'og.config.mjs'), config('\'First\''))

    expect((await generateProject({ cwd: root })).generated).toHaveLength(1)

    await writeFile(path.join(root, 'og.config.mjs'), config('\'Second\''))

    expect((await generateProject({ cwd: root })).generated).toHaveLength(1)

    expect(await readFile(card, 'utf8')).toContain('<title>Second</title>')

    expect(await generateProject({ cwd: root, check: true })).toMatchObject({ stale: [] })
  })

  test('asks for a restart when a module the config imports changes', async () => {
    const root = await project()

    await writeFile(path.join(root, 'copy.mjs'), 'export const title = \'First\'')

    await writeFile(path.join(root, 'og.config.mjs'), config('title', 'import { title } from \'./copy.mjs\''))

    await generateProject({ cwd: root })

    await writeFile(path.join(root, 'copy.mjs'), 'export const title = \'Second\'')

    await expect(generateProject({ cwd: root }))
      .rejects.toThrow(/copy\.mjs changed after .*og\.config\.mjs first loaded it\. Restart/u)

    expect(await readFile(path.join(root, 'out/card.svg'), 'utf8')).toContain('<title>First</title>')
  })
})
