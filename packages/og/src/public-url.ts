const ipv4IsPrivate = (value: string): boolean => {
  const parts = value.split('.').map(Number)

  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false

  const [first = 0, second = 0, third = 0] = parts

  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && ((second === 0 && [0, 2].includes(third)) || second === 168)) ||
    (first === 198 && (second === 18 || second === 19 || (second === 51 && third === 100))) ||
    (first === 203 && second === 0 && third === 113)
  )
}

const ipv6IsPrivate = (value: string): boolean => {
  if (!value.includes(':')) return false

  const sections = value.split('::')

  if (sections.length > 2) return true

  const left = sections[0]?.split(':').filter(Boolean) ?? []
  const right = sections[1]?.split(':').filter(Boolean) ?? []
  const missing = 8 - left.length - right.length

  if (missing < 0 || (sections.length === 1 && missing !== 0)) return true

  const expanded = [...left, ...Array.from({ length: missing }, () => '0'), ...right]

  if (expanded.length !== 8 || expanded.some(section => !/^[\da-f]{1,4}$/iu.test(section))) return true

  const numeric = expanded.reduce((result, section) => (result << 16n) | BigInt(`0x${section}`), 0n)
  const globalPrefix = numeric >> 125n
  const documentation = numeric >> 96n

  return globalPrefix !== 1n || documentation === 0x20010db8n
}

/** Reject obvious local hostnames and literal private addresses before applying DNS-aware policy. */
export const assertPublicInspectionUrl = (url: URL): void => {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS URLs are allowed.')

  if (url.username || url.password) throw new Error('URLs containing credentials are not allowed.')

  // A trailing dot names the DNS root, so "localhost." is still the local machine.
  const hostname = url.hostname.replace(/^\[|\]$|\.$/gu, '').toLowerCase()

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa')
  ) {
    throw new Error('Local and private hostnames can only be inspected with the CLI.')
  }

  if (ipv4IsPrivate(hostname) || ipv6IsPrivate(hostname)) {
    throw new Error('Private and reserved addresses can only be inspected with the CLI.')
  }
}
