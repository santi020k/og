# Release acceptance

Each release requires evidence from the release commit for every item below.

## Repository state

- The release branch starts from the latest `main` and contains every unique change from remaining
  local and remote branches.
- The package version, generator version, changelog, and documentation agree on the same SemVer
  version. The Release workflow reads the version from `packages/og/package.json`.
- The public export contract tests show no accidental subpath or root-export changes.
- Dependency manifests and the lockfile use the latest stable releases compatible with Node.js 22,
  Node.js 24, and the declared peer graph. Incompatible next-major tools are not forced into the
  release.

## Automated validation

- `pnpm run validate` passes without lint warnings, TypeScript diagnostics, test failures, spelling
  findings, package-layout findings, or build failures.
- GitHub runs the complete suite on Node.js 22 and 24.
- `pnpm run test:consumers` packs the candidate, installs it without workspace links, renders
  images in plain Node.js, and checks canonical, Open Graph and Twitter metadata in the final
  HTML from Astro and Next.js.
- The Release workflow starts only after a successful CI push run on `main` of this repository,
  or from a manual run on `main`. It publishes only when npm does not have the package version.
- The Release workflow skips its own repository validation and packed-consumer run only when the
  GitHub API confirms a completed, successful CI push run on `main` for the release commit. That
  run covers the complete suite on Node.js 22 and 24 and the packed consumers. A missing, failed,
  cancelled, in-progress or unreadable result runs both steps in the release job. Set the
  `revalidate` input on a manual run to repeat them regardless.
- Every publication runs a fresh dependency audit at moderate severity or above, even when
  the exact commit already has successful CI evidence. Audits are never restored from task caches.
- Publication always rebuilds and validates the package through `prepack`.
- The Release workflow repeats the consumer suite against the exact package downloaded from npm
  before creating the Git tag and GitHub release.

## Hosted checker

- Requests must originate from the checker site, pass a server-validated single-use Cloudflare
  Turnstile challenge, and target HTTP or HTTPS on a standard port.
- Literal and DNS-resolved private or reserved destinations are rejected before fetch, including
  every redirect and social-image request.
- HTML and image response limits, redirect limits, and a shared timeout bound outbound work.
- The Cloudflare Workers runtime supplies the public-network egress boundary; deployments must not
  add a private-network or VPC binding to the checker.

## Release and deployment

- The packed artifact passes `publint`, contains the documented Astro components and stability
  contract, and exposes only the reviewed package subpaths.
- npm publication uses GitHub OIDC trusted publishing without a token, includes provenance, and
  is verified from the registry. Stable versions use the `latest` dist-tag and prerelease versions
  use `next`. The package publisher allows direct publishing and matches
  `santi020k/og`, `release.yml`, and environment `release`.
- The website deployment succeeds and the live checker accepts a verified public URL, rejects
  missing or invalid verification, and rejects a private address.
- The matching Git tag and GitHub release are created only after registry verification succeeds.

## Publication and recovery

Open the release branch as a pull request into `main`, resolve review findings, and wait for
required CI and the Node.js 22/24 consumer gates before merging. Merging starts the release: once
CI passes on the merge commit, the Release workflow publishes the new package version, verifies
it, and creates the tag and GitHub Release. Publication is refused from other branches. Verify that
the workflow, npm artifact, tag, and GitHub Release all refer to that merged commit. The website
deployment also runs only from `main`, and only after CI passes for that commit.

A published npm version or Git tag must never be replaced. If publication has not happened, fix
the candidate and rerun the failed workflow. If a step fails after publication, rerun the failed
Release run: it skips publishing and finishes the verification, tag, and GitHub Release from the
same commit. Later `main` commits with the same version leave it untagged and warn instead. If the
published package itself is broken, fix forward with a new patch version through the same
pull-request and Actions workflow.
For a website regression, revert the offending changes through a reviewed pull request into
`main`; the normal deployment workflow restores the previous behavior. Preserve the release
evidence and rerun live metadata, sitemap, and checker smoke checks after recovery.
