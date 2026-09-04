import { createCollection } from '@tanstack/db'
import { browser } from 'wxt/browser'
import type { ProjectField } from '@/lib/github'

const KEY = 'rgp:fields'

export const fieldCollection = createCollection<ProjectField, string>({
  id: 'project-fields',
  getKey: (f) => f.id,
  sync: {
    sync: ({ begin, write, commit, truncate, markReady, markError }) => {
      let ready = false
      let pending: ProjectField[] | null = null

      const apply = (fields: ProjectField[]) => {
        begin()
        truncate()
        for (const f of fields) write({ type: 'insert', value: f })
        commit()
      }

      const onChanged = (changes: Record<string, { newValue?: unknown }>) => {
        if (!(KEY in changes)) return
        const next = (changes[KEY].newValue ?? []) as ProjectField[]
        if (!ready) {
          pending = next
          return
        }
        apply(next)
      }

      // Subscribe before the first read: writes landing mid-fetch are otherwise lost.
      browser.storage.onChanged.addListener(onChanged)

      browser.storage.local
        .get(KEY)
        .then((res) => {
          apply(pending ?? ((res[KEY] ?? []) as ProjectField[]))
          pending = null
          ready = true
          markReady()
        })
        .catch((e) => markError(e as Error))

      return () => browser.storage.onChanged.removeListener(onChanged)
    },
  },
})

export async function persistFields(fields: ProjectField[]): Promise<void> {
  await browser.storage.local.set({ [KEY]: fields })
}
