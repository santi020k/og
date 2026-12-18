import { definePolicy } from '@santi020k/pawl'

export default definePolicy({
  extends: '@santi020k/pawl-policy',
  engine: 'biome',
  formatter: 'biome',
  ignore: [
    // `generate:og` writes these files from apps/web/og.config.mjs.
    'apps/web/public/og/manifest.json',
    'apps/web/public/site.webmanifest'
  ],
  biomeOptions: {
    // Every test in this repository is written with test(), inside describe() blocks too.
    'vitest/consistent-test-it': { function: 'test', withinDescribe: 'test' }
  },
  overrides: [
    {
      // Biome cannot resolve Astro's virtual modules or .astro default exports; `astro check` does.
      files: ['apps/web/**/*.astro', 'packages/og/astro/**/*.astro'],
      rules: { 'import/no-unresolved': 'off' }
    },
    {
      // A type-only import for Starlight sites, which install Starlight themselves.
      files: ['packages/og/astro/StarlightMetadataHead.astro'],
      rules: { 'import/no-extraneous-dependencies': 'off' }
    },
    {
      // The examples import the package the way a project that installs it does.
      files: ['packages/og/examples/**'],
      rules: { 'import/no-unresolved': 'off' }
    },
    {
      // Biome reads React's CommonJS entry, which has no static named exports; TypeScript checks the import
      // against @types/react. The JSON-LD script needs raw text, which serializeJsonLd escapes.
      files: ['packages/og/src/react.ts'],
      rules: { 'import/no-unresolved': 'off', 'react/no-danger': 'off' }
    },
    {
      // Stream reads, first-match file lookups, the worker queue and ordered writes depend on the previous
      // step. Independent work runs through mapConcurrent.
      files: [
        'apps/web/scripts/generate-brand.mjs',
        'packages/og/src/audit-browser.ts',
        'packages/og/src/audit-images.ts',
        'packages/og/src/audit-rules.ts',
        'packages/og/src/audit.ts',
        'packages/og/src/build-diff.ts',
        'packages/og/src/clean.ts',
        'packages/og/src/compare.ts',
        'packages/og/src/concurrency.ts',
        'packages/og/src/content.ts',
        'packages/og/src/generate.ts',
        'packages/og/src/hash.ts',
        'packages/og/src/inspect-fetch.ts',
        'packages/og/src/inspect-site.ts',
        'packages/og/src/project.ts',
        'packages/og/src/remote-image.ts',
        'packages/og/src/renderers/takumi.ts',
        'packages/og/src/sources.ts',
        'packages/og/src/typography.ts',
        'packages/og/src/upgrade.ts'
      ],
      rules: { 'no-await-in-loop': 'off' }
    },
    {
      // Each case reuses one fixture directory or build, so its steps run in order.
      files: ['packages/og/tests/**'],
      rules: { 'no-await-in-loop': 'off' }
    },
    {
      // These run directly with Node.js in CI, never as cached Turbo tasks.
      files: ['packages/og/scripts/**', 'packages/og/tests/quality-impact.node-test.mjs'],
      rules: { 'turbo/no-undeclared-env-vars': 'off' }
    },
    {
      // Untyped tests read JSON from command output, which is always `any` here.
      files: ['packages/og/tests/**/*.mjs'],
      rules: { '@typescript-eslint/no-unsafe-return': 'off' }
    },
    {
      // The template literals belong to the worker programs that these tests write to disk.
      files: ['packages/og/tests/worker-pool.test.ts', 'packages/og/tests/worker.test.mjs'],
      rules: { 'biome:suspicious/noTemplateCurlyInString': 'off' }
    },
    {
      // This artwork is drawn into the website's social cards and is never shown on a page.
      files: ['apps/web/assets/**/*.svg'],
      rules: { 'biome:a11y/noSvgWithoutTitle': 'off' }
    },
    {
      // The stylesheet is ordered by page section, so moving rules to satisfy specificity order would change
      // the cascade. !important keeps [hidden] and reduced motion ahead of component styles.
      files: ['apps/web/src/styles/global.css'],
      rules: { 'biome:style/noDescendingSpecificity': 'off', 'biome:complexity/noImportantStyles': 'off' }
    }
  ]
})
