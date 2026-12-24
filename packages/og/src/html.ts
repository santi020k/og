import { type DefaultTreeAdapterTypes, parse } from 'parse5'

type Attributes = Readonly<Record<string, string>>

export interface ParsedHtml {
  /** The first base URL in the head. */
  base?: string
  /** Crawlers also obey robots directives placed in the body. */
  bodyRobots: Attributes[]
  h1Count: number
  invalidSchemas: number
  language?: string
  links: Attributes[]
  metaTags: Attributes[]
  /** JSON-LD blocks that parse but that search engines cannot read as Schema.org data. */
  schemaProblems: string[]
  schemaTypes: string[]
  titles: string[]
}

const textContent = (element: DefaultTreeAdapterTypes.Element): string =>
  element.childNodes
    .map(child => ('value' in child ? child.value : ''))
    .join('')
    .trim()

const attributes = (element: DefaultTreeAdapterTypes.Element): Attributes =>
  Object.fromEntries(element.attrs.map(({ name, value }) => [name, value.trim()]))

const metaKeys = (tag: Attributes): string[] =>
  [tag.property, tag.name].flatMap(key => (key ? [key.toLowerCase()] : []))

const isRobotsKey = (key: string): boolean => key === 'robots' || key === 'googlebot'

const isSchemaContext = (context: unknown): boolean => {
  if (typeof context === 'string') return /^https?:\/\/schema\.org\/?$/iu.test(context.trim())

  if (Array.isArray(context)) return context.some(isSchemaContext)

  return typeof context === 'object' && context !== null && '@vocab' in context && isSchemaContext(context['@vocab'])
}

/** Each top-level item needs a Schema.org context and a type, or a graph of typed items. */
const schemaProblems = (root: object): string[] =>
  (Array.isArray(root) ? root : [root]).flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return ['a JSON-LD item is not an object']

    const problems: string[] = []

    if (!('@context' in item) || !isSchemaContext(item['@context'])) problems.push('@context is not https://schema.org')

    if (!('@type' in item) && !('@graph' in item)) problems.push('an item has no @type')

    return problems
  })

const collectSchemaTypes = (source: string, types: Set<string>, problems: string[]): boolean => {
  let root: unknown

  try {
    root = JSON.parse(source)
  } catch {
    return false
  }

  if (!root || typeof root !== 'object') return false

  problems.push(...schemaProblems(root))

  const pending: unknown[] = [root]

  while (pending.length > 0) {
    const node = pending.pop()

    if (!node || typeof node !== 'object') continue

    if ('@type' in node) {
      const type = node['@type']
      const values: unknown[] = Array.isArray(type) ? type : [type]

      for (const value of values) {
        if (typeof value === 'string' && value.trim()) types.add(value.trim())
      }
    }

    for (const value of Object.values(node)) pending.push(value)
  }

  return true
}

/** Read real head elements in source order. JSON-LD and robots directives may also appear in the body. */
export const parseHtml = (source: string): ParsedHtml => {
  const parsed: ParsedHtml = {
    bodyRobots: [],
    h1Count: 0,
    invalidSchemas: 0,
    links: [],
    metaTags: [],
    schemaProblems: [],
    schemaTypes: [],
    titles: []
  }

  const types = new Set<string>()
  const pending = parse(source).childNodes.reverse()

  while (pending.length > 0) {
    const node = pending.pop()

    if (!node || !('tagName' in node)) continue

    for (let index = node.childNodes.length - 1; index >= 0; index -= 1) {
      const child = node.childNodes[index]

      if (child) pending.push(child)
    }

    if (node.tagName === 'html') {
      const language = attributes(node).lang

      if (language) parsed.language = language
    }

    if (node.tagName === 'h1') parsed.h1Count += 1

    if (
      node.tagName === 'script' &&
      attributes(node).type?.toLowerCase() === 'application/ld+json' &&
      !collectSchemaTypes(textContent(node), types, parsed.schemaProblems)
    )
      parsed.invalidSchemas += 1

    if (node.parentNode?.nodeName !== 'head') {
      if (node.tagName === 'meta' && metaKeys(attributes(node)).some(isRobotsKey))
        parsed.bodyRobots.push(attributes(node))

      continue
    }

    if (node.tagName === 'title') parsed.titles.push(textContent(node))

    if (node.tagName === 'base') {
      const { href } = attributes(node)

      if (href) parsed.base ??= href
    }

    if (node.tagName === 'link') parsed.links.push(attributes(node))

    if (node.tagName === 'meta') parsed.metaTags.push(attributes(node))
  }

  parsed.schemaTypes = [...types].sort()

  return parsed
}

export const metaValues = (parsed: ParsedHtml, key: string): string[] =>
  [...parsed.metaTags, ...(isRobotsKey(key) ? parsed.bodyRobots : [])]
    .filter(tag => metaKeys(tag).includes(key))
    .map(tag => tag.content ?? '')

export const meta = (parsed: ParsedHtml, key: string): string | undefined =>
  parsed.metaTags.find(tag => metaKeys(tag).includes(key))?.content

export const canonicals = (parsed: ParsedHtml): Attributes[] =>
  parsed.links.filter(tag => tag.rel?.toLowerCase().split(/\s+/u).includes('canonical'))

export const robotsContent = (parsed: ParsedHtml): string => metaValues(parsed, 'robots').filter(Boolean).join(', ')

export const blocksIndexing = (robots: string): boolean =>
  robots
    .toLowerCase()
    .replaceAll(/:\s+/gu, ':')
    .split(/[,\s]+/u)
    .some(token => token === 'noindex' || token === 'none')

export const recordWithPrefix = (parsed: ParsedHtml, prefix: string): Attributes => {
  const values: Record<string, string> = {}

  for (const tag of parsed.metaTags) {
    for (const key of metaKeys(tag)) {
      if (key.startsWith(prefix)) values[key] ??= tag.content ?? ''
    }
  }

  return values
}

/** The destination of a meta refresh redirect, which static hosts use for moved pages. */
export const refreshRedirect = (parsed: ParsedHtml): string | undefined => {
  const refresh = parsed.metaTags.find(item => item['http-equiv']?.toLowerCase() === 'refresh')?.content

  return /^\s*\d+\s*;\s*url=(.+)$/iu.exec(refresh ?? '')?.[1]?.trim()
}
