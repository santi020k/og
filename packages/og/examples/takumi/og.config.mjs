import { readFile } from 'node:fs/promises'

import { defineConfig } from '@santi020k/og'
import { createTakumiRenderer } from '@santi020k/og/takumi'

const regular = await readFile(new URL('./Inter-Regular.ttf', import.meta.url))

export default defineConfig({
  cards: [{ data: { title: 'A Takumi card' }, output: 'index.png' }],
  cache: { sources: ['examples/takumi/Inter-Regular.ttf'] },
  concurrency: 4,
  renderer: createTakumiRenderer({
    fonts: [{ data: regular, name: 'Inter' }],
    template: ({ title }) => ({
      children: [{ text: title, type: 'text' }],
      style: {
        background: '#111827',
        color: '#fff',
        display: 'flex',
        fontFamily: 'Inter',
        fontSize: 72,
        height: '100%',
        padding: 72,
        width: '100%'
      },
      type: 'container'
    })
  })
})
