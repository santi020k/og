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
        content: 'export default definePresetConfig({\n  // One card per route\n  cards: await collectCards(),\n  preset: {\n    theme: \'ocean\',\n    brand: { name: \'Acme\' },\n  },\n})',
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
