import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { gitEnvironment } from '../scripts/ci-scope.mjs'
import { rootProse, websiteInputsChanged } from '../scripts/website-inputs.mjs'

const fixture = context => {
  const cwd = mkdtempSync(join(tmpdir(), 'og-website-inputs-'))
  const env = gitEnvironment()
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env, stdio: 'pipe' }).trim()

  context.after(() => rmSync(cwd, { force: true, recursive: true }))

  git('init', '-q')

  git('config', 'user.name', 'CI fixture')

  git('config', 'user.email', 'ci@example.test')

  const commit = (file, content) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })

    writeFileSync(join(cwd, file), content)

    git('add', '--', file)

    git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', `change ${file}`)

    return git('rev-parse', 'HEAD')
  }

  const changed = (base, head) => websiteInputsChanged({ base, cwd, env, head })

  return { base: commit('README.md', 'Initial documentation'), changed, commit }
}

for (const file of [
  'apps/web/src/index.astro',
  'packages/og/src/index.ts',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'turbo.json',
  '.nvmrc',
  '.github/workflows/deploy-web.yml',
  'apps/web/README.md',
  'future.config.json'
]) {
  test(`counts ${file} as a website input`, context => {
    const { base, changed, commit } = fixture(context)

    assert.equal(changed(base, commit(file, 'changed')), true)
  })
}

for (const file of rootProse) {
  test(`ignores root prose in ${file}`, context => {
    const { base, changed, commit } = fixture(context)

    assert.equal(changed(base, commit(file, 'updated documentation')), false)
  })
}

test('a later prose update keeps a validated website deployable', context => {
  const { base, changed, commit } = fixture(context)
  const website = commit('apps/web/src/index.astro', 'website A')
  const docs = commit('README.md', 'documentation B')

  assert.equal(changed(base, website), true)

  assert.equal(changed(website, docs), false)

  assert.equal(changed(base, docs), true)
})

test('a later website change stops an older build from replacing it', context => {
  const { changed, commit } = fixture(context)
  const older = commit('apps/web/src/index.astro', 'website A')
  const newer = commit('apps/web/src/index.astro', 'website B')

  assert.equal(changed(older, newer), true)

  assert.equal(changed(newer, newer), false)
})

test('a missing or empty base counts as a change, and a missing head fails', context => {
  const { base, changed } = fixture(context)

  for (const missing of [undefined, '', '0000000000000000000000000000000000000000', 'deadbeef']) {
    assert.equal(changed(missing, base), true)
  }

  assert.throws(() => changed(base, 'missing-revision'), /Unable to read the website inputs of missing-revision/u)
})
