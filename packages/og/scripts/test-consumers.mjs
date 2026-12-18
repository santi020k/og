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

const run = (command, arguments_, directory, environment = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      cwd: directory,
      env: { ...process.env, ...environment },
      stdio: 'inherit'
    })

    child.once('error', reject)

    child.once('exit', code =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} ${arguments_.join(' ')} exited with code ${code ?? 'unknown'}.`))
    )
  })

const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`)

// Exercise both the installed inspector and the launch gate against the framework's final output.
const verifyMetadata = `import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { auditSite } from '@santi020k/og/audit'
import { inspectHtml } from '@santi020k/og/inspect'

const [directory, title] = process.argv.slice(2)
const site = 'https://example.com/'
const { metadata } = inspectHtml(await readFile(directory + '/index.html', 'utf8'), site)
assert.equal(new URL(metadata.canonical).href, site)
assert.equal(metadata.openGraph['og:title'], title)
assert.equal(metadata.openGraph['og:image'], site + 'og/index.webp')
assert.equal(metadata.openGraph['og:image:alt'], 'Consumer card')
assert.equal(metadata.twitter['twitter:card'], 'summary_large_image')
assert.equal(metadata.twitter['twitter:url'], site)
// Each framework adapter renders the generated graph instead of hand-written JSON-LD.
assert.deepEqual(metadata.schemaTypes, ['ImageObject', 'Organization', 'WebPage', 'WebSite'])

const auditOptions = {
  directory,
  exclude: ['404.html', '_not-found.html', '_not-found/**'],
  failOnWarnings: true,
  launch: true,
  manifest: directory + '/og/manifest.json',
  siteUrl: site
}
const audit = await auditSite(auditOptions)
assert.equal(audit.passed, true, JSON.stringify(audit.issues, null, 2))
assert.deepEqual(audit.pages.map(page => page.route), ['/'])

// A staging robots policy left in the deployable build must fail the launch gate.
const robots = directory + '/robots.txt'
await writeFile(robots, (await readFile(robots, 'utf8')).replace('Allow: /', 'Disallow: /'))
const blocked = await auditSite(auditOptions)
assert.equal(blocked.passed, false)
assert.ok(blocked.issues.some(issue => issue.code === 'robots-blocked-route'))
`

// Framework integrations discover this config and generate the card before building.
const ogConfig = `import { createPageCard } from '@santi020k/og/metadata'
import { definePresetConfig } from '@santi020k/og/presets'
import { page } from './page.mjs'

export default definePresetConfig({
  cards: [createPageCard(page)],
  icons: { manifest: { name: 'Consumer' }, source: 'logo.svg' },
  outputDirectory: 'public/og',
  preset: { brand: { name: 'Consumer' } },
  routeManifest: true
})
`

const frameworkFiles = title => ({
  'verify.mjs': verifyMetadata,
  'public/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n',
  'public/sitemap.xml':
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/</loc></url></urlset>',
  'page.mjs': `import { definePageMetadata } from '@santi020k/og/metadata'

export const site = {
  siteName: 'Consumer',
  icons: true,
  jsonLd: { publisher: { logo: '/icon-512.png', name: 'Consumer' } },
  manifest: true,
  siteUrl: 'https://example.com',
  themeColor: { dark: '#000000', light: '#ffffff' }
}

export const page = definePageMetadata({
  description: 'Registry-installed ${title} with a generated social card and portable metadata.',
  image: { alt: 'Consumer card', output: 'index.webp' },
  pathname: '/',
  title: '${title}'
})
`,
  'generate.mjs': `import { generate } from '@santi020k/og'
import { createPageCard } from '@santi020k/og/metadata'
import { definePresetConfig } from '@santi020k/og/presets'
import { page } from './page.mjs'

await generate(definePresetConfig({
  cards: [createPageCard(page)],
  icons: { manifest: { name: 'Consumer' }, source: 'logo.svg' },
  outputDirectory: 'public/og',
  preset: { brand: { name: 'Consumer' } },
  routeManifest: true
}))
`,
  'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>'
})

const installAndBuild = async (directory, manifest, files, environment = {}) => {
  await mkdir(directory, { recursive: true })

  await writeJson(path.join(directory, 'package.json'), manifest)

  await Promise.all(
    Object.entries(files).map(async ([relativePath, source]) => {
      const destination = path.join(directory, relativePath)

      await mkdir(path.dirname(destination), { recursive: true })

      await writeFile(destination, source)
    })
  )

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

  await installAndBuild(
    plainDirectory,
    {
      dependencies: {
        '@fontsource/inter': '5.3.2',
        '@santi020k/og': packageSource,
        sharp: '0.35.6'
      },
      private: true,
      scripts: { build: 'node index.mjs' },
      type: 'module'
    },
    {
      'index.mjs': `import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { generate, getRouteManifestRoute, parseRouteManifest } from '@santi020k/og'
import { createMetaTags, createPageCard, definePageMetadata } from '@santi020k/og/metadata'
import { definePresetConfig } from '@santi020k/og/presets'
import { createSatoriRenderer, html } from '@santi020k/og/satori'
import sharp from 'sharp'

const page = definePageMetadata({
  description: 'Registry-installed plain Node consumer.',
  image: { alt: 'Consumer card', output: 'index.webp' },
  pathname: '/',
  title: 'Plain Node consumer'
})

assert.ok(createMetaTags(page, { siteUrl: 'https://example.com' }).length > 10)
assert.throws(() => definePageMetadata({ ...page, type: 'homepage' }), /Open Graph type/u)

await generate(definePresetConfig({
  cards: [createPageCard(page)],
  outputDirectory: 'public/og',
  preset: { brand: { name: 'Consumer' } },
  routeManifest: true
}))

await access('public/og/index.webp')
const manifest = parseRouteManifest(JSON.parse(await readFile('public/og/manifest.json', 'utf8')))
const route = getRouteManifestRoute(manifest, '/?from=consumer')
assert.equal(route.alt, page.image.alt)
assert.equal(route.images[0].url, '/og/index.webp')

const font = await readFile(new URL(import.meta.resolve('@fontsource/inter/files/inter-latin-400-normal.woff')))
const satoriRenderer = createSatoriRenderer({
  satori: { fonts: [{ name: 'Inter', data: font, weight: 400, style: 'normal' }] },
  template: () => html(
    '<div style="display:flex;width:100%;height:100%;background:#18181b;color:white;font-family:Inter;font-size:64px">' +
    'Plain Node consumer</div>'
  )
})
const context = { height: 630, root: process.cwd(), width: 1200 }
const rendered = await satoriRenderer({}, { ...context, format: 'svg', outputPath: 'consumer.svg' })
assert.match(String(rendered), /<svg/u)
assert.match(String(rendered), /width="1200"/u)
assert.match(String(rendered), /<path/u)
assert.doesNotMatch(String(rendered), /<text/u)

const png = await satoriRenderer({}, { ...context, format: 'png', outputPath: 'consumer.png' })
const raster = sharp(png)
const { format, height, width } = await raster.metadata()
assert.deepEqual({ format, height, width }, { format: 'png', height: 630, width: 1200 })
const pixels = await raster.removeAlpha().greyscale().raw().toBuffer()
assert.ok(pixels.some(value => value > 230), 'Expected visible white text')
assert.ok(pixels.some(value => value < 40), 'Expected dark background')
`
    }
  )

  const astroDirectory = path.join(root, 'astro')

  await installAndBuild(
    astroDirectory,
    {
      dependencies: {
        '@santi020k/og': packageSource,
        astro: '7.5.1'
      },
      private: true,
      scripts: { build: 'astro build' },
      type: 'module'
    },
    {
      ...frameworkFiles('Astro consumer'),
      // The integration generates the card before the build and fails the build when the audit finds errors.
      'astro.config.mjs': `import og from '@santi020k/og/astro/integration'
import { defineConfig } from 'astro/config'

export default defineConfig({
  integrations: [og({ audit: { failOnWarnings: true, launch: true } })],
  site: 'https://example.com'
})
`,
      'og.config.mjs': ogConfig,
      'src/pages/index.astro': `---
import MetadataHead from '@santi020k/og/astro/head'
import { page, site } from '../../page.mjs'
---
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <MetadataHead page={page} site={site} />
  </head>
  <body>
    <main><h1>{page.title}</h1></main>
  </body>
</html>
`
    }
  )

  await run('node', ['verify.mjs', 'dist', 'Astro consumer'], astroDirectory)

  const viteDirectory = path.join(root, 'vite-react')

  // A client-rendered app: the plugin writes metadata into index.html, where crawlers read it.
  await installAndBuild(
    viteDirectory,
    {
      dependencies: {
        '@santi020k/og': packageSource,
        react: '19.3.1',
        'react-dom': '19.3.1',
        vite: '8.4.3'
      },
      private: true,
      scripts: { build: 'vite build && node render.mjs' },
      type: 'module'
    },
    {
      ...frameworkFiles('Vite React consumer'),
      'og.config.mjs': ogConfig,
      'vite.config.mjs': `import og from '@santi020k/og/vite'
import { defineConfig } from 'vite'
import { page, site } from './page.mjs'

export default defineConfig({
  plugins: [og({
    audit: { failOnWarnings: true, launch: true, manifest: 'dist/og/manifest.json' },
    head: { page: route => route === '/' ? page : undefined, site }
  })]
})
`,
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <title>Template</title>
  </head>
  <body>
    <main id="root"><h1>Vite React consumer</h1></main>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`,
      'main.js': `import { MetadataHead } from '@santi020k/og/react'
import { createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { page, site } from './page.mjs'

createRoot(document.getElementById('root')).render(
  createElement(Fragment, null, createElement('h1', null, page.title), createElement(MetadataHead, { page, site }))
)
`,
      // Server rendering with the installed React moves the component's tags into the document head.
      'render.mjs': `import assert from 'node:assert/strict'
import { MetadataHead } from '@santi020k/og/react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { page, site } from './page.mjs'

const html = renderToString(createElement('html', null, createElement('head'),
  createElement('body', null, createElement('main', null, createElement(MetadataHead, { page, site })))))
const [, head = '', body = ''] = /<head>(.*)<\\/head><body>(.*)<\\/body>/su.exec(html) ?? []

assert.ok(head.includes('<meta content="https://example.com/og/index.webp" property="og:image"/>'), head)
assert.ok(head.includes('<link href="/site.webmanifest" rel="manifest"/>'), head)
assert.doesNotMatch(body, /<meta|<link|<title/u)

`
    }
  )

  await run('node', ['verify.mjs', 'dist', 'Vite React consumer'], viteDirectory)

  const vueDirectory = path.join(root, 'vue')

  // A prerendered Vue page: useHead() receives the adapter's output, and Unhead renders the head.
  await installAndBuild(
    vueDirectory,
    {
      dependencies: {
        '@santi020k/og': packageSource,
        '@unhead/vue': '3.5.5',
        vite: '8.4.3',
        vue: '3.5.47'
      },
      private: true,
      scripts: { build: 'vite build && node prerender.mjs' },
      type: 'module'
    },
    {
      ...frameworkFiles('Vue consumer'),
      'og.config.mjs': ogConfig,
      'vite.config.mjs': `import og from '@santi020k/og/vite'
import { defineConfig } from 'vite'

// The page is prerendered after the bundle, so verify.mjs audits it instead.
export default defineConfig({ plugins: [og({ audit: false })] })
`,
      'index.html':
        '<!doctype html><html lang="en"><head></head><body><div id="app"></div><script type="module" src="/app.js"></script></body></html>\n',
      'app.js': `import { useHead } from '@unhead/vue'
import { toUnhead } from '@santi020k/og/metadata/unhead'
import { h } from 'vue'
import { page, site } from './page.mjs'

export const App = {
  setup() {
    useHead(toUnhead(page, site))

    return () => h('main', null, [h('h1', null, page.title)])
  }
}
`,
      'prerender.mjs': `import { writeFile } from 'node:fs/promises'
import { createHead } from '@unhead/vue/server'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { App } from './app.js'

const app = createSSRApp(App)
const head = createHead()

app.use(head)

const body = await renderToString(app)
const { headTags } = await head.render()

await writeFile('dist/index.html', \`<!doctype html><html lang="en"><head>\${headTags}</head><body>
<div id="app">\${body}</div></body></html>\`)
`
    }
  )

  await run('node', ['verify.mjs', 'dist', 'Vue consumer'], vueDirectory)

  const nextDirectory = path.join(root, 'next')

  await installAndBuild(
    nextDirectory,
    {
      dependencies: {
        '@santi020k/og': packageSource,
        next: '16.5.1',
        react: '19.3.1',
        'react-dom': '19.3.1'
      },
      private: true,
      scripts: { build: 'node generate.mjs && next build' },
      type: 'module'
    },
    {
      ...frameworkFiles('Next.js consumer'),
      'next.config.mjs': 'export default { output: "export" }\n',
      'app/layout.js': `import { toNextViewport } from '@santi020k/og/metadata/next'
import React from 'react'
import { site } from '../page.mjs'

export const viewport = toNextViewport(site)

export default function RootLayout({ children }) {
  return React.createElement('html', { lang: 'en' }, React.createElement('body', null, children))
}
`,
      'app/page.js': `import { toNextMetadata } from '@santi020k/og/metadata/next'
import { JsonLd } from '@santi020k/og/react'
import React from 'react'
import { page, site } from '../page.mjs'

export const metadata = toNextMetadata(page, site)

export default function Page() {
  return React.createElement(
    'main',
    null,
    React.createElement('h1', null, page.title),
    React.createElement(JsonLd, { page, site })
  )
}
`
    },
    { NEXT_TELEMETRY_DISABLED: '1' }
  )

  await run('node', ['verify.mjs', 'out', 'Next.js consumer'], nextDirectory)

  process.stdout.write(`Consumer smoke tests passed for ${requestedVersion ?? 'the packed release candidate'}.\n`)
} finally {
  await rm(root, { force: true, recursive: true })
}
