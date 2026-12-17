import { writeFile } from 'node:fs/promises'

import { vectors } from './brand.mjs'

for (const [file, svg] of Object.entries(vectors)) {
  await writeFile(new URL(`../public/${file}`, import.meta.url), svg)
}
