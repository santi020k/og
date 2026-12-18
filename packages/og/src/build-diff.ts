import { glob, readFile } from 'node:fs/promises'
import path from 'node:path'

import { htmlFileRoute } from './audit-routes.js'
import { blocksIndexing, canonicals, meta, parseHtml, refreshRedirect, robotsContent } from './html.js'
import { comparePixels, decodeProblem, details } from './image-diff.js'
import { resolveInside } from './paths.js'

export type BuildDiffSeverity = 'error' | 'info' | 'warning'

/** Metadata compared for every route that exists in both builds. */
export interface BuildPageSnapshot {
  /** Alternate links as "language href". */
  alternates: readonly string[]
  canonical?: string
  description?: string
  file: string
  image?: string
  imageAlt?: string
  indexable: boolean
  ogDescription?: string
  ogTitle?: string
  ogType?: string
  redirect?: string
  route: string
  schemaTypes: readonly string[]
  title?: string
  twitterCard?: string
  twitterImage?: string
}

type TextField =
  | 'canonical'
  | 'description'
  | 'image'
  | 'imageAlt'
  | 'ogDescription'
  | 'ogTitle'
  | 'ogType'
  | 'redirect'
  | 'title'
  | 'twitterCard'
  | 'twitterImage'

export type BuildDiffField = TextField | 'alternates' | 'imageContent' | 'indexable' | 'route' | 'schemaTypes'

export interface BuildDiffChange {
  after?: string
  before?: string
  field: BuildDiffField
  message: string
  route: string
  severity: BuildDiffSeverity
}

export interface BuildDiffOptions {
  /** The build to compare against, such as the main branch's output directory. */
  base: string
  /** Glob patterns of HTML files to leave out, relative to each build directory. */
  exclude?: readonly string[]
  /** The new build, such as a pull request's output directory. */
  head: string
  /** Compare the bytes and pixels of local social images. Defaults to true. */
  images?: boolean
  root?: string
}

export interface BuildDiff {
  added: readonly string[]
  base: string
  changes: readonly BuildDiffChange[]
  head: string
  pages: { base: number; changed: number; head: number }
  removed: readonly string[]
  summary: Record<BuildDiffSeverity, number>
}

interface FieldRule {
  added?: BuildDiffSeverity
  changed?: BuildDiffSeverity
  field: TextField
  label: string
  removed: BuildDiffSeverity
}

// Losing what a share preview or search result needs is an error; most edits are worth seeing, not blocking.
const fieldRules: readonly FieldRule[] = [
  { field: 'title', label: 'Title', removed: 'error' },
  { field: 'description', label: 'Description', removed: 'error' },
  { changed: 'warning', field: 'canonical', label: 'Canonical URL', removed: 'error' },
  { field: 'ogTitle', label: 'og:title', removed: 'error' },
  { field: 'ogDescription', label: 'og:description', removed: 'error' },
  { field: 'image', label: 'og:image', removed: 'error' },
  { field: 'imageAlt', label: 'og:image:alt', removed: 'warning' },
  { field: 'twitterImage', label: 'twitter:image', removed: 'warning' },
  { field: 'twitterCard', label: 'twitter:card', removed: 'warning' },
  { field: 'ogType', label: 'og:type', removed: 'warning' },
  { added: 'warning', field: 'redirect', label: 'Redirect', removed: 'info' }
]

const readBuild = async (directory: string, exclude: readonly string[]): Promise<Map<string, BuildPageSnapshot>> => {
  const pages = new Map<string, BuildPageSnapshot>()
  const files: string[] = []

  for await (const file of glob('**/*.html', { cwd: directory, exclude })) files.push(path.resolve(directory, file))

  if (!files.length) throw new Error(`No HTML pages found in ${directory}.`)

  for (const file of files.sort()) {
    const parsed = parseHtml(await readFile(file, 'utf8'))
    const redirect = refreshRedirect(parsed)
    const route = htmlFileRoute(file, directory)

    const values: Record<TextField, string | undefined> = {
      canonical: canonicals(parsed)[0]?.href,
      description: meta(parsed, 'description'),
      image: meta(parsed, 'og:image'),
      imageAlt: meta(parsed, 'og:image:alt'),
      ogDescription: meta(parsed, 'og:description'),
      ogTitle: meta(parsed, 'og:title'),
      ogType: meta(parsed, 'og:type'),
      redirect,
      title: parsed.titles[0],
      twitterCard: meta(parsed, 'twitter:card'),
      twitterImage: meta(parsed, 'twitter:image')
    }

    const snapshot: BuildPageSnapshot = {
      alternates: parsed.links
        .flatMap(link =>
          link.rel?.toLowerCase().split(/\s+/u).includes('alternate') && link.hreflang && link.href
            ? [`${link.hreflang.toLowerCase()} ${link.href}`]
            : []
        )
        .sort(),
      file,
      indexable: !redirect && !blocksIndexing(robotsContent(parsed)),
      route,
      schemaTypes: parsed.schemaTypes
    }

    for (const { field } of fieldRules) {
      const value = values[field]

      if (value) snapshot[field] = value
    }

    pages.set(route, snapshot)
  }

  return pages
}

/** The local file a social image URL points to, when the build contains it. */
const localImage = async (directory: string, image: string | undefined): Promise<Buffer | undefined> => {
  const url = image ? URL.parse(image, 'https://build.invalid/') : undefined

  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return undefined

  try {
    return await readFile(resolveInside(directory, `.${decodeURIComponent(url.pathname)}`, 'og:image'))
  } catch {
    // External images, and URLs outside the build directory, have nothing local to compare.
    return undefined
  }
}

const percent = (ratio: number): string => `${(ratio * 100).toFixed(ratio < 0.001 ? 2 : 1)}%`

const imageChange = async (before: Buffer, after: Buffer): Promise<string> => {
  const [beforeDetails, afterDetails] = await Promise.all([details(before), details(after)])
  const size = (image: typeof beforeDetails): string => `${String(image.width)}×${String(image.height)}`

  if (beforeDetails.width !== afterDetails.width || beforeDetails.height !== afterDetails.height) {
    return `Social image changed size from ${size(beforeDetails)} to ${size(afterDetails)}.`
  }

  const pixels = await comparePixels(before, after, beforeDetails, afterDetails)

  return pixels?.different
    ? `Social image changed: ${percent(pixels.ratio)} of pixels differ.`
    : 'Social image file changed, but its pixels are identical.'
}

interface ImageComparison {
  /** The image in the new build cannot be decoded, which breaks the card. */
  broken: boolean
  message: string
}

/** Compare two versions of a social image. A file that cannot be decoded is a broken card to report, not a crash. */
const compareImages = async (previous: Buffer, next: Buffer): Promise<ImageComparison> => {
  try {
    return { broken: false, message: await imageChange(previous, next) }
  } catch (error) {
    const problem = await decodeProblem(next)

    if (problem) return { broken: true, message: `Social image in the new build cannot be read: ${problem}` }

    if (await decodeProblem(previous)) {
      return { broken: false, message: 'Social image changed. The file in the base build cannot be read.' }
    }

    throw error
  }
}

/**
 * Pages often share one default image, so each file is read once and each pair of files is compared once,
 * however many routes use them.
 */
const createImageCache = () => {
  const files = new Map<string, Promise<Buffer | undefined>>()
  const comparisons = new Map<string, Promise<ImageComparison>>()

  const once = <T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> => {
    const pending = cache.get(key) ?? load()

    cache.set(key, pending)

    return pending
  }

  return {
    compare: (key: string, previous: Buffer, next: Buffer) =>
      once(comparisons, key, () => compareImages(previous, next)),
    read: (directory: string, image: string) =>
      once(files, `${directory}\n${image}`, () => localImage(directory, image))
  }
}

type ImageCache = ReturnType<typeof createImageCache>

const listChanges = (
  route: string,
  field: 'alternates' | 'schemaTypes',
  before: readonly string[],
  after: readonly string[],
  severity: BuildDiffSeverity
): BuildDiffChange[] => {
  const label = field === 'schemaTypes' ? 'JSON-LD @type' : 'hreflang alternate'
  const removed = before.filter(value => !after.includes(value))
  const added = after.filter(value => !before.includes(value))

  return [
    ...removed.map(value => ({ before: value, field, message: `${label} removed: ${value}`, route, severity })),
    ...added.map(value => ({
      after: value,
      field,
      message: `${label} added: ${value}`,
      route,
      severity: 'info' as const
    }))
  ]
}

const comparePages = async (
  before: BuildPageSnapshot,
  after: BuildPageSnapshot,
  directories: { base: string; head: string },
  images: ImageCache | undefined
): Promise<BuildDiffChange[]> => {
  const { route } = after
  const changes: BuildDiffChange[] = []
  // Problems on a page that search engines and share previews ignore are only worth noting.
  const severity = (value: BuildDiffSeverity): BuildDiffSeverity => (after.indexable ? value : 'info')

  if (before.indexable !== after.indexable) {
    changes.push(
      after.indexable
        ? { field: 'indexable', message: 'Page is now indexable.', route, severity: 'warning' }
        : { field: 'indexable', message: 'Page is no longer indexable.', route, severity: 'error' }
    )
  }

  for (const rule of fieldRules) {
    const previous = before[rule.field]
    const next = after[rule.field]

    if (previous === next) continue

    const change = {
      ...(next ? { after: next } : {}),
      ...(previous ? { before: previous } : {}),
      field: rule.field,
      route
    }

    if (!next) changes.push({ ...change, message: `${rule.label} removed.`, severity: severity(rule.removed) })
    else if (previous)
      changes.push({ ...change, message: `${rule.label} changed.`, severity: severity(rule.changed ?? 'info') })
    else changes.push({ ...change, message: `${rule.label} added.`, severity: severity(rule.added ?? 'info') })
  }

  changes.push(
    ...listChanges(route, 'schemaTypes', before.schemaTypes, after.schemaTypes, severity('warning')),
    ...listChanges(route, 'alternates', before.alternates, after.alternates, severity('warning'))
  )

  if (images && before.image && after.image) {
    const [previous, next] = await Promise.all([
      images.read(directories.base, before.image),
      images.read(directories.head, after.image)
    ])

    // A new URL may point to another host on purpose; the same URL with no file is a broken build.
    if (previous && !next && before.image === after.image) {
      changes.push({
        after: after.image,
        field: 'imageContent',
        message: 'Social image file is missing from the new build.',
        route,
        severity: severity('error')
      })
    } else if (previous && next && !previous.equals(next)) {
      const { broken, message } = await images.compare(`${before.image}\n${after.image}`, previous, next)

      changes.push(
        broken
          ? { after: after.image, field: 'imageContent', message, route, severity: severity('error') }
          : { field: 'imageContent', message, route, severity: 'info' }
      )
    }
  }

  return changes
}

/**
 * Compare the metadata of two builds route by route: pages added or removed, lost or changed tags,
 * indexing changes, JSON-LD types, hreflang alternates and the social images themselves.
 */
export const diffBuilds = async (options: BuildDiffOptions): Promise<BuildDiff> => {
  const root = path.resolve(options.root ?? process.cwd())
  const directories = { base: path.resolve(root, options.base), head: path.resolve(root, options.head) }
  const exclude = options.exclude ?? []
  const [base, head] = await Promise.all([readBuild(directories.base, exclude), readBuild(directories.head, exclude)])
  const added = [...head.keys()].filter(route => !base.has(route))
  const removed = [...base.keys()].filter(route => !head.has(route))
  const changes: BuildDiffChange[] = []

  for (const route of removed) {
    const indexable = base.get(route)?.indexable

    changes.push({
      field: 'route',
      message: indexable ? 'Indexable page removed.' : 'Page removed.',
      route,
      severity: indexable ? 'error' : 'info'
    })
  }

  for (const route of added) changes.push({ field: 'route', message: 'Page added.', route, severity: 'info' })

  const images = options.images === false ? undefined : createImageCache()

  for (const [route, after] of head) {
    const before = base.get(route)

    if (before) changes.push(...(await comparePages(before, after, directories, images)))
  }

  const order = { error: 0, info: 2, warning: 1 }

  changes.sort(
    (first, second) => order[first.severity] - order[second.severity] || first.route.localeCompare(second.route)
  )

  const summary = { error: 0, info: 0, warning: 0 }

  for (const change of changes) summary[change.severity] += 1

  return {
    added,
    base: directories.base,
    changes,
    head: directories.head,
    pages: {
      base: base.size,
      changed: new Set(changes.filter(change => change.field !== 'route').map(change => change.route)).size,
      head: head.size
    },
    removed,
    summary
  }
}

const cell = (value: string, limit = 120): string => {
  const short = value.length > limit ? `${value.slice(0, limit - 1)}…` : value

  return short.replaceAll('\\', '\\\\').replaceAll('|', String.raw`\|`).replaceAll('`', "'").replaceAll(/\s+/gu, ' ')
}

const describe = (change: BuildDiffChange): string => {
  const values = [
    change.before === undefined ? '' : `was \`${cell(change.before)}\``,
    change.after === undefined ? '' : `now \`${cell(change.after)}\``
  ].filter(Boolean)

  const sentence = values.join('; ')

  // List changes already name their value in the message.
  return values.length && !['alternates', 'schemaTypes'].includes(change.field)
    ? `${cell(change.message)} ${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`
    : cell(change.message)
}

const plural = (count: number, word: string): string => `${String(count)} ${word}${count === 1 ? '' : 's'}`

/** Marks the comment so a workflow can update it instead of adding a new one on every push. */
export const BUILD_DIFF_MARKER = '<!-- santi-og-diff -->'

export interface BuildDiffMarkdownOptions {
  /** Most table rows before the rest are counted instead of listed. Defaults to 100. */
  limit?: number
  title?: string
}

/** Render a comparison as Markdown for a pull request comment or job summary. */
export const buildDiffToMarkdown = (diff: BuildDiff, options: BuildDiffMarkdownOptions = {}): string => {
  const limit = options.limit ?? 100
  const lines = [BUILD_DIFF_MARKER, `### ${options.title ?? 'Metadata changes'}`, '']

  if (!diff.changes.length) {
    return [...lines, `No metadata changes across ${plural(diff.pages.head, 'page')}.`, ''].join('\n')
  }

  const { error, info, warning } = diff.summary

  lines.push(
    `${plural(error, 'error')}, ${plural(warning, 'warning')} and ${plural(info, 'other change')} ` +
      `across ${String(diff.pages.changed)} of ${plural(diff.pages.head, 'page')}. ` +
      `${plural(diff.added.length, 'page')} added, ${String(diff.removed.length)} removed.`,
    ''
  )

  const table = (changes: readonly BuildDiffChange[], withSeverity: boolean): string[] => [
    withSeverity ? '| Severity | Route | Change |' : '| Route | Change |',
    withSeverity ? '| --- | --- | --- |' : '| --- | --- |',
    ...changes
      .slice(0, limit)
      .map(change =>
        withSeverity
          ? `| ${change.severity === 'error' ? 'Error' : 'Warning'} | \`${cell(change.route)}\` | ${describe(change)} |`
          : `| \`${cell(change.route)}\` | ${describe(change)} |`
      ),
    ...(changes.length > limit
      ? ['', `${plural(changes.length - limit, 'more change')} not shown. Run santi-og diff --json for all of them.`]
      : [])
  ]

  const problems = diff.changes.filter(change => change.severity !== 'info')
  const others = diff.changes.filter(change => change.severity === 'info')

  if (problems.length) lines.push(...table(problems, true), '')

  if (others.length) {
    lines.push(
      `<details><summary>${plural(others.length, 'other change')}</summary>`,
      '',
      ...table(others, false),
      '',
      '</details>',
      ''
    )
  }

  return lines.join('\n')
}
