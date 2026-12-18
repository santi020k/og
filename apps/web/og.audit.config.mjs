import { defineAuditConfig } from '@santi020k/og/audit/config'
import { standardAuditRules } from '@santi020k/og/audit/rules'
import { hostedCanonicalRule } from './scripts/hosted-canonical.mjs'
import { siteUrl } from './site.mjs'

export default defineAuditConfig({
  directory: 'dist',
  failOnWarnings: true,
  launch: { requiredRoutes: ['/', '/docs/', '/checker/'] },
  manifest: 'dist/og/manifest.json',
  maxImageBytes: 1_000_000,
  siteUrl,
  requireUniqueImages: true,
  rules: [hostedCanonicalRule],
  ...standardAuditRules({
    browser: { requireInstallable: true, severity: 'error' },
    sitemap: { reportOrphans: true },
    robots: {
      requiredDirectives: [{ name: 'Allow', value: '/' }],
      expectedSitemaps: [new URL('/sitemap-index.xml', siteUrl).href]
    }
  })
})
