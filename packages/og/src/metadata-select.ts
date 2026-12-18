import { createMetaTags, type MetadataTag, type PageMetadata, type SiteMetadataOptions } from './metadata.js'

export interface HeadTagOptions {
  /** Additional descriptors appended after generated metadata. */
  extra?: readonly MetadataTag[]
  /** Keep only title, description, robots, icons, and browser tags for noindex pages. */
  noindexPolicy?: 'all' | 'minimal'
  /** Project-specific policy hook applied before extra descriptors are appended. */
  transform?: (tags: readonly MetadataTag[]) => readonly MetadataTag[]
}

const minimalNames = new Set(['color-scheme', 'description', 'robots', 'theme-color'])
const minimalLinks = new Set(['apple-touch-icon', 'icon', 'manifest'])

/** Create the head descriptors a framework component renders, applying the shared component options. */
export const selectHeadTags = (
  page: PageMetadata,
  site: SiteMetadataOptions,
  { extra = [], noindexPolicy = 'all', transform }: HeadTagOptions = {}
): readonly MetadataTag[] => {
  const generated = createMetaTags(page, site)

  const selected =
    noindexPolicy === 'minimal' && page.robots?.index === false
      ? generated.filter(
          tag =>
            tag.tag === 'title' ||
            (tag.tag === 'meta' && minimalNames.has(tag.name ?? '')) ||
            (tag.tag === 'link' && minimalLinks.has(tag.rel))
        )
      : generated

  return [...(transform?.(selected) ?? selected), ...extra]
}
