import type * as FsPromises from 'node:fs/promises'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, describe, expect, it as test, vi } from 'vitest'
import { YAMLParseError } from 'yaml'

import {
  type ContentWarning,
  collectContentCards,
  type GroupArchiveContext,
  groupArchive,
  readContent,
  resolveContentAsset
} from '../src/content.js'
import { generate } from '../src/generate.js'
import { definePresetConfig } from '../src/presets.js'

// Counts the files read at the same time, so the read concurrency is observable.
const reads = vi.hoisted(() => ({ active: 0, peak: 0 }))

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof FsPromises>()

  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      reads.active += 1

      reads.peak = Math.max(reads.peak, reads.active)

      try {
        return await actual.readFile(...args)
      } finally {
        reads.active -= 1
      }
    }
  }
})

const directories: string[] = []

const createRoot = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'santi-og-content-'))

  directories.push(directory)

  return directory
}

afterEach(async () => {
  vi.restoreAllMocks()

  await Promise.all(directories.splice(0).map(directory => rm(directory, { force: true, recursive: true })))
})

const write = async (root: string, file: string, contents: Buffer | string): Promise<string> => {
  const target = path.join(root, file)

  await mkdir(path.dirname(target), { recursive: true })

  await writeFile(target, contents)

  return target
}

const png = async (): Promise<Buffer> =>
  sharp({
    create: { background: '#f00', channels: 3, height: 8, width: 8 }
  })
    .png()
    .toBuffer()

const collector = (): { onWarning: (warning: ContentWarning) => void; warnings: ContentWarning[] } => {
  const warnings: ContentWarning[] = []

  return {
    onWarning: warning => {
      warnings.push(warning)
    },
    warnings
  }
}

const presetConfig = (root: string, cards: Awaited<ReturnType<typeof collectContentCards>>) =>
  definePresetConfig({
    cache: false,
    cards,
    preset: { brand: { name: 'Example' } },
    root
  })

describe('content covers', () => {
  test('resolves file-relative and site-root covers by default, so generation succeeds', async () => {
    const root = await createRoot()
    const image = await png()

    await write(root, 'public/images/cover.png', image)

    await write(root, 'src/assets/hero.png', image)

    await write(
      root,
      'src/content/blog/file-relative.md',
      '---\ntitle: File relative\nheroImage: ../../assets/hero.png\n---\n'
    )

    await write(root, 'src/content/blog/site-root.md', '---\ntitle: Site root\nimage: /images/cover.png\n---\n')

    const cards = await collectContentCards({ directory: 'src/content/blog', root })

    // Root-relative paths keep card data, and so the cache key, the same when the checkout moves.
    expect(cards.map(card => card.data.image)).toEqual(['src/assets/hero.png', 'public/images/cover.png'])

    expect((await generate(presetConfig(root, cards))).generated).toEqual(['file-relative.webp', 'site-root.webp'])
  })

  test('resolves site-root covers from the public folder when resolveCover is on', async () => {
    const root = await createRoot()
    const cover = await write(root, 'static/images/cover.png', await png())
    const { onWarning, warnings } = collector()

    await write(root, 'content/post.md', '---\ntitle: Post\nimage: /images/cover.png\n---\n')

    const resolved = await collectContentCards({
      directory: 'content',
      publicDirectory: 'static',
      resolveCover: true,
      root
    })

    expect(resolved[0]?.data.image).toBe(cover)

    const relative = await collectContentCards({ directory: 'content', publicDirectory: 'static', root })

    expect(relative[0]?.data.image).toBe('static/images/cover.png')

    const defaultPublic = await collectContentCards({ directory: 'content', onWarning, resolveCover: true, root })

    expect(defaultPublic[0]?.data.image).toBeUndefined()

    expect(warnings.map(warning => warning.message)).toEqual([
      'content/post.md: the image cover /images/cover.png is not at public/images/cover.png, so the card has no image.'
    ])
  })

  test('leaves out covers that name no file, warns, and still generates', async () => {
    const root = await createRoot()
    const { onWarning, warnings } = collector()
    const explicit = await write(root, 'content/explicit.md', '---\ntitle: Explicit\nheroImage: ./missing.png\n---\n')
    const siteRoot = await write(
      root,
      'content/site-root.md',
      '---\ntitle: Site root\nimage: /images/missing.png\n---\n'
    )
    const cards = await collectContentCards({ directory: 'content', onWarning, root })

    expect(cards.map(card => card.data.image)).toEqual([undefined, undefined])

    expect(warnings).toEqual([
      {
        field: 'heroImage',
        filePath: explicit,
        message:
          'content/explicit.md: the heroImage cover ./missing.png is not at content/missing.png, ' +
          'so the card has no image.',
        type: 'missing-cover',
        value: './missing.png'
      },
      {
        field: 'image',
        filePath: siteRoot,
        message:
          'content/site-root.md: the image cover /images/missing.png is not at public/images/missing.png, ' +
          'so the card has no image.',
        type: 'missing-cover',
        value: '/images/missing.png'
      }
    ])

    expect((await generate(presetConfig(root, cards))).generated).toEqual(['explicit.webp', 'site-root.webp'])

    await write(root, 'content/explicit.md', '---\ntitle: Bare\ncover: missing.png\n---\n')

    const resolved = await collectContentCards({ directory: 'content', onWarning, resolveCover: true, root })

    expect(resolved.map(card => card.data.image)).toEqual([undefined, undefined])

    expect(warnings.slice(2).map(warning => warning.value)).toEqual(['missing.png', '/images/missing.png'])
  })

  test('leaves out a missing bare cover path instead of stopping generation', async () => {
    const root = await createRoot()
    const { onWarning, warnings } = collector()

    await write(root, 'content/bare.md', '---\ntitle: Bare\nimage: assets/missing.png\n---\n')

    const cards = await collectContentCards({ directory: 'content', onWarning, root })

    expect(cards.map(card => card.data.image)).toEqual([undefined])

    expect(warnings.map(({ field, value }) => ({ field, value }))).toEqual([
      { field: 'image', value: 'assets/missing.png' }
    ])

    expect((await generate(presetConfig(root, cards))).generated).toEqual(['bare.webp'])
  })

  test('reports missing covers as Node.js process warnings by default', async () => {
    const root = await createRoot()
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined)

    await write(root, 'content/post.md', '---\ntitle: Post\nimage: /missing.png\n---\n')

    await collectContentCards({ directory: 'content', root })

    expect(emitWarning).toHaveBeenCalledExactlyOnceWith(
      'content/post.md: the image cover /missing.png is not at public/missing.png, so the card has no image.',
      { code: 'OG_CONTENT_MISSING_COVER', type: 'ContentWarning' }
    )
  })

  test('keeps remote URLs and existing root-relative covers unchanged', async () => {
    const root = await createRoot()
    const { onWarning, warnings } = collector()

    await write(root, 'public/cover.png', await png())

    await write(root, 'content/remote.md', '---\ntitle: Remote\nimage: https://cdn.example.com/cover.png\n---\n')

    await write(root, 'content/rooted.md', '---\ntitle: Rooted\ncover: public/cover.png\n---\n')

    const cards = await collectContentCards({ directory: 'content', onWarning, root })

    expect(cards.map(card => card.data.image)).toEqual(['https://cdn.example.com/cover.png', 'public/cover.png'])

    expect(warnings).toEqual([])

    // resolveCover drops remote URLs silently, as before, and resolves bare paths beside the content file.
    const resolved = await collectContentCards({ directory: 'content', onWarning, resolveCover: true, root })

    expect(resolved.map(card => card.data.image)).toEqual([undefined, undefined])

    expect(warnings.map(warning => warning.value)).toEqual(['public/cover.png'])
  })
})

describe('frontmatter delimiters', () => {
  test('accepts a byte-order mark, CRLF, empty frontmatter and trailing blanks on delimiter lines', async () => {
    const root = await createRoot()

    await write(root, 'content/bom.md', '\uFEFF---\ntitle: BOM\n---\nBody\n')

    await write(root, 'content/crlf.md', '--- \t\r\ntitle: CRLF\r\n---\t \r\nBody\r\n')

    await write(root, 'content/empty.md', '---\n---\nBody\n')

    await write(root, 'content/trailing.md', '---\t\ntitle: Trailing\n---  \nBody\n')

    const entries = await readContent({ directory: 'content', root })

    expect(entries.map(({ body, frontmatter, id }) => ({ body, frontmatter, id }))).toEqual([
      { body: 'Body\n', frontmatter: { title: 'BOM' }, id: 'bom.md' },
      { body: 'Body\r\n', frontmatter: { title: 'CRLF' }, id: 'crlf.md' },
      { body: 'Body\n', frontmatter: {}, id: 'empty.md' },
      { body: 'Body\n', frontmatter: { title: 'Trailing' }, id: 'trailing.md' }
    ])
  })

  test('closes frontmatter at a delimiter with a trailing space, not at a later thematic break', async () => {
    const root = await createRoot()

    await write(root, 'content/post.md', '---\ntitle: Post\n--- \nIntro\n\n---\n\nSection\n')

    const [entry] = await readContent({ directory: 'content', root })

    expect(entry?.frontmatter).toEqual({ title: 'Post' })

    expect(entry?.body).toBe('Intro\n\n---\n\nSection\n')
  })
})

describe('groupArchive', () => {
  test('merges groups that share a slug, keeps the first name and counts each entry once', async () => {
    const root = await createRoot()
    const contexts: GroupArchiveContext[] = []

    await write(root, 'content/a.md', '---\ntitle: A\ntags: [JavaScript]\n---\n')

    await write(root, 'content/b.md', '---\ntitle: B\ntags: [javascript, JavaScript]\n---\n')

    await write(root, 'content/c.md', '---\ntitle: C\ntags: [Web Dev, "Web Dev ", "  "]\n---\n')

    const cards = await collectContentCards({
      archives: [
        groupArchive({
          basePath: '/tags/',
          data: context => {
            contexts.push(context)

            return { title: context.group }
          },
          field: 'tags'
        })
      ],
      directory: 'content',
      root
    })

    expect(
      contexts.map(({ entries, group, groupSlug, totalItems }) => ({
        group,
        groupSlug,
        ids: entries.map(entry => entry.id),
        totalItems
      }))
    ).toEqual([
      { group: 'JavaScript', groupSlug: 'javascript', ids: ['a.md', 'b.md'], totalItems: 2 },
      { group: 'Web Dev', groupSlug: 'web%20dev', ids: ['c.md'], totalItems: 1 }
    ])

    expect(cards.map(card => card.route?.pathname)).toEqual([
      '/a/',
      '/b/',
      '/c/',
      '/tags/javascript/',
      '/tags/web%20dev/'
    ])

    const result = await generate({
      cache: false,
      cards,
      outputDirectory: 'out',
      renderer: () => '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"/>',
      root
    })

    expect(result.generated).toHaveLength(5)
  })
})

describe('reading content', () => {
  test('names the file when its frontmatter is not valid YAML', async () => {
    const root = await createRoot()
    const file = await write(root, 'content/nested/broken.md', '---\ntitle: [unclosed\n---\n')

    await write(root, 'content/valid.md', '---\ntitle: Valid\n---\n')

    const failure = await readContent({ directory: 'content', root }).then(
      () => undefined,
      (error: unknown) => error
    )

    expect(failure).toBeInstanceOf(Error)

    expect(failure instanceof Error ? failure.message : '').toContain(`Invalid frontmatter in ${file}: `)

    expect(failure instanceof Error ? failure.cause : undefined).toBeInstanceOf(YAMLParseError)
  })

  test('reads at most 16 files at a time', async () => {
    const root = await createRoot()

    for (let index = 0; index < 40; index += 1) {
      await write(root, `content/post-${String(index).padStart(2, '0')}.md`, `---\ntitle: Post ${index}\n---\n`)
    }

    reads.active = 0

    reads.peak = 0

    const entries = await readContent({ directory: 'content', root })

    expect(entries).toHaveLength(40)

    expect(entries[39]?.frontmatter).toEqual({ title: 'Post 39' })

    expect(reads.peak).toBeGreaterThan(1)

    expect(reads.peak).toBeLessThanOrEqual(16)
  })

  test('rejects a missing content directory instead of cleaning every tracked card', async () => {
    const root = await createRoot()

    const config = (directory: string) =>
      definePresetConfig({
        cache: false,
        cards: () => collectContentCards({ directory, root }),
        clean: true,
        preset: { brand: { name: 'Example' } },
        root
      })

    await write(root, 'src/content/blog/post.md', '---\ntitle: Post\n---\n')

    expect((await generate(config('src/content/blog'))).generated).toEqual(['post.webp'])

    const missing = path.join(root, 'src/content/posts')

    await expect(readContent({ directory: 'src/content/posts', root })).rejects.toThrow(
      `Content directory not found: ${missing}. The directory option "src/content/posts" resolves from ${root}.`
    )

    await expect(generate(config('src/content/posts'))).rejects.toThrow(`Content directory not found: ${missing}.`)

    await expect(access(path.join(root, 'public/og/post.webp'))).resolves.toBeUndefined()

    await expect(readContent({ directory: 'src/content/blog/post.md', root })).rejects.toThrow('is not a directory')

    await mkdir(path.join(root, 'src/content/empty'))

    await expect(collectContentCards({ directory: 'src/content/empty', root })).resolves.toEqual([])
  })
})

describe('content asset containment', () => {
  test('keeps local covers inside the project root', async () => {
    const outside = await createRoot()
    const root = await createRoot()
    const image = await png()
    const secret = await write(outside, 'secret.png', image)
    const inside = await write(root, 'content/cover.png', image)
    const entry = { filePath: path.join(root, 'content/post.md') }
    const outsidePath = path.relative(path.join(root, 'content'), secret)
    const { onWarning, warnings } = collector()

    await expect(resolveContentAsset(entry, outsidePath, { root })).rejects.toThrow('must stay inside')

    // A leading slash names a public URL first. An absolute path counts only inside the root.
    await expect(resolveContentAsset(entry, secret, { root })).resolves.toBeUndefined()

    await expect(resolveContentAsset(entry, inside, { root })).resolves.toBe(inside)

    await expect(resolveContentAsset(entry, './cover.png', { root })).resolves.toBe(inside)

    await write(root, 'content/post.md', `---\ntitle: Post\ncover: ${outsidePath}\n---\n`)

    await expect(collectContentCards({ directory: 'content', resolveCover: true, root })).rejects.toThrow(
      'must stay inside'
    )

    await expect(collectContentCards({ directory: 'content', root })).rejects.toThrow('must stay inside')

    await write(root, 'content/post.md', `---\ntitle: Post\ncover: ${secret}\n---\n`)

    const cards = await collectContentCards({ directory: 'content', onWarning, root })

    expect(cards[0]?.data.image).toBeUndefined()

    expect(warnings.map(warning => warning.value)).toEqual([secret])

    await expect(collectContentCards({ directory: 'content', publicDirectory: '../public', root })).rejects.toThrow(
      'publicDirectory must stay inside'
    )
  })
})
