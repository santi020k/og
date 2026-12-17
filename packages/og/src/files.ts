import { access } from 'node:fs/promises'

/**
 * Whether a path exists. A missing file is false, and so is a path whose parent folder is now a file. Other
 * errors, such as a denied permission, still throw.
 */
export const fileExists = async (filePath: string): Promise<boolean> => {
  try {
    await access(filePath)

    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false

    throw error
  }
}
