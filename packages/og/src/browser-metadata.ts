import type { SiteIcon } from './browser-tags.js'
import { meta, metaValues, type ParsedHtml } from './html.js'

/** Head tags that browsers use outside the page content. */
export interface BrowserMetadata {
  appleIcons: readonly SiteIcon[]
  /** The document base that relative links resolve against. */
  base?: string
  charset?: string
  icons: readonly SiteIcon[]
  manifest?: string
  themeColors: readonly string[]
  viewport?: string
}

const appleIconNames = ['apple-touch-icon', 'apple-touch-icon-precomposed']

const charset = (parsed: ParsedHtml): string | undefined => {
  const declared = parsed.metaTags.find(tag => tag.charset)?.charset

  if (declared) return declared

  const legacy = parsed.metaTags.find(tag => tag['http-equiv']?.toLowerCase() === 'content-type')?.content

  return /charset=\s*["']?([^\s"';]+)/iu.exec(legacy ?? '')?.[1]
}

export const browserMetadata = (parsed: ParsedHtml): BrowserMetadata => {
  const linked = (names: readonly string[]): SiteIcon[] =>
    parsed.links.flatMap(link => {
      const relationships = link.rel?.toLowerCase().split(/\s+/u) ?? []

      if (!link.href || !names.some(name => relationships.includes(name))) return []

      return [
        {
          href: link.href,
          ...(link.sizes ? { sizes: link.sizes } : {}),
          ...(link.type ? { type: link.type } : {})
        }
      ]
    })

  const declaredCharset = charset(parsed)
  const manifest = linked(['manifest'])[0]?.href
  const viewport = meta(parsed, 'viewport')

  return {
    appleIcons: linked(appleIconNames),
    ...(parsed.base ? { base: parsed.base } : {}),
    ...(declaredCharset ? { charset: declaredCharset } : {}),
    icons: linked(['icon']),
    ...(manifest ? { manifest } : {}),
    themeColors: metaValues(parsed, 'theme-color').filter(Boolean),
    ...(viewport ? { viewport } : {})
  }
}
