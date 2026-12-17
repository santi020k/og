import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { generate } from './generate.js'
import { comparePixels, details, type OgImageDetails, type PixelDifference } from './image-diff.js'
import { readManifest } from './manifest.js'
import { resolveInside } from './paths.js'
import type { GenerateOptions, OgConfig } from './types.js'

export type { OgImageDetails } from './image-diff.js'

export interface OgComparison {
  actual: OgImageDetails
  expected?: OgImageDetails
  output: string
  pixelDifference?: PixelDifference
  status: 'changed' | 'identical' | 'missing'
}

/** Compare rendered cards and assets with the current files. Icons have no pixel comparison. */
export const compare = async <T>(
  config: OgConfig<T>,
  options: Pick<GenerateOptions, 'concurrency' | 'configFingerprint'> = {}
): Promise<OgComparison[]> => {
  const stagingDirectory = await mkdtemp(path.join(tmpdir(), 'santi-og-compare-'))
  const root = path.resolve(config.root ?? process.cwd())

  try {
    const { icons: _icons, ...cards } = config

    await generate(cards, { ...options, force: true, stagingDirectory })

    const manifest = await readManifest(path.join(stagingDirectory, '.og-cache.json'))
    const comparisons: OgComparison[] = []

    for (const [output, entry] of Object.entries(manifest.entries)) {
      const actualPath = entry.directory ?
        path.join(stagingDirectory, 'named', entry.directory, entry.output ?? output) :
        path.join(stagingDirectory, 'default', entry.output ?? output)

      const outputDirectory = entry.directory ? config.outputDirectories?.[entry.directory] : config.outputDirectory

      const expectedDirectory = resolveInside(
        root,
        outputDirectory ?? 'public/og',
        entry.directory ? `outputDirectories.${entry.directory}` : 'outputDirectory'
      )

      const expectedPath = resolveInside(expectedDirectory, entry.output ?? output, `output ${output}`)
      const actual = await readFile(actualPath)
      const actualDetails = await details(actual)

      try {
        const expected = await readFile(expectedPath)
        const expectedDetails = await details(expected)
        const pixelDifference = await comparePixels(expected, actual, expectedDetails, actualDetails)
        const identical = expected.equals(actual)

        comparisons.push({
          actual: actualDetails,
          expected: expectedDetails,
          output,
          ...(pixelDifference ? { pixelDifference } : {}),
          status: identical ? 'identical' : 'changed'
        })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error

        comparisons.push({ actual: actualDetails, output, status: 'missing' })
      }
    }

    return comparisons
  } finally {
    await rm(stagingDirectory, { force: true, recursive: true })
  }
}
