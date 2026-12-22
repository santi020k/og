import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it as test } from 'vitest'

import satoriWorkerFactory from '../src/renderers/satori-worker-factory.js'
import type { OgRenderContext, OgWorkerRenderer } from '../src/types.js'
import { OgWorkerPool } from '../src/worker-pool.js'

// Node strips the types from the runtime source, so workers run the code under test.
const runtime = new URL('../src/worker-runtime.ts', import.meta.url)
const pools: OgWorkerPool[] = []
let root = ''

const context = (): OgRenderContext => ({
  format: 'svg',
  height: 10,
  outputPath: path.join(root, 'card.svg'),
  root,
  width: 10
})

const writeModule = async (name: string, source: string): Promise<string> => {
  const file = path.join(root, name)

  await writeFile(file, source)

  return file
}

const createPool = (renderer: Omit<OgWorkerRenderer, 'kind'>, size = 1): OgWorkerPool => {
  const pool = new OgWorkerPool({ ...renderer, kind: 'worker' }, size, runtime)

  pools.push(pool)

  return pool
}

/** A pool bug leaves promises pending forever. Fail with a clear message instead of a test timeout. */
const settled = <T>(promise: Promise<T>, milliseconds = 3000): Promise<T> => {
  let timer: NodeJS.Timeout | undefined

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`The worker pool left a job pending for ${milliseconds} ms.`))
    }, milliseconds)
  })

  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer)
  })
}

const echoRenderer = 'export default data => `<svg>${data.title}</svg>`\n'

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'og-worker-pool-'))
})

afterEach(async () => {
  await Promise.all(pools.splice(0).map(pool => pool.close()))

  await rm(root, { force: true, recursive: true })
})

describe('OgWorkerPool worker exits', () => {
  test('rejects the job when the renderer exits the worker with code 0', async () => {
    const module = await writeModule('exit.mjs', 'export default () => { process.exit(0) }\n')
    const pool = createPool({ exportName: 'default', module })

    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      'OG renderer worker exited unexpectedly with code 0. ' +
        'The renderer or a library it uses may have called process.exit().'
    )

    // The only worker is gone, so later jobs must fail instead of waiting for it.
    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      /^OG renderer worker pool stopped after a worker failed: OG renderer worker exited unexpectedly with code 0\./
    )
  })

  test('rejects later jobs when an idle worker exits', async () => {
    const module = await writeModule(
      'late-exit.mjs',
      `export default data => {
  if (data.exit) setTimeout(() => process.exit(0), 0)

  return '<svg/>'
}
`
    )

    const pool = createPool({ exportName: 'default', module })

    await expect(settled(pool.render({ exit: true }, context()))).resolves.toBe('<svg/>')

    await new Promise(resolve => setTimeout(resolve, 100))

    await expect(settled(pool.render({}, context()))).rejects.toThrow(/exited unexpectedly with code 0/)
  })

  test('turns a non-Error worker crash into an error for the active and queued jobs', async () => {
    const module = await writeModule(
      'crash-value.mjs',
      "export default () => { setImmediate(() => { throw 'renderer crashed' }); return new Promise(() => {}) }\n"
    )
    const pool = createPool({ exportName: 'default', module })

    await Promise.all([
      expect(settled(pool.render({}, context()))).rejects.toThrow('renderer crashed'),
      expect(settled(pool.render({}, context()))).rejects.toThrow(/worker failed: renderer crashed/)
    ])
  })

  test('reports a renderer crash and stops accepting jobs', async () => {
    const module = await writeModule(
      'crash.mjs',
      `export default data => {
  setTimeout(() => { throw new Error('late failure') }, 0)

  return new Promise(() => {})
}
`
    )

    const pool = createPool({ exportName: 'default', module }, 2)

    // Attach every expectation first: jobs settle in whichever order the workers fail.
    await Promise.all([
      expect(settled(pool.render({ title: 'One' }, context()))).rejects.toThrow('late failure'),
      expect(settled(pool.render({ title: 'Two' }, context()))).rejects.toThrow('late failure'),
      expect(settled(pool.render({ title: 'Three' }, context()))).rejects.toThrow(
        'OG renderer worker pool stopped after a worker failed: late failure'
      )
    ])

    await expect(settled(pool.render({}, context()))).rejects.toThrow(/stopped after a worker failed/)
  })
})

describe('OgWorkerPool job handoff', () => {
  test('rejects card data that cannot be cloned and keeps the worker available', async () => {
    const module = await writeModule('echo.mjs', echoRenderer)
    const pool = createPool({ exportName: 'default', module })

    await expect(settled(pool.render({ title: 'x', url: new URL('https://example.com') }, context()))).rejects.toThrow(
      'Unable to send card data to the OG renderer worker: Cannot clone object of unsupported type. ' +
        'Worker renderers receive a structured clone of card data, ' +
        'so use plain values instead of functions, URL objects or other values that cannot be cloned.'
    )

    await expect(settled(pool.render({ title: 'Next' }, context()))).resolves.toBe('<svg>Next</svg>')
  })

  test('rejects a queued job whose data cannot be cloned without stalling the queue', async () => {
    const module = await writeModule('echo.mjs', echoRenderer)
    const pool = createPool({ exportName: 'default', module })

    // The second job is sent from the worker's message handler, after the first one finishes.
    await Promise.all([
      expect(settled(pool.render({ title: 'One' }, context()))).resolves.toBe('<svg>One</svg>'),
      expect(settled(pool.render({ format: () => 'Two', title: 'Two' }, context()))).rejects.toThrow(
        /^Unable to send card data to the OG renderer worker: .* could not be cloned\./
      ),
      expect(settled(pool.render({ title: 'Three' }, context()))).resolves.toBe('<svg>Three</svg>')
    ])
  })

  test('rejects active and queued jobs on close and refuses jobs afterwards', async () => {
    const module = await writeModule(
      'slow.mjs',
      `export default () => new Promise(resolve => {
  setTimeout(() => resolve('<svg/>'), 10_000)
})
`
    )

    const pool = createPool({ exportName: 'default', module })
    const cancelled = 'The OG renderer worker pool closed before the card finished rendering.'

    // The first job is active and the second is queued. close() rejects both before it resolves.
    const jobs = Promise.all([
      expect(settled(pool.render({}, context()))).rejects.toThrow(cancelled),
      expect(settled(pool.render({}, context()))).rejects.toThrow(cancelled)
    ])

    await pool.close()

    await jobs

    await expect(settled(pool.render({}, context()))).rejects.toThrow('The OG renderer worker pool is closed.')

    await expect(pool.close()).resolves.toBeUndefined()
  })
})

describe('worker runtime renderer factories', () => {
  // Mirrors the Satori factory, which reads its options only when a card renders.
  const factorySource = 'export default options => () => options.template()\n'

  const optionsSource = `export const options = { template: () => '<svg/>' }
export const helper = 1
`

  test('names the module when it has no default export for the factory', async () => {
    const factoryModule = await writeModule('factory.mjs', factorySource)
    const module = await writeModule('options.mjs', optionsSource)
    const pool = createPool({ exportName: 'default', factoryModule, module })

    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      `Worker renderer module ${module} has no default export. Its exports are: helper, options. ` +
        'Export the renderer options as default, or set exportName to the export that holds them.'
    )
  })

  test('names the export when exportName does not exist', async () => {
    const factoryModule = await writeModule('factory.mjs', factorySource)
    const module = await writeModule('options.mjs', optionsSource)
    const pool = createPool({ exportName: 'settings', factoryModule, module })

    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      `Worker renderer module ${module} has no export named "settings". Its exports are: helper, options.`
    )
  })

  test('loads the options from the configured export', async () => {
    const factoryModule = await writeModule('factory.mjs', factorySource)
    const module = await writeModule('options.mjs', optionsSource)
    const pool = createPool({ exportName: 'options', factoryModule, module })

    await expect(settled(pool.render({}, context()))).resolves.toBe('<svg/>')
  })

  test('adds the module and export to factory errors', async () => {
    const factoryModule = await writeModule(
      'factory.mjs',
      `export default () => {
  throw new TypeError('Options need a template.')
}
`
    )

    const module = await writeModule('options.mjs', 'export default {}\n')
    const pool = createPool({ exportName: 'default', factoryModule, module })

    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      `Worker renderer module ${module} could not create a renderer from its default export: Options need a template.`
    )
  })

  test('still names the module when a plain renderer export is missing', async () => {
    const module = await writeModule('renderer.mjs', 'export const render = () => "<svg/>"\n')
    const pool = createPool({ exportName: 'default', module })

    await expect(settled(pool.render({}, context()))).rejects.toThrow(
      `Worker renderer module ${module} has no default export. Its exports are: render.`
    )
  })
})

describe('Satori worker factory', () => {
  test.each([
    ['undefined', undefined],
    ['a renderer function', () => '<svg/>'],
    ['options without a template', { satori: { fonts: [] } }],
    ['options without satori settings', { template: () => '<svg/>' }]
  ])('rejects %s', (_label, options) => {
    expect(() => satoriWorkerFactory(options)).toThrow(
      'Satori worker renderer options must be an object with a template function and satori options.'
    )
  })

  test('creates a renderer from valid options', () => {
    const renderer = satoriWorkerFactory({
      satori: { fonts: [] },
      template: () => ({ props: {}, type: 'div' })
    })

    expect(renderer).toBeTypeOf('function')
  })
})
