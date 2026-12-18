/** Example cards shared by the generator config, the gallery, and the documentation. */
export const presetExamples = [
  {
    description: 'Large type for home pages, announcements, and anything without artwork.',
    label: 'Simple',
    data: {
      badge: 'Open Graph',
      description: 'A useful default card with no consumer-owned renderer.',
      theme: 'forest',
      title: 'Start simple. Stay flexible.',
      variant: 'simple'
    }
  },
  {
    description: 'An editorial page with author and reading details for posts and changelogs.',
    label: 'Article',
    data: {
      author: { name: 'Santiago Molina' },
      badge: 'Release notes',
      description: 'Turn Markdown and MDX frontmatter into polished social previews.',
      meta: ['Dec 2026', '6 min read'],
      theme: 'ember',
      title: 'Open Graph images that follow your content',
      variant: 'article'
    }
  },
  {
    description: 'A documentation window for references, guides, and component pages.',
    label: 'Docs',
    data: {
      badge: 'Documentation',
      description: 'Generate route-aware cards for guides, references, and component pages.',
      theme: 'ocean',
      title: 'One config for every documentation route',
      variant: 'docs'
    }
  },
  {
    description: 'Layered tiles, or your own screenshot or logo, for tools and launches.',
    label: 'Product',
    data: {
      badge: 'Product',
      description: 'Brand, theme, and copy stay configurable in the consumer project.',
      theme: 'midnight',
      title: 'Ship the card. Delete the renderer.',
      variant: 'product'
    }
  },
  {
    description: 'Your image edge to edge, under a scrim that keeps the title readable.',
    label: 'Cover',
    data: {
      badge: 'Field notes',
      description: 'Three days, two huts, and one very cold lake.',
      image: 'assets/ridge.svg',
      meta: ['Travel', '12 min read'],
      theme: 'midnight',
      title: 'Walking the ridge before sunrise',
      variant: 'cover'
    }
  },
  {
    description: 'A real snippet in a highlighted window, sized to stay legible.',
    label: 'Code',
    data: {
      badge: 'Quick start',
      code: {
        content:
          "export default definePresetConfig({\n  // One card per route\n  cards: await collectCards(),\n  preset: {\n    theme: 'ocean',\n    brand: { name: 'Acme' },\n  },\n})",
        filename: 'og.config.mjs'
      },
      description: 'Highlighted, measured, and easy to read.',
      theme: 'ocean',
      title: 'Show the API, not a stock photo',
      variant: 'code'
    }
  },
  {
    description: 'One to four figures for benchmarks, reports, and milestones.',
    label: 'Stats',
    data: {
      badge: 'By the numbers',
      description: 'An example report with three figures and room for a fourth.',
      stats: [
        { label: 'Routes covered', value: '1,250' },
        { label: 'Cards from cache', value: '98%' },
        { label: 'Incremental build', value: '0.4s' }
      ],
      theme: 'forest',
      title: 'A year of faster builds',
      variant: 'stats'
    }
  },
  {
    description: 'Testimonials, pull quotes, and talks, credited to a person.',
    label: 'Quote',
    data: {
      author: { name: 'Ada Example', role: 'Staff engineer, Example Studio' },
      theme: 'paper',
      title: 'A good preview answers one question: is this worth opening?',
      variant: 'quote'
    }
  },
  {
    description: 'A portrait, or initials, for authors, speakers, and team pages.',
    label: 'Profile',
    data: {
      badge: 'Author',
      description: 'Writes about build tooling, typography, and calm software.',
      theme: 'ember',
      title: 'Ada Example',
      variant: 'profile'
    }
  },
  {
    description: 'A calendar page for meetups, webinars, and release dates.',
    label: 'Event',
    data: {
      description: 'Bring a site. Leave with a card for every page.',
      event: { day: '24', location: 'Online and in Madrid', month: 'Oct', time: '18:00 CET' },
      theme: 'sky',
      title: 'Build-time images, live workshop',
      variant: 'event'
    }
  },
  {
    description: 'A version number and up to four changes for changelogs and announcements.',
    label: 'Release',
    data: {
      release: {
        changes: [
          { kind: 'Added', text: 'Filters for every list' },
          { kind: 'Faster', text: 'Results while you type' },
          { kind: 'Fixed', text: 'Accents in names' }
        ],
        version: '3.2'
      },
      theme: 'midnight',
      title: 'Search that finds it',
      variant: 'release'
    }
  },
  {
    description: 'Your site or app in a browser window, lit by its own colors.',
    label: 'Screenshot',
    data: {
      address: 'app.example.com',
      badge: 'Dashboard',
      description: 'Every order, visit, and refund on one page.',
      image: 'assets/dashboard.svg',
      theme: 'ocean',
      title: 'See the week at a glance',
      variant: 'screenshot'
    }
  },
  {
    description: 'Two figures side by side for improvements, plans, and migrations.',
    label: 'Compare',
    data: {
      compare: {
        after: { label: 'After', note: 'Everything on one page', value: '4 steps' },
        before: { label: 'Before', note: 'Spread over three pages', value: '8 steps' }
      },
      theme: 'forest',
      title: 'Checkout in half the steps',
      variant: 'compare'
    }
  },
  {
    description: 'Up to five labeled bars for reports, surveys, and benchmarks.',
    label: 'Chart',
    data: {
      chart: [
        { amount: 48, highlight: true, label: 'Search', value: '48%' },
        { amount: 31, label: 'Social', value: '31%' },
        { amount: 21, label: 'Direct', value: '21%' }
      ],
      description: 'Example data for a monthly report.',
      theme: 'paper',
      title: 'Where readers come from',
      variant: 'chart'
    }
  },
  {
    description: 'A bold title with tiles for figures and a short summary.',
    label: 'Bento',
    data: {
      description: 'Works with Astro, Next.js, plain Node.js, Markdown, or a static array.',
      stats: [
        { label: 'presets with one shared frame', value: '16' },
        { label: 'color themes', value: '7' },
        { label: 'image formats', value: '5' }
      ],
      theme: 'ember',
      title: 'Social cards from your content',
      variant: 'bento'
    }
  },
  {
    description: 'One large title over beams of light in your accent color.',
    label: 'Poster',
    data: {
      description: 'For campaigns, talks, and pages with one thing to say.',
      theme: 'midnight',
      title: 'Say it once, say it big',
      variant: 'poster'
    }
  }
]

export const themeNames = ['midnight', 'forest', 'ocean', 'ember', 'mono', 'paper', 'sky']

const reusable = {
  badge: 'Release',
  description: 'One card definition, any canvas.',
  title: 'The same card, reflowed',
  variant: 'product'
}

export const sizeExamples = [
  { height: 630, label: 'Open Graph', width: 1200 },
  { height: 1080, label: 'Square', width: 1080 },
  { height: 1920, label: 'Story', width: 1080 }
].map(size => ({ ...size, data: reusable, output: `sizes/${size.label.toLowerCase().replaceAll(' ', '-')}.webp` }))
