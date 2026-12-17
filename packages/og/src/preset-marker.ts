const presetSettings = new WeakMap<object, string>()

/** Functions count by their source text. Values they close over stay invisible. */
const serialize = (settings: unknown): string => JSON.stringify(settings, (_, value: unknown) => (
  typeof value === 'function' ? Function.prototype.toString.call(value) : value
))

/** Remember what a preset renderer was configured with, so a changed option invalidates its cards. */
export const markPresetRenderer = <T extends object>(renderer: T, settings: unknown): T => {
  presetSettings.set(renderer, serialize(settings))

  return renderer
}

export const getPresetSettings = (renderer: unknown): string | undefined => (
  typeof renderer === 'function' ? presetSettings.get(renderer) : undefined
)

export const isPresetRenderer = (renderer: unknown): boolean => getPresetSettings(renderer) !== undefined
