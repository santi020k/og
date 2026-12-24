import type { MetadataTag } from './metadata.js'
import { type JsonLdDocument, serializeJsonLd } from './metadata-jsonld.js'

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

/** Render portable metadata descriptors as safe HTML for templates or static sites. */
export const renderMetaTags = (tags: readonly MetadataTag[]): string =>
  tags
    .map(tag => {
      if (tag.tag === 'title') return `<title>${escapeHtml(tag.content)}</title>`

      if (tag.tag === 'link') {
        const hreflang = tag.hreflang ? ` hreflang="${escapeHtml(tag.hreflang)}"` : ''
        const sizes = tag.sizes ? ` sizes="${escapeHtml(tag.sizes)}"` : ''
        const type = tag.type ? ` type="${escapeHtml(tag.type)}"` : ''

        return `<link rel="${tag.rel}"${hreflang} href="${escapeHtml(tag.href)}"${sizes}${type}>`
      }

      const key = tag.property ? `property="${escapeHtml(tag.property)}"` : `name="${escapeHtml(tag.name ?? '')}"`
      const media = tag.media ? ` media="${escapeHtml(tag.media)}"` : ''

      return `<meta ${key} content="${escapeHtml(tag.content)}"${media}>`
    })
    .join('\n')

/** Render JSON-LD as a script element for templates or static sites. */
export const renderJsonLdScript = (document: JsonLdDocument): string =>
  `<script type="application/ld+json">${serializeJsonLd(document)}</script>`
