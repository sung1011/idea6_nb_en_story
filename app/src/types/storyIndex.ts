export interface StoryIndexEntry {
  id: string
  title: string
  titleZh: string
  pageCount?: number
  tag?: string
  interactive?: boolean
}

export function isStoryIndexEntry(value: unknown): value is StoryIndexEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  return typeof entry.id === 'string' && entry.id.length > 0 && typeof entry.title === 'string'
}

export function parseStoryIndex(data: unknown): StoryIndexEntry[] {
  if (!Array.isArray(data)) return []
  return data.filter(isStoryIndexEntry).map((entry) => {
    const rawEntry = entry as unknown as Record<string, unknown>
    const mapped: StoryIndexEntry = {
      id: entry.id,
      title: entry.title,
      titleZh: typeof entry.titleZh === 'string' ? entry.titleZh : '',
    }
    if (typeof rawEntry.pageCount === 'number' && rawEntry.pageCount > 0) {
      mapped.pageCount = rawEntry.pageCount
    }
    const tag = typeof entry.tag === 'string' ? entry.tag.trim() : ''
    if (tag) mapped.tag = tag
    if (rawEntry.interactive === true) mapped.interactive = true
    return mapped
  })
}
