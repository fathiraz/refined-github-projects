import { expect, test, vi } from 'vitest'
import { fetchItemDetails } from '@/lib/item-details'
import { request } from '@/lib/query-client'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

const baseContent = {
  id: 'I_47',
  number: 47,
  title: '[EPIC] Bug fix production',
  body: 'body',
  state: 'OPEN',
  repository: { id: 'R_1', nameWithOwner: 'fathiraz/nistip' },
  assignees: { nodes: [] },
  labels: { nodes: [] },
  issueType: null,
  milestone: null,
  parent: null,
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
}

test('drops GitHub built-in fields (Title, Assignees, …) from fieldValues, since they are unwritable outside draft issues', async () => {
  vi.mocked(request).mockResolvedValue({
    node: {
      id: 'PVTI_1',
      content: baseContent,
      fieldValues: {
        nodes: [
          // The built-in Title field rides on the same shape as a real text field.
          { text: '[EPIC] Bug fix production', field: { id: 'F_title', name: 'Title', dataType: 'TITLE' } },
          { text: 'Estimate', field: { id: 'F_est', name: 'Estimate', dataType: 'TEXT' } },
          { name: 'Todo', optionId: 'O_1', field: { id: 'F_status', name: 'Status', dataType: 'SINGLE_SELECT' } },
        ],
      },
    },
  })

  const details = await fetchItemDetails('PVTI_1')

  expect(details.fieldValues.map((v) => v.fieldId)).toEqual(['F_est', 'F_status'])
})
