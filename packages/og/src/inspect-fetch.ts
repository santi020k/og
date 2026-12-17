import type { InspectUrlOptions } from './inspect-types.js'

/** The request settings that every inspection fetch needs. */
export type InspectFetchOptions = Required<Pick<InspectUrlOptions, 'fetcher' | 'maxRedirects'>> &
  Pick<InspectUrlOptions, 'authorizeUrl'>

export const resolveUrl = (value: string | undefined, base: string): string | undefined => {
  if (!value) return undefined

  try {
    return new URL(value, base).href
  } catch {
    return undefined
  }
}

export const normalizeInputUrl = (input: string | URL): URL => {
  const source = input instanceof URL ? input.href : input.trim()
  const local = /^(?:localhost|127(?:\.\d+){3}|\[?::1\]?)(?::|\/|$)/iu.test(source)
  const withProtocol = /^[a-z][a-z\d+.-]*:\/\//iu.test(source) ? source : `${local ? 'http' : 'https'}://${source}`
  const url = new URL(withProtocol)

  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS URLs can be inspected.')

  if (url.username || url.password) throw new Error('URLs containing credentials cannot be inspected.')

  return url
}

export const readLimited = async (response: Response, limit: number): Promise<Uint8Array> => {
  const declared = Number(response.headers.get('content-length'))

  if (Number.isFinite(declared) && declared > limit) {
    throw new Error(`Response exceeds the ${limit} byte limit.`)
  }

  if (!response.body) return new Uint8Array(await response.arrayBuffer())

  const reader: ReadableStreamDefaultReader<unknown> = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  let reading = true

  while (reading) {
    const { done, value } = await reader.read()

    if (done) {
      reading = false

      continue
    }

    if (!(value instanceof Uint8Array)) throw new Error('Response body returned a non-binary chunk.')

    length += value.byteLength

    if (length > limit) {
      await reader.cancel()

      throw new Error(`Response exceeds the ${limit} byte limit.`)
    }

    chunks.push(value)
  }

  const result = new Uint8Array(length)
  let offset = 0

  for (const chunk of chunks) {
    result.set(chunk, offset)

    offset += chunk.byteLength
  }

  return result
}

export const fetchWithRedirects = async (
  input: URL,
  options: InspectFetchOptions,
  signal: AbortSignal,
  accept = 'text/html,application/xhtml+xml'
): Promise<{ redirects: string[], response: Response, url: URL }> => {
  let url = input
  const redirects: string[] = []

  for (let index = 0; index <= options.maxRedirects; index += 1) {
    await options.authorizeUrl?.(url)

    const response = await options.fetcher(url, {
      headers: {
        accept,
        'user-agent': '@santi020k/og metadata inspector'
      },
      redirect: 'manual',
      signal
    })

    if (![301, 302, 303, 307, 308].includes(response.status)) return { redirects, response, url }

    const location = response.headers.get('location')

    if (!location) throw new Error(`Redirect from ${url.href} has no location header.`)

    if (index === options.maxRedirects) throw new Error(`More than ${options.maxRedirects} redirects.`)

    url = new URL(location, url)

    redirects.push(url.href)
  }

  throw new Error('Redirect limit exceeded.')
}
