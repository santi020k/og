import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import og, { type OgAstroOptions } from '../src/astro-integration.js'

let root: string
const messages: string[] = []

const logger = {
  error: (message: string) => messages.push(`error ${message}`),
  info: (message: string) => messages.push(`info ${message}`),
  warn: (message: string) => messages.push(`warn ${message}`)
}

const build = async (options?: OgAstroOptions, command = 'build') => {
  const { hooks } = og(options)

  await hooks['astro:config:setup']({
    command,
    config: { root: pathToFileURL(`${root}/`), site: 'https://example.com' },
    logger
  })

  await hooks['astro:build:done']({ dir: pathToFileURL(`${root}/dist/`), logger })
}

const page = (head: string) =>
  mkdir(path.join(root, 'dist'), { recursive: true }).then(() =>
    writeFile(
      path.join(root, 'dist/index.html'),
      `<!doctype html><html lang="en"><head>${head}</head><body><h1>Home</h1></body></html>`
    )
  )

const complete = `<title>Home</title><meta name="description" content="A home page.">
  <meta name="robots" content="noindex">`

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'santi-og-astro-'))

  messages.length = 0
})

afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

describe('Astro integration', () => {
  test('generates before the build and passes a clean audit', async () => {
    await writeFile(
      path.join(root, 'og.config.mjs'),
      `export default {
      cards: [{ data: 'Home', output: 'home.svg' }],
      renderer: title => '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><title>' + title + '</title></svg>'
    }`
    )

    await page(complete)

    await build()

    expect(await readFile(path.join(root, 'public/og/home.svg'), 'utf8')).toContain('<title>Home</title>')

    expect(messages).toEqual([
      'info Generated 1 and kept 0 image(s).',
      'info Audited 1 page(s): 0 error(s), 0 warning(s).'
    ])
  })

  test('fails the build when the audit finds errors and reads the audit config', async () => {
    await page('<title>Home</title>')

    await expect(build()).rejects.toThrow(/Audited 1 page\(s\): 17 error/u)

    expect(messages).toEqual(expect.arrayContaining(['error / [missing-description] Missing meta description.']))

    await page(complete)

    await writeFile(
      path.join(root, 'og.audit.config.mjs'),
      'export default { failOnWarnings: true, maxTitleLength: 2 }'
    )

    await expect(build({ audit: { launch: true } })).rejects.toThrow('error(s)')

    await expect(build({ audit: false })).resolves.toBeUndefined()
  })

  test('takes audit limits as typed options', async () => {
    await page(complete)

    await expect(build({ audit: { maxImageBytes: 0 } })).rejects.toThrow('maxImageBytes must be a positive integer: 0')

    await expect(build({ audit: { maxImageBytes: 1_000_000, requireUniqueImages: true } })).resolves.toBeUndefined()
  })

  test('only requires a generation config that was asked for', async () => {
    await page(complete)

    await expect(build({ generate: 'missing.config.mjs' })).rejects.toThrow('missing.config.mjs')

    await expect(build({ generate: true })).rejects.toThrow('No OG config found')

    await build({ audit: false }, 'sync')

    expect(messages).toEqual([])
  })
})
