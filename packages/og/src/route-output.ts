// Shared by browser code through the metadata helpers, so this module must not import Node.js APIs.

export interface PathCardOptions {
  directory?: string
  /** Opt in to escaping the root name, segment separators and literal tildes. */
  encoding?: 'escaped' | 'legacy'
  extension?: string
}

const escapeSegment = (segment: string): string => {
  let decoded = segment

  try {
    decoded = decodeURIComponent(segment)
  } catch {
    // A literal percent sign in a raw segment need not start a valid escape.
  }

  // Decode per segment so an encoded slash cannot change the route hierarchy.
  return encodeURIComponent(decoded).replaceAll('~', '~7E').replaceAll('-', '~2D').replaceAll('%', '~')
}

/** Convert a URL pathname into a deterministic, filesystem-safe output name. */
export const pathnameOutput = (pathname: string, options: PathCardOptions = {}): string => {
  const extension = options.extension?.replace(/^\./u, '') ?? 'webp'
  const segments = pathname.replace(/^\/+|\/+$/gu, '').split('/')
  const escaped = options.encoding === 'escaped'

  const stem = escaped
    ? segments.map(escapeSegment).join('--')
    : segments
        .filter(Boolean)
        .map(segment => encodeURIComponent(segment).replaceAll('%', '~'))
        .join('--')

  // A tilde can only precede a hex escape in a segment, so "~index" is reserved for /index.
  const filename = escaped && stem === 'index' ? '~index' : stem || 'index'
  const directory = options.directory?.replace(/^\/+|\/+$/gu, '')

  return [directory, `${filename}.${extension}`].filter(Boolean).join('/')
}
