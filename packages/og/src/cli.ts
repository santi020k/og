#!/usr/bin/env node

import { spawn } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { auditToSarif, summarizeAuditIssues } from './audit.js'
import { type BuildDiff, buildDiffToMarkdown, diffBuilds } from './build-diff.js'
import { compare } from './compare.js'
import { fileExists } from './files.js'
import { generate } from './generate.js'
import { inspectSite, inspectUrl, type SiteInspection, type UrlInspection } from './inspect.js'
import { compactAuditReport, compactSiteInspection, compactUrlInspection, formatJson } from './json-report.js'
import { type PresetThemeName, presetThemes } from './preset-themes.js'
import { type PresetVariant, presetVariants } from './preset-types.js'
import { auditProject, CONFIG_NAMES, findConfig, loadConfig, type ProjectAuditOptions } from './project.js'
import { createMigrationReport } from './report.js'
import { upgradeProject } from './upgrade.js'
import { GENERATOR_VERSION } from './version.js'

const VERSION = GENERATOR_VERSION

const help = `\
santi-og ${VERSION}

Generate deterministic Open Graph images from a project-owned config.

Usage:
  santi-og generate [options]
  santi-og check [options]
  santi-og compare [options]
  santi-og audit [--site <directory>] [options]
  santi-og inspect <url...> [--sitemap] [--json [--compact] | --open]
  santi-og diff <base> <head> [--json | --markdown]
  santi-og init [options]
  santi-og migrate --report [options]
  santi-og upgrade [options]

Options:
  --config <path>       Generation or audit config file/directory (default: discover config)
  --preset <name>       Starting preset written by init (default: product)
  --theme <name>        Starting theme written by init (default: midnight)
  --concurrency <n>     Active renders, or "auto"
  --force               Regenerate every card
  --clean               Remove outputs for cards deleted from the config
  --silent              Hide per-file progress
  --json                Print a machine-readable JSON result
  --compact             With audit or inspect --json: print one line with every finding, but no
                        per-page metadata and no passing checks
  --open                Open an interactive local inspection report
  --sitemap             Inspect every page in the site's sitemap and compare them
  --limit <n>           Most pages inspected with --sitemap or several URLs (default: 50)
  --sarif               Print SEO audit findings as SARIF
  --markdown            Print the diff as Markdown for a pull request comment
  --exclude <glob>      HTML files left out of diff, relative to each build (repeatable)
  --site <directory>    Built site directory audited by the audit command
  --site-url <url>      Public site URL used to resolve canonical and image URLs
  --manifest <path>     Generated OG route manifest checked by the audit command
  --max-image-bytes <n> Fail social images larger than this byte count
  --unique-images       Require distinct social-image bytes for every route
  --launch              Require production URLs, indexable pages, and standard site checks
  --fail-on-warnings    Fail audit, inspect or diff on warnings as well as errors
  --standards           Audit sitemap, robots, hreflang, redirects, icons and browser tags
  --llms                Audit llms.txt, llms-full.txt, and route Markdown coverage
  --threshold <ratio>   Maximum changed-pixel ratio accepted by compare
  --report              Analyze a config without changing consumer code
  --root <path>         Project root for upgrade (default: current directory)
  --to <version>        Upgrade target (default: this CLI version)
  --dry-run             Preview the upgrade without writing files
  --allow-new-release   Exempt this exact version from pnpm's minimum release age
  --help                Show this help
  --version             Show the version
`

const parseConcurrency = (value: string | undefined): number | 'auto' | undefined => {
  if (value === undefined || value === 'auto') return value

  const parsed = Number(value)

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error('--concurrency must be a positive integer or "auto".')
  }

  return parsed
}

/** Example data for presets that draw more than a title and description. */
const starterFields: Partial<Record<PresetVariant, string>> = {
  bento: "      stats: [{ label: 'Pages', value: '128' }, { label: 'Themes', value: '7' }],\n",
  chart: "      chart: [{ amount: 48, label: 'Before' }, { amount: 12, label: 'After' }],\n",
  code: "      code: { content: 'pnpm add my-project', filename: 'Terminal' },\n",
  compare: "      compare: { after: { label: 'After', value: '12 s' }, before: { label: 'Before', value: '48 s' } },\n",
  event: "      event: { day: '24', location: 'Online', month: 'Oct', time: '18:00 UTC' },\n",
  profile: "      author: { name: 'Your name' },\n",
  quote: "      author: { name: 'Your name', role: 'Maintainer' },\n",
  release: "      release: { changes: [{ kind: 'Added', text: 'Social cards' }], version: '1.0' },\n",
  stats: "      stats: [{ label: 'Pages', value: '128' }, { label: 'Cached', value: '99%' }],\n"
}

const initialConfig = (variant: PresetVariant, theme: PresetThemeName): string => `\
import { definePresetConfig } from '@santi020k/og/presets'

const cards = [
  {
    data: {
${starterFields[variant] ?? ''}\
      description: 'A project with deterministic social cards.',
      title: 'My project',
    },
    output: 'index.webp',
  },
]

export default definePresetConfig({
  cards,
  clean: true,
  preset: {
    brand: { domain: 'example.com', name: 'My project' },
    // Themes: ${Object.keys(presetThemes).join(', ')}
    theme: '${theme}',
    // Presets: ${presetVariants.join(', ')}
    variant: '${variant}',
  },
})
`

const isPreset = (value: string): value is PresetVariant => (presetVariants as readonly string[]).includes(value)

const isTheme = (value: string): value is PresetThemeName => Object.hasOwn(presetThemes, value)

interface GenerationCommandOptions {
  clean: boolean
  concurrency: string | undefined
  config: string | undefined
  force: boolean | undefined
  json: boolean
  silent: boolean
  threshold: string | undefined
}

const initialize = async (
  requestedConfig: string | undefined,
  variant = 'product',
  theme = 'midnight'
): Promise<void> => {
  if (!isPreset(variant)) throw new Error(`Unknown preset "${variant}". Use ${presetVariants.join(', ')}.`)

  if (!isTheme(theme)) throw new Error(`Unknown theme "${theme}". Use ${Object.keys(presetThemes).join(', ')}.`)

  const configPath = path.resolve(requestedConfig ?? CONFIG_NAMES[0])

  if (await fileExists(configPath)) throw new Error(`${configPath} already exists.`)

  await writeFile(configPath, initialConfig(variant, theme))

  process.stdout.write(`Created ${path.relative(process.cwd(), configPath)}\n`)
}

const reportCheck = (stale: readonly string[], total: number): void => {
  if (stale.length > 0) {
    process.stderr.write(`${stale.length} OG image(s) are stale or missing.\n`)

    process.exitCode = 1

    return
  }

  process.stdout.write(`All ${total} OG image(s) are current.\n`)
}

const executeGeneration = async (command: string, commandOptions: GenerationCommandOptions): Promise<void> => {
  const configPath = await findConfig(commandOptions.config)
  const configContents = await readFile(configPath, 'utf8')
  const loaded = await loadConfig(configPath)
  const config = commandOptions.clean ? { ...loaded, clean: true } : loaded
  const concurrency = parseConcurrency(commandOptions.concurrency)

  if (command === 'compare') {
    const threshold = commandOptions.threshold === undefined ? undefined : Number(commandOptions.threshold)

    if (threshold !== undefined && (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)) {
      throw new Error('--threshold must be a ratio between 0 and 1.')
    }

    const comparisons = await compare(config, {
      configFingerprint: configContents,
      ...(concurrency === undefined ? {} : { concurrency })
    })

    const exceedsThreshold =
      threshold !== undefined &&
      comparisons.some(
        comparison =>
          comparison.status !== 'identical' &&
          (comparison.pixelDifference === undefined || comparison.pixelDifference.ratio > threshold)
      )

    if (commandOptions.json) {
      process.stdout.write(`${JSON.stringify({ command, comparisons, version: VERSION }, null, 2)}\n`)

      if (threshold !== undefined && exceedsThreshold) process.exitCode = 1

      return
    }

    for (const comparison of comparisons) {
      const actual = `${comparison.actual.width ?? '?'}x${comparison.actual.height ?? '?'} ${comparison.actual.format ?? 'unknown'} ${comparison.actual.bytes} B`
      const expected = comparison.expected ? `, previous ${comparison.expected.bytes} B` : ''

      const pixels = comparison.pixelDifference
        ? `, pixels ${comparison.pixelDifference.different}/${comparison.pixelDifference.total} (${(comparison.pixelDifference.ratio * 100).toFixed(4)}%)`
        : ''

      process.stdout.write(`  ${comparison.status.padEnd(9)} ${comparison.output}: ${actual}${expected}${pixels}\n`)
    }

    if (threshold !== undefined && exceedsThreshold) process.exitCode = 1

    return
  }

  const result = await generate(config, {
    check: command === 'check',
    configFile: configPath,
    configFingerprint: configContents,
    ...(concurrency === undefined ? {} : { concurrency }),
    ...(commandOptions.force === undefined ? {} : { force: commandOptions.force }),
    ...(commandOptions.silent || commandOptions.json
      ? {}
      : {
          onEvent: event => {
            process.stdout.write(`  ${event.type.padEnd(5)} ${event.output}\n`)
          }
        })
  })

  if (command === 'check') {
    if (commandOptions.json) {
      process.stdout.write(`${JSON.stringify({ command, config: configPath, ...result }, null, 2)}\n`)

      if (result.stale.length > 0) process.exitCode = 1

      return
    }

    reportCheck(result.stale, result.total)

    return
  }

  if (commandOptions.json) {
    process.stdout.write(`${JSON.stringify({ command, config: configPath, ...result }, null, 2)}\n`)
  } else {
    process.stdout.write(
      `Generated ${result.generated.length}, skipped ${result.skipped.length}, cleaned ${result.cleaned.length} ` +
        `in ${Math.round(result.elapsedMilliseconds)}ms (generator ${result.version}${result.cacheKey ? `, ${result.cacheKey}` : ''}).\n`
    )
  }
}

const executeMigrationReport = async (requestedConfig: string | undefined, json: boolean): Promise<void> => {
  const configPath = await findConfig(requestedConfig)
  const configContents = await readFile(configPath, 'utf8')
  const config = await loadConfig(configPath)
  const report = await createMigrationReport({ config, configContents, configPath })

  if (json) {
    process.stdout.write(`${JSON.stringify({ command: 'migrate', ...report }, null, 2)}\n`)

    return
  }

  process.stdout.write(`Migration report for ${path.relative(process.cwd(), report.config)}\n`)

  process.stdout.write(`  ${report.logicalCards} logical card(s), ${report.physicalOutputs} physical output(s)\n`)

  const renderer = report.customRenderer ? 'custom renderer' : (report.cacheKey ?? 'preset renderer')

  process.stdout.write(`  ${report.configLines} config line(s), ${renderer}\n`)

  for (const recommendation of report.recommendations) process.stdout.write(`  - ${recommendation}\n`)
}

const executeUpgrade = async (options: Parameters<typeof upgradeProject>[0], json: boolean): Promise<void> => {
  const result = await upgradeProject(options)

  if (json) {
    process.stdout.write(`${JSON.stringify({ command: 'upgrade', ...result }, null, 2)}\n`)

    return
  }

  if (result.changes.length === 0) {
    process.stdout.write(`@santi020k/og is already at ${result.version}.\n`)

    return
  }

  const action = result.dryRun ? 'Would update' : 'Updated'

  process.stdout.write(`${action} @santi020k/og to ${result.version} for ${result.packageManager}.\n`)

  for (const change of result.changes) process.stdout.write(`  ${change.file}: ${change.from} -> ${change.to}\n`)

  if (!result.dryRun) process.stdout.write(`Run ${result.packageManager} install to refresh the lockfile.\n`)
}

const executeAudit = async (
  options: ProjectAuditOptions & {
    compact: boolean
    json: boolean
    sarif: boolean
  }
): Promise<void> => {
  if (options.json && options.sarif) throw new Error('Use either --json or --sarif, not both.')

  if (options.compact && !options.json) throw new Error('--compact requires --json.')

  const { maxImageBytes } = options

  if (maxImageBytes !== undefined && (!Number.isSafeInteger(maxImageBytes) || maxImageBytes <= 0)) {
    throw new Error('--max-image-bytes must be a positive integer.')
  }

  const result = await auditProject(options)

  if (options.sarif) {
    process.stdout.write(`${JSON.stringify(auditToSarif(result), null, 2)}\n`)
  } else if (options.json) {
    const report = options.compact
      ? { command: 'audit', ...compactAuditReport(result) }
      : { command: 'audit', ...result }

    process.stdout.write(formatJson(report, options.compact))
  } else {
    for (const item of result.issues) {
      process.stdout.write(`  ${item.severity.padEnd(7)} ${item.route} [${item.code}] ${item.message}\n`)
    }

    const summaries = summarizeAuditIssues(result.issues)

    if (summaries.length > 0) {
      process.stdout.write('Root causes:\n')

      for (const summary of summaries) {
        process.stdout.write(
          `  ${summary.severity.padEnd(7)} [${summary.code}] ${summary.count} finding(s) across ${summary.routes.length} route(s)\n`
        )
      }
    }

    process.stdout.write(
      `Audited ${result.pages.length} page(s): ${result.errors} error(s), ${result.warnings} warning(s).\n`
    )
  }

  if (!result.passed) process.exitCode = 1
}

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const inspectionReportHtml = (result: UrlInspection): string => {
  const checks = result.checks
    .map(
      item => `<li class="${item.status}">
    <span>${escapeHtml(item.status)}</span><div><strong>${escapeHtml(item.label)}</strong><p>${escapeHtml(item.message)}</p></div>
  </li>`
    )
    .join('')

  const image = result.image
    ? `<img src="${escapeHtml(result.image.url)}" alt="${escapeHtml(result.metadata.openGraph['og:image:alt'] ?? 'Inspected social image')}" referrerpolicy="no-referrer">`
    : ''

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Metadata inspection — ${escapeHtml(result.finalUrl)}</title><style>
:root{color-scheme:dark;font:16px/1.5 Inter,system-ui,sans-serif;color:#eafff6;background:#07110e}*{box-sizing:border-box}body{margin:0}main{width:min(960px,calc(100% - 32px));margin:auto;padding:64px 0}a{color:#65f6bd}h1{margin:.4rem 0;font-size:clamp(2rem,6vw,4rem);line-height:1}header p{color:#9ab2a8;word-break:break-all}.summary{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:28px 0}.summary span,li>span{padding:5px 9px;border:1px solid #1b382e;border-radius:999px;font:700 12px ui-monospace,monospace;text-transform:uppercase}.summary .score{padding:8px 12px;color:#eafff6;border-color:#65f6bd;font-size:16px}.pass{color:#65f6bd}.warning{color:#ffd479}.error{color:#ff9a9a}img{display:block;width:100%;height:auto;margin:28px 0;border:1px solid #1b382e;border-radius:14px}ul{padding:0;margin:28px 0;list-style:none;border:1px solid #1b382e;border-radius:14px;overflow:hidden}li{display:grid;grid-template-columns:88px 1fr;gap:16px;align-items:start;padding:18px;border-bottom:1px solid #1b382e;background:#0c1915}li:last-child{border:0}li>span{justify-self:start}strong{color:#eafff6}li p{margin:3px 0 0;color:#9ab2a8}@media(max-width:540px){main{padding:36px 0}li{grid-template-columns:1fr}}
</style></head><body><main><header><span>@santi020k/og inspector</span><h1>${escapeHtml(result.metadata.title ?? 'Metadata inspection')}</h1><p>${escapeHtml(result.finalUrl)}</p></header>
<div class="summary"><span class="score">${result.score}/100</span><span class="pass">${result.summary.pass} passed</span><span class="warning">${result.summary.warning} warnings</span><span class="error">${result.summary.error} errors</span></div>${image}<ul>${checks}</ul>
<p>Generated locally by <a href="https://og.santi020k.com/checker">@santi020k/og</a>. Press Ctrl+C in the terminal to stop this report.</p></main></body></html>`
}

const openBrowser = (url: string): void => {
  let command = 'xdg-open'

  if (process.platform === 'darwin') command = 'open'
  else if (process.platform === 'win32') command = 'cmd'

  const arguments_ = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  const child = spawn(command, arguments_, { detached: true, stdio: 'ignore' })

  child.once('error', () => {
    process.stderr.write('Could not open a browser automatically. Open the local report URL manually.\n')
  })

  child.unref()
}

const serveInspectionReport = async (result: UrlInspection): Promise<void> => {
  const html = inspectionReportHtml(result)

  const server = createServer((request, response) => {
    if (request.url !== '/') {
      response.writeHead(404).end('Not found')

      return
    }

    response
      .writeHead(200, {
        'cache-control': 'no-store',
        'content-security-policy':
          "default-src 'none'; img-src http: https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        'content-type': 'text/html; charset=utf-8',
        'referrer-policy': 'no-referrer'
      })
      .end(html)
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)

    server.listen(0, '127.0.0.1', resolve)
  })

  const address = server.address()

  if (!address || typeof address === 'string') throw new Error('Could not start the local report server.')

  const url = `http://127.0.0.1:${address.port}/`

  process.stdout.write(`Opened local inspection report at ${url}\nPress Ctrl+C to stop it.\n`)

  openBrowser(url)
}

const reportInspection = (result: UrlInspection): void => {
  process.stdout.write(`Inspected ${result.finalUrl}\n`)

  for (const item of result.checks) {
    process.stdout.write(`  ${item.status.padEnd(7)} [${item.code}] ${item.message}\n`)
  }

  process.stdout.write(
    `Score ${result.score}/100: ${result.summary.pass} passed, ${result.summary.warning} warning(s), ${result.summary.error} error(s) ` +
      `in ${result.elapsedMilliseconds}ms.\n`
  )
}

const reportSiteInspection = (result: SiteInspection): void => {
  if (result.sitemaps.length > 0) process.stdout.write(`Read ${result.sitemaps.join(', ')}\n`)

  for (const page of result.pages) {
    process.stdout.write(`${String(page.score).padStart(3)}/100 ${page.finalUrl}\n`)

    for (const item of page.checks) {
      if (item.status !== 'pass') process.stdout.write(`    ${item.status.padEnd(7)} [${item.code}] ${item.message}\n`)
    }
  }

  for (const failure of result.failures) process.stdout.write(`  error   ${failure.url} ${failure.error}\n`)

  for (const item of result.checks) {
    if (item.status !== 'pass') process.stdout.write(`  ${item.status.padEnd(7)} [${item.code}] ${item.message}\n`)
  }

  process.stdout.write(
    `Inspected ${result.pages.length} page(s), lowest score ${result.score}/100: ` +
      `${result.summary.warning} warning(s), ${result.summary.error} error(s).\n`
  )
}

const executeInspect = async (
  urls: readonly string[],
  options: {
    compact: boolean
    failOnWarnings: boolean
    json: boolean
    limit: string | undefined
    open: boolean
    sitemap: boolean
  }
): Promise<void> => {
  const { compact, failOnWarnings, json, open } = options
  const [url] = urls

  if (!url) throw new Error('The inspect command requires a URL.')

  if (json && open) throw new Error('Use either --json or --open, not both.')

  if (compact && !json) throw new Error('--compact requires --json.')

  if (options.sitemap || urls.length > 1) {
    if (open) throw new Error('--open inspects one page. Remove --sitemap or the other URLs.')

    const site = await inspectSite(urls, {
      ...(options.limit === undefined ? {} : { limit: Number(options.limit) }),
      sitemap: options.sitemap
    })

    // A site report and a page report have different shapes, which scope tells apart.
    if (json) {
      const report = compact ? compactSiteInspection(site) : site

      process.stdout.write(formatJson({ command: 'inspect', scope: 'site', ...report }, compact))
    } else reportSiteInspection(site)

    if (site.summary.error > 0 || (failOnWarnings && site.summary.warning > 0)) process.exitCode = 1

    return
  }

  if (options.limit !== undefined) throw new Error('--limit requires --sitemap or several URLs.')

  const result = await inspectUrl(url)

  if (json) {
    const report = compact ? compactUrlInspection(result) : result

    process.stdout.write(formatJson({ command: 'inspect', scope: 'page', ...report }, compact))
  } else reportInspection(result)

  if (result.summary.error > 0 || (failOnWarnings && result.summary.warning > 0)) process.exitCode = 1

  if (open) await serveInspectionReport(result)
}

const reportBuildDiff = (diff: BuildDiff): void => {
  const { error, info, warning } = diff.summary

  for (const change of diff.changes) {
    const values = [change.before && `was ${change.before}`, change.after && `now ${change.after}`].filter(Boolean)

    const detail =
      values.length && change.field !== 'schemaTypes' && change.field !== 'alternates' ? ` (${values.join(', ')})` : ''

    process.stdout.write(`${change.severity.padEnd(7)} ${change.route}  ${change.message}${detail}\n`)
  }

  process.stdout.write(
    `Compared ${String(diff.pages.base)} and ${String(diff.pages.head)} page(s): ${String(error)} error(s), ` +
      `${String(warning)} warning(s), ${String(info)} other change(s). ` +
      `${String(diff.added.length)} added, ${String(diff.removed.length)} removed.\n`
  )
}

const executeDiff = async (
  directories: readonly string[],
  options: { exclude: readonly string[]; failOnWarnings: boolean; json: boolean; markdown: boolean }
): Promise<void> => {
  const [base, head, extra] = directories

  if (!base || !head || extra)
    throw new Error('The diff command compares two build directories: santi-og diff <base> <head>.')

  if (options.json && options.markdown) throw new Error('Use either --json or --markdown, not both.')

  const diff = await diffBuilds({ base, exclude: options.exclude, head })

  if (options.json) process.stdout.write(`${JSON.stringify({ command: 'diff', ...diff }, null, 2)}\n`)
  else if (options.markdown) process.stdout.write(buildDiffToMarkdown(diff))
  else reportBuildDiff(diff)

  if (diff.summary.error > 0 || (options.failOnWarnings && diff.summary.warning > 0)) process.exitCode = 1
}

const run = async (): Promise<void> => {
  const parsed = parseArgs({
    allowPositionals: true,
    options: {
      'allow-new-release': { type: 'boolean' },
      clean: { type: 'boolean' },
      compact: { type: 'boolean' },
      concurrency: { type: 'string' },
      config: { short: 'c', type: 'string' },
      'dry-run': { type: 'boolean' },
      exclude: { multiple: true, type: 'string' },
      'fail-on-warnings': { type: 'boolean' },
      force: { short: 'f', type: 'boolean' },
      help: { short: 'h', type: 'boolean' },
      json: { type: 'boolean' },
      launch: { type: 'boolean' },
      limit: { type: 'string' },
      llms: { type: 'boolean' },
      manifest: { type: 'string' },
      markdown: { type: 'boolean' },
      'max-image-bytes': { type: 'string' },
      open: { type: 'boolean' },
      preset: { type: 'string' },
      report: { type: 'boolean' },
      root: { type: 'string' },
      sarif: { type: 'boolean' },
      silent: { short: 's', type: 'boolean' },
      theme: { type: 'string' },
      threshold: { type: 'string' },
      site: { type: 'string' },
      sitemap: { type: 'boolean' },
      'site-url': { type: 'string' },
      standards: { type: 'boolean' },
      to: { type: 'string' },
      'unique-images': { type: 'boolean' },
      version: { short: 'v', type: 'boolean' }
    },
    strict: true
  })

  if (parsed.values.help) {
    process.stdout.write(help)

    return
  }

  if (parsed.values.version) {
    process.stdout.write(`${VERSION}\n`)

    return
  }

  const command = parsed.positionals[0] ?? 'generate'

  if (!['audit', 'check', 'compare', 'diff', 'generate', 'init', 'inspect', 'migrate', 'upgrade'].includes(command)) {
    throw new Error(`Unknown command: ${command}`)
  }

  const failOnWarnings = parsed.values['fail-on-warnings'] ?? false

  if (parsed.values.launch && command !== 'audit') throw new Error('--launch requires the audit command.')

  if ((parsed.values.sitemap || parsed.values.limit !== undefined) && command !== 'inspect') {
    throw new Error('--sitemap and --limit require the inspect command.')
  }

  for (const option of ['dry-run', 'allow-new-release'] as const) {
    if (parsed.values[option] && command !== 'upgrade') throw new Error(`--${option} requires the upgrade command.`)
  }

  for (const option of ['preset', 'theme'] as const) {
    if (parsed.values[option] !== undefined && command !== 'init')
      throw new Error(`--${option} requires the init command.`)
  }

  if (failOnWarnings && !['audit', 'diff', 'inspect'].includes(command)) {
    throw new Error('--fail-on-warnings requires audit, inspect or diff.')
  }

  if ((parsed.values.markdown || parsed.values.exclude) && command !== 'diff') {
    throw new Error('--markdown and --exclude require the diff command.')
  }

  if (command === 'init') {
    await initialize(parsed.values.config, parsed.values.preset, parsed.values.theme)

    return
  }

  if (command === 'audit') {
    await executeAudit({
      compact: parsed.values.compact ?? false,
      config: parsed.values.config,
      directory: parsed.values.site,
      failOnWarnings,
      json: parsed.values.json ?? false,
      launch: parsed.values.launch ?? false,
      llms: parsed.values.llms ?? false,
      manifest: parsed.values.manifest,
      ...(parsed.values['max-image-bytes'] === undefined
        ? {}
        : { maxImageBytes: Number(parsed.values['max-image-bytes']) }),
      requireUniqueImages: parsed.values['unique-images'] ?? false,
      root: parsed.values.root,
      sarif: parsed.values.sarif ?? false,
      siteUrl: parsed.values['site-url'],
      standards: parsed.values.standards ?? false
    })

    return
  }

  if (command === 'diff') {
    await executeDiff(parsed.positionals.slice(1), {
      exclude: parsed.values.exclude ?? [],
      failOnWarnings,
      json: parsed.values.json ?? false,
      markdown: parsed.values.markdown ?? false
    })

    return
  }

  if (command === 'migrate') {
    if (!parsed.values.report) throw new Error('The migrate command currently requires --report.')

    await executeMigrationReport(parsed.values.config, parsed.values.json ?? false)

    return
  }

  if (command === 'inspect') {
    await executeInspect(parsed.positionals.slice(1), {
      compact: parsed.values.compact ?? false,
      failOnWarnings,
      json: parsed.values.json ?? false,
      limit: parsed.values.limit,
      open: parsed.values.open ?? false,
      sitemap: parsed.values.sitemap ?? false
    })

    return
  }

  if (command === 'upgrade') {
    await executeUpgrade(
      {
        allowNewRelease: parsed.values['allow-new-release'] ?? false,
        dryRun: parsed.values['dry-run'] ?? false,
        ...(parsed.values.root ? { root: parsed.values.root } : {}),
        version: parsed.values.to ?? VERSION
      },
      parsed.values.json ?? false
    )

    return
  }

  await executeGeneration(command, {
    clean: parsed.values.clean ?? false,
    concurrency: parsed.values.concurrency ?? process.env.OG_WORKER_THREADS,
    config: parsed.values.config,
    force: parsed.values.force ?? process.env.FORCE_OG === '1',
    json: parsed.values.json ?? false,
    silent: parsed.values.silent ?? false,
    threshold: parsed.values.threshold
  })
}

run().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)

  process.stderr.write(`santi-og: ${message}\n`)

  process.exitCode = 1
})
