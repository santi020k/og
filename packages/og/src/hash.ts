import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const notScalar = Symbol('not-scalar')

const canonicalizeScalar = (value: unknown): string | typeof notScalar => {
  if (value === null) return 'null'

  if (typeof value === 'bigint') return JSON.stringify(`${value.toString()}n`)

  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return JSON.stringify(value)
  }

  if (typeof value === 'undefined') return 'undefined'

  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError(`Cannot fingerprint ${typeof value} values. Use serializable card data.`)
  }

  return notScalar
}

const canonicalize = (value: unknown, seen: Set<object>): string => {
  const scalar = canonicalizeScalar(value)

  if (scalar !== notScalar) return scalar

  if (typeof value !== 'object' || value === null) throw new TypeError('Unsupported cache value.')

  if (seen.has(value)) throw new TypeError('Cannot fingerprint circular card data.')

  seen.add(value)

  try {
    if (Array.isArray(value)) {
      return `[${value.map(item => canonicalize(item, seen)).join(',')}]`
    }

    if (value instanceof Date) return JSON.stringify(value.toISOString())

    if (value instanceof Uint8Array) {
      return JSON.stringify(Buffer.from(value).toString('base64'))
    }

    const record = value as Record<string, unknown>

    const entries = Object.keys(record)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonicalize(record[key], seen)}`)

    return `{${entries.join(',')}}`
  } finally {
    seen.delete(value)
  }
}

export const stableStringify = (value: unknown): string => canonicalize(value, new Set())

const sourceIdentity = (sourcePath: string, root: string): string => {
  const relative = path.relative(root, sourcePath)
  const outsideRoot = relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)

  // Files outside the chosen identity root retain their absolute identity.
  return outsideRoot
    ? `external:${sourcePath.split(path.sep).join('/')}`
    : `project:${relative.split(path.sep).join('/')}`
}

export const hashBuffer = (value: Buffer | string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex')

export type Fingerprint = (values: readonly unknown[], sourcePaths: readonly string[]) => Promise<string>

/** Share in-flight reads and retain only their digests for the duration of one generation. */
export const createFingerprint = (root: string, sourceRoot: string): Fingerprint => {
  const identityRoot = path.resolve(root, sourceRoot)
  const digests = new Map<string, Promise<string>>()

  return async (values, sourcePaths) => {
    const hash = createHash('sha256')

    for (const value of values) hash.update(stableStringify(value)).update('\0')

    const sources = [...new Set(sourcePaths.map(sourcePath => path.resolve(root, sourcePath)))]
      .map(sourcePath => ({ identity: sourceIdentity(sourcePath, identityRoot), sourcePath }))
      .sort((left, right) => {
        if (left.identity < right.identity) return -1

        return left.identity > right.identity ? 1 : 0
      })

    for (const { identity, sourcePath } of sources) {
      let digest = digests.get(sourcePath)

      if (!digest) {
        digest = readFile(sourcePath).then(hashBuffer)

        digests.set(sourcePath, digest)
      }

      hash
        .update(identity)
        .update('\0')
        .update(await digest)
        .update('\0')
    }

    return hash.digest('hex')
  }
}
