export interface CodeToken {
  column: number
  kind: 'comment' | 'keyword' | 'plain' | 'punctuation' | 'string'
  value: string
}

const KEYWORDS = new Set(
  [
    'as async await break case catch class const continue def default do elif else enum export extends',
    'false finally fn for from func function if impl import in interface let match mut new nil None null of',
    'package pub return self static struct switch this throw true try type undefined use var while with yield',
    'False True'
  ]
    .join(' ')
    .split(' ')
)

// A quote cut off by the window's edge ends in an ellipsis and still counts as a string.
const TOKEN = new RegExp(
  [
    /(?<comment>\/\/.*|\/\*.*?\*\/|(?<![^\s])#(?=\s).*)/u,
    /(?<string>"(?:\\.|[^"\\])*(?:"|…$)|'(?:\\.|[^'\\])*(?:'|…$)|`(?:\\.|[^`\\])*(?:`|…$))/u,
    /(?<word>[\p{L}_$][\p{L}\p{N}_$]*|\d[\d._]*)/u,
    /(?<punctuation>[^\s\p{L}\p{N}_$"'`]+|["'`])/u
  ]
    .map(({ source }) => source)
    .join('|'),
  'gu'
)

/** A small language-neutral tokenizer for illustrative snippets, not a full syntax highlighter. */
export const tokenizeLine = (line: string): CodeToken[] =>
  Array.from(line.matchAll(TOKEN), match => {
    const value = match[0]
    const groups = match.groups ?? {}
    let kind: CodeToken['kind'] = 'plain'

    if (groups.comment) kind = 'comment'
    else if (groups.string) kind = 'string'
    else if (groups.punctuation) kind = 'punctuation'
    else if (KEYWORDS.has(value)) kind = 'keyword'

    return { column: Array.from(line.slice(0, match.index)).length, kind, value }
  })

/** Normalize tabs and shared indentation so pasted snippets sit at the window's left edge. */
export const codeLines = (content: string): string[] => {
  const lines = content
    .replaceAll(/\r\n?/gu, '\n')
    .replaceAll('\t', '  ')
    .replace(/^\n+|\s+$/gu, '')
    .split('\n')
    .map(line => line.trimEnd())

  const indents = lines.filter(Boolean).map(line => line.length - line.trimStart().length)
  const indent = indents.length ? Math.min(...indents) : 0

  return lines.map(line => line.slice(indent))
}
