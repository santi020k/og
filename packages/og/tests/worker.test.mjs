import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { defineWorkerRenderer, generate } from '../dist/index.js'
import { createSatoriWorkerRenderer } from '../dist/renderers/satori.js'

test('worker descriptors render cards through a bounded pool', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-worker-'))
  const rendererPath = path.join(root, 'renderer.mjs')
  const helperPath = path.join(root, 'helper.mjs')

  try {
    await writeFile(helperPath, 'export const suffix = ""\n')

    await writeFile(
      rendererPath,
      'import { suffix } from "./helper.mjs"\nexport default data => `<svg>${data.title}${suffix}</svg>`\n'
    )

    const result = await generate({
      cards: [
        { data: { title: 'One' }, output: 'one.svg' },
        { data: { title: 'Two' }, output: 'two.svg' }
      ],
      concurrency: 2,
      renderer: defineWorkerRenderer({ module: rendererPath }),
      root
    })

    assert.deepEqual(result.generated, ['one.svg', 'two.svg'])

    assert.equal(await readFile(path.join(root, 'public/og/two.svg'), 'utf8'), '<svg>Two</svg>')

    await writeFile(helperPath, 'export const suffix = "!"\n')

    const changed = await generate({
      cards: [{ data: { title: 'One' }, output: 'one.svg' }],
      renderer: defineWorkerRenderer({ module: rendererPath }),
      root
    })

    assert.deepEqual(changed.generated, ['one.svg'])
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('Satori worker helper loads renderer options without a wrapper entry module', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'santi-og-satori-worker-'))
  const optionsPath = path.join(root, 'satori-options.mjs')

  try {
    await writeFile(
      optionsPath,
      `export default {
  satori: { fonts: [] },
  template: () => ({
    type: 'div',
    props: {
      children: [],
      style: { display: 'flex', height: '100%', width: '100%' },
    },
  }),
}\n`
    )

    const result = await generate({
      cards: [{ data: { title: 'Worker' }, output: 'worker.svg' }],
      renderer: createSatoriWorkerRenderer({ module: optionsPath }),
      root
    })

    assert.deepEqual(result.generated, ['worker.svg'])

    assert.match(await readFile(path.join(root, 'public/og/worker.svg'), 'utf8'), /<svg/)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})

test('worker caches survive relocation and still track transitive helper changes', async () => {
  const original = await mkdtemp(path.join(tmpdir(), 'og-worker-original-'))
  const moved = await mkdtemp(path.join(tmpdir(), 'og-worker-moved-'))

  try {
    await writeFile(path.join(original, 'helper.mjs'), 'export const suffix = "!"')

    await writeFile(
      path.join(original, 'renderer.mjs'),
      'import { suffix } from "./helper.mjs"; export default data => `<svg>${data.title}${suffix}</svg>`'
    )

    const config = root => ({
      cards: [{ data: { title: 'Worker' }, output: 'index.svg' }],
      renderer: defineWorkerRenderer({ module: path.join(root, 'renderer.mjs') }),
      root
    })

    await generate(config(original))

    await cp(original, moved, { recursive: true })

    assert.deepEqual((await generate(config(moved))).skipped, ['index.svg'])

    await writeFile(path.join(moved, 'helper.mjs'), 'export const suffix = "?"')

    assert.deepEqual((await generate(config(moved))).generated, ['index.svg'])

    assert.equal(await readFile(path.join(moved, 'public/og/index.svg'), 'utf8'), '<svg>Worker?</svg>')
  } finally {
    await Promise.all([original, moved].map(root => rm(root, { force: true, recursive: true })))
  }
})

test('worker tracing skips directories and keeps tracking files beside them', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'og-worker-directory-'))

  try {
    await mkdir(path.join(root, 'scripts', 'helper'), { recursive: true })

    await writeFile(path.join(root, 'scripts', 'helper.mjs'), 'export const suffix = "!"')

    await writeFile(path.join(root, 'label.txt'), 'One')

    // The directory URL is a base for other files, and "./helper" names both a directory and a module.
    await writeFile(
      path.join(root, 'scripts', 'renderer.mjs'),
      `import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const root = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)
const { suffix } = require('./helper.mjs')
const label = await readFile(new URL('../label.txt', import.meta.url), 'utf8')
export const load = () => import('./helper')
export default data => \`<svg>\${data.title}\${label}\${suffix}\${root.pathname.endsWith('/')}</svg>\`
`
    )

    const config = {
      cards: [{ data: { title: 'Card' }, output: 'index.svg' }],
      renderer: defineWorkerRenderer({ module: path.join(root, 'scripts', 'renderer.mjs') }),
      root
    }

    assert.deepEqual((await generate(config)).generated, ['index.svg'])

    assert.deepEqual((await generate(config)).skipped, ['index.svg'])

    await writeFile(path.join(root, 'label.txt'), 'Two')

    assert.deepEqual((await generate(config)).generated, ['index.svg'])

    assert.equal(await readFile(path.join(root, 'public/og/index.svg'), 'utf8'), '<svg>CardTwo!true</svg>')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
