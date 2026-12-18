import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { createPathCards, pathnameOutput } from '../src/composition.js'
import { collectContentCards, groupArchive, paginateArchive } from '../src/content.js'

test('keeps published filenames by default and offers unambiguous escaped segments', () => {
  const options = { encoding: 'escaped' } as const
  const escaped = (route: string) => pathnameOutput(route, options)

  expect(pathnameOutput('/a--b/')).toBe('a--b.webp')

  expect(pathnameOutput('/C%23/')).toBe('C~2523.webp')

  expect(escaped('/')).toBe('index.webp')

  expect(escaped('/index')).toBe('~index.webp')

  expect(escaped('/a/b')).toBe('a--b.webp')

  expect(escaped('/a--b/')).toBe('a~2D~2Db.webp')

  expect(escaped('/a-/b')).not.toBe(escaped('/a/-b'))

  expect(escaped('/a%2Fb')).not.toBe(escaped('/a/b'))

  expect(escaped('/C%23')).toBe(escaped('/C#'))

  expect(escaped('/C%23')).not.toBe(escaped('/C~23'))

  expect(escaped('/C%2523')).not.toBe(escaped('/C%23'))

  expect(escaped('/café')).toBe(escaped('/caf%C3%A9'))

  expect(escaped('/100%')).toBe('100~25.webp')

  expect(
    createPathCards([{ data: {}, pathname: '/a--b' }], {
      ...options,
      directory: 'docs',
      extension: 'png'
    })[0]?.output
  ).toBe('docs/a~2D~2Db.png')
})

test('lets aggregates use the same selected content as archives without changing the default', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'santi-og-content-'))

  try {
    for (const slug of ['draft', 'filtered', 'skipped', 'public-page']) {
      await writeFile(path.join(directory, `${slug}.md`), `---\ndraft: ${slug === 'draft'}\ntags: ["C#"]\n---\n`)
    }

    const shared = { directory, encoding: 'escaped', extension: 'png' } as const

    for (const aggregateScope of ['all', 'selected'] as const) {
      const cards = await collectContentCards({
        aggregate: (entries, previous) => {
          expect(entries.map(entry => entry.slug)).toEqual(
            aggregateScope === 'all' ? ['draft', 'filtered', 'public-page', 'skipped'] : ['public-page']
          )

          expect(previous.map(card => card.output)).toEqual([
            pathnameOutput('public-page', { encoding: 'escaped' }),
            pathnameOutput('all-pages', { encoding: 'escaped' }),
            'tags--c~23.webp'
          ])

          return []
        },
        aggregateScope,
        archives: [
          paginateArchive({ ...shared, basePath: '/all-pages/', data: () => ({ title: 'All' }), pageSize: 1 }),
          groupArchive({ ...shared, basePath: '/tags/', data: ({ group }) => ({ title: group }), field: 'tags' })
        ],
        directory,
        encoding: 'escaped',
        filter: entry => entry.slug !== 'filtered',
        map: entry => (entry.slug === 'skipped' ? null : { title: entry.slug })
      })

      expect(cards.map(card => card.data.title)).toEqual(['public-page', 'All', 'C#'])
    }
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
})
