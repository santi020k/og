import { summarizeAuditIssues } from './audit.js'
import { auditProject, generateProject, locateConfig } from './project.js'

/** Build audit settings for the Astro integration and the Vite plugin. og.audit.config.mjs supplies the rest. */
export interface OgIntegrationAuditOptions {
  /** Audit config file or directory. Discovered from the project root when omitted. */
  config?: string
  /** Fail the build on warnings as well as errors. */
  failOnWarnings?: boolean
  /** Require production URLs, indexable pages and the standard site checks. */
  launch?: boolean
  /** Audit llms.txt, llms-full.txt and route Markdown coverage. */
  llms?: boolean
  /** Generated route manifest whose cards the audit checks. */
  manifest?: string
  /** Fail social images larger than this many bytes. */
  maxImageBytes?: number
  /** Require a different social image for every route. */
  requireUniqueImages?: boolean
  /** Project root that resolves the manifest and other relative paths. Defaults to the framework root. */
  root?: string
  /** Public site URL that resolves canonical and image URLs. Defaults to the framework's site setting. */
  siteUrl?: string
  /** Audit the sitemap, robots.txt, hreflang, redirects, icons and browser tags. */
  standards?: boolean
}

export interface IntegrationLogger {
  error: (message: string) => void
  info: (message: string) => void
  warn: (message: string) => void
}

/**
 * Generate cards and icons for a framework integration. `true` and a path require a config. Without a setting,
 * a project that has no config is left alone.
 */
export const generateForIntegration = async (
  setting: boolean | string | undefined,
  cwd: string,
  logger: IntegrationLogger,
  prefix = ''
): Promise<void> => {
  if (setting === false) return

  const requested = typeof setting === 'string' ? setting : undefined

  if (setting === undefined && (await locateConfig(undefined, cwd)) === undefined) return

  const result = await generateProject({ ...(requested ? { config: requested } : {}), cwd })

  logger.info(`${prefix}Generated ${result.generated.length} and kept ${result.skipped.length} image(s).`)
}

/** Audit a framework build, log every finding, and throw when the build should fail. */
export const auditForIntegration = async (
  options: OgIntegrationAuditOptions,
  build: { cwd: string; directory: string; siteUrl?: string | undefined },
  logger: IntegrationLogger,
  prefix = ''
): Promise<void> => {
  const fallbackSiteUrl = options.siteUrl ?? build.siteUrl

  const result = await auditProject({
    ...options,
    cwd: build.cwd,
    directory: build.directory,
    ...(fallbackSiteUrl ? { fallbackSiteUrl } : {})
  })

  for (const item of result.issues) {
    logger[item.severity === 'error' ? 'error' : 'warn'](`${prefix}${item.route} [${item.code}] ${item.message}`)
  }

  const summary = `Audited ${result.pages.length} page(s): ${result.errors} error(s), ${result.warnings} warning(s)`

  if (!result.passed) throw new Error(`${summary} from ${summarizeAuditIssues(result.issues).length} cause(s).`)

  logger.info(`${prefix}${summary}.`)
}
