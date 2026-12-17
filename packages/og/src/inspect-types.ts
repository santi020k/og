import type { BrowserMetadata } from './browser-metadata.js'

export type InspectionStatus = 'error' | 'pass' | 'warning'

export interface InspectionCheck {
  code: string
  label: string
  message: string
  status: InspectionStatus
}

export interface InspectedImage {
  bytes?: number
  contentType?: string
  height?: number
  status?: number
  url: string
  width?: number
}

export interface InspectedMetadata {
  browser: BrowserMetadata
  canonical?: string
  description?: string
  h1Count: number
  language?: string
  openGraph: Readonly<Record<string, string>>
  robots?: string
  schemaTypes: readonly string[]
  title?: string
  twitter: Readonly<Record<string, string>>
}

export interface UrlInspection {
  checks: readonly InspectionCheck[]
  elapsedMilliseconds: number
  finalUrl: string
  image?: InspectedImage
  metadata: InspectedMetadata
  redirects: readonly string[]
  requestedUrl: string
  responseStatus: number
  score: number
  summary: Readonly<Record<InspectionStatus, number>>
}

export interface InspectUrlOptions {
  authorizeUrl?: (url: URL) => Promise<void> | void
  fetcher?: typeof fetch
  maxHtmlBytes?: number
  maxImageBytes?: number
  maxRedirects?: number
  timeoutMilliseconds?: number
}

export const check = (
  status: InspectionStatus,
  code: string,
  label: string,
  message: string
): InspectionCheck => ({ code, label, message, status })

/** Score inspection checks from 0–100, with warnings earning half credit. */
export const scoreInspectionChecks = (checks: readonly InspectionCheck[]): number => {
  if (checks.length === 0) return 0

  const earned = checks.reduce((total, item) => {
    if (item.status === 'pass') return total + 1

    if (item.status === 'warning') return total + 0.5

    return total
  }, 0)

  return Math.round((earned / checks.length) * 100)
}
