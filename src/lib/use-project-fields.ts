import { useQuery } from '@tanstack/react-query'
import { fetchProject, type ProjectField, type ProjectItem } from '@/lib/github'
import { contextFromUrl } from '@/lib/project-table-dom'

export interface ProjectFields {
  projectId: string | undefined
  /** The network result once it has landed, else empty. */
  fields: ProjectField[]
  /** The project has more fields than were read; Export refuses on it. */
  fieldsTruncated: boolean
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
    queryFn: () => fetchProject(ctx!.login, ctx!.number, ctx!.isOrg),
  })

  return {
    projectId: data?.projectId,
    fields: data?.fields ?? [],
    fieldsTruncated: data?.fieldsTruncated ?? false,
    items: data?.items ?? [],
  }
}
