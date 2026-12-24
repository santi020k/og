import type { AuditSiteRule } from './audit.js'
import { standardAuditRules } from './audit-rules.js'

const ruleName = (rule: AuditSiteRule): unknown => ('standardRule' in rule ? rule.standardRule : undefined)

export const withStandardRules = (configured: readonly AuditSiteRule[]): AuditSiteRule[] => {
  const active = new Set(configured.map(ruleName))

  return [...configured, ...standardAuditRules().siteRules.filter(rule => !active.has(ruleName(rule)))]
}
