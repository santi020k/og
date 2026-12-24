const namedEntities: Readonly<Record<string, string>> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' }

const decodeEntity = (entity: string, name: string): string => {
  if (!name.startsWith('#')) return namedEntities[name] ?? entity

  const hex = name.startsWith('#x') || name.startsWith('#X')
  const codePoint = hex ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
  const valid = Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10_ff_ff

  return valid ? String.fromCodePoint(codePoint) : entity
}

/** The text of one XML element. CDATA sections stay as written, and each entity is decoded once. */
const xmlText = (value: string): string =>
  value
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/u)
    .map(part =>
      part.startsWith('<![CDATA[')
        ? part.slice('<![CDATA['.length, -']]>'.length)
        : part.replaceAll(/&(#\d+|#x[\da-f]+|[a-z]+);/giu, decodeEntity)
    )
    .join('')
    .trim()

export interface SitemapXml {
  /** A sitemap index, whose locations are other sitemaps. */
  index: boolean
  /** Every `<loc>` value, decoded. */
  locations: string[]
}

/** Read the locations of a sitemap or sitemap index. */
export const parseSitemapXml = (xml: string): SitemapXml => {
  // Comments may hold retired routes, so they are not part of the sitemap.
  const contents = xml.replaceAll(/<!--[\s\S]*?-->/gu, '')

  return {
    index: /<sitemapindex[\s>]/iu.test(contents),
    locations: [...contents.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc>/giu)].map(([, value = '']) => xmlText(value))
  }
}
