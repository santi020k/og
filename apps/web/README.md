<p align="center">
  <a href="../../README.md">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/readme/workspace-dark.svg">
      <img src="../../docs/assets/readme/workspace-light.svg" alt="@santi020k/og — Your content. A consistent first impression." width="1200" height="220">
    </picture>
  </a>
</p>

<h1 align="center">Website</h1>

<p align="center">
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-13967e?style=flat-square" alt="License: MIT"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/built_with-Astro-146945?style=flat-square" alt="Built With: Astro"></a>
</p>

<p align="center">
  <a href="../../README.md">Project overview</a> ·
  <a href="package.json">Package manifest</a> ·
  <a href="#resources">Resources</a>
</p>

**On this page:** [First run](#first-run) · [Source map](#source-map) · [Build verification](#build-verification) · [Workspace commands](#workspace-commands) · [Resources](#resources)

Documentation, visual examples, and the social-image checker.

## First run

The website consumes the local package CLI for image generation, so build the package before
starting the Astro app. Run from the repository root:

```bash
pnpm install
pnpm --filter @santi020k/og run build
pnpm --filter @santi020k/og-web run dev
```

## Source map

| Area | Responsibility |
| --- | --- |
| [src](src) | Public website and documentation. |
| [functions/api](functions/api) | Cloudflare Pages checker endpoint. |
| [og.config.mjs](og.config.mjs) | The website's social image definitions. |
| [Package guide](../../packages/og/README.md) | CLI, renderers, and public API. |

## Build verification

The build prepares brand and social assets, checks Astro, builds the site, audits metadata, and
bundles Pages Functions. Keep the endpoint's URL validation and private-network restrictions intact.

## Workspace commands

Run from the repository root after its documented setup. Use the Node.js and pnpm versions
declared in the root [package.json](../../package.json).

| Task | Command |
| --- | --- |
| Start local development | `pnpm --filter @santi020k/og-web run dev` |
| Build or compile this workspace | `pnpm --filter @santi020k/og-web run build` |
| Lint this workspace | `pnpm --filter @santi020k/og-web run lint` |
| Check types | `pnpm --filter @santi020k/og-web run typecheck` |
| Run workspace tests | `pnpm --filter @santi020k/og-web run test` |

## Resources

[Project overview](../../README.md) · [Contributing](../../CONTRIBUTING.md) · [License](../../LICENSE)
