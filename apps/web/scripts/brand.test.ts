import { readFile } from 'node:fs/promises'

import { describe, expect, test } from 'vitest'

import { vectors } from './brand.mjs'

const asset = (name: string) => new URL(`../public/${name}`, import.meta.url)

describe('website branding', () => {
  test.each(Object.entries(vectors))('%s matches the shared artwork', async (file, svg) => {
    expect(await readFile(asset(file), 'utf8')).toBe(svg)
  })
})
