import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test, vi } from 'vitest'

import { generate } from '../src/generate.js'
import type { OgConfig } from '../src/types.js'

vi.mock('node:fs/promises', { spy: true })

test('shares source reads across cards, formats and assets for a single generation only', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'og-source-'))
  const file = path.join(root, 'shared.txt')
  const sources = vi.fn(() => [file, './shared.txt'])

  const config: OgConfig<string> = {
    assets: [{ output: 'shared.txt', source: 'shared.txt' }],
    cache: { sources: ['shared.txt'] },
    cards: Array.from({ length: 40 }, (_, index) => ({
      data: 'Card',
      formats: ['png'],
      output: `${index}.svg`,
      sources
    })),
    renderer: data => data,
    root
  }

  const reads = () => vi.mocked(readFile).mock.calls.filter(([input]) => input === file)

  try {
    await writeFile(file, 'First')

    expect((await generate(config, { check: true })).total).toBe(81)

    expect(reads()).toHaveLength(1)

    expect(sources).toHaveBeenCalledTimes(40)

    await writeFile(file, 'Second')

    await generate(config, { check: true })

    expect(reads()).toHaveLength(2)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
