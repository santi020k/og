import { fileURLToPath } from 'node:url'

import {
  auditForIntegration,
  generateForIntegration,
  type IntegrationLogger,
  type OgIntegrationAuditOptions
} from './integration.js'

/** Build audit settings. og.audit.config.mjs supplies the rest. */
export type OgAstroAuditOptions = OgIntegrationAuditOptions

export interface OgAstroOptions {
  /**
   * Audit the built site after `astro build`, and fail the build on errors. Defaults to true, which reads
   * og.audit.config.mjs when the project has one. Pass options, or false to skip the audit.
   */
  audit?: boolean | OgAstroAuditOptions
  /**
   * Generate cards and icons before `astro dev` and `astro build`. Defaults to true, which reads
   * og.config.mjs when the project has one. Pass a config path, or false to skip generation.
   */
  generate?: boolean | string
}

/** Astro integration that keeps generated images current and audits every build. */
const og = (options: OgAstroOptions = {}) => {
  let root = process.cwd()
  let site: string | undefined

  return {
    hooks: {
      'astro:build:done': async ({ dir, logger }: { dir: URL; logger: IntegrationLogger }): Promise<void> => {
        if (options.audit === false) return

        await auditForIntegration(
          typeof options.audit === 'object' ? options.audit : {},
          { cwd: root, directory: fileURLToPath(dir), siteUrl: site },
          logger
        )
      },
      'astro:config:setup': async ({
        command,
        config,
        logger
      }: {
        command: string
        config: { root: URL; site?: string | undefined }
        logger: IntegrationLogger
      }): Promise<void> => {
        root = fileURLToPath(config.root)

        site = config.site

        if (command === 'dev' || command === 'build') await generateForIntegration(options.generate, root, logger)
      }
    },
    name: '@santi020k/og'
  }
}

export default og
