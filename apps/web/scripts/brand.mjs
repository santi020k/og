const mark = `<g transform="rotate(-12 32 32)" fill="none" stroke="#07110e" stroke-width="7.5" stroke-linecap="round">
    <circle cx="21.5" cy="28" r="10.5"/>
    <circle cx="42.5" cy="28" r="10.5"/>
    <path d="M53 28v12c0 11.5-14.5 15.5-21 6.25"/>
  </g>`

const lightTab = `
  <style>
    @media (prefers-color-scheme: light) {
      rect { fill: #07110e }
      g { stroke: #65f6bd }
    }
  </style>`

// Render the raster icons from a full-size vector. Apple applies its own corner mask.
const icon = ({ favicon = false, radius = 15 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64" role="img" aria-label="@santi020k/og">${favicon ? lightTab : ''}
  <rect width="64" height="64" rx="${radius}" fill="#65f6bd"/>
  ${mark}
</svg>
`

const banner = ({ background, title, subtitle }) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360" viewBox="0 0 1200 360" role="img" aria-label="@santi020k/og — Open Graph images from your content">
  <rect width="1200" height="360" rx="24" fill="${background}"/>
  <g font-family="Arial, sans-serif">
    <text x="71" y="171" fill="${title}" font-size="82" font-weight="700" letter-spacing="-3">@santi020k/og</text>
    <text x="74" y="241" fill="${subtitle}" font-size="32" letter-spacing="-.5">Open Graph images from your content.</text>
  </g>
  <g transform="translate(956 182)" stroke="#07110e" stroke-width="5">
    <rect x="-164" y="-86" width="328" height="172" rx="26" fill="#b58cff" transform="translate(0 -14) rotate(15)"/>
    <rect x="-164" y="-86" width="328" height="172" rx="26" fill="#65b8f6" transform="translate(-24 -6) rotate(6)"/>
    <rect x="-164" y="-86" width="328" height="172" rx="26" fill="#ff8a65" transform="translate(-48 2) rotate(-3)"/>
    <rect x="-164" y="-86" width="328" height="172" rx="26" fill="#65f6bd" transform="translate(-72 10) rotate(-12)"/>
  </g>
  <g transform="translate(796 104) scale(2.75)">
    ${mark.replaceAll('\n', '\n  ')}
  </g>
</svg>
`

export const vectors = {
  'icon.svg': icon(),
  'favicon.svg': icon({ favicon: true }),
  'readme-light.svg': banner({ background: '#e4f7ef', title: '#07110e', subtitle: '#336451' }),
  'readme-dark.svg': banner({ background: '#07110e', title: '#eafff6', subtitle: '#b6cec3' })
}

export const rasters = [
  { file: 'icon-192.png', size: 192, source: vectors['icon.svg'] },
  { file: 'icon-512.png', size: 512, source: vectors['icon.svg'] },
  { file: 'apple-touch-icon.png', size: 180, source: icon({ radius: 0 }) }
]
