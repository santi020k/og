import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { hasReleaseTag, planRelease, readPublishedVersion, resolveReleasePlan } from '../scripts/release-plan.mjs'

const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body)
})

const respond = (body, status) => () => Promise.resolve(response(body, status))

test('a version npm does not have is published under latest, or next for a prerelease', () => {
  assert.deepEqual(planRelease({ version: '2.0.0', sha, published: false, gitHead: null, tagged: false }), {
    version: '2.0.0',
    prerelease: false,
    distTag: 'latest',
    action: 'publish',
    notice: `Releasing @santi020k/og@2.0.0 from ${sha} under the latest tag.`
  })

  assert.deepEqual(
    (({ action, distTag, prerelease }) => ({ action, distTag, prerelease }))(
      planRelease({ version: '2.1.0-beta.1', sha, published: false, gitHead: null, tagged: false })
    ),
    { action: 'publish', distTag: 'next', prerelease: true }
  )
})

test('a released version, or one published from another commit, releases nothing', () => {
  assert.equal(planRelease({ version: '2.0.0', sha, published: true, gitHead: sha, tagged: true }).action, 'none')

  for (const gitHead of [other, null]) {
    const plan = planRelease({ version: '2.0.0', sha, published: true, gitHead, tagged: false })

    assert.equal(plan.action, 'none')

    assert.match(plan.warning, /has no v2\.0\.0 tag/u)
  }
})

test('a rerun finishes a version this commit published without a tag', () => {
  assert.equal(planRelease({ version: '2.0.0', sha, published: true, gitHead: sha, tagged: false }).action, 'finish')
})

test('a tag without its npm version or an invalid version stops the release', () => {
  assert.throws(
    () => planRelease({ version: '2.0.0', sha, published: false, gitHead: null, tagged: true }),
    /Tag v2\.0\.0 exists/u
  )

  for (const version of ['2.0', 'v2.0.0', '2.0.0+build', '', undefined]) {
    const plan = () => planRelease({ version, sha, published: false, gitHead: null, tagged: false })

    assert.throws(plan, /not valid SemVer/u, String(version))
  }
})

test('the registry lookup reads the exact version document', async () => {
  const urls = []

  const request = url => {
    urls.push(url)

    return Promise.resolve(response({ version: '2.0.0', gitHead: sha }))
  }

  assert.deepEqual(await readPublishedVersion({ version: '2.0.0', request }), { published: true, gitHead: sha })

  assert.deepEqual(urls, ['https://registry.npmjs.org/@santi020k%2fog/2.0.0'])

  const read = respondWith => readPublishedVersion({ version: '2.0.0', request: respondWith })

  assert.deepEqual(await read(respond({}, 404)), { published: false, gitHead: null })

  assert.deepEqual(await read(respond({ version: '2.0.0' })), { published: true, gitHead: null })

  await assert.rejects(read(respond({}, 503)), /503/u)

  await assert.rejects(read(respond({ version: '1.2.2' })), /unexpected document/u)
})

test('the tag lookup asks GitHub for the exact tag reference', async () => {
  const requests = []

  const request = (url, options) => {
    requests.push({ url, authorization: options.headers.authorization })

    return Promise.resolve(response({ ref: 'refs/tags/v2.0.0' }))
  }

  assert.equal(await hasReleaseTag({ repository: 'santi020k/og', version: '2.0.0', token: 'token', request }), true)

  assert.deepEqual(requests, [
    { url: 'https://api.github.com/repos/santi020k/og/git/ref/tags/v2.0.0', authorization: 'Bearer token' }
  ])

  const lookup = respondWith =>
    hasReleaseTag({ repository: 'santi020k/og', version: '2.0.0', token: 'token', request: respondWith })

  assert.equal(await lookup(respond({}, 404)), false)

  await assert.rejects(lookup(respond({}, 403)), /403/u)

  await assert.rejects(lookup(respond([{ ref: 'refs/tags/v2.0.0-beta.1' }])), /unexpected reference/u)
})

test('the plan combines both lookups and rejects incomplete input before any request', async () => {
  const request = respond({}, 404)

  assert.equal(
    (await resolveReleasePlan({ repository: 'santi020k/og', sha, token: 'token', version: '2.0.0', request })).action,
    'publish'
  )

  const unreachable = () => assert.fail('incomplete input must not call a registry')

  for (const input of [
    { sha, token: 'token', version: '2.0.0' },
    { repository: 'santi020k/og', sha: 'main', token: 'token', version: '2.0.0' },
    { repository: 'santi020k/og', sha, version: '2.0.0' },
    { repository: 'og?x=1', sha, token: 'token', version: '2.0.0' },
    { repository: 'santi020k/og', sha, token: 'token', version: 'latest' }
  ]) {
    await assert.rejects(resolveReleasePlan({ ...input, request: unreachable }))
  }
})

test('the command fails without writing outputs when it cannot plan', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'og-release-plan-'))
  const output = join(cwd, 'output')
  const script = fileURLToPath(new URL('../scripts/release-plan.mjs', import.meta.url))

  try {
    for (const env of [{}, { GITHUB_REPOSITORY: 'santi020k/og', RELEASE_SHA: 'not-a-sha', GITHUB_TOKEN: 'token' }]) {
      assert.throws(
        () =>
          execFileSync(process.execPath, [script], {
            env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, ...env },
            stdio: 'pipe'
          }),
        error => error.status === 1 && /::error::The release plan needs/u.test(error.stdout.toString())
      )
    }

    assert.throws(() => readFileSync(output, 'utf8'), { code: 'ENOENT' })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('CI on main starts the release, which publishes only a version npm does not have', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/release.yml', import.meta.url), 'utf8')

  assert.ok(workflow.includes('  workflow_run:\n    workflows: [CI]\n    types: [completed]\n    branches: [main]\n'))

  const conditions = [
    "github.event.workflow_run.conclusion == 'success'",
    "github.event.workflow_run.event == 'push'",
    "github.event.workflow_run.head_branch == 'main'",
    'github.event.workflow_run.head_repository.full_name == github.repository'
  ]

  for (const condition of conditions) {
    assert.ok(workflow.includes(condition), condition)
  }

  assert.ok(
    workflow.includes(
      "    needs: plan\n    if: needs.plan.outputs.action == 'publish' || needs.plan.outputs.action == 'finish'\n"
    )
  )

  assert.ok(workflow.includes('    environment:\n      name: release\n'))

  assert.ok(workflow.includes("      - name: Publish package\n        if: needs.plan.outputs.action == 'publish'\n"))

  assert.ok(workflow.includes('run: npm publish --access public --tag "$DIST_TAG"\n'))

  assert.doesNotMatch(workflow, /inputs\.version/u)
})
