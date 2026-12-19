# AI Working Guide

`@santi020k/og` is a renderer-agnostic Open Graph image generator. Keep the orchestration core
independent from any product brand or framework.

- Public types and generation behavior live in `src`.
- Sharp, Satori and Takumi integrations live behind the `@santi020k/og/sharp`,
  `@santi020k/og/satori` and `@santi020k/og/takumi` exports.
- Project-specific content discovery, copy, assets, and card design belong in consumer configs.
- Preserve deterministic output, path traversal protection, content-aware caching, and tracked-only
  cleanup.
- Add tests for public behavior changes and update the README or migration guide for user-facing API
  changes.
- Run `pnpm run validate` before handoff. Treat every lint warning and TypeScript diagnostic as a
  failure to resolve.
- `tsc` is TypeScript 7 (`typescript-7` in `packages/og`). It has no JavaScript API, so the web app keeps
  `typescript` on TypeScript 6 for `astro check`. Drop the split once `astro check` supports 7.

<!-- santi020k-quality-policy:start -->
## Linting and TypeScript quality policy

- Use Pawl for linting and formatting, and Quality to run the repository's checks. Do not add
  ESLint or Prettier.
- Treat every Pawl warning and TypeScript diagnostic as work to resolve, not successful output.
- Run `pnpm run lint` and `pnpm run typecheck` before handoff. Change rules only in
  `pawl.config.ts`, then run `pnpm exec pawl sync`; never edit `biome.json` by hand.
- Fix the underlying implementation. Do not lower rule severity, widen ignores, or add
  `biome-ignore`, `@ts-ignore`, `@ts-expect-error`, `any`, unsafe casts, or non-null assertions
  merely to make a check pass.
- A narrow suppression is acceptable only when the root cause cannot be fixed safely. Explain why,
  scope it to the smallest surface, and leave a tracking path.
- Fix all safe and feasible diagnostics you encounter, including pre-existing ones exposed by the
  work. Never finish while feasible warnings or type errors remain.
- If an external or unrelated blocker cannot be resolved safely, report the exact command, file,
  and diagnostic instead of hiding it.
<!-- santi020k-quality-policy:end -->
