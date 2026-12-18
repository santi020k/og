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
    }
  ]
})
