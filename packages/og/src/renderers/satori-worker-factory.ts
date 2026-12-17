import type { OgRenderer } from '../types.js'

import { createSatoriRenderer, type SatoriRendererOptions } from './satori.js'

// Options come from a user module, and createSatoriRenderer only reads them when a card renders.
const isSatoriRendererOptions = (value: unknown): value is SatoriRendererOptions<unknown> => (
  typeof value === 'object' && value !== null &&
  'template' in value && typeof value.template === 'function' &&
  'satori' in value && typeof value.satori === 'object' && value.satori !== null
)

export default (options: unknown): OgRenderer => {
  if (!isSatoriRendererOptions(options)) {
    throw new TypeError(
      'Satori worker renderer options must be an object with a template function and satori options.'
    )
  }

  return createSatoriRenderer(options)
}
