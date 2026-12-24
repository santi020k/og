import { readFile, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'

import { mapConcurrent } from './concurrency.js'
import { fileExists } from './files.js'
import { hashBuffer } from './hash.js'
import type { OgManifestEntry } from './manifest.js'
import type { GenerateOptions } from './types.js'

export interface ObsoleteOutput {
  entry: OgManifestEntry
  key: string
  outputPath: string
}

/** Refuse to clean through a symbolic link that leads into active outputs or out of the project. */
export const assertCleanable = async (obsolete: readonly ObsoleteOutput[], root: string): Promise<void> => {
  if (obsolete.length === 0) return

  const physicalRoot = await realpath(root)

  for (const { key, outputPath } of obsolete) {
    const parent = path.dirname(outputPath)

    // A retired directory may now link to an active output tree or outside the project.
    if (
      (await fileExists(parent)) &&
      path.relative(physicalRoot, await realpath(parent)) !== path.relative(root, parent)
    ) {
      throw new Error(`Refusing to clean tracked output through a symbolic link: ${key}`)
    }
  }
}

const identifyFile = async (filePath: string): Promise<{ id: string; regular: boolean } | undefined> => {
  if (!(await fileExists(filePath))) return undefined

  const details = await stat(filePath, { bigint: true })

  return { id: `${details.dev}:${details.ino}`, regular: details.isFile() }
}

/**
 * Remove outputs that the cache manifest tracks and the config no longer produces. Files another tool changed, and
 * files that are still inputs or outputs under another path, stay.
 */
export const cleanTrackedOutputs = async (
  obsolete: readonly ObsoleteOutput[],
  protectedPaths: ReadonlySet<string>,
  root: string,
  options: GenerateOptions
): Promise<string[]> => {
  if (obsolete.length === 0) return []

  await assertCleanable(obsolete, root)

  // Links, or spellings on a filesystem that ignores case, can give one file several paths.
  const files = await mapConcurrent([...protectedPaths], 16, identifyFile)
  const protectedFiles = new Set(files.map(file => file?.id))
  const cleaned: string[] = []

  for (const { entry, key, outputPath } of obsolete) {
    const file = await identifyFile(outputPath)

    if (file) {
      if (!file.regular || protectedFiles.has(file.id)) continue

      // Another tool may have replaced the file since it was generated. Remove only our own bytes.
      if (entry.digest && hashBuffer(await readFile(outputPath)) !== entry.digest) continue

      await rm(outputPath, { force: true })
    }

    cleaned.push(key)

    options.onEvent?.({ output: key, type: 'clean' })
  }

  return cleaned
}
