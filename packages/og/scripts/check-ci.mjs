import { execFileSync } from 'node:child_process'

import { planScope } from './ci-scope.mjs'

const plan = planScope({
  base: process.env.CI_BASE_SHA,
  head: process.env.CI_HEAD_SHA || 'HEAD',
  full: process.argv.includes('--full')
})

const run = args => execFileSync('pnpm', args, { stdio: 'inherit' })

process.stdout.write(`CI scope: ${JSON.stringify(plan)}\n`)

execFileSync(process.execPath, ['--test', 'packages/og/tests/ci-scope.test.mjs'], { stdio: 'inherit' })

run(['audit', '--audit-level', 'moderate'])

// CI runs Pawl, Tilde, actionlint and Astro Doctor once, through `quality check`.
if (plan.mode === 'full') {
  run(['exec', 'turbo', 'run', 'validate'])
} else {
  run(['exec', 'turbo', 'run', 'ci:web', '--filter=@santi020k/og-web'])
}
