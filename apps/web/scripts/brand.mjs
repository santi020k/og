const dark = {
  background: '#071815', title: '#f1fff9', subtitle: '#a1c7bb', line: '#64eac6',
  start: '#a2ffb1', end: '#10d6b4', highlight: '#dcffdf', fold: '#0fba94', shadow: '#006956'
}
const light = {
  background: '#e3f9f1', title: '#051e19', subtitle: '#2b5e51', line: '#239879',
  start: '#08a586', end: '#024b40', highlight: '#43ebb0', fold: '#034436', shadow: '#051f1c'
}

const outline = 'M16 15h37v29a5 5 0 0 1-5 5H11V20a5 5 0 0 1 5-5Z'

const mark = palette => `<defs>
    <linearGradient id="frame" x2="100%" y2="100%">
      <stop stop-color="${palette.start}"/>
      <stop offset="1" stop-color="${palette.end}"/>
    </linearGradient>
    <linearGradient id="fold" x1="0%" y1="100%" x2="60%" y2="0%">
      <stop stop-color="${palette.fold}"/>
      <stop offset="1" stop-color="${palette.shadow}"/>
    </linearGradient>
  </defs>
  <path fill="url(#frame)" d="${outline}M23 27v10h18V27Z"/>
  <path fill="${palette.highlight}" d="M23 27l12-12h18L41 27Z"/>
  <path fill="url(#fold)" d="M11 49l12-12h18L29 49Z"/>`

const tabStyle = `
  <style>
    @media (prefers-color-scheme: dark) {
      rect { fill: none }
    }
  </style>`

// Render the raster icons from a full-size vector. Apple applies its own corner mask.
const icon = ({ favicon = false, radius = 15 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64" role="img" aria-label="@santi020k/og">${favicon ? tabStyle : ''}
  <rect width="64" height="64" rx="${radius}" fill="${dark.background}"/>
  ${mark(dark)}
</svg>
`

const contours = Array.from({ length: 10 }, (_, index) => {
  const scale = (6.9 + index * 0.8).toFixed(1)
  const opacity = (0.4 - index * 0.04).toFixed(2)
  return `<path transform="scale(${scale}) translate(-32 -32)" opacity="${opacity}" d="${outline}"/>`
}).join('\n      ')

const banner = palette => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360" viewBox="0 0 1200 360" role="img" aria-label="@santi020k/og — Open Graph images from your content">
  <defs><clipPath id="edges"><rect width="1200" height="360" rx="24"/></clipPath></defs>
  <g clip-path="url(#edges)">
    <rect width="1200" height="360" fill="${palette.background}"/>
    <g font-family="Arial, sans-serif">
      <text x="74" y="172" fill="${palette.title}" font-size="82" font-weight="700" letter-spacing="-3.4">@santi020k/og</text>
      <text x="78" y="239" fill="${palette.subtitle}" font-size="31" letter-spacing="-.45">Open Graph images from your content.</text>
    </g>
    <g transform="translate(940 180)" fill="none" stroke="${palette.line}" stroke-width=".22">
      ${contours}
    </g>
    <g transform="translate(748 -12) scale(6)">
      ${mark(palette).replaceAll('\n', '\n    ')}
    </g>
  </g>
</svg>
`

export const vectors = {
  'icon.svg': icon(),
  'favicon.svg': icon({ favicon: true }),
  'readme-light.svg': banner(light),
  'readme-dark.svg': banner(dark)
}

export const rasters = [
  { file: 'icon-192.png', size: 192, source: vectors['icon.svg'] },
  { file: 'icon-512.png', size: 512, source: vectors['icon.svg'] },
  { file: 'apple-touch-icon.png', size: 180, source: icon({ radius: 0 }) }
]
