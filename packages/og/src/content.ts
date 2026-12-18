import { glob, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { parse as parseYaml } from 'yaml'

import { type PathCardOptions, pathnameOutput } from './composition.js'
import { mapConcurrent } from './concurrency.js'
import { resolveInside } from './paths.js'
import type { PresetCardData, PresetImage } from './presets.js'
import type { PresetRemoteImageType } from './remote-image.js'
import type { Awaitable, OgCard, OgRouteDescriptor, OgSourceCollection } from './types.js'

export interface ContentEntry {
  body: string
  filePath: string
  frontmatter: Readonly<Record<string, unknown>>
  id: string
  slug: string
}

export interface ContentCardOptions<T extends PresetCardData = PresetCardData>
  extends Pick<PathCardOptions, 'encoding' | 'extension'> {
  archives?: readonly ContentArchive<T>[]
  aggregate?: (entries: readonly ContentEntry[], cards: readonly OgCard<T>[]) => Awaitable<readonly OgCard<T>[]>
  /** Pass all parsed entries (default) or only entries that produced a card. */
  aggregateScope?: 'all' | 'selected'
  basePath?: string
  coverFields?: readonly string[]
  directory: string
  draft?: (entry: ContentEntry) => Awaitable<boolean>
  exclude?: readonly string[]
  filter?: (entry: ContentEntry) => Awaitable<boolean>
  include?: readonly string[]
  includeDrafts?: boolean
  map?: (entry: ContentEntry) => Awaitable<T | null | undefined>
  /**
   * Receives problems that still produce a card, such as a cover that names no file.
   * Defaults to a Node.js process warning.
   */
  onWarning?: (warning: ContentWarning) => void
  output?: (entry: ContentEntry, data: T) => string
  /** Folder that serves site-root cover URLs such as `/images/cover.png`, relative to `root`. Defaults to `public`. */
  publicDirectory?: string
  route?: (entry: ContentEntry, data: T) => OgRouteDescriptor | string
  root?: string
  /**
   * How the default mapper reads local cover paths. Off by default: a path that names a file from `root` passes
   * through unchanged. Any other path resolves beside the content file, or in `publicDirectory` when it starts with
   * `/`, and the card gets its root-relative path. On: every local path resolves that way, as `resolveContentAsset`
   * does, the card gets the absolute path, and remote URLs are left out. Either way, a cover that names no file is
   * left out with a warning, and a cover outside `root` stops generation.
   */
  resolveCover?: boolean
  sources?: (entry: ContentEntry, data: T) => OgSourceCollection
}

export interface ContentAssetOptions {
  /** Folder that serves site-root URLs such as `/images/cover.png`, relative to `root`. Defaults to `public`. */
  publicDirectory?: string
  /** Project root. Local assets must stay inside it. Defaults to the working directory. */
  root?: string
}

/** A local cover that names no file. The card is still generated, without an image. */
export interface ContentMissingCoverWarning {
  /** Frontmatter field that holds the cover. */
  field: string
  /** Absolute path of the content file. */
  filePath: string
  /** Readable summary that names the content file and where the cover was expected. */
  message: string
  type: 'missing-cover'
  /** Cover as written in the frontmatter. */
  value: string
}

export type ContentWarning = ContentMissingCoverWarning

export interface ContentArchiveContext<T extends PresetCardData> {
  cards: readonly OgCard<T>[]
  entries: readonly ContentEntry[]
}

export type ContentArchive<T extends PresetCardData = PresetCardData> = (
  context: ContentArchiveContext<T>
) => Awaitable<readonly OgCard<T>[]>

export interface ArchivePageContext {
  entries: readonly ContentEntry[]
  pageNumber: number
  pathname: string
  totalItems: number
  totalPages: number
}

export interface PaginateArchiveOptions<T extends PresetCardData> extends Pick<PathCardOptions, 'encoding'> {
  basePath: string
  data: (context: ArchivePageContext) => Awaitable<T>
  includeFirst?: boolean
  output?: (context: ArchivePageContext, data: T) => string
  pageSize: number
}

export interface GroupArchiveContext extends ArchivePageContext {
  group: string
  groupSlug: string
}

export interface GroupArchiveOptions<T extends PresetCardData> extends Pick<PathCardOptions, 'encoding'> {
  basePath: string
  data: (context: GroupArchiveContext) => Awaitable<T>
  field: string
  includeFirst?: boolean
  output?: (context: GroupArchiveContext, data: T) => string
  pageSize?: number
  slug?: (group: string) => string
}

const markdownPattern = /\.mdx?$/u
const defaultIncludes = ['**/*.md', '**/*.mdx'] as const
// Large collections would otherwise open every file at once and run out of file handles.
const readConcurrency = 16
// YAML between two `---` lines at the start of the file. Delimiter lines can end with spaces or tabs.
const frontmatterPattern = /^---[ \t]*\r?\n((?:[^\n]*\n)*?)---[ \t]*\r?(?:\n|$)/u
const remoteAssetPattern = /^(?:data:|https?:\/\/|\/\/)/u

const remoteImageTypes = new Set<PresetRemoteImageType>([
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/svg+xml',
  'image/webp'
])

const isRemoteImage = (value: unknown): value is Exclude<PresetImage, string> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false

  const candidate = value as Readonly<Record<string, unknown>>

  return (
    typeof candidate.url === 'string' &&
    typeof candidate.sha256 === 'string' &&
    typeof candidate.type === 'string' &&
    remoteImageTypes.has(candidate.type as PresetRemoteImageType)
  )
}

const isMissingFile = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR')

const isFile = async (file: string): Promise<boolean> => {
  try {
    return (await stat(file)).isFile()
  } catch (error) {
    if (isMissingFile(error)) return false

    throw error
  }
}

/** The path inside `base`, or undefined when it leaves it. For values that have another reading to fall back on. */
const optionalInside = (base: string, requested: string): string | undefined => {
  try {
    return resolveInside(base, requested, 'Path')
  } catch {
    return undefined
  }
}

const posixRelative = (root: string, file: string): string => path.relative(root, file).split(path.sep).join('/')

const displayPath = (root: string, file: string): string =>
  optionalInside(root, file) === undefined ? file : posixRelative(root, file)

/** Without this check, a typo in `directory` reads no content, and `clean` then removes every content card. */
const assertDirectory = async (directory: string, requested: string, root: string): Promise<void> => {
  const stats = await stat(directory).catch((error: unknown) => {
    if (!isMissingFile(error)) throw error

    throw new Error(
      `Content directory not found: ${directory}. The directory option "${requested}" resolves from ${root}. ` +
        'Fix the path, or create the folder if there is no content yet.',
      { cause: error }
    )
  })

  if (!stats.isDirectory()) throw new Error(`Content directory is not a directory: ${directory}`)
}

const collectFiles = async (
  directory: string,
  include: readonly string[],
  exclude: readonly string[]
): Promise<string[]> => {
  const files = new Set<string>()

  for (const pattern of include) {
    for await (const match of glob(pattern, { cwd: directory, exclude })) {
      if (markdownPattern.test(match)) files.add(path.resolve(directory, match))
    }
  }

  return [...files].sort()
}

const parseFrontmatterYaml = (source: string, filePath: string): unknown => {
  try {
    return parseYaml(source)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    throw new Error(`Invalid frontmatter in ${filePath}: ${message}`, { cause: error })
  }
}

const parseFrontmatter = (
  contents: string,
  filePath: string
): { body: string; frontmatter: Readonly<Record<string, unknown>> } => {
  const text = contents.startsWith('\uFEFF') ? contents.slice(1) : contents
  const match = frontmatterPattern.exec(text)

  if (!match) return { body: text, frontmatter: {} }

  const parsed = parseFrontmatterYaml(match[1] ?? '', filePath)

  const frontmatter =
    typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}

  return { body: text.slice(match[0].length), frontmatter }
}

const contentSlug = (filePath: string, directory: string): string => {
  const relative = path.relative(directory, filePath).split(path.sep).join('/')
  const withoutExtension = relative.replace(markdownPattern, '')

  if (path.posix.basename(withoutExtension) !== 'index') return withoutExtension

  const parent = path.posix.dirname(withoutExtension)

  return parent === '.' ? '' : parent
}

/** Read a nested frontmatter value with a dot-separated path. */
export const getFrontmatterValue = (entry: ContentEntry, field: string): unknown =>
  field
    .split('.')
    .reduce<unknown>(
      (value, segment) =>
        typeof value === 'object' && value !== null && !Array.isArray(value)
          ? (value as Readonly<Record<string, unknown>>)[segment]
          : undefined,
      entry.frontmatter
    )

interface AssetLocations {
  publicDirectory: string
  root: string
}

const assetLocations = (options: ContentAssetOptions): AssetLocations => {
  const root = path.resolve(options.root ?? process.cwd())

  return { publicDirectory: resolveInside(root, options.publicDirectory ?? 'public', 'publicDirectory'), root }
}

/** Where a local asset can be, in order. The first location is what the value means by convention. */
const assetCandidates = (filePath: string, value: string, locations: AssetLocations): [string, ...string[]] => {
  const label = `Content asset ${value} in ${filePath}`

  if (value.startsWith('/')) {
    // A site-root URL, served from the public folder. An absolute path still works when it is inside the root.
    const served = resolveInside(locations.publicDirectory, `.${value}`, label)
    const absolute = optionalInside(locations.root, value)

    return absolute === undefined || absolute === served ? [served] : [served, absolute]
  }

  // Beside the content file. Windows drive paths resolve as themselves.
  return [resolveInside(locations.root, path.resolve(path.dirname(filePath), value), label)]
}

const firstFile = async (candidates: readonly string[]): Promise<string | undefined> => {
  const found = await Promise.all(candidates.map(isFile))

  return candidates.find((_, index) => found[index])
}

/**
 * Resolve a local asset named in content. Relative paths resolve beside the content file. A leading `/` is a
 * site-root URL in the public folder, or an absolute path inside the root. Paths that leave the root throw.
 * Remote and data URLs, and paths that name no file, return undefined.
 */
export const resolveContentAsset = async (
  entry: Pick<ContentEntry, 'filePath'>,
  value: unknown,
  options: ContentAssetOptions = {}
): Promise<string | undefined> => {
  if (typeof value !== 'string' || value.length === 0 || remoteAssetPattern.test(value)) return undefined

  return await firstFile(assetCandidates(entry.filePath, value, assetLocations(options)))
}

interface CoverOptions extends AssetLocations {
  resolve: boolean
  warn: (warning: ContentWarning) => void
}

interface SelectedCover {
  field: string
  value: PresetImage
}

/** Surface warnings where Node.js shows them by default. process.on('warning') can collect them too. */
const emitContentWarning = (warning: ContentWarning): void => {
  process.emitWarning(warning.message, { code: 'OG_CONTENT_MISSING_COVER', type: 'ContentWarning' })
}

const selectCover = (entry: ContentEntry, coverFields: readonly string[]): SelectedCover | undefined => {
  for (const field of coverFields) {
    const value = getFrontmatterValue(entry, field)

    if (typeof value === 'string' && value.length > 0) return { field, value }

    if (isRemoteImage(value)) return { field, value }
  }

  return undefined
}

const resolveCoverImage = async (
  entry: ContentEntry,
  { field, value }: SelectedCover,
  options: CoverOptions
): Promise<PresetImage | undefined> => {
  if (typeof value !== 'string') return value

  // Remote URLs keep their meaning. The preset renderer asks for a pinned descriptor instead.
  if (remoteAssetPattern.test(value)) return options.resolve ? undefined : value

  const rooted = options.resolve || path.isAbsolute(value) ? undefined : optionalInside(options.root, value)

  // A path that already names a file under the root keeps its meaning, and the card its cache key.
  if (rooted !== undefined && (await isFile(rooted))) return value

  const candidates = assetCandidates(entry.filePath, value, options)
  const file = await firstFile(candidates)

  // Root-relative paths keep card data, and so the cache key, the same when the checkout moves.
  if (file !== undefined) return options.resolve ? file : posixRelative(options.root, file)

  options.warn({
    field,
    filePath: entry.filePath,
    message:
      `${displayPath(options.root, entry.filePath)}: the ${field} cover ${value} is not at ` +
      `${posixRelative(options.root, candidates[0])}, so the card has no image.`,
    type: 'missing-cover',
    value
  })

  return undefined
}

const defaultData = async (
  entry: ContentEntry,
  coverFields: readonly string[],
  coverOptions: CoverOptions
): Promise<PresetCardData | null> => {
  const title = entry.frontmatter.title

  if (typeof title !== 'string' || title.trim().length === 0) return null

  const description = entry.frontmatter.description
  const type = entry.frontmatter.type
  const cover = selectCover(entry, coverFields)
  const image = cover ? await resolveCoverImage(entry, cover, coverOptions) : undefined

  return {
    ...(image ? { image } : {}),
    ...(typeof description === 'string' ? { description } : {}),
    ...(typeof type === 'string' ? { badge: type } : {}),
    title,
    variant: 'article'
  }
}

const normalizedBasePath = (value: string): string => {
  const pathname = value.replace(/^\/+|\/+$/gu, '')

  return pathname ? `/${pathname}/` : '/'
}

const pageContexts = (
  entries: readonly ContentEntry[],
  basePath: string,
  pageSize: number,
  includeFirst: boolean
): ArchivePageContext[] => {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error('Archive pageSize must be positive')

  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize))
  const normalized = normalizedBasePath(basePath)

  return Array.from({ length: totalPages }, (_, index) => {
    const pageNumber = index + 1

    return {
      entries: entries.slice(index * pageSize, pageNumber * pageSize),
      pageNumber,
      pathname: pageNumber === 1 ? normalized : `${normalized}${pageNumber}/`,
      totalItems: entries.length,
      totalPages
    }
  }).filter(context => includeFirst || context.pageNumber > 1)
}

/** Build declarative pagination cards from the entries accepted by collectContentCards. */
export const paginateArchive =
  <T extends PresetCardData>(options: PaginateArchiveOptions<T>): ContentArchive<T> =>
  async context =>
    Promise.all(
      pageContexts(context.entries, options.basePath, options.pageSize, options.includeFirst ?? true).map(
        async pageContext => {
          const data = await options.data(pageContext)

          return {
            data,
            output:
              options.output?.(pageContext, data) ??
              pathnameOutput(pageContext.pathname, { encoding: options.encoding ?? 'legacy' }),
            route: { pathname: pageContext.pathname },
            sources: pageContext.entries.map(entry => entry.filePath)
          }
        }
      )
    )

const defaultGroupSlug = (value: string): string => encodeURIComponent(value.toLowerCase().trim())

/** Build grouped and optionally paginated archive cards from a nested frontmatter field. */
export const groupArchive =
  <T extends PresetCardData>(options: GroupArchiveOptions<T>): ContentArchive<T> =>
  async context => {
    // Keyed by slug, because the slug names the output. The first spelling names the group.
    const groups = new Map<string, { entries: ContentEntry[]; group: string }>()

    for (const entry of context.entries) {
      const value = getFrontmatterValue(entry, options.field)
      const values = Array.isArray(value) ? value : [value]

      for (const group of values) {
        if (typeof group !== 'string' || group.trim().length === 0) continue

        const groupSlug = options.slug?.(group) ?? defaultGroupSlug(group)
        const existing = groups.get(groupSlug)

        if (!existing) groups.set(groupSlug, { entries: [entry], group })
        // Entries arrive in order, so a repeated value in the same entry always follows it directly.
        else if (existing.entries.at(-1) !== entry) existing.entries.push(entry)
      }
    }

    const cards: OgCard<T>[] = []

    for (const [groupSlug, { entries, group }] of groups) {
      const basePath = `${normalizedBasePath(options.basePath)}${groupSlug}/`

      const contexts = pageContexts(
        entries,
        basePath,
        options.pageSize ?? Number.MAX_SAFE_INTEGER,
        options.includeFirst ?? true
      )

      for (const pageContext of contexts) {
        const groupContext = { ...pageContext, group, groupSlug }
        const data = await options.data(groupContext)

        cards.push({
          data,
          output:
            options.output?.(groupContext, data) ??
            pathnameOutput(groupContext.pathname, { encoding: options.encoding ?? 'legacy' }),
          route: { pathname: groupContext.pathname },
          sources: pageContext.entries.map(entry => entry.filePath)
        })
      }
    }

    return cards
  }

/** Read Markdown and MDX content without starting a framework runtime. */
export const readContent = async (options: {
  directory: string
  exclude?: readonly string[]
  include?: readonly string[]
  root?: string
}): Promise<ContentEntry[]> => {
  const root = path.resolve(options.root ?? process.cwd())
  const directory = path.resolve(root, options.directory)

  await assertDirectory(directory, options.directory, root)

  const files = await collectFiles(directory, options.include ?? defaultIncludes, options.exclude ?? [])

  return mapConcurrent(files, readConcurrency, async filePath => {
    const id = path.relative(directory, filePath).split(path.sep).join('/')
    const contents = await readFile(filePath, 'utf8')
    const { body, frontmatter } = parseFrontmatter(contents, filePath)

    return { body, filePath, frontmatter, id, slug: contentSlug(filePath, directory) }
  })
}

/** Convert framework-neutral Markdown or MDX entries into preset cards. */
export const collectContentCards = async <T extends PresetCardData = PresetCardData>(
  options: ContentCardOptions<T>
): Promise<OgCard<T>[]> => {
  const coverOptions: CoverOptions = {
    ...assetLocations(options),
    resolve: options.resolveCover ?? false,
    warn: options.onWarning ?? emitContentWarning
  }

  const entries = await readContent(options)
  const cards: OgCard<T>[] = []
  const selectedEntries: ContentEntry[] = []
  const basePath = options.basePath?.replace(/^\/+|\/+$/gu, '') ?? ''

  for (const entry of entries) {
    if (options.filter && !(await options.filter(entry))) continue

    const draft = options.draft ? await options.draft(entry) : entry.frontmatter.draft === true

    if (!options.includeDrafts && draft) continue

    const mapped = options.map
      ? await options.map(entry)
      : ((await defaultData(entry, options.coverFields ?? ['image', 'cover', 'heroImage'], coverOptions)) as T | null)

    if (!mapped) continue

    const pathname = [basePath, entry.slug].filter(Boolean).join('/')

    const output =
      options.output?.(entry, mapped) ??
      pathnameOutput(pathname, {
        encoding: options.encoding ?? 'legacy',
        extension: options.extension ?? 'webp'
      })

    const sources = options.sources?.(entry, mapped) ?? [entry.filePath]
    const configuredRoute = options.route?.(entry, mapped)

    const route =
      typeof configuredRoute === 'string'
        ? { pathname: normalizedBasePath(configuredRoute) }
        : (configuredRoute ?? { pathname: normalizedBasePath(pathname) })

    cards.push({ data: mapped, output, route, sources })

    selectedEntries.push(entry)
  }

  for (const archive of options.archives ?? []) {
    cards.push(...(await archive({ cards, entries: selectedEntries })))
  }

  if (options.aggregate) {
    const aggregated = options.aggregateScope === 'selected' ? selectedEntries : entries

    cards.push(...(await options.aggregate(aggregated, cards)))
  }

  return cards
}
