import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { presetVariants } from '../dist/presets.js'
import packageManifest from '../package.json' with { type: 'json' }

const run = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    let stdout = ''

    child.stderr.on('data', chunk => {
      stderr += chunk
    })

    child.stdout.on('data', chunk => {
      stdout += chunk
    })

    child.on('error', reject)

    child.on('exit', code => resolve({ code, stderr, stdout }))
  })

test('init creates a complete starter config', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-'))

  try {
    const result = await run(process.execPath, [path.resolve('dist/cli.js'), 'init'], root)

    assert.equal(result.code, 0, result.stderr)

    assert.match(result.stdout, /Created og\.config\.mjs/)

    assert.match(await readFile(path.join(root, 'og.config.mjs'), 'utf8'), /definePresetConfig/)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('init writes a working config for every preset and rejects unknown names', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-presets-'))
  const cli = path.resolve('dist/cli.js')

  try {
    await mkdir(path.join(root, 'node_modules/@santi020k'), { recursive: true })

    await symlink(process.cwd(), path.join(root, 'node_modules/@santi020k/og'), 'dir')

    for (const preset of presetVariants) {
      const config = `${preset}.config.mjs`
      const created = await run(
        process.execPath,
        [cli, 'init', '-c', config, '--preset', preset, '--theme', 'paper'],
        root
      )

      assert.equal(created.code, 0, created.stderr)

      const generated = await run(process.execPath, [cli, 'generate', '-c', config, '--force'], root)

      assert.equal(generated.code, 0, generated.stderr)
    }

    const preset = await run(process.execPath, [cli, 'init', '--preset', 'billboard'], root)

    assert.equal(preset.code, 1)

    assert.match(preset.stderr, /Unknown preset "billboard"\. Use article, bento/u)

    const theme = await run(process.execPath, [cli, 'init', '--theme', 'neon'], root)

    assert.match(theme.stderr, /Unknown theme "neon"/u)

    const command = await run(process.execPath, [cli, 'check', '--theme', 'paper'], root)

    assert.match(command.stderr, /--theme requires the init command/u)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('version matches the package manifest', async () => {
  const result = await run(process.execPath, [path.resolve('dist/cli.js'), '--version'], process.cwd())

  assert.equal(result.code, 0, result.stderr)

  assert.equal(result.stdout.trim(), packageManifest.version)
})

test('check reports cards as stale when a module or file loaded by the config changes', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-imports-'))
  const cli = path.resolve('dist/cli.js')

  const write = async (directory, file, contents) => {
    const target = path.join(directory, file)

    await mkdir(path.dirname(target), { recursive: true })

    await writeFile(target, contents)
  }

  const command = async (directory, name) => {
    const result = await run(process.execPath, [cli, name, '--json'], path.join(directory, 'app'))

    assert.equal(result.stderr, '')

    return JSON.parse(result.stdout)
  }

  const first = path.join(workspace, 'first')
  const second = path.join(workspace, 'second')

  try {
    await write(
      first,
      'app/og.config.mjs',
      `import { readFileSync } from 'node:fs'
import { draw } from './template.mjs'

const note = readFileSync('note.txt', 'utf8')

export default {
  cards: [{ data: { title: 'Home' }, output: 'index.svg', route: { pathname: '/' } }],
  renderer: data => draw(data, note),
  routeManifest: { cacheBust: true },
}\n`
    )

    // The published manifest holds this run's fingerprints, so reading it must not make cards stale.
    await write(
      first,
      'app/template.mjs',
      `import { existsSync } from 'node:fs'
import { shared } from '../shared/brand.mjs'

export const published = existsSync(new URL('./public/og/manifest.json', import.meta.url))
export const draw = ({ title }, note) => \`<svg fill="\${shared}">\${title}\${note}</svg>\`\n`
    )

    await write(first, 'shared/brand.mjs', 'export const shared = 1\n')

    await write(first, 'app/note.txt', 'one')

    await command(first, 'generate')

    assert.deepEqual((await command(first, 'check')).stale, [])

    // Committed caches move between machines, including inputs outside the project root.
    await cp(first, second, { recursive: true })

    assert.deepEqual((await command(second, 'check')).stale, [])

    const changes = [
      ['shared/brand.mjs', 'export const shared = 2\n'],
      ['app/note.txt', 'two']
    ]

    for (const [file, contents] of changes) {
      await write(first, file, contents)

      assert.deepEqual((await command(first, 'check')).stale, ['index.svg', 'public/og/manifest.json'], file)

      await command(first, 'generate')

      assert.deepEqual((await command(first, 'check')).stale, [], file)
    }
  } finally {
    await rm(workspace, { force: true, recursive: true })
  }
})

test('loads an explicitly requested config file', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-explicit-'))

  try {
    const configPath = path.join(root, 'cards.mjs')

    await writeFile(
      configPath,
      `export default {
  cards: [{ data: { title: 'Explicit' }, output: 'index.svg' }],
  renderer: data => \`<svg>\${data.title}</svg>\`,
}\n`
    )

    const result = await run(process.execPath, [path.resolve('dist/cli.js'), 'generate', '--config', configPath], root)

    assert.equal(result.code, 0, result.stderr)

    assert.equal(await readFile(path.join(root, 'public/og/index.svg'), 'utf8'), '<svg>Explicit</svg>')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('discovers a package-level config shorthand and compares without writing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-package-'))

  try {
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ 'santi-og': { config: 'scripts/cards.mjs' } }))

    await mkdir(path.join(root, 'scripts'))

    await writeFile(
      path.join(root, 'scripts/cards.mjs'),
      `export default {
  cards: [{ data: { title: 'Package' }, output: 'index.svg' }],
  renderer: data => \`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">\${data.title}</svg>\`,
}\n`
    )

    const cli = path.resolve('dist/cli.js')
    const generated = await run(process.execPath, [cli, 'generate'], root)
    const compared = await run(process.execPath, [cli, 'compare'], root)

    assert.equal(generated.code, 0, generated.stderr)

    assert.equal(compared.code, 0, compared.stderr)

    assert.match(compared.stdout, /identical\s+index\.svg/)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('comparison thresholds fail missing and dimension-changing outputs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-threshold-'))

  try {
    const configPath = path.join(root, 'og.config.mjs')
    const cli = path.resolve('dist/cli.js')

    const config = width => `export default {
  cards: [{ data: { title: 'Threshold' }, output: 'index.svg' }],
  renderer: data => \`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="10">\${data.title}</svg>\`,
}\n`

    await writeFile(configPath, config(10))

    const generated = await run(process.execPath, [cli, 'generate'], root)

    assert.equal(generated.code, 0, generated.stderr)

    await rm(path.join(root, 'public/og/index.svg'))

    const missing = await run(process.execPath, [cli, 'compare', '--threshold', '1'], root)

    assert.equal(missing.code, 1, missing.stderr)

    assert.match(missing.stdout, /missing\s+index\.svg/)

    const regenerated = await run(process.execPath, [cli, 'generate', '--force'], root)

    assert.equal(regenerated.code, 0, regenerated.stderr)

    await writeFile(configPath, config(20))

    const resized = await run(process.execPath, [cli, 'compare', '--threshold', '1'], root)

    assert.equal(resized.code, 1, resized.stderr)

    assert.match(resized.stdout, /changed\s+index\.svg/)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('prints machine-readable generation and migration reports', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-report-'))

  try {
    const configPath = path.join(root, 'og.config.mjs')

    await writeFile(
      configPath,
      `export default {
  cards: [{ data: { title: 'Report' }, formats: ['png'], output: 'index.svg' }],
  renderer: (data, context) => context.format === 'svg' ? \`<svg>\${data.title}</svg>\` : Buffer.from(data.title),
}\n`
    )

    const cli = path.resolve('dist/cli.js')
    const generated = await run(process.execPath, [cli, 'generate', '--json'], root)
    const migrated = await run(process.execPath, [cli, 'migrate', '--report', '--json'], root)

    assert.equal(generated.code, 0, generated.stderr)

    assert.equal(migrated.code, 0, migrated.stderr)

    const generation = JSON.parse(generated.stdout)
    const report = JSON.parse(migrated.stdout)

    assert.equal(report.command, 'migrate')

    assert.equal(generation.version, packageManifest.version)

    assert.equal(generation.total, 2)

    assert.equal(report.generatorVersion, packageManifest.version)

    assert.equal(report.logicalCards, 1)

    assert.equal(report.physicalOutputs, 2)

    assert.equal(report.customRenderer, true)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('audits a built site with JSON and SARIF output', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-audit-'))

  try {
    const site = path.join(root, 'dist')

    await mkdir(path.join(site, 'og'), { recursive: true })

    await writeFile(
      path.join(site, 'og/index.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" />'
    )

    await writeFile(path.join(site, 'robots.txt'), 'User-agent: *\nSitemap: https://example.com/sitemap.xml\n')

    await writeFile(
      path.join(site, 'sitemap.xml'),
      '<?xml version="1.0"?><urlset><url><loc>https://example.com/</loc></url></urlset>'
    )

    await writeFile(
      path.join(site, 'index.html'),
      `<!doctype html>
<html lang="en"><head>
<title>Example</title>
<meta name="description" content="Example description">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://example.com/">
<meta property="og:type" content="website">
<meta property="og:title" content="Example">
<meta property="og:description" content="Example description">
<meta property="og:url" content="https://example.com/">
<meta property="og:image" content="https://example.com/og/index.svg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Example card">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:url" content="https://example.com/">
<meta name="twitter:title" content="Example">
<meta name="twitter:description" content="Example description">
<meta name="twitter:image" content="https://example.com/og/index.svg">
<meta name="twitter:image:alt" content="Example card">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite"}</script>
</head><body><h1>Example</h1></body></html>`
    )

    await writeFile(
      path.join(root, 'og.audit.config.mjs'),
      `export default {
  directory: 'dist',
  siteUrl: 'https://example.com',
}
`
    )

    const cli = path.resolve('dist/cli.js')

    const json = await run(
      process.execPath,
      [cli, 'audit', '--root', root, '--site', 'dist', '--site-url', 'https://example.com', '--standards', '--json'],
      root
    )

    const sarif = await run(
      process.execPath,
      [cli, 'audit', '--root', root, '--site', 'dist', '--site-url', 'https://example.com', '--sarif'],
      root
    )

    const configured = await run(process.execPath, [cli, 'audit', '--json'], root)

    assert.equal(json.code, 0, json.stderr)

    assert.equal(sarif.code, 0, sarif.stderr)

    assert.equal(configured.code, 0, configured.stderr)

    assert.equal(JSON.parse(json.stdout).passed, true)

    assert.equal(JSON.parse(json.stdout).command, 'audit')

    assert.equal(JSON.parse(sarif.stdout).version, '2.1.0')

    assert.equal(path.basename(JSON.parse(configured.stdout).directory), 'dist')

    const compact = await run(process.execPath, [cli, 'audit', '--json', '--compact'], root)
    const report = JSON.parse(compact.stdout)

    assert.equal(compact.code, 0, compact.stderr)

    assert.equal(compact.stdout.trimEnd().split('\n').length, 1)

    assert.equal(report.pages, undefined)

    assert.equal(report.pageCount, JSON.parse(configured.stdout).pages.length)

    assert.deepEqual(report.issues, JSON.parse(configured.stdout).issues)

    const launch = await run(process.execPath, [cli, 'audit', '--launch', '--json'], root)

    assert.equal(launch.code, 0, launch.stderr || launch.stdout)

    await writeFile(
      path.join(site, 'robots.txt'),
      'User-agent: *\nDisallow: /\nSitemap: https://example.com/sitemap.xml\n'
    )

    const blocked = await run(process.execPath, [cli, 'audit', '--standards', '--launch', '--sarif'], root)

    assert.equal(blocked.code, 1, blocked.stderr)

    assert.equal(
      JSON.parse(blocked.stdout).runs[0].results.filter(item => item.ruleId === 'robots-blocked-route').length,
      1
    )

    await writeFile(
      path.join(root, 'og.audit.config.mjs'),
      `export default {
      directory: 'dist',
      launch: { requiredRoutes: ['/missing/'] },
      siteUrl: 'https://example.com',
    }`
    )

    const required = await run(process.execPath, [cli, 'audit', '--launch', '--json'], root)

    assert.equal(required.code, 1)

    assert.ok(JSON.parse(required.stdout).issues.some(item => item.code === 'missing-indexable-route'))

    const empty = await run(process.execPath, [cli, 'audit', '--site', 'missing', '--json'], root)

    assert.equal(empty.code, 1)

    assert.ok(JSON.parse(empty.stdout).issues.some(item => item.code === 'no-html-pages'))
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('returns the original warning severity and a failing CI status on request', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-warnings-'))
  const cli = path.resolve('dist/cli.js')

  try {
    await writeFile(
      path.join(root, 'index.html'),
      `<html lang="en"><head>
      <title>Private</title><meta name="robots" content="noindex"><meta name="description" content="Hidden">
      </head><body><h1>Private</h1></body></html>`
    )

    await writeFile(
      path.join(root, 'og.audit.config.mjs'),
      `export default {
      directory: '.',
      rules: [({ page }) => [{ code: 'test', file: page.file, route: page.route, severity: 'warning', message: 'Review.' }]]
    }`
    )

    const ordinary = await run(process.execPath, [cli, 'audit', '--json'], root)
    const strict = await run(process.execPath, [cli, 'audit', '--fail-on-warnings', '--json'], root)

    assert.equal(ordinary.code, 0, ordinary.stderr)

    assert.equal(strict.code, 1, strict.stderr)

    assert.deepEqual(JSON.parse(strict.stdout), { ...JSON.parse(ordinary.stdout), passed: false })
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('inspects localhost metadata with machine-readable output', async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })

    response.end(
      '<!doctype html><html lang="en"><head><title>Local project</title></head><body><h1>Local</h1></body></html>'
    )
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)

    server.listen(0, '127.0.0.1', resolve)
  })

  try {
    const address = server.address()

    assert.ok(address && typeof address !== 'string')

    const result = await run(
      process.execPath,
      [path.resolve('dist/cli.js'), 'inspect', `http://127.0.0.1:${address.port}`, '--json'],
      process.cwd()
    )

    assert.equal(result.code, 1, result.stderr)

    const inspection = JSON.parse(result.stdout)

    assert.equal(inspection.command, 'inspect')

    assert.equal(inspection.scope, 'page')

    assert.equal(inspection.metadata.title, 'Local project')

    assert.equal(inspection.finalUrl, `http://127.0.0.1:${address.port}/`)

    assert.ok(inspection.summary.error > 0)

    const compact = await run(
      process.execPath,
      [path.resolve('dist/cli.js'), 'inspect', `http://127.0.0.1:${address.port}`, '--json', '--compact'],
      process.cwd()
    )

    const brief = JSON.parse(compact.stdout)

    assert.equal(compact.code, 1, compact.stderr)

    assert.equal(compact.stdout.trimEnd().split('\n').length, 1)

    assert.equal(brief.command, 'inspect')

    assert.equal(brief.metadata, undefined)

    assert.ok(brief.checks.length > 0 && brief.checks.every(item => item.status !== 'pass'))

    assert.deepEqual(brief.summary, inspection.summary)

    const misplaced = await run(
      process.execPath,
      [path.resolve('dist/cli.js'), 'inspect', `http://127.0.0.1:${address.port}`, '--compact'],
      process.cwd()
    )

    assert.match(misplaced.stderr, /--compact requires --json/u)
  } finally {
    await new Promise((resolve, reject) => server.close(error => (error ? reject(error) : resolve())))
  }
})

test('inspect can block CI on a warning without metadata errors', async () => {
  const { defineSite } = await import('../dist/site.js')

  const server = createServer((request, response) => {
    if (request.url === '/card.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' })

      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"/>')

      return
    }

    const site = defineSite({ siteName: 'Demo', siteUrl: `http://${request.headers.host}` })

    const head = site.html({
      description: 'A complete page with a valid preview but no structured data.',
      image: { alt: 'Preview', url: '/card.svg' },
      pathname: '/',
      title: 'Warning test'
    })

    response.writeHead(200, { 'content-type': 'text/html' })

    response.end(`<html lang="en"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="theme-color" content="#000000">
      <link rel="icon" href="data:,"><link rel="apple-touch-icon" href="data:,">${head}</head><body><h1>Demo</h1></body></html>`)
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

  try {
    const args = [path.resolve('dist/cli.js'), 'inspect', `http://127.0.0.1:${server.address().port}/`, '--json']
    const regular = await run(process.execPath, args, process.cwd())
    const strict = await run(process.execPath, [...args, '--fail-on-warnings'], process.cwd())

    assert.equal(regular.code, 0, regular.stderr || regular.stdout)

    assert.equal(strict.code, 1, strict.stderr || strict.stdout)

    const { summary } = JSON.parse(strict.stdout)

    assert.equal(summary.error, 0)

    assert.equal(summary.warning, 1)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('inspects every page in a sitemap and fails on titles that pages share', async () => {
  const server = createServer((request, response) => {
    const origin = `http://${request.headers.host}`

    if (request.url === '/robots.txt') {
      response.writeHead(200, { 'content-type': 'text/plain' }).end(`User-agent: *\nSitemap: ${origin}/sitemap.xml\n`)

      return
    }

    if (request.url === '/sitemap.xml') {
      response
        .writeHead(200, { 'content-type': 'application/xml' })
        .end(`<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/about/</loc></url></urlset>`)

      return
    }

    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<!doctype html><html lang="en"><head><title>Same title</title></head><body><h1>Page</h1></body></html>')
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

  try {
    const url = `http://127.0.0.1:${server.address().port}/`
    const cli = path.resolve('dist/cli.js')
    const result = await run(process.execPath, [cli, 'inspect', url, '--sitemap', '--json'], process.cwd())
    const inspection = JSON.parse(result.stdout)

    assert.equal(result.code, 1)

    assert.equal(inspection.command, 'inspect')

    assert.equal(inspection.scope, 'site')

    assert.deepEqual(
      inspection.pages.map(page => page.finalUrl),
      [url, `${url}about/`]
    )

    assert.ok(inspection.checks.some(item => item.code === 'duplicate-title' && item.status === 'error'))

    const limited = await run(process.execPath, [cli, 'inspect', url, '--sitemap', '--limit', '1'], process.cwd())

    assert.match(limited.stdout, /Inspected 1 page/u)

    const misplaced = await run(process.execPath, [cli, 'audit', '--limit', '2'], process.cwd())

    assert.match(misplaced.stderr, /--sitemap and --limit require the inspect command/u)

    const conflicting = await run(process.execPath, [cli, 'inspect', url, '--sitemap', '--open'], process.cwd())

    assert.match(conflicting.stderr, /--open inspects one page/u)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('diff compares two builds and fails on metadata regressions', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-diff-'))
  const cli = path.resolve('dist/cli.js')

  const html = (title, image) => `<!doctype html><html><head><title>${title}</title>
    <meta name="description" content="About ${title}.">${image ? `<meta property="og:image" content="${image}">` : ''}
    </head><body></body></html>`

  try {
    for (const [name, image] of [
      ['base', '/og/index.png'],
      ['head', '']
    ]) {
      await mkdir(path.join(root, name, 'drafts'), { recursive: true })

      await writeFile(path.join(root, name, 'index.html'), html('Home', image))

      await writeFile(path.join(root, name, 'drafts/index.html'), html(name, ''))
    }

    const text = await run(process.execPath, [cli, 'diff', 'base', 'head', '--exclude', 'drafts/**'], root)

    assert.equal(text.code, 1, text.stderr)

    assert.match(text.stdout, /error\s+\/\s+og:image removed\. \(was \/og\/index\.png\)/u)

    assert.match(text.stdout, /Compared 1 and 1 page\(s\): 1 error\(s\), 0 warning\(s\), 0 other change\(s\)/u)

    const markdown = await run(
      process.execPath,
      [cli, 'diff', 'base', 'head', '--markdown', '--exclude', 'drafts/**'],
      root
    )

    assert.match(markdown.stdout, /^<!-- santi-og-diff -->\n### Metadata changes/u)

    const json = await run(process.execPath, [cli, 'diff', 'base', 'base', '--json'], root)

    assert.equal(json.code, 0, json.stderr)

    assert.equal(JSON.parse(json.stdout).changes.length, 0)

    const missing = await run(process.execPath, [cli, 'diff', 'base'], root)

    assert.match(missing.stderr, /compares two build directories/u)

    const conflicting = await run(process.execPath, [cli, 'diff', 'base', 'head', '--json', '--markdown'], root)

    assert.match(conflicting.stderr, /either --json or --markdown/u)

    const misplaced = await run(process.execPath, [cli, 'audit', '--markdown'], root)

    assert.match(misplaced.stderr, /--markdown and --exclude require the diff command/u)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('previews and applies workspace upgrades while preserving pnpm policy and YAML formatting', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-upgrade-'))

  try {
    await writeFile(
      path.join(root, 'package.json'),
      `${JSON.stringify(
        {
          devDependencies: { '@santi020k/og': 'catalog:' }
        },
        null,
        2
      )}\n`
    )

    await mkdir(path.join(root, 'apps', 'docs'), { recursive: true })

    await writeFile(
      path.join(root, 'apps', 'docs', 'package.json'),
      `${JSON.stringify(
        {
          devDependencies: { '@santi020k/og': '0.3.0' }
        },
        null,
        2
      )}\n`
    )

    const workspace = `# Keep the current release policy.
packages:
  - apps/*
minimumReleaseAge: 1440
minimumReleaseAgeExclude:
  - '@santi020k/og@0.3.0' # Earlier exception
catalog:
  '@santi020k/og': 0.3.0  # Default version
  another: &shared "0.3.0"
catalogs:
  tools: { "@santi020k/og": '0.3.0', other: "1.2.3" }
  shared:
    '@santi020k/og': *shared # Only update the reference
overrides:
  '@santi020k/og': 0.3.0
`.replaceAll('\n', '\r\n')

    const workspacePath = path.join(root, 'pnpm-workspace.yaml')
    const nested = path.join(root, 'apps', 'docs', 'package.json')
    const originalNested = await readFile(nested, 'utf8')

    await writeFile(workspacePath, workspace)

    const args = [path.resolve('dist/cli.js'), 'upgrade', '--root', root, '--to', '0.4.0', '--json']
    const preview = await run(process.execPath, [...args, '--dry-run'], root)

    assert.equal(preview.code, 0, preview.stderr)

    assert.equal(await readFile(workspacePath, 'utf8'), workspace)

    assert.equal(await readFile(nested, 'utf8'), originalNested)

    const result = await run(process.execPath, args, root)

    assert.equal(result.code, 0, result.stderr)

    assert.deepEqual(JSON.parse(preview.stdout), { ...JSON.parse(result.stdout), dryRun: true })

    const expected = workspace
      .replace('0.3.0  # Default', '0.4.0  # Default')
      .replace("'0.3.0'", "'0.4.0'")
      .replace('*shared', '"0.4.0"')

    assert.equal(await readFile(workspacePath, 'utf8'), expected)

    assert.match(await readFile(path.join(root, 'package.json'), 'utf8'), /"catalog:"/)

    assert.match(await readFile(nested, 'utf8'), /"@santi020k\/og": "0\.4\.0"/)

    assert.deepEqual(
      JSON.parse(result.stdout).changes.map(change => change.file),
      ['apps/docs/package.json', 'pnpm-workspace.yaml', 'pnpm-workspace.yaml', 'pnpm-workspace.yaml']
    )
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('repeating an upgrade succeeds without prompting for another install', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-upgrade-repeat-'))

  try {
    const file = path.join(root, 'package.json')
    const args = [path.resolve('dist/cli.js'), 'upgrade']

    await writeFile(file, JSON.stringify({ dependencies: { '@santi020k/og': '1.2.2' } }))

    const first = await run(process.execPath, args, root)

    assert.equal(first.code, 0, first.stderr)

    assert.match(first.stdout, /Run npm install/)

    const upgraded = await readFile(file, 'utf8')
    const second = await run(process.execPath, args, root)

    assert.equal(second.code, 0, second.stderr)

    assert.equal(second.stdout.trim(), `@santi020k/og is already at ${packageManifest.version}.`)

    assert.equal(await readFile(file, 'utf8'), upgraded)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('leaves a current pnpm catalog and its release-age policy untouched', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-upgrade-current-'))

  try {
    const file = path.join(root, 'package.json')
    const manifest = JSON.stringify({ devDependencies: { '@santi020k/og': 'catalog:tools' } })
    const workspacePath = path.join(root, 'pnpm-workspace.yaml')

    const workspace = `packages: []
minimumReleaseAge: 1440
catalogs:
  tools:
    '@santi020k/og': ${packageManifest.version}
`

    await writeFile(file, manifest)

    await writeFile(workspacePath, workspace)

    const result = await run(process.execPath, [path.resolve('dist/cli.js'), 'upgrade', '--json'], root)

    assert.equal(result.code, 0, result.stderr)

    assert.deepEqual(JSON.parse(result.stdout), {
      changes: [],
      command: 'upgrade',
      packageManager: 'pnpm',
      version: packageManifest.version
    })

    assert.equal(await readFile(file, 'utf8'), manifest)

    assert.equal(await readFile(workspacePath, 'utf8'), workspace)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('does not add release-age exclusions when the package is absent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-upgrade-absent-'))

  try {
    await writeFile(path.join(root, 'package.json'), '{}\n')

    const workspacePath = path.join(root, 'pnpm-workspace.yaml')

    const workspace = `packages: []
minimumReleaseAge: 1440
`

    await writeFile(workspacePath, workspace)

    const result = await run(
      process.execPath,
      [path.resolve('dist/cli.js'), 'upgrade', '--root', root, '--to', '0.4.0'],
      root
    )

    assert.equal(result.code, 1)

    assert.match(result.stderr, /No @santi020k\/og dependency or pnpm catalog entry was found/)

    assert.equal(await readFile(workspacePath, 'utf8'), workspace)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('only adds an exact pnpm exception on request and reports it in the dry run', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-cli-policy-'))

  try {
    const manifest = JSON.stringify({ dependencies: { '@santi020k/og': '1.2.2' } })

    const workspace = `minimumReleaseAge: 1440
minimumReleaseAgeExclude:
    - '@santi020k/og@1.2.2' # Preserve this exception
packages: []
`

    const file = path.join(root, 'package.json')
    const workspacePath = path.join(root, 'pnpm-workspace.yaml')

    await writeFile(file, manifest)

    await writeFile(workspacePath, workspace)

    const args = [path.resolve('dist/cli.js'), 'upgrade', '--allow-new-release', '--to', '2.0.0-rc.1']
    const preview = await run(process.execPath, [...args, '--dry-run'], root)

    assert.equal(preview.code, 0, preview.stderr)

    assert.match(preview.stdout, /Would update/u)

    assert.match(preview.stdout, /@santi020k\/og@2\.0\.0-rc\.1/u)

    assert.doesNotMatch(preview.stdout, /pnpm install/u)

    assert.equal(await readFile(file, 'utf8'), manifest)

    assert.equal(await readFile(workspacePath, 'utf8'), workspace)

    const applied = await run(process.execPath, [...args, '--json'], root)

    assert.equal(applied.code, 0, applied.stderr)

    assert.deepEqual(JSON.parse(applied.stdout).changes.at(-1), {
      file: 'pnpm-workspace.yaml',
      from: '(not excluded)',
      to: '@santi020k/og@2.0.0-rc.1'
    })

    const expected = workspace.replace('packages: []', '    - "@santi020k/og@2.0.0-rc.1"\npackages: []')

    assert.equal(await readFile(workspacePath, 'utf8'), expected)

    const repeated = await run(process.execPath, [...args, '--json'], root)

    assert.equal(repeated.code, 0, repeated.stderr)

    assert.deepEqual(JSON.parse(repeated.stdout).changes, [])

    assert.equal(await readFile(workspacePath, 'utf8'), expected)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('preserves pnpm policies when only the package changes and handles explicit exceptions', async () => {
  const { upgradeProject } = await import('../dist/upgrade.js')
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-explicit-upgrade-'))

  try {
    const file = path.join(root, 'package.json')
    const workspacePath = path.join(root, 'pnpm-workspace.yaml')
    const manifest = JSON.stringify({ dependencies: { '@santi020k/og': '1.2.2' } })
    const options = { allowNewRelease: true, root, version: '2.0.0' }

    await writeFile(file, manifest)

    await assert.rejects(upgradeProject(options), /requires pnpm-workspace.yaml/u)

    const workspace = 'packages: []\r\nminimumReleaseAge: 1440\r\n'

    await writeFile(workspacePath, workspace)

    for (const version of ['latest', '^2.0.0', '2.x', '2.0.0-01', '2.0.0-beta..2']) {
      await assert.rejects(upgradeProject({ ...options, version }), /an exact version/u)
    }

    assert.equal(await readFile(file, 'utf8'), manifest)

    await upgradeProject({ root, version: '2.0.0' })

    assert.equal(await readFile(workspacePath, 'utf8'), workspace)

    await upgradeProject(options)

    assert.equal(
      await readFile(workspacePath, 'utf8'),
      `${workspace}minimumReleaseAgeExclude:\r\n  - "@santi020k/og@2.0.0"\r\n`
    )

    await writeFile(workspacePath, 'minimumReleaseAgeExclude: ["other"] # retained\n')

    await upgradeProject(options)

    assert.equal(
      await readFile(workspacePath, 'utf8'),
      'minimumReleaseAgeExclude: ["@santi020k/og@2.0.0", "other"] # retained\n'
    )
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('a malformed workspace member prevents earlier upgrade writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-partial-upgrade-'))

  try {
    const file = path.join(root, 'package.json')
    const manifest = JSON.stringify({ dependencies: { '@santi020k/og': '1.2.2' }, workspaces: ['apps/*'] })

    await writeFile(file, manifest)

    await mkdir(path.join(root, 'apps', 'docs'), { recursive: true })

    await writeFile(path.join(root, 'apps', 'docs', 'package.json'), '[]')

    const result = await run(process.execPath, [path.resolve('dist/cli.js'), 'upgrade'], root)

    assert.equal(result.code, 1)

    assert.match(result.stderr, /must contain a JSON object/u)

    assert.equal(await readFile(file, 'utf8'), manifest)

    const invalid = await run(process.execPath, [path.resolve('dist/cli.js'), 'init', '--dry-run'], root)

    assert.equal(invalid.code, 1)

    assert.match(invalid.stderr, /--dry-run requires the upgrade command/u)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
