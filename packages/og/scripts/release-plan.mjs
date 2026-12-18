import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const packageName = '@santi020k/og'
const registryUrl = 'https://registry.npmjs.org/@santi020k%2fog'
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

/**
 * Decides what the release workflow does for one main commit. npm gets every version it does not
 * have yet. A version published from this same commit but never tagged is finished, so rerunning a
 * release that failed after publication completes it. Anything else is already released or needs a
 * person, because a published version or tag is never replaced.
 */
export const planRelease = ({ version, sha, published, gitHead, tagged }) => {
  if (typeof version !== 'string' || !semver.test(version))
    throw new Error(`Package version ${String(version)} is not valid SemVer.`)

  const prerelease = version.includes('-')
  const plan = { version, prerelease, distTag: prerelease ? 'next' : 'latest' }

  if (!published) {
    if (tagged)
      throw new Error(
        `Tag v${version} exists, but npm has no ${packageName}@${version}. Check the tag before releasing this version.`
      )

    return {
      ...plan,
      action: 'publish',
      notice: `Releasing ${packageName}@${version} from ${sha} under the ${plan.distTag} tag.`
    }
  }

  if (tagged)
    return {
      ...plan,
      action: 'none',
      notice: `${packageName}@${version} is already released. Change the package version to release again.`
    }

  if (gitHead === sha)
    return {
      ...plan,
      action: 'finish',
      notice: `${packageName}@${version} was published from ${sha} but has no tag yet. Finishing its release.`
    }

  return {
    ...plan,
    action: 'none',
    warning: `${packageName}@${version} was published from ${gitHead ?? 'an unknown commit'} but has no v${version} tag. Rerun the release for that commit, or release a new version.`
  }
}

export const readPublishedVersion = async ({ version, request = fetch }) => {
  const response = await request(`${registryUrl}/${encodeURIComponent(version)}`, {
    headers: { accept: 'application/json' }
  })

  if (response.status === 404) return { published: false, gitHead: null }

  if (!response.ok) throw new Error(`npm returned ${response.status} for ${packageName}@${version}`)

  const body = await response.json()

  if (body?.version !== version) throw new Error(`npm returned an unexpected document for ${packageName}@${version}`)

  return { published: true, gitHead: typeof body.gitHead === 'string' ? body.gitHead : null }
}

export const hasReleaseTag = async ({ repository, version, token, request = fetch }) => {
  const tag = `v${version}`

  const response = await request(`https://api.github.com/repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28'
    }
  })

  if (response.status === 404) return false

  if (!response.ok) throw new Error(`GitHub returned ${response.status} for tag ${tag}`)

  const body = await response.json()

  if (body?.ref !== `refs/tags/${tag}`) throw new Error(`GitHub returned an unexpected reference for tag ${tag}`)

  return true
}

export const resolveReleasePlan = async ({ repository, sha, token, version, request = fetch }) => {
  if (!/^[\w.-]+\/[\w.-]+$/u.test(repository ?? '') || !/^[0-9a-f]{40}$/u.test(sha ?? '') || !token) {
    throw new Error('The release plan needs GITHUB_REPOSITORY, a full RELEASE_SHA and GITHUB_TOKEN.')
  }

  if (typeof version !== 'string' || !semver.test(version))
    throw new Error(`Package version ${String(version)} is not valid SemVer.`)

  const [{ published, gitHead }, tagged] = await Promise.all([
    readPublishedVersion({ version, request }),
    hasReleaseTag({ repository, version, token, request })
  ])

  return planRelease({ version, sha, published, gitHead, tagged })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_OUTPUT: output, GITHUB_REPOSITORY: repository, GITHUB_TOKEN: token, RELEASE_SHA: sha } = process.env

  try {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    const plan = await resolveReleasePlan({ repository, sha, token, version })

    process.stdout.write(plan.warning ? `::warning::${plan.warning}\n` : `::notice::${plan.notice}\n`)

    const outputs = {
      action: plan.action,
      version: plan.version,
      sha,
      dist_tag: plan.distTag,
      prerelease: String(plan.prerelease)
    }

    if (output)
      appendFileSync(
        output,
        Object.entries(outputs)
          .map(([name, value]) => `${name}=${value}\n`)
          .join('')
      )
  } catch (error) {
    process.stdout.write(`::error::${error instanceof Error ? error.message : 'The release plan failed.'}\n`)

    process.exitCode = 1
  }
}
