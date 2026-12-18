import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'

import { assertCleanable, cleanTrackedOutputs, type ObsoleteOutput } from './clean.js'
import { mapConcurrent } from './concurrency.js'
import { isWorkerRenderer } from './config.js'
import { fileExists } from './files.js'
import { createFingerprint, type Fingerprint, hashBuffer } from './hash.js'
import { type IconOutput, iconDirectoryName, iconMarker, iconOutputs } from './icons.js'
import { emptyManifest, type OgManifestEntry, readManifest, writeManifest } from './manifest.js'
import { getFormat, resolveInside } from './paths.js'
import { getPresetSettings, isPresetRenderer } from './preset-marker.js'
import { createRouteManifest, routeManifestIsCurrent, routeManifestPath, writeRouteManifest } from './route-manifest.js'
import { collectTransitiveImports, expandSources } from './sources.js'
import type {
  GenerateOptions,
  GenerateResult,
  OgAsset,
  OgCacheOptions,
  OgCard,
  OgConcurrency,
  OgConfig,
  OgEvent,
  OgFormat,
  OgOutputTarget,
  OgRenderContext,
  OgRenderOutput
} from './types.js'
import { GENERATOR_VERSION } from './version.js'
import { OgWorkerPool } from './worker-pool.js'

interface Destination {
  basePath: string
  directory?: string
  key: string
  output: string
  outputPath: string
}

interface PreparedCard<T> {
  card: OgCard<T>
  context: OgRenderContext
  destinations: readonly Destination[]
  fingerprint: string
  kind: 'card'
}

interface PreparedAsset {
  asset: OgAsset
  destinations: readonly Destination[]
  fingerprint: string
  kind: 'asset'
  sourcePath: string
}

interface PreparedIcon {
  destinations: readonly Destination[]
  fingerprint: string
  kind: 'icon'
  render: IconOutput['render']
}

type PreparedItem<T> = PreparedAsset | PreparedCard<T> | PreparedIcon

interface CardSelection<T> {
  skipped: string[]
  stale: PreparedItem<T>[]
  staleOutputs: string[]
}

interface RenderSession<T> {
  close: () => Promise<void>
  render: (item: PreparedCard<T>) => Promise<OgRenderOutput>
}

const getCacheOptions = (cache: OgConfig['cache']): Required<OgCacheOptions> => {
  const options = typeof cache === 'object' ? cache : {}

  return {
    enabled: options.enabled ?? cache !== false,
    key: options.key ?? '',
    manifest: options.manifest ?? '.og-cache.json',
    sourceRoot: options.sourceRoot ?? '.',
    sources: options.sources ?? []
  }
}

const formatExtension = (format: OgFormat): string => (format === 'jpeg' ? 'jpeg' : format)

const replaceFormat = (output: string, format: OgFormat): string => {
  const extension = path.posix.extname(output)

  return `${extension ? output.slice(0, -extension.length) : output}.${formatExtension(format)}`
}

const cardFormats = <T>(card: OgCard<T>): OgFormat[] => {
  const primary = getFormat(card.output)

  return [...new Set([primary, ...(card.formats ?? [])])]
}

const cardAliases = <T>(card: OgCard<T>, format: OgFormat, primary: OgFormat): readonly (OgOutputTarget | string)[] => [
  ...(format === primary ? (card.aliases ?? []) : []),
  ...(card.formatAliases?.[format] ?? [])
]

const autoConcurrency = (configured: Extract<OgConcurrency, 'auto' | object>): number => {
  const detected = Math.max(1, availableParallelism())

  if (configured === 'auto' || configured.max === undefined) return detected

  if (!Number.isSafeInteger(configured.max) || configured.max < 1) {
    throw new Error('OG automatic concurrency max must be a positive integer.')
  }

  return Math.min(detected, configured.max)
}

const getConcurrency = <T>(config: OgConfig<T>, options: GenerateOptions): number => {
  const configured = options.concurrency ?? config.concurrency

  if (typeof configured === 'number') {
    if (!Number.isSafeInteger(configured) || configured < 1) {
      throw new Error('OG concurrency must be a positive integer.')
    }

    return configured
  }

  if (configured === 'auto' || typeof configured === 'object') return autoConcurrency(configured)

  if (isWorkerRenderer(config.renderer)) return autoConcurrency('auto')

  // Presets keep no state between cards, and Sharp does most of their work outside the main thread.
  if (isPresetRenderer(config.renderer)) return autoConcurrency({ max: 4, mode: 'auto' })

  return 1
}

const normalizeOutput = (output: OgRenderOutput): Buffer | string => {
  if (typeof output === 'string' || Buffer.isBuffer(output)) return output

  return Buffer.from(output)
}

const emit = (options: GenerateOptions, event: OgEvent): void => options.onEvent?.(event)

const destinationKey = (target: OgOutputTarget): string =>
  target.directory ? `${target.directory}:${target.output}` : target.output

const destinationLabel = (destination: Pick<Destination, 'directory' | 'output'>): string => destinationKey(destination)

const outputTarget = (output: string, directory: string | undefined): OgOutputTarget => ({
  output,
  ...(directory ? { directory } : {})
})

const resolveDirectories = <T>(
  config: OgConfig<T>,
  root: string,
  staging: boolean
): Map<string | undefined, string> => {
  const defaultDirectory = staging
    ? path.join(root, 'default')
    : resolveInside(root, config.outputDirectory ?? 'public/og', 'outputDirectory')

  const directories = new Map<string | undefined, string>([[undefined, defaultDirectory]])

  for (const [name, directory] of Object.entries(config.outputDirectories ?? {})) {
    if (!name.trim() || name.includes(':') || name === iconDirectoryName)
      throw new Error(`Invalid OG output directory name: ${name}`)

    directories.set(
      name,
      staging
        ? resolveInside(path.join(root, 'named'), name, 'staged directory name')
        : resolveInside(root, directory, `outputDirectories.${name}`)
    )
  }

  if (config.icons) {
    directories.set(
      iconDirectoryName,
      staging
        ? path.join(root, 'named', iconDirectoryName)
        : resolveInside(root, config.icons.outputDirectory ?? 'public', 'icons.outputDirectory')
    )
  }

  return directories
}

const resolveDestination = (
  target: OgOutputTarget,
  directories: ReadonlyMap<string | undefined, string>
): Destination => {
  const directory = directories.get(target.directory)

  if (!directory) throw new Error(`Unknown OG output directory: ${target.directory ?? '(default)'}`)

  return {
    ...(target.directory ? { directory: target.directory } : {}),
    basePath: directory,
    key: destinationKey(target),
    output: target.output,
    outputPath: resolveInside(directory, target.output, `output ${destinationKey(target)}`)
  }
}

const resolveDestinations = (
  primary: OgOutputTarget,
  aliases: readonly (OgOutputTarget | string)[] | undefined,
  directories: ReadonlyMap<string | undefined, string>
): Destination[] =>
  [
    primary,
    ...(aliases ?? []).map(alias => (typeof alias === 'string' ? outputTarget(alias, primary.directory) : alias))
  ].map(target => resolveDestination(target, directories))

const collectOutputPaths = <T>(
  items: readonly PreparedItem<T>[],
  manifestPath: string,
  publicManifestPath?: string
): Set<string> => {
  const paths = new Set<string>()

  for (const item of items) {
    for (const destination of item.destinations) {
      if (paths.has(destination.outputPath)) {
        throw new Error(`Duplicate OG output: ${destinationLabel(destination)}`)
      }

      paths.add(destination.outputPath)
    }
  }

  for (const file of [manifestPath, publicManifestPath]) {
    if (file === undefined) continue

    if (paths.has(file)) throw new Error(`Duplicate OG output: manifest at ${file}`)

    paths.add(file)
  }

  return paths
}

const withSourceContext = async <T>(label: string, operation: () => Promise<T>): Promise<T> => {
  try {
    return await operation()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    throw new Error(`${label}: ${message}`, { cause: error })
  }
}

const prepareCard = async <T>(parameters: {
  aliases: readonly (OgOutputTarget | string)[]
  card: OgCard<T>
  config: OgConfig<T>
  configDigest: string
  directories: ReadonlyMap<string | undefined, string>
  fingerprint: Fingerprint
  options: GenerateOptions
  output: string
  root: string
  sourceDigest: string
}): Promise<PreparedCard<T>> => {
  const { card } = parameters
  const primary = outputTarget(parameters.output, card.outputDirectory)
  const destinations = resolveDestinations(primary, parameters.aliases, parameters.directories)
  const format = getFormat(parameters.output)

  for (const alias of destinations.slice(1)) {
    const aliasFormat = getFormat(alias.output)

    const compatible =
      aliasFormat === format || (['jpeg', 'jpg'].includes(aliasFormat) && ['jpeg', 'jpg'].includes(format))

    if (!compatible) {
      throw new Error(`OG alias must use the same format as ${destinationKey(primary)}: ${destinationLabel(alias)}`)
    }
  }

  const context: OgRenderContext = {
    format,
    height: card.height ?? parameters.config.height ?? 630,
    outputPath: destinations[0]?.outputPath ?? '',
    root: parameters.root,
    width: card.width ?? parameters.config.width ?? 1200
  }

  const fingerprint = await withSourceContext(`Unable to fingerprint OG card ${destinationKey(primary)}`, () =>
    parameters.fingerprint(
      [
        'santi020k-og-cache-v5',
        GENERATOR_VERSION,
        typeof parameters.config.cache === 'object' ? (parameters.config.cache.key ?? '') : '',
        parameters.options.configFingerprint ?? '',
        parameters.configDigest,
        getPresetSettings(parameters.config.renderer) ?? '',
        destinations.map(destination => destination.key),
        card.data,
        context.format,
        context.height,
        context.width,
        parameters.sourceDigest
      ],
      []
    )
  )

  return { card, context, destinations, fingerprint, kind: 'card' }
}

const prepareAsset = async (parameters: {
  asset: OgAsset
  directories: ReadonlyMap<string | undefined, string>
  fingerprint: Fingerprint
  options: GenerateOptions
  root: string
}): Promise<PreparedAsset> => {
  const { asset } = parameters
  const destinations = resolveDestinations(asset, asset.aliases, parameters.directories)
  const sourcePath = path.resolve(parameters.root, asset.source)

  const fingerprint = await withSourceContext(
    `Unable to fingerprint OG asset ${destinationKey(asset)} from ${sourcePath}`,
    () =>
      parameters.fingerprint(
        [
          'santi020k-og-asset-v3',
          parameters.options.configFingerprint ?? '',
          destinations.map(destination => destination.key)
        ],
        [sourcePath]
      )
  )

  return { asset, destinations, fingerprint, kind: 'asset', sourcePath }
}

const prepareIcon = async (
  icon: IconOutput,
  directories: ReadonlyMap<string | undefined, string>,
  fingerprint: Fingerprint
): Promise<PreparedIcon> => ({
  destinations: resolveDestinations(outputTarget(icon.output, iconDirectoryName), undefined, directories),
  fingerprint: await withSourceContext(`Unable to fingerprint icon ${icon.output}`, () =>
    fingerprint(['santi020k-og-icon-v1', GENERATOR_VERSION, icon.output, icon.settings], icon.sources)
  ),
  kind: 'icon',
  render: icon.render
})

/**
 * Icons use common names in a shared public folder, so never replace a file that came from elsewhere. A file
 * is ours when it carries the marker, or when the cache manifest tracks it, because an image optimizer can strip
 * the marker from a file this generator wrote.
 */
const assertReplaceableIcons = async <T>(
  items: readonly PreparedItem<T>[],
  tracked: Readonly<Record<string, OgManifestEntry>>
): Promise<void> => {
  for (const item of items) {
    if (item.kind !== 'icon') continue

    for (const { key, outputPath } of item.destinations) {
      if (Object.hasOwn(tracked, key)) continue

      if ((await fileExists(outputPath)) && !(await readFile(outputPath)).includes(iconMarker)) {
        throw new Error(
          `Refusing to replace ${outputPath}, because santi-og did not generate it. ` +
            'Move or delete the file, or set icons.outputDirectory to another folder.'
        )
      }
    }
  }
}

const outputIsCurrent = async (
  destination: Destination,
  fingerprint: string,
  previousEntry: OgManifestEntry | undefined,
  cacheEnabled: boolean
): Promise<boolean> => {
  if (!cacheEnabled || previousEntry?.fingerprint !== fingerprint || !previousEntry.digest) return false

  if (!(await fileExists(destination.outputPath))) return false

  return hashBuffer(await readFile(destination.outputPath)) === previousEntry.digest
}

const selectItems = async <T>(
  prepared: readonly PreparedItem<T>[],
  previousEntries: Readonly<Record<string, OgManifestEntry>>,
  cacheEnabled: boolean,
  options: GenerateOptions
): Promise<CardSelection<T>> => {
  const selection: CardSelection<T> = { skipped: [], stale: [], staleOutputs: [] }

  for (const item of prepared) {
    const current = await Promise.all(
      item.destinations.map(destination =>
        outputIsCurrent(destination, item.fingerprint, previousEntries[destination.key], cacheEnabled)
      )
    )

    if (!options.force && current.every(Boolean)) {
      for (const destination of item.destinations) {
        selection.skipped.push(destinationLabel(destination))

        emit(options, { output: destinationLabel(destination), type: 'skip' })
      }
    } else {
      selection.stale.push(item)

      item.destinations.forEach((destination, index) => {
        if (options.force || !current[index]) selection.staleOutputs.push(destinationLabel(destination))
      })
    }
  }

  return selection
}

/** Every local module and literal file that a config loads. */
const collectConfigSources = async (configFile: string | undefined, root: string): Promise<string[]> => {
  if (configFile === undefined) return []

  const file = path.resolve(root, configFile)

  return await withSourceContext(`Unable to inspect OG config ${file}`, () => collectTransitiveImports(file, root))
}

/** Identify files by their position relative to the config, so checkouts in different places agree. */
const digestConfigSources = async (sources: readonly string[], root: string): Promise<string> => {
  const entries = await mapConcurrent(sources, 16, async source =>
    [path.relative(root, source).split(path.sep).join('/'), hashBuffer(await readFile(source))].join('\0')
  )

  return hashBuffer(entries.sort().join('\0'))
}

const createRenderSession = <T>(config: OgConfig<T>, root: string, concurrency: number): RenderSession<T> => {
  if (isWorkerRenderer(config.renderer)) {
    const pool = new OgWorkerPool(
      {
        ...config.renderer,
        ...(config.renderer.factoryModule ? { factoryModule: path.resolve(root, config.renderer.factoryModule) } : {}),
        module: path.resolve(root, config.renderer.module)
      },
      concurrency
    )

    return {
      close: () => pool.close(),
      render: item => pool.render(item.card.data, item.context)
    }
  }

  const renderer = config.renderer

  return {
    close: () => Promise.resolve(),
    render: item => Promise.resolve(renderer(item.card.data, item.context))
  }
}

const writeContext = <T, R>(item: PreparedItem<T>, operation: () => Promise<R>): Promise<R> =>
  withSourceContext(
    `Unable to write OG output ${destinationLabel(item.destinations[0] ?? { output: '(unknown)' })}`,
    operation
  )

const renderItems = async <T>(
  items: readonly PreparedItem<T>[],
  concurrency: number,
  session: RenderSession<T>,
  nextEntries: Record<string, OgManifestEntry>,
  options: GenerateOptions,
  beforeWrite?: () => Promise<void>
): Promise<string[]> => {
  const render = (item: PreparedItem<T>) =>
    writeContext(item, async () => {
      if (item.kind === 'asset') return readFile(item.sourcePath)

      return normalizeOutput(item.kind === 'icon' ? await item.render() : await session.render(item))
    })

  // Hold every output in memory only when something must happen between rendering and writing.
  const rendered = beforeWrite
    ? await mapConcurrent(items, concurrency, async item => {
        const output = await render(item)

        // A renderer can reuse one buffer for every card, so keep a copy of each result.
        return typeof output === 'string' ? output : Buffer.from(output)
      })
    : undefined

  await beforeWrite?.()

  const nested = await mapConcurrent(items, concurrency, async (item, index) => {
    const output = rendered?.[index] ?? (await render(item))

    return writeContext(item, async () => {
      const digest = hashBuffer(output)

      for (const destination of item.destinations) {
        await mkdir(path.dirname(destination.outputPath), { recursive: true })

        await writeFile(destination.outputPath, output)

        const baseDirectory = nextEntries[destination.key]?.baseDirectory

        nextEntries[destination.key] = {
          ...(baseDirectory ? { baseDirectory } : {}),
          digest,
          fingerprint: item.fingerprint,
          ...(destination.directory ? { directory: destination.directory } : {}),
          output: destination.output
        }

        emit(options, { output: destinationLabel(destination), type: 'write' })
      }

      return item.destinations.map(destinationLabel)
    })
  })

  return nested.flat()
}

export const generate = async <T>(config: OgConfig<T>, options: GenerateOptions = {}): Promise<GenerateResult> => {
  const startedAt = performance.now()
  const root = path.resolve(config.root ?? process.cwd())
  const outputRoot = options.stagingDirectory ? path.resolve(options.stagingDirectory) : root
  const directories = resolveDirectories(config, outputRoot, Boolean(options.stagingDirectory))
  const cache = getCacheOptions(config.cache)

  const manifestPath = options.stagingDirectory
    ? path.join(outputRoot, '.og-cache.json')
    : resolveInside(root, cache.manifest, 'cache manifest')

  const cards = typeof config.cards === 'function' ? await config.cards() : config.cards
  const assets = typeof config.assets === 'function' ? await config.assets() : (config.assets ?? [])
  const previousManifest = await readManifest(manifestPath)
  const nextManifest = emptyManifest(GENERATOR_VERSION, cache.key || undefined)
  const globalSources = await expandSources(cache.sources, root, 'cache')
  const workerDescriptor = isWorkerRenderer(config.renderer) ? config.renderer : undefined

  const workerEntries = workerDescriptor
    ? [workerDescriptor.module, ...(workerDescriptor.factoryModule ? [workerDescriptor.factoryModule] : [])]
    : []

  const workerSources = (
    await Promise.all(
      workerEntries.map(workerEntry =>
        withSourceContext(`Unable to inspect worker renderer ${path.resolve(root, workerEntry)}`, () =>
          collectTransitiveImports(path.resolve(root, workerEntry), root)
        )
      )
    )
  ).flat()

  let publicManifestPath: string | undefined

  if (config.routeManifest) {
    publicManifestPath = options.stagingDirectory
      ? path.join(outputRoot, 'route-manifest.json')
      : routeManifestPath(config, root)
  }

  const configSources = await collectConfigSources(options.configFile, root)

  // Files this tool writes can't invalidate the run that writes them. The manifests even hold its fingerprints.
  const ownFiles = new Set([
    manifestPath,
    publicManifestPath,
    ...Object.entries(previousManifest.entries).map(([key, entry]) =>
      path.resolve(outputRoot, entry.baseDirectory ?? '.', entry.output ?? key)
    )
  ])

  const configDigest = await digestConfigSources(
    configSources.filter(source => !ownFiles.has(source)),
    root
  )
  const fingerprint = createFingerprint(root, cache.sourceRoot)
  const inputs = new Set([...globalSources, ...workerSources, ...configSources])
  // Source I/O is independent of rendering concurrency. All formats use the same inputs.
  const sourceConcurrency = 16

  const preparedCards = (
    await mapConcurrent(cards, sourceConcurrency, async card => {
      const primary = getFormat(card.output)
      const label = destinationKey(outputTarget(card.output, card.outputDirectory))
      const cardSources = await expandSources(card.sources, root, label)
      const { renderer } = config
      const rendererFiles = isWorkerRenderer(renderer) ? [] : (renderer.sourceFiles?.(card.data) ?? [])

      for (const file of [...cardSources, ...rendererFiles]) inputs.add(path.resolve(root, file))

      // Keep the renderer's selection distinct even when a shared glob already lists all possible assets.
      const sourceDigest = await withSourceContext(`Unable to fingerprint OG card ${label}`, async () => {
        const selection = rendererFiles.length ? await fingerprint([], rendererFiles) : undefined

        return fingerprint([selection], [...globalSources, ...workerSources, ...cardSources])
      })

      return Promise.all(
        cardFormats(card).map(format =>
          prepareCard({
            aliases: cardAliases(card, format, primary),
            card,
            config,
            configDigest,
            directories,
            fingerprint,
            options,
            output: format === primary ? card.output : replaceFormat(card.output, format),
            root,
            sourceDigest
          })
        )
      )
    })
  ).flat()

  const preparedAssets = await mapConcurrent(assets, sourceConcurrency, asset =>
    prepareAsset({
      asset,
      directories,
      fingerprint,
      options,
      root
    })
  )

  for (const { sourcePath } of preparedAssets) inputs.add(sourcePath)

  const icons = config.icons ? iconOutputs(config.icons, root, directories.get(iconDirectoryName) ?? root) : []

  for (const source of icons.flatMap(icon => icon.sources)) inputs.add(source)

  const preparedIcons = await mapConcurrent(icons, sourceConcurrency, icon =>
    prepareIcon(icon, directories, fingerprint)
  )

  const prepared: PreparedItem<T>[] = [...preparedCards, ...preparedAssets, ...preparedIcons]
  const activePaths = collectOutputPaths(prepared, manifestPath, publicManifestPath)

  for (const item of prepared) {
    for (const destination of item.destinations) {
      const previous = previousManifest.entries[destination.key]

      nextManifest.entries[destination.key] = {
        baseDirectory: path.relative(outputRoot, destination.basePath).split(path.sep).join('/') || '.',
        ...(previous?.digest && previous.fingerprint === item.fingerprint ? { digest: previous.digest } : {}),
        fingerprint: item.fingerprint,
        ...(destination.directory ? { directory: destination.directory } : {}),
        output: destination.output
      }
    }
  }

  // Directory names can be remapped and different keys can refer to the same file.
  // Never guess a legacy entry's old directory from the current configuration.
  const obsolete = Object.entries(previousManifest.entries)
    .flatMap(([key, entry]) => {
      if (!entry.baseDirectory) return []

      const base = resolveInside(outputRoot, entry.baseDirectory, `tracked output directory ${key}`)
      const outputPath = resolveInside(base, entry.output ?? key, `tracked output ${key}`)

      return activePaths.has(outputPath) ? [] : [{ entry, key, outputPath }]
    })
    .sort((left, right) => left.key.localeCompare(right.key))

  if (!config.clean) {
    for (const { key, entry } of obsolete) nextManifest.entries[key] ??= entry
  }

  // A former output can become an asset source or renderer input. It belongs to the project from then on.
  const retired = config.clean ? obsolete.filter(({ outputPath }) => !inputs.has(outputPath)) : []
  const selection = await selectItems(prepared, previousManifest.entries, cache.enabled, options)

  const stale = [...new Set([...retired.map(({ key }) => key), ...selection.staleOutputs])]

  const imageVersions = Object.fromEntries(
    preparedCards.flatMap(item => item.destinations.map(destination => [destination.key, item.fingerprint]))
  )

  const routeManifest = config.routeManifest ? createRouteManifest(cards, config, { imageVersions }) : undefined

  if (routeManifest && publicManifestPath && !(await routeManifestIsCurrent(publicManifestPath, routeManifest))) {
    stale.push(path.relative(root, publicManifestPath))
  }

  if (options.check) {
    return {
      ...(cache.key ? { cacheKey: cache.key } : {}),
      checked: true,
      cleaned: [],
      generated: [],
      skipped: selection.skipped,
      stale,
      elapsedMilliseconds: performance.now() - startedAt,
      total: prepared.reduce((count, item) => count + item.destinations.length, 0),
      version: GENERATOR_VERSION
    }
  }

  await assertCleanable(retired, outputRoot)

  await assertReplaceableIcons(selection.stale, previousManifest.entries)

  const concurrency = Math.min(getConcurrency(config, options), Math.max(selection.stale.length, 1))
  const session = createRenderSession(config, root, concurrency)

  try {
    const protectedPaths = new Set([...activePaths, ...inputs])
    const cleaned: string[] = []

    const clean = async (outputs: readonly ObsoleteOutput[]): Promise<void> => {
      cleaned.push(...(await cleanTrackedOutputs(outputs, protectedPaths, outputRoot, options)))
    }

    // A retired "card.svg" file blocks a new "card.svg/nested.svg". Render those before making room.
    const isBlocking = ({ outputPath }: ObsoleteOutput, target: string) => target.startsWith(outputPath + path.sep)
    const blockers = retired.filter(output => [...activePaths].some(target => isBlocking(output, target)))

    const isBlocked = (item: PreparedItem<T>) =>
      item.destinations.some(({ outputPath }) => blockers.some(output => isBlocking(output, outputPath)))

    const render = (items: readonly PreparedItem<T>[], beforeWrite?: () => Promise<void>) =>
      renderItems(items, concurrency, session, nextManifest.entries, options, beforeWrite)

    const generated = await render(selection.stale.filter(item => !isBlocked(item)))

    if (blockers.length) generated.push(...(await render(selection.stale.filter(isBlocked), () => clean(blockers))))

    if (routeManifest && publicManifestPath) await writeRouteManifest(publicManifestPath, routeManifest)

    // Keep the previous cards until their replacements and public manifest exist. The cache manifest
    // comes last, so an interrupted run still knows which files are left to clean.
    await clean(retired.filter(output => !blockers.includes(output)))

    await mkdir(path.dirname(manifestPath), { recursive: true })

    await writeManifest(manifestPath, nextManifest)

    return {
      ...(cache.key ? { cacheKey: cache.key } : {}),
      checked: false,
      cleaned,
      generated,
      skipped: selection.skipped,
      stale: [],
      elapsedMilliseconds: performance.now() - startedAt,
      total: prepared.reduce((count, item) => count + item.destinations.length, 0),
      version: GENERATOR_VERSION
    }
  } finally {
    await session.close()
  }
}
