/** Shared validation for page metadata and the JSON-LD built from it, so both report a field the same way. */

/** Require visible text in a field. */
export const assertText = (value: string, field: string): string => {
  if (value.trim().length === 0) throw new Error(`${field} must not be empty`)

  return value
}

/** An absolute http or https URL. A relative value resolves against base. */
export const httpUrl = (value: string | URL, base: string | URL | undefined, field: string): URL => {
  const url = URL.parse(String(value), base === undefined ? undefined : String(base))

  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new Error(`${field} must be an http or https URL: ${String(value)}`)
  }

  return url
}

/** A date as an ISO 8601 string in UTC. */
export const isoDateString = (value: Date | string, field: string): string => {
  const date = value instanceof Date ? value : new Date(value)

  if (Number.isNaN(date.valueOf())) throw new Error(`${field} must be a valid date`)

  return date.toISOString()
}
