import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const requestedVersionIndex = process.argv.indexOf('--version')
const requestedVersion = requestedVersionIndex >= 0 ? process.argv[requestedVersionIndex + 1] : undefined

if (requestedVersionIndex >= 0 && !requestedVersion) {
  throw new Error('Pass a package version after --version.')
}

const run = (command, arguments_, directory, environment = {}) => new Promise((resolve, reject) => {
  const child = spawn(command, arguments_, {
    cwd: directory,
    env: { ...process.env, ...environment },
    stdio: 'inherit'
  })

  child.once('error', reject)

  child.once('exit', code => code === 0 ?
    resolve() :
    reject(new Error(
      `${command} ${arguments_.join(' ')} exited with code ${code ?? 'unknown'}.`
    )))
})

const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`)

// Run inside each fixture to exercise the installed inspector and the framework's final HTML.
const verifyMetadata = `import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { inspectHtml } from '@santi020k/og/inspect'

const [file, title] = process.argv.slice(2)
const site = 'https://example.com/'
const { metadata } = inspectHtml(await readFile(file, 'utf8'), site)
assert.equal(new URL(metadata.canonical).href, site)
assert.equal(metadata.openGraph['og:title'], title)
assert.equal(metadata.openGraph['og:image'], site + 'og/index.webp')
assert.equal(metadata.openGraph['og:image:alt'], 'Consumer card')
assert.equal(metadata.twitter['twitter:card'], 'summary_large_image')
`

const installAndBuild = async (directory, manifest, files, environment = {}) => {
  await mkdir(directory, { recursive: true })

  await writeJson(path.join(directory, 'package.json'), manifest)

  await Promise.all(Object.entries(files).map(async ([relativePath, source]) => {
    const destination = path.join(directory, relativePath)

    await mkdir(path.dirname(destination), { recursive: true })

    await writeFile(destination, source)
  }))

  await run('npm', ['install', '--no-audit', '--no-fund', '--loglevel', 'error'], directory)

  await run('npm', ['run', 'build'], directory, environment)
}

const root = await mkdtemp(path.join(tmpdir(), 'santi-og-consumers-'))

try {
  let packageSource = requestedVersion

  if (!packageSource) {
    const artifacts = path.join(root, 'artifacts')

    await mkdir(artifacts)

    await run('npm', ['pack', '--ignore-scripts', '--pack-destination', artifacts], process.cwd())

    const archives = (await readdir(artifacts)).filter(file => file.endsWith('.tgz'))

    assert.equal(archives.length, 1, 'Expected one packed @santi020k/og artifact.')

    packageSource = `file:${path.join(artifacts, archives[0])}`
  }

  const plainDirectory = path.join(root, 'plain-node')

  await installAndBuild(plainDirectory, {
    dependencies: { '@santi020k/og': packageSource },
    private: true,
    scripts: { build: 'node index.mjs' },
    type: 'module'
  }, {
    'index.mjs': `import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { generate } from '@santi020k/og'
import { createMetaTags, definePageMetadata } from '@santi020k/og/metadata'
import { definePresetConfig } from '@santi020k/og/presets'
import { createSatoriRenderer, html } from '@santi020k/og/satori'

const page = definePageMetadata({
  description: 'Registry-installed plain Node consumer.',
  image: { alt: 'Consumer card', output: 'index.webp' },
  pathname: '/',
  title: 'Plain Node consumer'
})

assert.ok(createMetaTags(page, { siteUrl: 'https://example.com' }).length > 10)

await generate(definePresetConfig({
  cards: [{ data: { description: page.description, title: page.title }, output: 'index.webp' }],
  outputDirectory: 'public/og',
  preset: { brand: { name: 'Consumer' } }
}))

await access('public/og/index.webp')

const satoriRenderer = createSatoriRenderer({
  satori: { fonts: [] },
  template: () => html('<div style="display:flex;width:100%;height:100%;background:#18181b"></div>')
})
const rendered = await satoriRenderer({}, {
  format: 'svg', height: 630, outputPath: 'consumer.svg', root: process.cwd(), width: 1200
})
assert.match(String(rendered), /<svg/u)
assert.match(String(rendered), /width="1200"/u)
`
  })

  const astroDirectory = path.join(root, 'astro')

  await installAndBuild(astroDirectory, {
    dependencies: {
      '@santi020k/og': packageSource,
      astro: '7.5.1'
    },
    private: true,
    scripts: { build: 'astro build' },
    type: 'module'
  }, {
    'verify.mjs': verifyMetadata,
    'src/pages/index.astro': `---
import MetadataHead from '@santi020k/og/astro/head'
import { definePageMetadata } from '@santi020k/og/metadata'

const page = definePageMetadata({
  description: 'Registry-installed Astro consumer.',
  image: { alt: 'Consumer card', output: 'index.webp' },
  pathname: '/',
  title: 'Astro consumer'
})
---
<!doctype html>
<html lang="en">
  <head><MetadataHead page={page} site={{ siteUrl: 'https://example.com' }} /></head>
  <body><main><h1>{page.title}</h1></main></body>
</html>
`
  })

  await run('node', ['verify.mjs', 'dist/index.html', 'Astro consumer'], astroDirectory)

  const nextDirectory = path.join(root, 'next')

  await installAndBuild(nextDirectory, {
    dependencies: {
      '@santi020k/og': packageSource,
      next: '16.5.1',
      react: '19.3.1',
      'react-dom': '19.3.1'
    },
    private: true,
    scripts: { build: 'next build' },
    type: 'module'
  }, {
    'verify.mjs': verifyMetadata,
    'next.config.mjs': 'export default { output: "export" }\n',
    'app/layout.js': `import React from 'react'

export default function RootLayout({ children }) {
  return React.createElement('html', { lang: 'en' }, React.createElement('body', null, children))
}
`,
    'app/page.js': `import { definePageMetadata } from '@santi020k/og/metadata'
import { toNextMetadata } from '@santi020k/og/metadata/next'
import React from 'react'

const page = definePageMetadata({
  description: 'Registry-installed Next.js consumer.',
  image: { alt: 'Consumer card', output: 'index.webp' },
  pathname: '/',
  title: 'Next.js consumer'
})

export const metadata = toNextMetadata(page, { siteUrl: 'https://example.com' })

export default function Page() {
  return React.createElement('main', null, React.createElement('h1', null, page.title))
}
`
  }, { NEXT_TELEMETRY_DISABLED: '1' })

  await run('node', ['verify.mjs', 'out/index.html', 'Next.js consumer'], nextDirectory)

  process.stdout.write(`Consumer smoke tests passed for ${requestedVersion ?? 'the packed release candidate'}.\n`)
} finally {
  await rm(root, { force: true, recursive: true })
}
