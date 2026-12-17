/** A plain object, such as parsed JSON, but not an array or null. */
export const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
)
