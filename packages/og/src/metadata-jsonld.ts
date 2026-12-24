import {
  type PageMetadata,
  type ResolvedPageMetadata,
  resolvePageMetadata,
  type SiteMetadataOptions,
  type SitePublisherMetadata
} from './metadata.js'
import { assertText, httpUrl, isoDateString } from './metadata-values.js'
import {
  articleSchema,
  breadcrumbSchema,
  composeJsonLd,
  imageObjectSchema,
  type JsonLdDocument,
  type JsonLdNode,
  organizationSchema,
  personSchema,
  webPageSchema,
  webSiteSchema
} from './schema.js'

export type {
  JsonLdArticleType,
  PageBreadcrumb,
  PageJsonLdOptions,
  SiteJsonLdOptions,
  SitePublisherMetadata
} from './metadata.js'
export type { JsonLdDocument, JsonLdNode } from './schema.js'
export { serializeJsonLd } from './schema.js'

export interface SelectJsonLdOptions {
  /** With "minimal", noindex pages get no JSON-LD, matching the head tag policy. */
  noindexPolicy?: 'all' | 'minimal'
}

/** Point at another node in the graph. The type makes the reference readable on its own. */
const reference = (type: string, id: string): JsonLdNode => ({ '@type': type, '@id': id })

/** An author given as a profile URL becomes a linked Person, and any other value a named one. */
const person = (author: string): JsonLdNode =>
  /^https?:\/\//iu.test(author) ? { '@type': 'Person', url: author } : personSchema({ name: author })

const publisherNode = (publisher: SitePublisherMetadata, id: string, siteUrl: string): JsonLdNode => {
  const type = publisher.type ?? 'Organization'
  const logo = publisher.logo ? httpUrl(publisher.logo, siteUrl, 'jsonLd.publisher.logo').href : undefined

  const input = {
    id,
    name: assertText(publisher.name, 'jsonLd.publisher.name'),
    url: httpUrl(publisher.url ?? siteUrl, siteUrl, 'jsonLd.publisher.url').href
  }

  const extension = {
    // Organizations show a logo in search results; people show an image.
    ...(logo ? { [type === 'Person' ? 'image' : 'logo']: imageObjectSchema({ url: logo }) } : {}),
    ...(publisher.sameAs?.length
      ? { sameAs: publisher.sameAs.map(profile => httpUrl(profile, siteUrl, 'jsonLd.publisher.sameAs').href) }
      : {})
  }

  return type === 'Person' ? personSchema(input, extension) : organizationSchema(input, extension)
}

const imageNode = (image: NonNullable<ResolvedPageMetadata['image']>): JsonLdNode =>
  imageObjectSchema({
    caption: image.alt,
    height: image.height,
    url: image.url,
    width: image.width
  })

const customNode = (node: JsonLdNode, index: number): JsonLdNode => {
  // Untyped configs can leave @type out.
  const type: unknown = node['@type']
  const types: readonly unknown[] = Array.isArray(type) ? type : [type]

  if (!types.length || types.some(value => typeof value !== 'string' || !value.trim())) {
    throw new Error(`jsonLd.nodes[${String(index)}] needs an @type`)
  }

  return node
}

/**
 * Create a Schema.org graph from the same page definition as the head tags: the website, its publisher,
 * the page, an article for article pages, breadcrumbs and any extra nodes. It is built from the
 * @santi020k/og/schema recipes, so their output can be added through jsonLd.nodes.
 */
export const createJsonLd = (page: PageMetadata, site: SiteMetadataOptions): JsonLdDocument => {
  const resolved = resolvePageMetadata(page, site)
  const options = page.jsonLd === false ? {} : (page.jsonLd ?? {})
  const publisher = typeof site.jsonLd === 'object' ? site.jsonLd.publisher : undefined
  const { canonical, siteUrl } = resolved
  const pageType = resolved.type === 'profile' ? 'ProfilePage' : 'WebPage'
  const ids = { article: `${canonical}#article`, breadcrumb: `${canonical}#breadcrumb`, page: `${canonical}#webpage` }
  const websiteId = `${siteUrl}#website`
  const publisherId = `${siteUrl}#publisher`
  const inLanguage = resolved.locale.replace('_', '-')
  const image = resolved.image ? imageNode(resolved.image) : undefined
  const imageUrl = resolved.image?.url
  const { modifiedTime, publishedTime } = page.article ?? {}
  const published = publishedTime === undefined ? undefined : isoDateString(publishedTime, 'article.publishedTime')
  const modified = modifiedTime === undefined ? undefined : isoDateString(modifiedTime, 'article.modifiedTime')
  const breadcrumbs = options.breadcrumbs ?? []
  const keywords = page.article?.tags ?? page.keywords ?? []
  const publisherReference = publisher ? reference(publisher.type ?? 'Organization', publisherId) : undefined

  const website = webSiteSchema({
    id: websiteId,
    inLanguage,
    name: resolved.siteName ?? new URL(siteUrl).hostname,
    ...(publisherReference ? { publisher: publisherReference } : {}),
    url: siteUrl
  })

  const webPage = webPageSchema(
    {
      description: resolved.description,
      id: ids.page,
      inLanguage,
      isPartOf: reference('WebSite', websiteId),
      name: page.title,
      type: pageType,
      url: canonical
    },
    {
      ...(breadcrumbs.length ? { breadcrumb: reference('BreadcrumbList', ids.breadcrumb) } : {}),
      ...(published ? { datePublished: published } : {}),
      ...(modified ? { dateModified: modified } : {}),
      ...(image ? { primaryImageOfPage: image } : {})
    }
  )

  const article =
    resolved.type === 'article'
      ? articleSchema(
          {
            ...(resolved.authors.length ? { author: resolved.authors.map(person) } : {}),
            ...(modified ? { dateModified: modified } : {}),
            ...(published ? { datePublished: published } : {}),
            description: resolved.description,
            headline: page.title,
            id: ids.article,
            ...(imageUrl ? { image: [imageUrl] } : {}),
            inLanguage,
            name: page.title,
            ...(publisherReference ? { publisher: publisherReference } : {}),
            type: options.articleType ?? 'Article'
          },
          {
            ...(page.article?.section ? { articleSection: page.article.section } : {}),
            ...(keywords.length ? { keywords: [...keywords] } : {}),
            mainEntityOfPage: reference(pageType, ids.page)
          }
        )
      : undefined

  const trail = breadcrumbs.length
    ? breadcrumbSchema(
        breadcrumbs.map((crumb, index) => ({
          name: assertText(crumb.name, `jsonLd.breadcrumbs[${String(index)}].name`),
          url: httpUrl(crumb.href ?? canonical, siteUrl, `jsonLd.breadcrumbs[${String(index)}].href`).href
        })),
        { '@id': ids.breadcrumb }
      )
    : undefined

  return composeJsonLd(
    website,
    publisher ? publisherNode(publisher, publisherId, siteUrl) : undefined,
    webPage,
    article,
    trail,
    (options.nodes ?? []).map(customNode)
  )
}

/**
 * The JSON-LD a head output renders for a page, or undefined when it renders none. A site enables it with
 * jsonLd, a page enables it with its own jsonLd options, and jsonLd: false on a page always turns it off.
 */
export const selectJsonLd = (
  page: PageMetadata,
  site: SiteMetadataOptions,
  { noindexPolicy = 'all' }: SelectJsonLdOptions = {}
): JsonLdDocument | undefined => {
  if (page.jsonLd === false || (!site.jsonLd && !page.jsonLd)) return undefined

  if (noindexPolicy === 'minimal' && page.robots?.index === false) return undefined

  return createJsonLd(page, site)
}
