import type { ItemValues, ProjectField } from '@/lib/github'

/** A spreadsheet reads a cell that starts with one of these as a formula, so a
 *  title like `=HYPERLINK(…)` would run when the file is opened. The full-width
 *  forms are included because some spreadsheets fold them back. */
const FORMULA_LEAD = /^[=+\-@\t\r\n＝＋－＠]/

/** RFC 4180: every cell quoted, quotes doubled. The guard runs on the raw text
 *  first; line breaks are flattened to one space after it, and nothing is trimmed.
 *  A number never reaches the guard, so `-5` stays `-5`. */
function cellText(value: string | number): string {
  const text = typeof value === 'number' ? String(value) : guard(value)
  return `"${text.replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`
}

const guard = (text: string) => (FORMULA_LEAD.test(text) ? `'${text}` : text)

function valueOf(field: ProjectField, row: ItemValues): string | number {
  switch (field.dataType) {
    case 'TITLE':
      return row.title
    case 'ASSIGNEES':
      return row.assignees.join(', ')
    case 'LABELS':
      return row.labels.join(', ')
    case 'REPOSITORY':
      return row.repository
    case 'CREATED':
      return row.created
    case 'UPDATED':
      return row.updated
    case 'CLOSED':
      return row.closed
    case 'PARENT_ISSUE':
      return row.parent
    case 'ISSUE_TYPE':
      return row.issueType
    case 'SUB_ISSUES_PROGRESS':
      return row.subIssues
    default:
      return row.values[field.id] ?? ''
  }
}

/** One column per field, in field order, headed by the field's name. */
export function toCsv(fields: ProjectField[], rows: ItemValues[]): string {
  const header = fields.map((f) => cellText(f.name)).join(',')
  const lines = rows.map((row) => fields.map((f) => cellText(valueOf(f, row))).join(','))
  return [header, ...lines].join('\r\n')
}

/** The BOM makes Excel read the file as UTF-8. Firefox ignores a click on a link
 *  that is not on the page, so the link is attached for the click and removed. The
 *  object URL is revoked on a timer, not straight after the click, which can still
 *  be starting the download. */
export function downloadCsv(csv: string, now: Date): void {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `github-projects-${now.toISOString().slice(0, 10)}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
