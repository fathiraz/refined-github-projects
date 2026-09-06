import type { ProjectItem } from '@/lib/github'

/** Five modes over one shared rule object, so switching tabs never discards
 *  what was typed in another. */
export type RenameTab = 'replace' | 'prefix' | 'suffix' | 'template' | 'number'
export type NumberStyle = 'paren' | 'space' | 'bracket'

export interface RuleState {
  tab: RenameTab
  findText: string
  replaceText: string
  useRegex: boolean
  caseSensitive: boolean
  prefix: string
  suffix: string
  /** Token string, e.g. "[{date}] {title}". */
  template: string
  numberStyle: NumberStyle
  numberStart: number
}

export const DEFAULT_RULE: RuleState = {
  tab: 'replace',
  findText: '',
  replaceText: '',
  useRegex: false,
  caseSensitive: false,
  prefix: '',
  suffix: '',
  template: '',
  numberStyle: 'paren',
  numberStart: 1,
}

export const RENAME_TOKENS = ['{n}', '{title}', '{number}', '{date}'] as const

export interface RenameRow {
  item: ProjectItem
  next: string
  changed: boolean
}

const NUMBER_FORMAT: Record<NumberStyle, (n: number) => string> = {
  paren: (n) => `(${n})`,
  space: (n) => ` ${n}`,
  bracket: (n) => `[${n}]`,
}

const TOKEN = /\{(n|title|number|date)\}/g

function isoToday(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function expand(template: string, item: ProjectItem, index: number): string {
  if (!template) return item.title
  const date = isoToday()
  return template.replace(TOKEN, (_m, token: string) => {
    switch (token) {
      case 'n':
        return String(index + 1)
      case 'title':
        return item.title
      case 'number':
        return String(item.number)
      default:
        return date
    }
  })
}

/** One compile for the whole run — the pattern is the same for every row, so a
 *  bad regex is one error on the panel, not one per line. */
function compile(rule: RuleState): { re: RegExp | null; error: string | null } {
  if (!rule.findText) return { re: null, error: null }
  const source = rule.useRegex ? rule.findText : rule.findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  try {
    return { re: new RegExp(source, rule.caseSensitive ? 'g' : 'gi'), error: null }
  } catch (err) {
    // Surfaced verbatim: "unterminated character class" tells the user where
    // the bracket is; "invalid pattern" tells them nothing.
    return { re: null, error: err instanceof Error ? err.message : 'Invalid regular expression' }
  }
}

export function previewRename(
  items: readonly ProjectItem[],
  rule: RuleState,
): { rows: RenameRow[]; error: string | null; changed: number } {
  const { re, error } = rule.tab === 'replace' ? compile(rule) : { re: null, error: null }

  const rows = items.map((item, i): RenameRow => {
    let next = item.title
    if (error === null) {
      switch (rule.tab) {
        case 'replace':
          next = re ? item.title.replace(re, rule.replaceText) : item.title
          break
        case 'prefix':
          next = `${rule.prefix}${item.title}`
          break
        case 'suffix':
          next = `${item.title}${rule.suffix}`
          break
        case 'template':
          next = expand(rule.template, item, i)
          break
        case 'number':
          next = `${item.title}${NUMBER_FORMAT[rule.numberStyle](rule.numberStart + i)}`
          break
      }
    }
    return { item, next, changed: next !== item.title }
  })

  return { rows, error, changed: rows.filter((r) => r.changed).length }
}
