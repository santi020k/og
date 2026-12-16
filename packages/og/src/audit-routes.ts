import path from 'node:path'

const decodePath = (pathname: string): string => {
  try {
    return decodeURI(pathname)
  } catch {
    // A built folder can contain a literal percent sign that is not a valid escape.
    return pathname
  }
}

/** Compare built folders and published URLs in one form, whether or not the URL is percent-encoded. */
export const normalizeRoute = (value: string): string => {
  const pathname = decodePath(value.split(/[?#]/u)[0] ?? '/')

  if (pathname === '/') return pathname

  return pathname.endsWith('/') || path.posix.extname(pathname) ? pathname : `${pathname}/`
}
