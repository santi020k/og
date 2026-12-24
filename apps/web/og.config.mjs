import { definePresetConfig } from '@santi020k/og/presets'
import { presetExamples, sizeExamples, themeNames } from './presets.mjs'
import { pages, site, themeColors } from './site.mjs'

const productImage = {
  image: 'public/icon.svg',
  imagePresentation: { background: '#071815', fit: 'contain', padding: 15 }
}

const galleryCards = presetExamples.map(({ data }) => ({
  aliases: data.variant === 'product' ? ['default.webp'] : undefined,
  data,
  output: `presets/${data.variant}.webp`,
  sources: data.image ? [data.image] : undefined
}))

const themeCards = themeNames.map(theme => ({
  data: {
    badge: theme,
    title: 'Your words. Your palette.',
    description: 'Start from a theme, then adjust any color.',
    theme,
    variant: 'article'
  },
  output: `themes/${theme}.webp`
}))

const sizeCards = sizeExamples.map(({ data, height, output, width }) => ({ data, height, output, width }))

export default definePresetConfig({
  routeManifest: { file: 'public/og/manifest.json', publicPath: '/og', cacheBust: true },
  cards: [
    ...Object.values(pages).map(page =>
      site.card(page, {
        data: definition => ({
          title: definition.title,
          description: page.cardDescription,
          variant: page.variant,
          badge: page.pathname === '/' ? 'Open Graph' : page.title,
          ...(page.variant === 'product' ? productImage : {})
        })
      })
    ),
    ...galleryCards,
    ...themeCards,
    ...sizeCards
  ],
  cache: { sources: ['presets.mjs', 'public/icon.svg'] },
  clean: true,
  icons: {
    background: '#071815',
    favicon: 'public/favicon.svg',
    manifest: {
      backgroundColor: themeColors.dark,
      description: 'Renderer-agnostic Open Graph image generation.',
      id: '/',
      lang: 'en',
      name: '@santi020k/og',
      scope: '/',
      shortName: 'santi og',
      startUrl: '/',
      themeColor: themeColors.dark
    },
    source: 'public/icon.svg'
  },
  outputDirectory: 'public/og',
  preset: {
    brand: { domain: 'og.santi020k.com', logo: 'public/icon.svg', name: '@santi020k/og' },
    remoteImages: { cacheDirectory: '.og-remote-cache' },
    theme: 'forest'
  }
})
