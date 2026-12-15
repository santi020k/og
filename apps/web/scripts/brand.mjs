const landscape = (radius = 15) => `<rect width="64" height="64" rx="${radius}" fill="#071815"/>
  <path fill="#6df7bf" d="M9 40V22a7 7 0 0 1 7-7h15l6 6-10 10-5-5Z"/>
  <path fill="#18bd96" d="M9.6 45L22 32l5 5 13-13 15 15v3a7 7 0 0 1-7 7H16a7 7 0 0 1-6.4-4Z"/>
  <path fill="#11917b" d="M15 49l12-12-5-5L9.6 45Q11 49 15 49Z"/>
  <circle fill="#dbff93" cx="49" cy="17" r="6.5"/>`

const tabStyle = `
  <style>
    @media (prefers-color-scheme: dark) {
      rect { fill: none }
    }
  </style>`

// Render the raster icons from a full-size vector. Apple applies its own corner mask.
const icon = ({ favicon = false, radius = 15 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64" role="img" aria-label="@santi020k/og">${favicon ? tabStyle : ''}
  ${landscape(radius)}
</svg>
`

const contours = Array.from({ length: 10 }, (_, index) => {
  const inset = 144 + index * 15
  const opacity = (0.4 - index * 0.04).toFixed(2)
  return `<rect x="-${inset}" y="-${inset}" width="${2 * inset}" height="${2 * inset}" rx="${inset - 62}" opacity="${opacity}"/>`
}).join('\n      ')

const banner = palette => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360" viewBox="0 0 1200 360" role="img" aria-label="@santi020k/og — Open Graph images from your content">
  <defs><clipPath id="edges"><rect width="1200" height="360" rx="24"/></clipPath></defs>
  <g clip-path="url(#edges)">
    <rect width="1200" height="360" fill="${palette.background}"/>
    <g font-family="Arial, sans-serif">
      <text x="74" y="172" fill="${palette.title}" font-size="82" font-weight="700" letter-spacing="-3.4">@santi020k/og</text>
      <text x="78" y="239" fill="${palette.subtitle}" font-size="31" letter-spacing="-.45">Open Graph images from your content.</text>
    </g>
    <g transform="translate(930 180)" fill="none" stroke="${palette.line}" stroke-width="1.5">
      ${contours}
    </g>
    <g transform="translate(802 52) scale(4)">
      ${landscape().replaceAll('\n', '\n    ')}
    </g>
  </g>
</svg>
`

export const vectors = {
  'icon.svg': icon(),
  'favicon.svg': icon({ favicon: true }),
  'readme-light.svg': banner({ background: '#e3f9f1', title: '#051e19', subtitle: '#2b5e51', line: '#239879' }),
  'readme-dark.svg': banner({ background: '#071815', title: '#f1fff9', subtitle: '#a1c7bb', line: '#64eac6' })
}

export const rasters = [
  { file: 'icon-192.png', size: 192, source: vectors['icon.svg'] },
  { file: 'icon-512.png', size: 512, source: vectors['icon.svg'] },
  { file: 'apple-touch-icon.png', size: 180, source: icon({ radius: 0 }) }
]
