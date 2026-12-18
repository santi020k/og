import { createElement, Fragment, type ReactElement } from 'react'

import type { MetadataTag, PageMetadata, SiteMetadataOptions } from './metadata.js'
import { createJsonLd, type JsonLdDocument, selectJsonLd, serializeJsonLd } from './metadata-jsonld.js'
import { type HeadTagOptions, selectHeadTags } from './metadata-select.js'

export interface MetadataHeadProps extends HeadTagOptions {
  page: PageMetadata
  site: SiteMetadataOptions
}

const element = (tag: MetadataTag, index: number): ReactElement => {
  const key = `${tag.tag}-${index}`

  if (tag.tag === 'title') return createElement('title', { key }, tag.content)

  if (tag.tag === 'link') {
    const { href, hreflang, rel, sizes, type } = tag

    return createElement('link', { href, hrefLang: hreflang, key, rel, sizes, type })
  }

  const { content, media, name, property } = tag

  return createElement('meta', { content, key, media, name, property })
}

const script = (document: JsonLdDocument): ReactElement =>
  createElement('script', {
    dangerouslySetInnerHTML: { __html: serializeJsonLd(document) },
    key: 'json-ld',
    type: 'application/ld+json'
  })

/**
 * Render a page's metadata from any React 19 component. React moves the tags into the document head.
 * Social apps don't run JavaScript, so render the page on the server or prerender it.
 */
export const MetadataHead = ({ page, site, ...options }: MetadataHeadProps): ReactElement => {
  const jsonLd = selectJsonLd(page, site, options)
  const tags = selectHeadTags(page, site, options).map(element)

  return createElement(Fragment, null, ...tags, ...(jsonLd ? [script(jsonLd)] : []))
}

export interface JsonLdProps {
  page: PageMetadata
  site: SiteMetadataOptions
}

/** Render a page's JSON-LD on its own, for example in a Next.js page next to toNextMetadata(). */
export const JsonLd = ({ page, site }: JsonLdProps): ReactElement => script(createJsonLd(page, site))

export type { HeadTagOptions } from './metadata-select.js'
