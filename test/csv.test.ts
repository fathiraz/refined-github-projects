import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadCsv, toCsv } from '@/lib/csv'
import type { ItemValues, ProjectField } from '@/lib/github'

const field = (id: string, name: string, dataType: string): ProjectField => ({
  id,
  name,
  dataType,
  options: [],
})
const row = (over: Partial<ItemValues> = {}): ItemValues => ({
  id: 'PVTI_1',
  title: 'Example task',
  repository: 'example-org/example-repo',
  assignees: [],
  labels: [],
  created: '',
  updated: '',
  closed: '',
  parent: '',
  subIssues: '',
  issueType: '',
  values: {},
  ...over,
})

const TITLE = field('F_title', 'Title', 'TITLE')
const NOTE = field('F_note', 'Note', 'TEXT')

/** The one data cell of a one-column export. */
const cell = (value: string | number) =>
  toCsv([NOTE], [row({ values: { F_note: value } })]).split('\r\n')[1]

describe('toCsv', () => {
  it('writes one column per field, in field order, headed by the field name', () => {
    const fields = [
      TITLE,
      field('F_assign', 'Assignees', 'ASSIGNEES'),
      field('F_labels', 'Labels', 'LABELS'),
      field('F_repo', 'Repository', 'REPOSITORY'),
      field('F_status', 'Status', 'SINGLE_SELECT'),
      field('F_parent', 'Parent issue', 'PARENT_ISSUE'),
    ]
    const csv = toCsv(fields, [
      row({
        assignees: ['octocat', 'hubot'],
        labels: ['bug', 'p1'],
        values: { F_status: 'Todo' },
      }),
    ])
    expect(csv.split('\r\n')).toEqual([
      '"Title","Assignees","Labels","Repository","Status","Parent issue"',
      '"Example task","octocat, hubot","bug, p1","example-org/example-repo","Todo",""',
    ])
    // A line break inside a text value does not break the row: a run becomes one space.
    const wrapped = toCsv([TITLE], [row({ title: 'first\r\n\nsecond' })])
    expect(wrapped).toBe('"Title"\r\n"first second"')
  })

  it('fills the built-in date, parent and sub-issue columns from the content', () => {
    const fields = [
      field('F_c', 'Created', 'CREATED'),
      field('F_u', 'Updated', 'UPDATED'),
      field('F_x', 'Closed', 'CLOSED'),
      field('F_p', 'Parent issue', 'PARENT_ISSUE'),
      field('F_s', 'Sub-issues progress', 'SUB_ISSUES_PROGRESS'),
      field('F_t', 'Type', 'ISSUE_TYPE'),
    ]
    const csv = toCsv(fields, [
      row({
        created: '2026-01-05T09:00:00Z',
        updated: '2026-02-06T10:30:00Z',
        parent: 'Example epic',
        subIssues: '1 / 4',
        issueType: 'Bug',
      }),
    ])
    expect(csv.split('\r\n')[1]).toBe(
      '"2026-01-05T09:00:00Z","2026-02-06T10:30:00Z","","Example epic","1 / 4","Bug"',
    )
  })

  it('guards a parent title that starts like a formula', () => {
    const csv = toCsv([field('F_p', 'Parent issue', 'PARENT_ISSUE')], [row({ parent: '=1+1' })])
    expect(csv.split('\r\n')[1]).toBe(`"'=1+1"`)
  })

  it('prefixes every formula lead with a quote, the full-width ones included', () => {
    for (const lead of ['=', '+', '-', '@', '\t', '\r', '\n', '＝', '＋', '－', '＠']) {
      const out = cell(`${lead}SUM(A1)`)
      expect(out.startsWith(`"'${lead === '\r' || lead === '\n' ? ' ' : lead}`)).toBe(true)
    }
    expect(cell('=1+1')).toBe(`"'=1+1"`)
  })

  it('guards the header as well, since a field name is typed by a person', () => {
    expect(toCsv([field('F', '=cmd', 'TEXT')], []).startsWith(`"'=cmd"`)).toBe(true)
  })

  it('leaves 42, -5 and 2026-01-05 bare of the guard', () => {
    expect(cell(42)).toBe('"42"')
    expect(cell(-5)).toBe('"-5"')
    expect(cell('2026-01-05')).toBe('"2026-01-05"')
  })

  it('doubles embedded quotes and wraps every cell in quotes', () => {
    expect(cell('say "hi"')).toBe('"say ""hi"""')
    expect(cell('a,b')).toBe('"a,b"')
    expect(cell('')).toBe('""')
    // Rows are joined with CRLF and the last one has no trailing CRLF.
    const csv = toCsv([NOTE], [row({ values: { F_note: 'a' } }), row({ values: { F_note: 'b' } })])
    expect(csv).toBe('"Note"\r\n"a"\r\n"b"')
  })

  it('flattens each run of line breaks to one space after the guard, and never trims', () => {
    expect(cell('a\r\n\nb')).toBe('"a b"')
    expect(cell(' a ')).toBe('" a "')
    expect(cell('\nfoo')).toBe(`"' foo"`)
  })

  it('joins rows with CRLF and leaves no trailing CRLF', () => {
    const csv = toCsv([NOTE], [row({ values: { F_note: 'a' } }), row({ values: { F_note: 'b' } })])
    expect(csv).toBe('"Note"\r\n"a"\r\n"b"')
    expect(csv.endsWith('\r\n')).toBe(false)
  })

  it('writes only the header for no rows', () => {
    expect(toCsv([NOTE], [])).toBe('"Note"')
  })
})

describe('downloadCsv', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function run(now: Date) {
    vi.useFakeTimers()
    let blob: Blob | undefined
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob
      return 'blob:example'
    })
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let name = ''
    let attachedAtClick = false
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      name = this.download
      attachedAtClick = this.isConnected
    })
    downloadCsv('"a"', now)
    return { name: () => name, blob: () => blob!, revoke, attachedAtClick: () => attachedAtClick }
  }

  it('names the file by the UTC date of now', () => {
    const { name, blob } = run(new Date('2026-12-25T23:30:00Z'))
    expect(name()).toBe('github-projects-2026-12-25.csv')
    expect(blob().type).toBe('text/csv;charset=utf-8')
  })

  it('puts the link on the page for the click, as Firefox needs, and takes it off after', () => {
    const { attachedAtClick } = run(new Date('2026-12-25T12:00:00Z'))
    expect(attachedAtClick()).toBe(true)
    expect(document.querySelector('a[download]')).toBeNull()
  })

  it('writes a UTF-8 BOM and the csv MIME type', async () => {
    const { blob } = run(new Date('2026-12-25T12:00:00Z'))
    expect(blob().type).toBe('text/csv;charset=utf-8')
    const bytes = new Uint8Array(await new Response(blob()).arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe('\uFEFF"a"')
  })

  it('revokes the object URL later, not before the click has started the download', () => {
    const { revoke } = run(new Date('2026-12-25T12:00:00Z'))
    expect(revoke).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:example')
  })
})
