import { useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'
import { fieldCollection, persistFields } from '@/lib/field-cache'
import { fetchProject, type ProjectField, type ProjectItem } from '@/lib/github'
import { contextFromUrl } from '@/lib/project-table-dom'

export interface ProjectFields {
  projectId: string | undefined
  /** The network result when it has landed, else the `browser.storage.local`
   *  cache, else empty — so the palette and the create-issue section both
   *  render their field list on a cold start instead of an empty panel. */
  fields: ProjectField[]
  items: ProjectItem[]
}

/** One query key for the whole extension. The selection bar and the section
 *  injected into GitHub's create-issue dialog both call this, and TanStack
 *  Query dedupes them onto a single request. */
export function useProjectFields(): ProjectFields {
  const ctx = contextFromUrl(location.href)

  const { data } = useQuery({
    queryKey: ['fields', ctx?.login, ctx?.number],
    enabled: ctx !== null,
    queryFn: async () => {
      const res = await fetchProject(ctx!.login, ctx!.number, ctx!.isOrg)
      await persistFields(res.fields)
      return res
    },
  })

  const { data: cached } = useLiveQuery((q) => q.from({ f: fieldCollection }))

  return {
    projectId: data?.projectId,
    fields: data?.fields ?? cached ?? [],
    items: data?.items ?? [],
  }
}
