<h1 align="center">
  <a href="https://og.santi020k.com/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/readme-dark.svg">
      <img src="apps/web/public/readme-light.svg" alt="@santi020k/og — Open Graph images from your content" width="1200">
    </picture>
  </a>
</h1>

<p align="center">Generate deterministic social cards with a preset or your own renderer.</p>

[Website](https://og.santi020k.com) ·
[OG checker](https://og.santi020k.com/checker) ·
[npm](https://www.npmjs.com/package/@santi020k/og) ·
[Package guide](packages/og/README.md) ·
[Stability](packages/og/STABILITY.md) ·
[Releases](https://github.com/santi020k/og/releases) ·
[Issues](https://github.com/santi020k/og/issues) ·
[Contributing](CONTRIBUTING.md)

<p align="center">
  <a href="https://github.com/santi020k/og/actions/workflows/ci.yml"><img src="https://github.com/santi020k/og/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@santi020k/og"><img src="https://img.shields.io/npm/v/@santi020k/og.svg" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@santi020k/og"><img src="https://img.shields.io/npm/dm/@santi020k/og.svg" alt="npm downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="license"></a>
</p>

Use `@santi020k/og` with Astro, Next.js, React, Vue, Vite, plain Node.js, monorepos, Markdown collections, CMS data,
or a static array. Start with one of sixteen presets and seven themes, then add your content and brand. The package handles rendering, output paths, content-aware caching, bounded
concurrency, safe cleanup, encoding, and CI verification. A custom Sharp or Satori renderer remains
available when a project needs a unique composition. Framework-neutral metadata helpers reuse the
same page definition for canonical, Open Graph, X, robots, plain HTML, Next.js, React, and Vue metadata.
The website checker and `santi-og inspect` analyze the result for deployed and localhost projects.
Repositories using [`quality`](https://quality.santi020k.com/adapters/) receive native workspace
detection and normalized stale-output diagnostics from `santi-og check --json`, and can report
`audit --json` and `inspect --json` findings through the `santi-og-json` parser.

**Explore:** [Quick start](#quick-start) · [Visual examples](#visual-examples) · [Workspace](#workspace) · [Development](#development) · [Deployment and release](#deployment-and-release)

## Quick start

```bash
pnpm add -D @santi020k/og
pnpm exec santi-og init --preset article --theme paper
pnpm exec santi-og generate
```

Replace the sample card and brand in the generated `og.config.mjs`. There is no SVG template to
maintain. Omit the flags to start with the product preset on the midnight theme.

**[Upgrading from 1.x](packages/og/docs/migrating-existing-projects.md#upgrading-from-1x)?**
Preview workspace edits with `upgrade --dry-run`. Review the stricter audit and route checks,
compare your existing images, then regenerate and rebuild with the refreshed manifest.

## Check a site before deployment

After building the site, run the [launch audit](packages/og/docs/site-metadata-and-auditing.md#block-a-broken-launch)
against the directory you deploy. Supply the production URL even when running locally.

```bash
pnpm exec santi-og audit --site dist --site-url https://example.com --launch
```

The command exits with an error for missing pages, blocked crawling, mismatched canonical or
social URLs, broken local cards or icons, and missing sitemap coverage. Add `--fail-on-warnings` to enforce
snippet budgets and other recommendations. The [website config](apps/web/og.audit.config.mjs)
runs both checks on every build through the Astro integration.

In a pull request, compare the build with the main branch's to catch pages that lose their social image,
canonical URL or indexing. The [workflow example](packages/og/docs/site-metadata-and-auditing.md#compare-builds-in-pull-requests)
posts the result as a comment:

```bash
pnpm exec santi-og diff base/dist dist --markdown
```

After deployment, check every page in the sitemap:

```bash
pnpm exec santi-og inspect https://example.com --sitemap --fail-on-warnings
```

## Visual examples

| Article                                                    | Code                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------- |
| ![Article preset](apps/web/public/og/presets/article.webp) | ![Code preset](apps/web/public/og/presets/code.webp)     |
| **Cover**                                                  | **Stats**                                                |
| ![Cover preset](apps/web/public/og/presets/cover.webp)     | ![Stats preset](apps/web/public/og/presets/stats.webp)   |
| **Release**                                                | **Poster**                                               |
| ![Release preset](apps/web/public/og/presets/release.webp) | ![Poster preset](apps/web/public/og/presets/poster.webp) |

See every preset, theme, and size rendered with real package output in the
[live gallery](https://og.santi020k.com/#examples), then open the
[example-led documentation](https://og.santi020k.com/docs/) to copy a preset, portable metadata, Markdown content,
Sharp, or Satori configuration. The [package guide](packages/og/README.md) also covers static
assets, worker threads, caching, cleanup, and migration guidance.

## Workspace

| Workspace                    | Purpose                                                     | Destination                                                                                 |
| ---------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [`packages/og`](packages/og) | Publishable generator, CLI, renderers, and programmatic API | [npm](https://www.npmjs.com/package/@santi020k/og) · [Package guide](packages/og/README.md) |
| [`apps/web`](apps/web)       | Astro website, branding, metadata, and social card          | [Website](https://og.santi020k.com)                                                         |

## Development

```bash
pnpm install
pnpm dev
```

Run the complete package and website quality suite before shipping:

```bash
pnpm validate
```

The release gate also installs the packed package into plain Node.js, Astro, Next.js, Vite with React, and Vue projects:

```bash
pnpm test:consumers
```

## Deployment and release

The website and its protected public-URL inspection function deploy to the `santi020k-og`
Cloudflare Pages project when changes reach `main`. The CI run on that `main` commit deploys only
after every required check passes: validation on Node.js 22 and 24 and the packed consumer tests.
A commit that changes only root prose such as this README deploys nothing. A manual run of
**Deploy website** validates `main` on both Node.js versions first. Each deployment checks `main`
again before it builds, and leaves the work to a newer commit that changes the website, so an
older build never replaces a newer one. GitHub uses the `website-production`
environment, the `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` secrets, and these repository variables:

- `CLOUDFLARE_PAGES_PROJECT_NAME=santi020k-og`
- `PUBLIC_SITE_URL=https://og.santi020k.com`

The scheduled **Production metadata score** workflow runs the inspector against every configured
consumer homepage and fails unless each site scores exactly 100. Static consumer builds also run
`santi-og audit` against their final HTML, images, route manifest, sitemap, robots policy, and
redirects before deployment.

Package releases start from change files. A pull request that changes the package for its users adds
one with `quality release add patch|minor|major --message "..."`. `quality release version` turns the
pending files into the next version, the changelog entry and the regenerated cards. Once that version
is on `main` and CI passes, the **Release** workflow publishes it if npm does not have it yet.
Prerelease versions go to the `next` dist-tag. Commits that keep the version release nothing. Publishing uses npm trusted publishing through GitHub OIDC,
without an npm token. Configure the package publisher for owner `santi020k`, repository `og`,
workflow `release.yml`, and environment `release`, with direct publishing allowed. The workflow
publishes with npm provenance, verifies the registry result, and then rebuilds
registry-installed consumers before creating the matching Git tag and GitHub release. See
the [release acceptance checklist](packages/og/docs/release-acceptance.md) for the complete gate.

## Find your next step

| Resource                                       | Use it for                                              |
| ---------------------------------------------- | ------------------------------------------------------- |
| [`@santi020k/og`](packages/og/README.md)       | Focused installation and usage reference.               |
| [Stability contract](packages/og/STABILITY.md) | Compatibility and release expectations.                 |
| [Contributing](CONTRIBUTING.md)                | Contributor setup and validation workflow.              |
| [Security policy](SECURITY.md)                 | Private vulnerability reporting and support boundaries. |

## License

MIT. See [LICENSE](LICENSE).
