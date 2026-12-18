import type { MetadataLinkTag, PageMetadata, SiteMetadataOptions } from './metadata.js'
import { selectJsonLd, serializeJsonLd } from './metadata-jsonld.js'
import { type HeadTagOptions, selectHeadTags } from './metadata-select.js'

/** Name and property tags are separate variants in Unhead's types. */
export type UnheadMeta = { content: string; media?: string; name: string } | { content: string; property: string }

// Unhead's link types accept extra data-* attributes, which only object type aliases satisfy.
type IconLink<Rel extends 'apple-touch-icon' | 'icon'> = Pick<MetadataLinkTag, 'href' | 'sizes' | 'type'> & { rel: Rel }

/** Links typed by relation, matching the variants Unhead's useHead() accepts. */
export type UnheadLink =
  | IconLink<'apple-touch-icon'>
  | IconLink<'icon'>
  | { href: string; hreflang: string; rel: 'alternate' }
  | { href: string; rel: 'canonical' }
  | { href: string; rel: 'manifest' }

// The JSON is already escaped for a script element, so Unhead writes it as it is.
export type UnheadJsonLdScript = Record<'innerHTML', string> & { type: 'application/ld+json' }

/** The input accepted by useHead() in Vue and Nuxt, and by head.push() in Unhead. */
export interface UnheadInput {
  link: UnheadLink[]
  meta: UnheadMeta[]
  /** The page's JSON-LD, when the site or page enables it. */
  script?: UnheadJsonLdScript[]
  title?: string
}

const toLink = (tag: MetadataLinkTag): UnheadLink[] => {
  const { href, hreflang, rel, sizes, type } = tag

  if (rel === 'alternate') return hreflang ? [{ href, hreflang, rel }] : []

  if (rel === 'canonical' || rel === 'manifest') return [{ href, rel }]

  const attributes = { href, ...(sizes ? { sizes } : {}), ...(type ? { type } : {}) }

  return [rel === 'icon' ? { ...attributes, rel } : { ...attributes, rel }]
}

/** Convert a page definition into Unhead input for Vue, Nuxt, and other Unhead integrations. */
export const toUnhead = (page: PageMetadata, site: SiteMetadataOptions, options: HeadTagOptions = {}): UnheadInput => {
  const tags = selectHeadTags(page, site, options)
  const title = tags.find(tag => tag.tag === 'title')?.content
  const jsonLd = selectJsonLd(page, site, options)

  return {
    link: tags.flatMap(tag => (tag.tag === 'link' ? toLink(tag) : [])),
    meta: tags.flatMap((tag): UnheadMeta[] => {
      if (tag.tag !== 'meta') return []

      const { content, media, name, property } = tag

      if (property) return [{ content, property }]

      return name ? [{ content, name, ...(media ? { media } : {}) }] : []
    }),
    ...(jsonLd ? { script: [{ innerHTML: serializeJsonLd(jsonLd), type: 'application/ld+json' as const }] } : {}),
    ...(title === undefined ? {} : { title })
  }
}

export type { HeadTagOptions } from './metadata-select.js'
