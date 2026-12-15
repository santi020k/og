import { readFile } from 'node:fs/promises'

import { describe, expect, test } from 'vitest'

import { rasters, vectors } from './brand.mjs'

const asset = (name: string) => new URL(`../public/${name}`, import.meta.url)

describe('website branding', () => {
  test.each(Object.entries(vectors))('%s matches the shared artwork', async (file, svg) => {
    expect(await readFile(asset(file), 'utf8')).toBe(svg)
  })

  test.each(rasters)('$file has the expected pixel dimensions', async ({ file, size }) => {
    const png = await readFile(asset(file))

    // The first PNG chunk (IHDR) contains the big-endian width and height.
    expect(png.toString('ascii', 12, 16)).toBe('IHDR')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size])
  })
})
