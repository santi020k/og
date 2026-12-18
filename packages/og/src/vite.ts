import path from 'node:path'

import { type DefaultTreeAdapterTypes, parse } from 'parse5'

import { htmlPathRoute } from './audit-routes.js'
import {
  auditForIntegration,
  generateForIntegration,
  type IntegrationLogger,
  type OgIntegrationAuditOptions
} from './integration.js'
import type { MetadataTag, PageMetadata, SiteMetadataOptions } from './metadata.js'
import { renderJsonLdScript, renderMetaTags } from './metadata-html.js'
import { selectJsonLd } from './metadata-jsonld.js'
import { type HeadTagOptions, selectHeadTags } from './metadata-select.js'

interface ResolvedViteConfig {
  build: { outDir: string }
  command: string
  logger: IntegrationLogger
  root: string
}

interface ViteHookContext {
  environment?: { config: { consumer?: string } }
}

/** Build audit settings. og.audit.config.mjs supplies the rest. */
export interface OgViteAuditOptions extends OgIntegrationAuditOptions {
  /** Built site, relative to the Vite root. Defaults to build.outDir. */
  directory?: string
}

export interface OgViteHeadOptions extends HeadTagOptions {
  /** Return the page for a route such as / or /about/, or undefined to leave that HTML file alone. */
  page: (route: string) => PageMetadata | undefined
  site: SiteMetadataOptions
}

export interface OgViteOptions {
  /**
   * Audit the build output after `vite build`, and fail the build on errors. Defaults to true, which reads
   * og.audit.config.mjs when the project has one. Pass options, or false to skip the audit.
   */
  audit?: boolean | OgViteAuditOptions
  /**
   * Generate cards and icons when Vite starts. Defaults to true, which reads og.config.mjs when the project
   * has one. Pass a config path, or false to skip generation.
   */
  generate?: boolean | string
  /** Write page metadata into the HTML files Vite builds and serves, such as index.html. */
  head?: OgViteHeadOptions
}

/**
 * The route an HTML entry publishes, as the build audit reads it: index.html is /, about/index.html is
 * /about/ and about.html is /about.html.
 */
export const htmlRoute = (file: string): string => htmlPathRoute(file)

type HeadChild = DefaultTreeAdapterTypes.ChildNode

const attribute = (node: HeadChild, name: string): string | undefined =>
  'attrs' in node ? node.attrs.find(item => item.name === name)?.value.trim() : undefined

/** Tags in the template that the generated metadata replaces, so a page never has two answers. */
const isReplaced = (node: HeadChild, tags: readonly MetadataTag[], jsonLd: boolean): boolean => {
  if (node.nodeName === 'title') return tags.some(tag => tag.tag === 'title')

  if (node.nodeName === 'script') return jsonLd && attribute(node, 'type')?.toLowerCase() === 'application/ld+json'

  if (node.nodeName === 'meta') {
    const keys = [attribute(node, 'property'), attribute(node, 'name')].flatMap(key => (key ? [key.toLowerCase()] : []))

    return tags.some(tag => tag.tag === 'meta' && keys.includes((tag.property ?? tag.name ?? '').toLowerCase()))
  }

  if (node.nodeName !== 'link') return false

  const relations = (attribute(node, 'rel') ?? '').toLowerCase().split(/\s+/u)

  // Feeds are alternates too. Only language alternates belong to the generated set.
  return tags.some(
    tag =>
      tag.tag === 'link' &&
      relations.includes(tag.rel) &&
      (tag.rel !== 'alternate' || attribute(node, 'hreflang') !== undefined)
  )
}

const isElement = (node: DefaultTreeAdapterTypes.Node | undefined): node is DefaultTreeAdapterTypes.Element =>
  node !== undefined && 'tagName' in node

const injectHead = (
  html: string,
  head: { jsonLd: boolean; markup: string; tags: readonly MetadataTag[] },
  file: string
): string => {
  const { jsonLd, markup, tags } = head
  const document = parse(html, { sourceCodeLocationInfo: true })
  const root = document.childNodes.find(node => node.nodeName === 'html')
  const element = isElement(root) ? root.childNodes.find(node => node.nodeName === 'head') : undefined
  const location = isElement(element) ? element.sourceCodeLocation : undefined

  // parse5 adds a head to every document. Only one written in the file has a start tag.
  if (!isElement(element) || !location?.startTag) {
    throw new Error(`Cannot add metadata to ${file}, because it has no <head> element.`)
  }

  const insertAt = location.endTag?.startOffset ?? location.endOffset

  // Only the head's own tags give way. A <title> inside body SVG artwork is content.
  const removals = element.childNodes.flatMap(node => {
    const range = 'sourceCodeLocation' in node ? node.sourceCodeLocation : undefined

    if (!range || !isReplaced(node, tags, jsonLd)) return []

    const whitespace = /^\s*/u.exec(html.slice(range.endOffset, insertAt))?.[0].length ?? 0

    return [{ end: range.endOffset + whitespace, start: range.startOffset }]
  })

  let output = `${html.slice(0, insertAt)}${markup}\n${html.slice(insertAt)}`

  for (const { end, start } of removals.toReversed()) output = `${output.slice(0, start)}${output.slice(end)}`

  return output
}

/**
 * Vite plugin for React, Vue, Svelte, Solid and other Vite apps. It keeps generated images current,
 * writes metadata into HTML entries, and audits each build.
 */
const og = (options: OgViteOptions = {}) => {
  let config: ResolvedViteConfig | undefined
  let generated: Promise<void> | undefined
  let audited = false
  const prefix = '[@santi020k/og] '

  const audit = async (resolved: ResolvedViteConfig): Promise<void> => {
    const { directory, ...configured } = typeof options.audit === 'object' ? options.audit : {}
    const siteUrl = options.head?.site.siteUrl

    await auditForIntegration(
      configured,
      {
        cwd: resolved.root,
        directory: path.resolve(resolved.root, directory ?? resolved.build.outDir),
        siteUrl: siteUrl === undefined ? undefined : String(siteUrl)
      },
      resolved.logger,
      prefix
    )
  }

  return {
    // Builds with several environments start once for each, but the images only need one run.
    buildStart(): Promise<void> | undefined {
      // Each build, including a watch rebuild, gets its own audit.
      audited = false

      if (!config) return undefined

      generated ??= generateForIntegration(options.generate, config.root, config.logger, prefix)

      return generated
    },
    closeBundle: {
      async handler(this: ViteHookContext): Promise<void> {
        // Server bundles finish without the HTML, so audit the client output once.
        if (config?.command !== 'build' || options.audit === false || audited) return

        if (this.environment?.config.consumer === 'server') return

        audited = true

        await audit(config)
      },
      order: 'post' as const,
      sequential: true
    },
    configResolved(resolved: ResolvedViteConfig): void {
      config = resolved
    },
    name: '@santi020k/og',
    transformIndexHtml: {
      handler(html: string, context: { path: string }): string {
        if (!options.head) return html

        const { page: pageFor, site, ...tagOptions } = options.head
        const page = pageFor(htmlRoute(context.path))

        if (!page) return html

        const jsonLd = selectJsonLd(page, site, tagOptions)
        const tags = selectHeadTags(page, site, tagOptions)
        const markup = renderMetaTags(tags)

        return injectHead(
          html,
          {
            jsonLd: jsonLd !== undefined,
            markup: jsonLd ? `${markup}\n${renderJsonLdScript(jsonLd)}` : markup,
            tags
          },
          context.path
        )
      },
      order: 'pre' as const
    }
  }
}

export default og
