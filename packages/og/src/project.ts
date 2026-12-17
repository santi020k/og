import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { auditSite, type SiteAuditResult } from './audit.js'
import type { AuditConfig } from './audit-config.js'
import { createLlmsAuditRule } from './audit-rules.js'
import { withStandardRules } from './audit-standards.js'
import { fileExists } from './files.js'
import { generate } from './generate.js'
import { hashBuffer } from './hash.js'
import { collectTransitiveImports } from './sources.js'
import type { GenerateOptions, GenerateResult, OgConfig } from './types.js'

export const CONFIG_NAMES = [
  'og.config.mjs',
  'og.config.js',
  'og.config.ts',
  'scripts/og.config.mjs',
  'scripts/generate-og-images.mjs'
] as const

const AUDIT_CONFIG_NAMES = [
  'og.audit.config.mjs',
  'og.audit.config.js',
  'scripts/og.audit.config.mjs'
] as const

const toUnknown = (value: unknown): unknown => value

/** Find the generation config named by the user, or the first conventional one in a directory. */
/** Find the generation config, or return undefined when the project has none. */
export const locateConfig = async (requested: string | undefined, cwd = process.cwd()): Promise<string | undefined> => {
  const base = path.resolve(cwd, requested ?? '.')

  if (requested) {
    try {
      if ((await stat(base)).isFile()) return base
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return base

      throw error
    }
  }

  for (const name of CONFIG_NAMES) {
    const candidate = path.resolve(base, name)

    if (await fileExists(candidate)) return candidate
  }

  const packagePath = path.join(base, 'package.json')

  if (await fileExists(packagePath)) {
    const packageManifest = toUnknown(JSON.parse(await readFile(packagePath, 'utf8')))

    if (typeof packageManifest === 'object' && packageManifest !== null) {
      const configured = (packageManifest as Record<string, unknown>)['santi-og']

      if (typeof configured === 'string') return path.resolve(base, configured)

      if (typeof configured === 'object' && configured !== null && 'config' in configured) {
        const config = (configured as { config?: unknown }).config

        if (typeof config === 'string') return path.resolve(base, config)
      }
    }
  }

  return undefined
}

export const findConfig = async (requested: string | undefined, cwd = process.cwd()): Promise<string> => {
  const configPath = await locateConfig(requested, cwd)

  if (!configPath) throw new Error('No OG config found. Run "santi-og init" or pass --config.')

  return configPath
}

const MODULE_EXTENSIONS = new Set(['.cjs', '.cts', '.js', '.mjs', '.mts', '.ts'])
/** Digests of the local modules that configs imported when this process first evaluated them. */
const evaluatedModules = new Map<string, string>()

/**
 * Import a config file as it is now. Node caches modules by URL, so a dev server that restarts in the same
 * process would otherwise keep the first version and save its cards under the new fingerprint. The config
 * gets one URL per version of its contents. Modules it imports keep their first version, so a change to one
 * of them needs a new process.
 */
const importConfigModule = async (configPath: string): Promise<unknown> => {
  const entry = path.resolve(configPath)
  const source = await readFile(entry).catch(() => undefined)

  // A missing file fails as an import, with Node's own message.
  if (!source) return import(pathToFileURL(entry).href)

  const dependencies = (await collectTransitiveImports(entry))
    .filter(file => file !== entry && MODULE_EXTENSIONS.has(path.extname(file)))

  const digests = await Promise.all(dependencies.map(async file => [file, hashBuffer(await readFile(file))] as const))
  const changed = digests.find(([file, digest]) => (evaluatedModules.get(file) ?? digest) !== digest)

  if (changed) {
    throw new Error(`${changed[0]} changed after ${entry} first loaded it. Restart the process to load the new version.`)
  }

  const imported = toUnknown(await import(`${pathToFileURL(entry).href}?version=${hashBuffer(source).slice(0, 16)}`))

  for (const [file, digest] of digests) if (!evaluatedModules.has(file)) evaluatedModules.set(file, digest)

  return imported
}

export const loadConfig = async (configPath: string): Promise<OgConfig> => {
  const imported = await importConfigModule(configPath)

  if (typeof imported !== 'object' || imported === null) {
    throw new TypeError(`${configPath} must export an OG config.`)
  }

  const namespace = imported as Record<string, unknown>
  const candidate = namespace.default ?? namespace.config

  if (typeof candidate !== 'object' || candidate === null) {
    throw new TypeError(`${configPath} must default-export an OG config.`)
  }

  if (!('cards' in candidate) || !('renderer' in candidate)) {
    throw new TypeError(`${configPath} must define cards and renderer.`)
  }

  const configDirectory = path.dirname(configPath)
  const config = candidate as OgConfig

  return {
    ...config,
    root: path.resolve(configDirectory, config.root ?? '.')
  }
}

export const findAuditConfig = async (
  requested: string | undefined,
  cwd = process.cwd()
): Promise<string | undefined> => {
  const base = path.resolve(cwd, requested ?? '.')

  if (requested) {
    try {
      if ((await stat(base)).isFile()) return base
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error

      throw new Error(`Audit config does not exist: ${base}`, { cause: error })
    }
  }

  for (const name of AUDIT_CONFIG_NAMES) {
    const candidate = path.resolve(base, name)

    if (await fileExists(candidate)) return candidate
  }

  if (requested) throw new Error(`No audit config found in ${base}.`)

  return undefined
}

export const loadAuditConfig = async (configPath: string): Promise<AuditConfig> => {
  const imported = await importConfigModule(configPath)

  if (typeof imported !== 'object' || imported === null) {
    throw new TypeError(`${configPath} must export an audit config.`)
  }

  const namespace = imported as Record<string, unknown>
  const candidate = namespace.default ?? namespace.config

  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    throw new TypeError(`${configPath} must default-export an audit config.`)
  }

  const config = candidate as AuditConfig
  const configDirectory = path.dirname(configPath)

  return {
    ...config,
    root: path.resolve(configDirectory, config.root ?? '.')
  }
}

export interface ProjectAuditOptions {
  /** Audit config file or directory. Discovered from cwd when omitted. */
  config?: string | undefined
  /** Defaults to process.cwd(). */
  cwd?: string
  /** Built site. Overrides the config's directory. */
  directory?: string | undefined
  failOnWarnings?: boolean | undefined
  /** Site URL used when neither the options nor the audit config set one. */
  fallbackSiteUrl?: string | undefined
  launch?: boolean | undefined
  llms?: boolean | undefined
  manifest?: string | undefined
  maxImageBytes?: number | undefined
  requireUniqueImages?: boolean | undefined
  root?: string | undefined
  siteUrl?: string | undefined
  standards?: boolean | undefined
}

/** Merge command options with the project's audit config and audit the built site. */
export const auditProject = async (options: ProjectAuditOptions): Promise<SiteAuditResult> => {
  const configPath = await findAuditConfig(options.config, options.cwd)
  const configured = configPath ? await loadAuditConfig(configPath) : undefined
  const directory = options.directory ?? configured?.directory

  if (!directory) throw new Error('The audit command requires --site <directory> or an audit config directory.')

  const { maxImageBytes } = options

  if (maxImageBytes !== undefined && (!Number.isSafeInteger(maxImageBytes) || maxImageBytes <= 0)) {
    throw new Error(`maxImageBytes must be a positive integer: ${maxImageBytes}`)
  }

  const launch = typeof configured?.launch === 'object' ?
    configured.launch :
    options.launch === true || configured?.launch === true

  const configuredRules = configured?.siteRules ?? []

  const siteRules = [
    ...(options.standards && !launch ? withStandardRules(configuredRules) : configuredRules),
    ...(options.llms ? [createLlmsAuditRule()] : [])
  ]

  const root = options.root ?? configured?.root ?? options.cwd
  const siteUrl = options.siteUrl ?? configured?.siteUrl ?? options.fallbackSiteUrl

  return auditSite({
    ...configured,
    directory,
    failOnWarnings: options.failOnWarnings === true || configured?.failOnWarnings === true,
    launch,
    ...(options.manifest ? { manifest: options.manifest } : {}),
    ...(maxImageBytes ? { maxImageBytes } : {}),
    requireUniqueImages: options.requireUniqueImages === true || configured?.requireUniqueImages === true,
    ...(root ? { root } : {}),
    siteRules,
    ...(siteUrl ? { siteUrl } : {})
  })
}

/** Load a generation config file and generate it, tracking the file and its imports. */
export const generateProject = async (
  options: Omit<GenerateOptions, 'configFile' | 'configFingerprint'> & { config?: string, cwd?: string } = {}
): Promise<GenerateResult & { config: string }> => {
  const { config: requested, cwd, ...generateOptions } = options
  const configPath = await findConfig(requested, cwd)
  const configFingerprint = await readFile(configPath, 'utf8')

  return {
    config: configPath,
    ...await generate(await loadConfig(configPath), { ...generateOptions, configFile: configPath, configFingerprint })
  }
}
