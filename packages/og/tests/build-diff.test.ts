import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, describe, expect, test } from 'vitest'

import { BUILD_DIFF_MARKER, buildDiffToMarkdown, diffBuilds } from '../src/build-diff.js'

interface PageOptions {
  canonical?: string
  description?: string
  image?: string
  jsonLd?: string
  noindex?: boolean
  title?: string
}

const page = ({
  canonical = 'https://example.com/',
  description = 'A description of the page.',
  image = 'https://example.com/og/index.png',
  jsonLd = '{"@context":"https://schema.org","@type":"WebPage"}',
  noindex = false,
  title = 'Home'
}: PageOptions = {}): string => `<!doctype html><html lang="en"><head>
  ${title ? `<title>${title}</title><meta property="og:title" content="${title}">` : ''}
  ${description ? `<meta name="description" content="${description}">` : ''}
  ${canonical ? `<link rel="canonical" href="${canonical}">` : ''}
  ${image ? `<meta property="og:image" content="${image}"><meta property="og:image:alt" content="Card">` : ''}
  ${noindex ? '<meta name="robots" content="noindex">' : ''}
  <link rel="alternate" hreflang="es" href="https://example.com/es/">
  <script type="application/ld+json">${jsonLd}</script>
</head><body><h1>${title}</h1></body></html>`

const png = (red: number, width = 40): Promise<Buffer> =>
  sharp({
    create: { background: { b: 0, g: 0, r: red }, channels: 3, height: 20, width }
  })
    .png()
    .toBuffer()

describe('diffBuilds', () => {
  const roots: string[] = []

  afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })))
  })

  const build = async (root: string, name: string, files: Record<string, Buffer | string>): Promise<string> => {
    const directory = path.join(root, name)

    for (const [file, contents] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true })

      await writeFile(path.join(directory, file), contents)
    }

    return directory
  }

  const workspace = async (): Promise<string> => {
    const root = await mkdtemp(path.join(tmpdir(), 'santi-og-diff-'))

    roots.push(root)

    return root
  }

  test('reports regressions, changes, added and removed pages', async () => {
    const root = await workspace()
    const about = { canonical: 'https://example.com/about/', image: 'https://example.com/og/about.png', title: 'About' }
    const blog = { canonical: 'https://example.com/blog/', image: 'https://example.com/og/blog.png', title: 'Blog' }

    await build(root, 'base', {
      '404.html': page({ title: 'Not found' }),
      'about/index.html': page(about),
      'blog/index.html': page(blog),
      'index.html': page(),
      'og/about.png': await png(10),
      'og/blog.png': await png(10),
      'og/index.png': await png(10),
      'old/index.html': page({ canonical: 'https://example.com/old/', title: 'Old' })
    })

    await build(root, 'head', {
      '404.html': page({ title: 'Missing' }),
      // The image URL stays the same, but its file is gone.
      'about/index.html': page({ ...about, description: 'A new description of the page.' }),
      'blog/index.html': page({ ...blog, image: '', jsonLd: '{"@context":"https://schema.org","@type":"Blog"}' }),
      'index.html': page({ noindex: true }),
      'new/index.html': page({ canonical: 'https://example.com/new/', title: 'New' }),
      'og/blog.png': await png(10),
      'og/index.png': await png(200)
    })

    const diff = await diffBuilds({ base: 'base', exclude: ['404.html'], head: 'head', root })

    expect(diff.added).toEqual(['/new/'])

    expect(diff.removed).toEqual(['/old/'])

    expect(diff.pages).toEqual({ base: 4, changed: 3, head: 4 })

    expect(diff.summary).toEqual({ error: 4, info: 4, warning: 2 })

    expect(diff.changes.map(({ message, route, severity }) => `${severity} ${route} ${message}`)).toEqual([
      'error / Page is no longer indexable.',
      'error /about/ Social image file is missing from the new build.',
      'error /blog/ og:image removed.',
      'error /old/ Indexable page removed.',
      'warning /blog/ og:image:alt removed.',
      'warning /blog/ JSON-LD @type removed: WebPage',
      'info / Social image changed: 100.0% of pixels differ.',
      'info /about/ Description changed.',
      'info /blog/ JSON-LD @type added: Blog',
      'info /new/ Page added.'
    ])
  })

  test('downgrades problems on pages that were and stay noindex', async () => {
    const root = await workspace()

    await build(root, 'base', { 'index.html': page({ noindex: true }) })

    await build(root, 'head', { 'index.html': page({ description: '', noindex: true }) })

    const diff = await diffBuilds({ base: path.join(root, 'base'), head: path.join(root, 'head') })

    expect(diff.changes).toEqual([
      {
        before: 'A description of the page.',
        field: 'description',
        message: 'Description removed.',
        route: '/',
        severity: 'info'
      }
    ])
  })

  test('reports a resized image and needs HTML in both builds', async () => {
    const root = await workspace()

    await build(root, 'base', { 'index.html': page(), 'og/index.png': await png(10) })

    await build(root, 'head', { 'index.html': page(), 'og/index.png': await png(10, 80) })

    await build(root, 'empty', { 'readme.txt': 'nothing here' })

    const diff = await diffBuilds({ base: 'base', head: 'head', root })

    expect(diff.changes.map(change => change.message)).toEqual(['Social image changed size from 40×20 to 80×20.'])

    expect((await diffBuilds({ base: 'base', head: 'head', images: false, root })).changes).toEqual([])

    await expect(diffBuilds({ base: 'base', head: 'empty', root })).rejects.toThrow('No HTML pages found')
  })

  test('reports a shared default image on every route that uses it', async () => {
    const root = await workspace()
    const shared = 'https://example.com/og/default.png'

    const pages = (image: Buffer): Record<string, Buffer | string> => ({
      'a/index.html': page({ canonical: '', image: shared }),
      'b/index.html': page({ canonical: '', image: shared }),
      'index.html': page({ canonical: '', image: shared }),
      'og/default.png': image
    })

    await build(root, 'base', pages(await png(10)))

    await build(root, 'head', pages(await png(200)))

    const diff = await diffBuilds({ base: 'base', head: 'head', root })

    expect(diff.changes.map(change => [change.route, change.message])).toEqual(
      ['/', '/a/', '/b/'].map(route => [route, 'Social image changed: 100.0% of pixels differ.'])
    )
  })

  test('reports a social image that cannot be read instead of stopping', async () => {
    const root = await workspace()

    await build(root, 'base', { 'index.html': page(), 'og/index.png': await png(10) })

    await build(root, 'head', { 'index.html': page(), 'og/index.png': Buffer.alloc(0) })

    await build(root, 'fixed', { 'index.html': page(), 'og/index.png': await png(10) })

    await build(root, 'broken', { 'index.html': page(), 'og/index.png': (await png(10)).subarray(0, 40) })

    const diff = await diffBuilds({ base: 'base', head: 'head', root })

    expect(diff.changes).toHaveLength(1)

    expect(diff.changes[0]).toMatchObject({
      after: 'https://example.com/og/index.png',
      field: 'imageContent',
      route: '/',
      severity: 'error'
    })

    expect(diff.changes[0]?.message).toMatch(/^Social image in the new build cannot be read: /u)

    expect(diff.summary.error).toBe(1)

    await expect(diffBuilds({ base: 'broken', head: 'head', root })).resolves.toMatchObject({ summary: { error: 1 } })

    expect((await diffBuilds({ base: 'broken', head: 'fixed', root })).changes).toEqual([
      expect.objectContaining({
        message: 'Social image changed. The file in the base build cannot be read.',
        severity: 'info'
      })
    ])
  })

  test('renders Markdown for a pull request comment', async () => {
    const root = await workspace()

    await build(root, 'base', { 'a/index.html': page({ title: 'A|B' }), 'index.html': page() })

    await build(root, 'head', { 'a/index.html': page({ title: '' }), 'index.html': page({ title: 'Start' }) })

    const diff = await diffBuilds({ base: 'base', head: 'head', root })
    const markdown = buildDiffToMarkdown(diff, { limit: 1 })

    expect(markdown.startsWith(`${BUILD_DIFF_MARKER}\n### Metadata changes\n`)).toBe(true)

    expect(markdown).toContain(
      '2 errors, 0 warnings and 2 other changes across 2 of 2 pages. 0 pages added, 0 removed.'
    )

    expect(markdown).toContain('| Error | `/a/` | Title removed. Was `A\\|B`. |')

    expect(markdown).toContain('1 more change not shown.')

    expect(markdown).toContain('| `/` | Title changed. Was `Home`; now `Start`. |')

    expect(markdown).toContain('<details><summary>2 other changes</summary>')

    const same = await diffBuilds({ base: 'base', head: 'base', root })

    expect(buildDiffToMarkdown(same)).toContain('No metadata changes across 2 pages.')
  })
})
