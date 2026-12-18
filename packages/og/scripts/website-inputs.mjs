import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { gitEnvironment } from './ci-scope.mjs'

/** Root files that only people read. The website build never consumes them. */
export const rootProse = [
  'AGENTS.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'README.md',
  'SECURITY.md',
  'improvement.md',
  'improvements.md'
]

const git = (args, { cwd, env }) =>
  spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: gitEnvironment(env),
    stdio: ['ignore', 'pipe', 'pipe']
  })

/** The commit a revision names, or undefined when this checkout does not have it. */
export const resolveCommit = (revision, options) => {
  if (!revision || /^0+$/u.test(revision)) return undefined

  const result = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${revision}^{commit}`], options)

  return result.status === 0 ? result.stdout.trim() : undefined
}

/**
 * Whether two commits build different websites. Every tracked file counts except root prose, so a new
 * build input is never missed.
 */
export const websiteInputsChanged = ({ base, head, cwd = process.cwd(), env = process.env }) => {
  const options = { cwd, env }
  const headCommit = resolveCommit(head, options)

  if (!headCommit) throw new Error(`Unable to read the website inputs of ${head}.`)

  // A new branch, or history this checkout lacks, has nothing to compare with.
  const baseCommit = resolveCommit(base, options)

  if (!baseCommit) return true

  const exclusions = rootProse.map(file => `:(top,exclude)${file}`)
  const result = git(['diff', '--quiet', baseCommit, headCommit, '--', '.', ...exclusions], options)

  if (result.status === 0) return false

  if (result.status === 1) return true

  throw new Error(`Unable to compare the website inputs of ${base} and ${head}: ${result.stderr.trim()}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, head] = process.argv.slice(2)
  const changed = websiteInputsChanged({ base, head })

  process.stdout.write(`Website inputs ${changed ? 'differ' : 'match'} between ${base || 'nothing'} and ${head}.\n`)

  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`)
}
