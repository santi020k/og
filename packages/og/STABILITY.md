# Stability and compatibility

Version 2 retains the 1.x entry points, version 1 route manifest and CLI result fields.
The [upgrade guide](docs/migrating-existing-projects.md#upgrading-from-1x) covers stricter
validation, decoded HTML, install policy and changes to generated images and caches.

## Supported runtime

- Node.js 22.18 or newer is required.
- The complete validation suite runs on Node.js 22 and 24.
- The package uses standard `Response` objects for runtime image routes and does not import a web
  framework at runtime.

## Build-time dependency model

The package intentionally ships Sharp, Satori, Resvg, Fontkit, and the bundled Inter and JetBrains
Mono fonts as regular dependencies. The primary workflow installs `@santi020k/og` as a development dependency, generates
static images before the application build, and deploys only the generated assets. Keeping both
renderers available makes the CLI, presets, and custom-renderer escape hatches work immediately and
avoids optional-native-dependency failures across package managers.

Takumi is the exception. `@santi020k/og/takumi` needs the optional peer dependencies
`@takumi-rs/core` and `@takumi-rs/helpers` at the exact version tested with each release.
`@santi020k/og/react` needs React 19 or newer, an optional peer dependency that only projects
importing it install. `@santi020k/og/vite` and `@santi020k/og/metadata/unhead` declare no peer
dependency: they use the Vite plugin and Unhead input shapes without importing either package.

The metadata entry points (`metadata`, `metadata/html`, `metadata/json-ld`, `metadata/next`,
`metadata/unhead`, `react`, `schema` and `site`) import no Node.js modules, so browser and edge
bundles can include them. A test keeps it that way.

These dependencies do not enter a browser bundle or static deployment unless a consumer imports
the package into its application runtime. A project using on-demand image responses should treat
the renderer and its native binaries as server deployment dependencies.

## Public contract

The subpaths declared in `package.json#exports`, their exported TypeScript declarations, documented
CLI commands, machine-readable JSON output, configuration shapes, cache safety, route-manifest
format, and tracked-only cleanup behavior are the public contract.

From 1.0 onward:

- Removing or incompatibly changing a public export, documented configuration field, manifest
  field, or JSON result field requires a major release.
- New optional fields, new exports, additional diagnostics, and new CLI commands may ship in a
  minor release.
- Fixes that make validation stricter may ship in a minor release when they enforce an already
  documented invariant. Newly introduced policy remains opt-in.
- Deprecated APIs remain available for at least one minor release and include a documented
  migration path before removal in the next major.

The stable package subpaths are:

- `@santi020k/og`
- `@santi020k/og/astro`, `@santi020k/og/astro/head`, `@santi020k/og/astro/integration`, and
  `@santi020k/og/astro/starlight`
- `@santi020k/og/audit`, `@santi020k/og/audit/config`, and `@santi020k/og/audit/rules`
- `@santi020k/og/inspect`
- `@santi020k/og/content`
- `@santi020k/og/locales`
- `@santi020k/og/metadata`, `@santi020k/og/metadata/html`, `@santi020k/og/metadata/json-ld`, and
  `@santi020k/og/metadata/next`
- `@santi020k/og/presets`
- `@santi020k/og/runtime`
- `@santi020k/og/schema`
- `@santi020k/og/sharp` and `@santi020k/og/satori`
- `@santi020k/og/site`

These are experimental. Their options and output can change in a minor release, which the changelog
will call out:

- `@santi020k/og/takumi`.
- `@santi020k/og/vite`, which depends on Vite's plugin hooks.
- `@santi020k/og/react` and `@santi020k/og/metadata/unhead`, which follow how React and Unhead place
  head tags.
- The `santi-og diff` command and `diffBuilds()`: which changes count as errors or warnings, and the
  Markdown layout. The JSON result fields follow the public contract.

Deprecated in 2.0 and removed in 3.0: `collectAstroContentCards`, `readAstroContent`,
`AstroContentCardOptions` and `AstroContentEntry` from `@santi020k/og/astro`. Use `collectContentCards`,
`readContent`, `ContentCardOptions` and `ContentEntry` from `@santi020k/og/content`.

Severities of new recommended checks are not a semantic-versioning boundary either. A minor release
can add a warning, which lowers inspection scores and fails audits that use `failOnWarnings`. New
errors follow the stricter-validation rule above.

## Intentionally outside the compatibility promise

- Files under `dist` that are not reachable through the export map are private.
- Human-readable CLI wording and diagnostic ordering may improve without a major release. Use JSON
  or SARIF output for automation.
- Exact preset pixels are not a semantic-versioning boundary. Rendering changes update the preset
  cache version; consumers requiring visual parity should pin the package and run `santi-og compare`.
- Product copy, brand policy, locale topology, redirects, severity choices, and remote image digests
  remain consumer-owned configuration.

## 1.0 acceptance

The stable export surface is locked by public contract tests. The complete suite runs on Node.js 22
and 24, and plain Node.js, Astro, Next.js, Vite with React, and Vue consumers build from both the
packed candidate and the published registry artifact. The hosted checker is protected by application URL policy,
same-origin request validation, server-validated single-use Turnstile tokens, and the Workers
public-network egress boundary.

The executable acceptance criteria live in [the release checklist](./docs/release-acceptance.md).
Future changes follow the compatibility and deprecation policy above.
