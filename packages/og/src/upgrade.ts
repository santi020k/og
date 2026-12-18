import { glob, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  type Alias,
  type Document,
  isAlias,
  isMap,
  isNode,
  isScalar,
  isSeq,
  type Pair,
  parseDocument,
  type Scalar,
  visit
} from 'yaml'

import { fileExists } from './files.js'
import { resolveInside } from './paths.js'
import { isRecord } from './records.js'

const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const
const packageName = '@santi020k/og'
const workspaceFile = 'pnpm-workspace.yaml'
const exclusionKey = 'minimumReleaseAgeExclude'

export interface UpgradeChange {
  file: string
  from: string
  to: string
}

export interface UpgradeResult {
  changes: readonly UpgradeChange[]
  dryRun?: true
  packageManager: 'npm' | 'pnpm' | 'yarn'
  version: string
}

interface UpgradePlan {
  changes: UpgradeChange[]
  found: boolean
  version: string
}

interface Workspace {
  document: Document
  source: string
}

interface Edit {
  start: number
  end: number
  text: string
}

// Versions, ranges and tags come from the registry. Protocols such as workspace:, link:, file:,
// portal:, patch: and npm:, URLs, Git shorthands and paths point somewhere else.
const registrySpec = (spec: string): boolean => !/[/:\\]/u.test(spec) && !spec.startsWith('.')

const needsUpdate = (previous: unknown, file: string, plan: UpgradePlan): boolean => {
  if (typeof previous !== 'string' || previous.startsWith('catalog:')) return false

  // A linked or local copy still counts as the dependency, but it has no version to change.
  plan.found = true

  if (!registrySpec(previous) || previous === plan.version) return false

  plan.changes.push({ file, from: previous, to: plan.version })

  return true
}

const readWorkspace = async (root: string): Promise<Workspace | undefined> => {
  const source = await readFile(path.join(root, workspaceFile), 'utf8').catch((error: unknown): undefined => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return

    throw error
  })

  if (source === undefined) return undefined

  const document = parseDocument(source, { keepSourceTokens: true })

  if (document.errors[0]) throw document.errors[0]

  return { document, source }
}

// YAML reads an unquoted 2 or 2.0 as a number. The source text is the version that was written.
const numberSource = ({ source, value }: Scalar): string | undefined =>
  typeof value === 'number' ? (source ?? String(value)) : undefined

const exactVersion = (version: string): boolean => {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?(?:\+([a-zA-Z0-9.-]+))?$/u.exec(version)

  if (!match) return false

  const [, major, minor, patch, prerelease, build] = match
  const identifiers = [major, minor, patch, ...(prerelease?.split('.') ?? [])]

  return identifiers.every(value => value && !/^0\d+$/u.test(value)) && !build?.split('.').includes('')
}

// Other entries can alias the OG version. Hand its anchor and old value to the first of them.
const anchorEdits = (
  { document, source }: Workspace,
  { srcToken, value: version }: Pair,
  replaced: ReadonlySet<unknown>
): Edit[] => {
  const anchor = srcToken?.sep?.find(token => token.type === 'anchor')

  if (!anchor || !isScalar(version)) return []

  const heirs: Alias[] = []

  visit(document, {
    Alias: (_key, alias) => {
      if (!replaced.has(alias) && alias.resolve(document) === version) heirs.push(alias)
    }
  })

  const range = heirs[0]?.range

  if (!range) return []

  const anchorEnd = anchor.offset + anchor.source.length
  const spacing = /^[ \t]*/u.exec(source.slice(anchorEnd))?.[0] ?? ''
  const value = numberSource(version) ?? JSON.stringify(version.value)

  return [
    { end: anchorEnd + spacing.length, start: anchor.offset, text: '' },
    { end: range[1], start: range[0], text: `${anchor.source} ${value}` }
  ]
}

const catalogEdits = (workspace: Workspace, plan: UpgradePlan): Edit[] => {
  const { document, source } = workspace
  const edits: Edit[] = []
  const pairs: Pair[] = []
  const replaced = new Set<unknown>()
  const resolve = (node: unknown): unknown => (isAlias(node) ? node.resolve(document) : node)
  const named = resolve(document.get('catalogs'))

  // Two catalogs can alias one mapping, which must be edited once.
  const catalogs = new Set(
    [document.get('catalog'), ...(isMap(named) ? named.items.map(pair => pair.value) : [])].map(resolve)
  )

  for (const catalog of catalogs) {
    if (!isMap(catalog)) continue

    const pair = catalog.items.find(({ key }) => (isScalar(key) ? key.value : key) === packageName)
    const node = pair?.value

    if (!pair || !isNode(node) || !node.range) continue

    // A version shared through an alias belongs to its other users too. Edit only the OG reference.
    const version = resolve(node)

    if (!isScalar(version) || !needsUpdate(numberSource(version) ?? version.value, workspaceFile, plan)) continue

    const [start, end] = node.range
    let text = JSON.stringify(plan.version)

    if (version.type === 'QUOTE_SINGLE') text = `'${plan.version.replaceAll(/'/gu, "''")}'`
    else if (version.type === 'PLAIN' && exactVersion(plan.version)) text = plan.version

    // Block scalars end with the line break that separates them from the next entry.
    const lineBreak = /[\r\n]+$/u.exec(source.slice(start, end))?.[0] ?? ''

    edits.push({ end, start, text: text + lineBreak })

    pairs.push(pair)

    replaced.add(node)
  }

  return [...edits, ...pairs.flatMap(pair => anchorEdits(workspace, pair, replaced))]
}

const releaseException = ({ document, source }: Workspace, plan: UpgradePlan): Edit | undefined => {
  const excluded = document.get(exclusionKey, true)
  const target = `${packageName}@${plan.version}`

  if (excluded !== undefined) {
    if (!isSeq(excluded)) throw new Error(`${exclusionKey} must be a list in ${workspaceFile}.`)

    if (excluded.items.some(listed => isScalar(listed) && (listed.value === target || listed.value === packageName))) {
      return undefined
    }
  }

  const settings = document.contents

  if (!isMap(settings)) throw new Error(`${workspaceFile} must contain a mapping.`)

  const range = excluded ? excluded.range : settings.range

  if (!range) {
    throw new Error(`Cannot add ${exclusionKey} to ${workspaceFile}.`)
  }

  plan.changes.push({ file: workspaceFile, from: '(not excluded)', to: target })

  const [start, end] = range
  const entry = JSON.stringify(target)

  if (excluded ? excluded.flow : settings.flow) {
    const item = excluded ? entry : `${exclusionKey}: [${entry}]`
    const count = excluded ? excluded.items.length : settings.items.length
    const text = count ? `${item}, ` : item

    return { end: start + 1, start: start + 1, text }
  }

  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const indent = source.slice(source.lastIndexOf('\n', start - 1) + 1, start)
  const item = excluded ? `- ${entry}` : `${exclusionKey}:${newline}${indent}  - ${entry}`
  const line = `${indent}${item}`
  const text = source[end - 1] === '\n' ? `${line}${newline}` : `${newline}${line}`

  return { end, start: end, text }
}

// Edit only the parsed scalar ranges so comments and unrelated workspace settings survive byte for byte.
const editWorkspace = (source: string, edits: Edit[]): string => {
  let result = source

  for (const { start, end, text } of edits.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, start) + text + result.slice(end)
  }

  const parsed = parseDocument(result)

  if (parsed.errors[0]) throw parsed.errors[0]

  return result
}

// Write a manifest back with the indentation, line breaks and outer whitespace it was read with.
const formatManifest = (source: string, manifest: Record<string, unknown>): string => {
  const start = source.length - source.trimStart().length
  const end = source.trimEnd().length
  const [, lineBreak = '\n', indent = ''] = /^\{[ \t]*(\r?\n)([ \t]*)/u.exec(source.slice(start)) ?? []
  const json = JSON.stringify(manifest, null, indent).replaceAll('\n', lineBreak)

  return source.slice(0, start) + json + source.slice(end)
}

const packageManager = async (
  manifest: Record<string, unknown>,
  root: string
): Promise<UpgradeResult['packageManager']> => {
  const configured = typeof manifest.packageManager === 'string' ? manifest.packageManager : ''

  if (configured.startsWith('pnpm@')) return 'pnpm'

  if (configured.startsWith('yarn@')) return 'yarn'

  if (
    (await fileExists(path.join(root, 'pnpm-lock.yaml'))) ||
    (await fileExists(path.join(root, 'pnpm-workspace.yaml')))
  )
    return 'pnpm'

  if (await fileExists(path.join(root, 'yarn.lock'))) return 'yarn'

  return 'npm'
}

const workspacePatterns = (manifest: Record<string, unknown>): string[] => {
  const workspaces = manifest.workspaces

  if (Array.isArray(workspaces)) return workspaces.filter((value): value is string => typeof value === 'string')

  if (!isRecord(workspaces) || !Array.isArray(workspaces.packages)) return []

  return workspaces.packages.filter((value): value is string => typeof value === 'string')
}

const packagePattern = (pattern: string): string => {
  const normalized = pattern.replace(/^\.\//u, '').replace(/\/+$/u, '')

  if (!normalized || normalized === '.') return 'package.json'

  return normalized.endsWith('package.json') ? normalized : `${normalized}/package.json`
}

const discoverPackageManifests = async (root: string, patterns: readonly string[]): Promise<string[]> => {
  const files = new Set(['package.json'])

  const excluded = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => packagePattern(pattern.slice(1)))

  for (const pattern of patterns.filter(candidate => !candidate.startsWith('!'))) {
    for await (const file of glob(packagePattern(pattern), {
      cwd: root,
      exclude: ['**/node_modules/**', ...excluded]
    })) {
      files.add(file.split(path.sep).join('/'))
    }
  }

  return [...files].sort((left, right) => {
    if (left === 'package.json') return -1

    if (right === 'package.json') return 1

    return left.localeCompare(right)
  })
}

export const upgradeProject = async (parameters: {
  /** Add an exception to the pnpm minimum release age for this exact version only. */
  allowNewRelease?: boolean
  /** Report the changes without writing files. */
  dryRun?: boolean
  root?: string
  version: string
}): Promise<UpgradeResult> => {
  const { allowNewRelease, dryRun, version } = parameters

  if (!version.trim() || /[\r\n]/u.test(version)) throw new Error('An upgrade target is required.')

  if (allowNewRelease && !exactVersion(version)) {
    throw new Error('--allow-new-release requires an exact version such as 2.0.0.')
  }

  const root = await realpath(parameters.root ?? process.cwd())
  const packagePath = path.join(root, 'package.json')
  const packageSource = await readFile(packagePath, 'utf8')
  const manifest: unknown = JSON.parse(packageSource)

  if (!isRecord(manifest)) throw new TypeError(`${packagePath} must contain a JSON object.`)

  const manager = await packageManager(manifest, root)
  const workspace = manager === 'pnpm' ? await readWorkspace(root) : undefined

  if (allowNewRelease && !workspace) throw new Error(`--allow-new-release requires ${workspaceFile}.`)

  const patterns = workspacePatterns(manifest)
  const settings: unknown = workspace?.document.toJS()

  if (isRecord(settings) && Array.isArray(settings.packages)) {
    patterns.push(...settings.packages.filter((value): value is string => typeof value === 'string'))
  }

  const plan: UpgradePlan = { changes: [], found: false, version }
  const writes = new Map<string, string>()
  const packageFiles = await discoverPackageManifests(root, patterns)

  for (const relative of packageFiles) {
    const filePath = resolveInside(root, relative, 'workspace manifest')
    const source = relative === 'package.json' ? packageSource : await readFile(filePath, 'utf8')
    const packageManifest: unknown = relative === 'package.json' ? manifest : JSON.parse(source)

    if (!isRecord(packageManifest)) throw new TypeError(`${filePath} must contain a JSON object.`)

    const before = plan.changes.length

    for (const field of dependencyFields) {
      const dependencies = packageManifest[field]

      if (isRecord(dependencies) && needsUpdate(dependencies[packageName], relative, plan)) {
        dependencies[packageName] = version
      }
    }

    if (plan.changes.length > before) writes.set(filePath, formatManifest(source, packageManifest))
  }

  const edits = workspace ? catalogEdits(workspace, plan) : []

  if (!plan.found) {
    throw new Error('No @santi020k/og dependency or pnpm catalog entry was found.')
  }

  if (workspace) {
    const exception = allowNewRelease ? releaseException(workspace, plan) : undefined

    if (exception) edits.push(exception)

    if (edits.length) writes.set(path.join(root, workspaceFile), editWorkspace(workspace.source, edits))
  }

  for (const file of writes.keys()) resolveInside(root, await realpath(file), 'workspace file')

  if (!dryRun) {
    for (const [file, contents] of writes) await writeFile(file, contents)
  }

  return { changes: plan.changes, ...(dryRun ? { dryRun: true } : {}), packageManager: manager, version }
}
