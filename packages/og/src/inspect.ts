/**
 * Inspect deployed pages without a framework integration. The page checks live in inspect-page.ts, the
 * comparison across a site in inspect-site.ts, and the guarded fetching both use in inspect-fetch.ts.
 */
export { inspectHtml, inspectUrl } from './inspect-page.js'
export {
  type InspectSiteOptions,
  inspectSite,
  type SiteInspection,
  type SiteInspectionFailure
} from './inspect-site.js'
export {
  type InspectedImage,
  type InspectedMetadata,
  type InspectionCheck,
  type InspectionStatus,
  type InspectUrlOptions,
  scoreInspectionChecks,
  type UrlInspection
} from './inspect-types.js'
export { assertPublicInspectionUrl } from './public-url.js'
