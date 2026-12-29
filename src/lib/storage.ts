import { storage } from 'wxt/utils/storage'

/** Read only inside the background worker. Never crosses into page context. */
export const patStorage = storage.defineItem<string | null>('local:pat', {
  fallback: null,
})

export const tokenMetaStorage = storage.defineItem<{
  login: string
  scopes: string[] | null
  checkedAt: number
} | null>('local:tokenMeta', { fallback: null })

/** Leave an open item with this value in the ended sprint. Names ride along so
 *  the form can show a rule whose option was since renamed. */
export interface ExcludeCondition {
  fieldId: string
  fieldName: string
  fieldType: 'SINGLE_SELECT' | 'TEXT'
  optionId: string
  /** Single select: the option's label. Text: the exact value to match. */
  optionName: string
}

/** One project's sprint setup. The field names are v1's, so its saved settings read as they are. */
export interface SprintSettings {
  sprintFieldId: string
  sprintFieldName: string
  doneFieldId: string
  doneFieldName: string
  doneFieldType: 'SINGLE_SELECT' | 'TEXT'
  doneOptionId: string
  /** Single select: the option's label. Text: the exact done value. */
  doneOptionName: string
  excludeConditions?: ExcludeCondition[]
  pointsFieldId?: string
  pointsFieldName?: string
  notStartedOptionId?: string
  notStartedOptionName?: string
}

/** Keyed by the project's node id. */
export const sprintSettingsStorage = storage.defineItem<Record<string, SprintSettings>>(
  'local:rgp:sprintSettings',
  { fallback: {} },
)

/** v1's table, keyed `user-project-<n>` or `org-project-<n>`. Read once to carry its settings over;
 *  never written, so a downgrade finds it as it was. */
export const v1SprintSettingsStorage = storage.defineItem<Record<string, SprintSettings>>(
  'local:allSprintSettings',
  { fallback: {} },
)

/** When false, only ⌘/Ctrl combos fire (WCAG 2.1.4). */
export const singleKeyShortcutsStorage = storage.defineItem<boolean>(
  'local:rgp:singleKeyShortcuts',
  { fallback: true },
)
