# Preset design

Sixteen presets share one frame: a brand header, measured copy, and a footer for the author and
details. Type is sized for the small previews people see in feeds. Colors, fonts, names, domains,
and assets stay in your config.

## Choose a preset

| Variant      | Composition                                                          | Useful for                               |
| ------------ | -------------------------------------------------------------------- | ---------------------------------------- |
| `simple`     | Large type over concentric rings                                     | Home pages, announcements, general pages |
| `article`    | A layered editorial page                                             | Posts, release notes, essays             |
| `docs`       | A documentation window                                               | Guides, API references, component pages  |
| `product`    | Stacked tiles, or your image                                         | Tools, launches, landing pages           |
| `cover`      | Your image edge to edge, with a scrim under the copy                 | Photography, travel, features            |
| `code`       | A highlighted snippet in a window                                    | Quick starts, API changes, tutorials     |
| `stats`      | One to four large figures                                            | Benchmarks, reports, milestones          |
| `quote`      | A pull quote with its author                                         | Testimonials, interviews, talks          |
| `profile`    | A round portrait, or initials                                        | Authors, speakers, team pages            |
| `event`      | A calendar page                                                      | Meetups, webinars, release dates         |
| `release`    | A version number beside up to four changes                           | Changelogs, version announcements        |
| `screenshot` | Your image in a tilted browser window, over a blurred copy of itself | Websites, apps, dashboards               |
| `compare`    | Two figures side by side, the second on the accent color             | Before and after, plans, migrations      |
| `chart`      | Up to five horizontal bars                                           | Reports, surveys, benchmarks             |
| `bento`      | A title tile with smaller tiles for figures and the description      | Feature summaries, overviews             |
| `poster`     | One large title over light beams                                     | Campaigns, talks, landing pages          |

Set `preset.variant` for the whole site and `data.variant` on single cards. To try one in a new
project, run `santi-og init --preset code --theme ocean`.

## Give a card its data

Every preset requires a `title`. These fields are optional:

| Field                        | Effect                                                                                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`                | Up to two lines under the title, or one on `stats`, `compare`, `chart`, and a `release` with changes. `quote` does not show it.                                                                     |
| `badge`                      | Category above the title. It defaults to the preset's label. An empty string hides it. `compare`, `chart`, `bento`, and `poster` have no default.                                                   |
| `author`                     | `name`, with optional `role` and `avatar`. Appears in the footer, or as the credit on `quote`.                                                                                                      |
| `meta`                       | Short footer details, such as `['Oct 24, 2026', '6 min read']`.                                                                                                                                     |
| `image`                      | Replaces the artwork. Fills the canvas on `cover`, the portrait on `profile`, and the window on `screenshot`. `quote`, `stats`, `release`, `compare`, `chart`, `bento`, and `poster` do not use it. |
| `code`                       | A string, or `{ content, filename }`, for `code`.                                                                                                                                                   |
| `stats`                      | Up to four `{ value, label }` pairs for `stats` and `bento`.                                                                                                                                        |
| `event`                      | `{ day, month, time, location }` for `event`.                                                                                                                                                       |
| `release`                    | `{ version, changes }` for `release`. Each change has a `text` and an optional `kind`, such as `Added`.                                                                                             |
| `compare`                    | `{ before, after }` for `compare`. Each side has a `label`, a `value`, and an optional `note`.                                                                                                      |
| `chart`                      | Up to five `{ label, amount }` bars for `chart`. `value` replaces the printed amount, and `highlight` picks the accented bars. The last bar is accented by default.                                 |
| `address`                    | Text in the `screenshot` window's bar. It defaults to the domain. An empty string hides it.                                                                                                         |
| `theme`, `accent`, `pattern` | Design overrides for this card.                                                                                                                                                                     |
| `layout`                     | Name of a [project layout](#add-your-own-layout).                                                                                                                                                   |

```js
import { definePresetConfig } from '@santi020k/og/presets'

export default definePresetConfig({
  cards: [
    {
      output: 'release.webp',
      data: {
        variant: 'article',
        title: 'What changed in version two',
        author: { name: 'Ada Example', avatar: 'public/ada.jpg' },
        meta: ['Oct 24, 2026', '6 min read']
      }
    },
    {
      output: 'workshop.webp',
      data: {
        variant: 'event',
        title: 'Build-time images, live workshop',
        event: { day: '24', month: 'Oct', time: '18:00 CET', location: 'Madrid' }
      }
    }
  ],
  preset: {
    brand: { name: 'Example studio', domain: 'example.com', logo: 'public/brand.webp' },
    theme: 'paper'
  }
})
```

Dates are text, not `Date` objects. Output then never depends on the locale or time zone of the
machine that builds it.

A preset without its own data, such as `stats` without figures or `screenshot` without an image,
falls back to a text layout, so a missing field never leaves a hole. Chart bars share a zero
baseline, and a negative amount stops generation. An unknown `variant`, `theme`, or `layout` stops generation and lists
the valid names.

## Themes

Seven palettes are included: `midnight` (the default), `forest`, `ocean`, `ember`, `mono`, `paper`,
and `sky`. Body copy meets a 4.5:1 contrast ratio on every one.

```js
import { presetThemes } from '@santi020k/og/presets'

theme: 'ocean'                                      // A complete palette
theme: { accent: '#ff5a5f' }                        // Midnight with another accent
theme: { ...presetThemes.paper, accent: '#0f766e' } // Any palette with changes
```

A card's `theme` layers over the site's. A name replaces the palette and an object adjusts it.
When you supply your own colors, check that `foreground` and `muted` are readable on both
`background` and `panel`. Text on the accent uses whichever of `background` and `foreground`
contrasts more. That check reads hex colors and uses `background` for other formats.

`pattern` sets the texture behind the copy: `grid`, `dots`, `rings`, `beams`, or `none`. Each preset
has its own default, which you can override for the site or a card. `beams` takes its colors from
a hex accent, and is fainter outside `poster` so the copy and artwork lead.

Use `labels` to translate the default badges: `labels: { docs: 'Référence' }`.

## Images and logos

`cover` fit fills and crops the 350 × 352 visual slot. `contain` keeps the complete asset:

```js
image: 'public/product-logo.webp',
imagePresentation: { fit: 'contain', padding: 48, background: '#ffffff' },
```

Set `preset.imagePresentation` to share those choices. Padding applies to the visual slot, not to
full-canvas covers or portraits. Local WebP and AVIF assets are converted to embedded PNG before
rendering. Image paths can point anywhere the build can read, including outside the project. If
card data comes from people you do not trust, check `image`, `brand.logo` and `author.avatar`
before passing them on. Local logos, images, portraits, and fonts are tracked, so editing one regenerates the
cards that use it. Remote images need a [pinned digest](../README.md#configuration).

## Square, portrait, and banner sizes

Set `width` and `height` on a card or the whole config:

```js
{ output: 'launch-square.webp', width: 1080, height: 1080, data: launch }
```

The layout scales evenly and gives the spare space to the copy and artwork. On square and
portrait canvases, artwork moves above the copy. On wide ones, the title gets a longer line.

## Add your own layout

Add a layout when no preset fits but you want to keep the header, themes, fonts, and caching.
Return an SVG fragment:

```js
export default definePresetConfig({
  cards: [
    {
      output: 'pricing.webp',
      data: { layout: 'pricing', title: 'Simple pricing', price: '€29' }
    }
  ],
  preset: {
    brand: { name: 'Example' },
    layouts: {
      pricing: ({ accent, copy, data, height, text, width }) =>
        copy({ x: 72, width: 600, top: 136, bottom: height - 98 }) +
        text(data.price, {
          x: width - 72,
          y: 360,
          size: 150,
          weight: 800,
          align: 'right',
          color: accent
        })
    }
  }
})
```

| Tool                                   | Purpose                                                              |
| -------------------------------------- | -------------------------------------------------------------------- |
| `width`, `height`                      | Canvas in layout units: 1200 × 630 at the default shape              |
| `copy(region)`                         | Draw the badge, title, and description, sized to fit a region        |
| `text(value, options)`                 | Draw one line. Set `code: true` for the monospaced face              |
| `wrap(value, options)`                 | Split copy into measured lines. Set `balance: true` to even them out |
| `theme`, `accent`, `readableOn(color)` | Resolved colors, and a readable text color for a surface             |
| `data`, `image`, `format`              | Card data, its embedded image, and the output format                 |
| `escape(value)`                        | Escape a value you place in the SVG yourself                         |

`text` already escapes its value. Return anything else from card data through `escape`, because the
fragment is trusted.

To control the frame, use an object instead of a function. Layouts can be asynchronous.

```js
poster: {
  header: false,
  footer: false,
  pattern: 'dots',
  render: ({ text }) => text('Hello', { x: 72, y: 340, size: 120, weight: 800 }),
}
```

The config file and the local modules it imports are part of every cache fingerprint, so layouts can
live in another file. Fallback glyphs load for text found in the card data. For literals in another
script, put the text in the card. In TypeScript, pass your card type to
`definePresetConfig<PricingCard>()` to type `data`.

The [layout example](../examples/layout/og.config.mjs) is a complete config with a square version.

## Replace only the artwork

`preset.decoration` swaps the artwork and keeps the copy and frame. Its fragment uses output
coordinates from `context.width` and `context.height`. At the default size, the visual slot is
x=778, y=156, width=350, height=352. Return `undefined` to keep the built-in artwork, or an empty
string to remove it. Project layouts do not call it.

## Fonts and glyph coverage

Presets shape raster text with Fontkit and draw the resulting paths, so the build host needs no
installed fonts. SVG output keeps selectable text and embeds only the fonts it uses.

Inter sets the copy and JetBrains Mono sets code. Both cover Latin, Greek, Cyrillic, and
Vietnamese. Supply your own files for other scripts, symbols, or brand type:

```js
typography: {
  file: 'public/fonts/Brand.woff2',
  family: 'Brand',
  code: { file: 'public/fonts/BrandMono.woff2', family: 'Brand Mono' },
}
```

For other scripts and symbols, add fallback fonts. Each character uses the bundled or configured
typeface when it can, then the first fallback that draws it, so adding a fallback never changes text
that already rendered. Fallbacks load only when a card needs them, and SVG output embeds only the ones
it uses. Code uses the same fallbacks unless `code.fallbacks` sets its own, and `[]` turns them off:

```js
typography: {
  fallbacks: [
    { file: 'public/fonts/NotoSansJP-Regular.otf' },
    { file: 'public/fonts/NotoSansArabic-Regular.ttf' },
  ],
}
```

Arabic and Hebrew still run left to right, because presets don't shape right-to-left text. Color
emoji fonts and `.ttc` collections are not supported. A static fallback draws at its own weight.

When no font can draw a character, the card shows an empty box, and generation warns once per card
with the characters and their code points. See [Warnings](#warnings).

## Long copy

Titles step down through several sizes and wrap into at most three balanced lines. Quotes can use
more. Copy that still does not fit ends in an ellipsis, as do long brand names, domains, and
badges. Stat values, release versions and comparison figures shrink to fit before they are shortened.
Code windows shrink to a readable minimum, then shorten the snippet. Put the essential
words first.

Square and story sizes place the copy at the bottom and center the artwork in the space above it.
Story cards use larger titles and copy.

## Warnings

Presets warn about problems that still produce an image:

- `missing-glyphs`: no font draws some characters, so they render as empty boxes.
- `dropped-items`: a layout shows a fixed number of items, such as four stats, five chart bars or four
  release changes, and the card had more.

By default they print as Node.js process warnings of type `PresetWarning`, with the codes
`OG_PRESET_MISSING_GLYPHS` and `OG_PRESET_DROPPED_ITEMS`. Pass `onWarning` to handle them yourself,
for example to fail CI. Warnings never change the image or its cache key, and a cached card doesn't warn
again.

```js
definePresetConfig({
  preset: {
    onWarning: warning => {
      throw new Error(warning.message)
    }
  }
})
```

## Regenerate after upgrading

`definePresetConfig` includes the preset version in its cache key, so a design change regenerates
affected cards. Run `santi-og compare` to review the differences and commit tracked outputs
together with their manifest. Use a custom renderer when you need exact pixel stability.
