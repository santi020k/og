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

/**
 * The route an HTML file publishes, from its path inside the site:
 * index.html is /, about/index.html is /about/ and about.html is /about.html.
 */
export const htmlPathRoute = (relative: string): string => {
  const route = `/${relative.split('\\').join('/').replace(/^\/+/u, '')}`

  return route.endsWith('/index.html') ? route.slice(0, -'index.html'.length) : route
}

/** The route a built HTML file publishes: index.html is /, about/index.html is /about/. */
export const htmlFileRoute = (file: string, directory: string): string => (
  htmlPathRoute(path.relative(directory, file).split(path.sep).join('/'))
)
