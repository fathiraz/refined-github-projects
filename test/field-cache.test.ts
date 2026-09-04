import { expect, test } from 'bun:test'
import { fieldCollection, persistFields } from '@/lib/field-cache'

test('hydrates from browser.storage.local and reflects later writes', async () => {
  await persistFields([{ id: 'F1', name: 'Status', dataType: 'SINGLE_SELECT', options: [] }])
  await fieldCollection.preload()
  expect(fieldCollection.get('F1')?.name).toBe('Status')

  await persistFields([{ id: 'F2', name: 'Sprint', dataType: 'ITERATION', options: [] }])
  await new Promise((r) => setTimeout(r, 0))
  expect(fieldCollection.get('F1')).toBeUndefined()
  expect(fieldCollection.get('F2')?.name).toBe('Sprint')
})
