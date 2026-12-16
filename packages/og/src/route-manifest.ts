import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { getFormat, resolveInside } from './paths.js'
import type {
  OgCard,
  OgConfig,
  OgFormat,
  OgOutputTarget,
  OgRouteManifestOptions } from './types.js'
import { GENERATOR_VERSION } from './version.js'

export interface OgRouteManifestImage {
  directory?: string
  format: OgFormat
  height: number
  output: string
  primary: boolean
  url?: string
  /** Content fingerprint prefix used to invalidate URL-based social-image caches. */
  version?: string
  width: number
}

export interface OgRouteManifestRoute {
  alt?: string
  description?: string
  images: readonly OgRouteManifestImage[]
  pathname: string
  schemaTypes?: readonly string[]
  title?: string
}

export interface OgRouteManifest {
  generatorVersion: string
  routes: Readonly<Record<string, OgRouteManifestRoute>>
  version: 1
}

const extension = (format: OgFormat): string => format === 'jpeg' ? 'jpeg' : format

const replaceFormat = (output: string, format: OgFormat): string => {
  const current = path.posix.extname(output)

  return `${current ? output.slice(0, -current.length) : output}.${extension(format)}`
}

const target = (value: string | OgOutputTarget, directory?: string): OgOutputTarget => (
  typeof value === 'string' ? { ...(directory ? { directory } : {}), output: value } : value
)

const publicUrl = (
  destination: OgOutputTarget,
  options: OgRouteManifestOptions,
  outputDirectory: string,
  version?: string
): string | undefined => {
  const configured = destination.directory ? options.publicPaths?.[destination.directory] : options.publicPath
  const inferred = destination.directory ? undefined : `/${outputDirectory.replace(/^public\/?/u, '')}`
  const base = configured ?? inferred

  if (!base) return undefined

  const pathname = `/${[
    base.replace(/^\/+|\/+$/gu, ''),
    destination.output.replace(/^\//u, '')
  ].filter(Boolean).join('/')}`

  return version ? `${pathname}?v=${encodeURIComponent(version)}` : pathname
}

export const normalizePathname = (value: string): string => {
  const pathname = value.split(/[?#]/u, 1)[0] ?? '/'

  return `/${pathname.replace(/^\/+|\/+$/gu, '')}`
}

// Keep the lookup index off the wire and let it expire with the manifest.
const routeIndexes = new WeakMap<OgRouteManifest['routes'], ReadonlyMap<string, OgRouteManifestRoute>>()

const uniquePathname = (pathname: string, byPath: ReadonlyMap<string, OgRouteManifestRoute>): string => {
  const normalized = normalizePathname(pathname)
  const existing = byPath.get(normalized)

  if (existing) {
    throw new Error(`Duplicate OG route: ${pathname} resolves to the same path as ${existing.pathname}.`)
  }

  return normalized
}

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
)

const routePathname = (value: unknown, location: string): string => {
  if (typeof value !== 'string' || !value.split(/[?#]/u, 1)[0]?.trim()) {
    throw new TypeError(`${location}.pathname must be a non-empty string.`)
  }

  return value
}

const dimension = (value: unknown, field: string): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${field} must be a positive integer.`)
  }

  return value
}

const checkOptionalText = (value: Record<string, unknown>, fields: readonly string[], location: string): void => {
  for (const field of fields) {
    if (value[field] !== undefined && typeof value[field] !== 'string') {
      throw new TypeError(`${location}.${field} must be a string.`)
    }
  }
}

const parseImage = (value: unknown, location: string): OgRouteManifestImage => {
  if (!isRecord(value) || typeof value.output !== 'string' || !value.output.trim()) {
    throw new TypeError(`${location}.output must be a non-empty string.`)
  }

  let format: OgFormat

  try {
    format = getFormat(value.output)
  } catch (cause) {
    throw new TypeError(`${location}.output has an unsupported extension: ${value.output}`, { cause })
  }

  if (value.format !== format) throw new TypeError(`${location}.format must match the output extension "${format}".`)

  if (typeof value.primary !== 'boolean') throw new TypeError(`${location}.primary must be a boolean.`)

  checkOptionalText(value, ['directory', 'url', 'version'], location)

  return {
    ...value,
    format,
    height: dimension(value.height, `${location}.height`),
    output: value.output,
    primary: value.primary,
    width: dimension(value.width, `${location}.width`)
  }
}

const parseRoute = (value: unknown, key: string): OgRouteManifestRoute => {
  const location = `OG route manifest routes[${JSON.stringify(key)}]`

  if (!isRecord(value)) throw new TypeError(`${location} must be an object.`)

  const pathname = routePathname(value.pathname, location)

  checkOptionalText(value, ['alt', 'description', 'title'], location)

  if (value.schemaTypes !== undefined && (!Array.isArray(value.schemaTypes) ||
    !value.schemaTypes.every((item: unknown) => typeof item === 'string'))) {
    throw new TypeError(`${location}.schemaTypes must be an array of strings.`)
  }

  if (!Array.isArray(value.images) || value.images.length === 0) {
    throw new TypeError(`${location}.images must be a non-empty array.`)
  }

  const images = Array.from(value.images, (image: unknown, index) => parseImage(image, `${location}.images[${index}]`))

  return { ...value, images, pathname }
}

/** Validate a version 1 JSON import or JSON.parse result and index its published paths. */
export const parseRouteManifest = (value: unknown): OgRouteManifest => {
  if (!isRecord(value) || value.version !== 1) throw new TypeError('Expected OG route manifest version 1.')

  if (typeof value.generatorVersion !== 'string' || !value.generatorVersion.trim()) {
    throw new TypeError('OG route manifest generatorVersion must be a non-empty string.')
  }

  if (!isRecord(value.routes)) throw new TypeError('OG route manifest routes must be an object.')

  const byPath = new Map<string, OgRouteManifestRoute>()

  const routes = Object.fromEntries(Object.entries(value.routes).map(([key, entry]) => {
    const route = parseRoute(entry, key)

    byPath.set(uniquePathname(route.pathname, byPath), route)

    return [key, route] as const
  }))

  routeIndexes.set(routes, byPath)

  return { ...value, generatorVersion: value.generatorVersion, routes, version: 1 }
}

export interface CreateRouteManifestOptions {
  /** Full fingerprints keyed by output destination. Used by generate() for cache-busted URLs. */
  imageVersions?: Readonly<Record<string, string>>
}

export interface GetRouteManifestImageOptions {
  format?: OgFormat
  primary?: boolean
}

/** Create a deterministic route-to-card manifest without writing it. */
export const createRouteManifest = <T>(
  cards: readonly OgCard<T>[],
  config: Pick<OgConfig<T>, 'height' | 'outputDirectory' | 'routeManifest' | 'width'> = {},
  generation: CreateRouteManifestOptions = {}
): OgRouteManifest => {
  const options = typeof config.routeManifest === 'object' ? config.routeManifest : {}
  const outputDirectory = config.outputDirectory ?? 'public/og'
  const byPath = new Map<string, OgRouteManifestRoute>()

  for (const card of cards) {
    if (!card.route) continue

    const location = `OG route for ${card.output}`
    const pathname = routePathname(card.route.pathname, location)
    const normalized = uniquePathname(pathname, byPath)
    const width = dimension(card.width ?? config.width ?? 1200, `${location}.width`)
    const height = dimension(card.height ?? config.height ?? 630, `${location}.height`)
    const primaryFormat = getFormat(card.output)
    const formats = [...new Set([primaryFormat, ...(card.formats ?? [])])]
    const images: OgRouteManifestImage[] = []

    for (const format of formats) {
      const primaryOutput = format === primaryFormat ? card.output : replaceFormat(card.output, format)

      const aliases = [
        ...(format === primaryFormat ? card.aliases ?? [] : []),
        ...(card.formatAliases?.[format] ?? [])
      ]

      const destinations = [
        target(primaryOutput, card.outputDirectory),
        ...aliases.map(alias => target(alias, card.outputDirectory))
      ]

      destinations.forEach((destination, index) => {
        const fingerprint = generation.imageVersions?.[
          destination.directory ? `${destination.directory}:${destination.output}` : destination.output
        ]

        if (options.cacheBust && !fingerprint) {
          throw new Error(`Missing content fingerprint for cache-busted OG image: ${destination.output}`)
        }

        const version = options.cacheBust && fingerprint ? fingerprint.slice(0, 12) : undefined
        const url = publicUrl(destination, options, outputDirectory, version)

        images.push({
          ...(destination.directory ? { directory: destination.directory } : {}),
          format: getFormat(destination.output),
          height,
          output: destination.output,
          primary: index === 0,
          ...(url ? { url } : {}),
          ...(version ? { version } : {}),
          width
        })
      })
    }

    byPath.set(normalized, {
      ...(card.route.alt ? { alt: card.route.alt } : {}),
      ...(card.route.description ? { description: card.route.description } : {}),
      images,
      pathname,
      ...(card.route.schemaTypes?.length ? { schemaTypes: card.route.schemaTypes } : {}),
      ...(card.route.title ? { title: card.route.title } : {})
    })
  }

  // Preserve each consumer's original spelling in the serialized manifest.
  const routes = Object.fromEntries([...byPath.values()].map(route => [route.pathname, route]))

  routeIndexes.set(routes, byPath)

  return { generatorVersion: GENERATOR_VERSION, routes, version: 1 }
}

/** Select the complete route, including accessible text, schema types and all image destinations. */
export const getRouteManifestRoute = (
  manifest: OgRouteManifest,
  pathname: string
): OgRouteManifestRoute | undefined => {
  const { routes } = manifest
  const normalized = normalizePathname(pathname)
  const index = routeIndexes.get(routes)

  if (index) return index.get(normalized)

  const exact = Object.hasOwn(routes, pathname) ? routes[pathname] : undefined
  const direct = exact ?? routes[normalized] ?? routes[`${normalized}/`]

  // Older or hand-authored manifests can use keys other than the published pathname.
  return direct && normalizePathname(direct.pathname) === normalized ?
    direct :
    Object.values(routes).find(candidate => normalizePathname(candidate.pathname) === normalized)
}

type ImagesByFormat = Map<OgFormat | undefined, OgRouteManifestImage>

const imageIndexes = new WeakMap<OgRouteManifestRoute['images'], { primary: ImagesByFormat, aliases: ImagesByFormat }>()

/** Find the generated image metadata for a route, including its cache-busted public URL. */
export const getRouteManifestImage = (
  manifest: OgRouteManifest,
  pathname: string,
  options: GetRouteManifestImageOptions = {}
): OgRouteManifestImage | undefined => {
  const images = getRouteManifestRoute(manifest, pathname)?.images
  const primary = options.primary ?? true

  if (!images) return undefined

  if (images.length === 1 || !routeIndexes.has(manifest.routes)) {
    return images.find(image => (
      image.primary === primary && (options.format === undefined || image.format === options.format)
    ))
  }

  // Only multi-image routes need an index. Preserve the first match in manifest order.
  let index = imageIndexes.get(images)

  if (!index) {
    index = { aliases: new Map(), primary: new Map() }

    for (const image of images) {
      const formats = image.primary ? index.primary : index.aliases

      if (!formats.has(undefined)) formats.set(undefined, image)

      if (!formats.has(image.format)) formats.set(image.format, image)
    }

    imageIndexes.set(images, index)
  }

  return (primary ? index.primary : index.aliases).get(options.format)
}

export const routeManifestPath = <T>(config: OgConfig<T>, root: string): string => {
  const options = typeof config.routeManifest === 'object' ? config.routeManifest : {}
  const file = options.file ?? path.posix.join(config.outputDirectory ?? 'public/og', 'manifest.json')

  return resolveInside(root, file, 'route manifest')
}

export const serializeRouteManifest = (manifest: OgRouteManifest): string => `${JSON.stringify(manifest, null, 2)}\n`

export const routeManifestIsCurrent = async (
  filePath: string,
  manifest: OgRouteManifest
): Promise<boolean> => {
  try {
    return await readFile(filePath, 'utf8') === serializeRouteManifest(manifest)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false

    throw error
  }
}

export const writeRouteManifest = async (filePath: string, manifest: OgRouteManifest): Promise<void> => {
  await mkdir(path.dirname(filePath), { recursive: true })

  await writeFile(filePath, serializeRouteManifest(manifest))
}
