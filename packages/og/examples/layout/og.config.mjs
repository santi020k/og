import { definePresetConfig } from '@santi020k/og/presets'

const plan = {
  layout: 'pricing',
  title: 'Simple pricing for small teams',
  description: 'Everything included. Cancel whenever you like.',
  badge: 'Pricing',
  price: '€29',
  period: 'per month'
}

export default definePresetConfig({
  cards: [
    { data: plan, output: 'pricing.webp' },
    { data: { ...plan, theme: 'ocean' }, height: 1080, output: 'pricing-square.webp', width: 1080 }
  ],
  clean: true,
  outputDirectory: 'public/og',
  preset: {
    brand: { domain: 'example.com', name: 'Example' },
    layouts: {
      pricing: ({ accent, copy, data, height, text, theme, width }) => {
        const bottom = height - 98
        const right = width - 72

        return (
          copy({ bottom, top: 136, width: 600, x: 72 }) +
          text(data.price, {
            align: 'right',
            color: accent,
            letterSpacing: -6,
            size: 170,
            weight: 800,
            x: right,
            y: bottom - 120
          }) +
          text(data.period, { align: 'right', color: theme.muted, size: 30, x: right, y: bottom - 66 })
        )
      }
    },
    theme: 'paper'
  }
})
