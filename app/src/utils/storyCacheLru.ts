import { CACHED_STORIES_LRU_KEY } from '@/utils/appStorage'

/**
 * Keep the 3 most recently opened stories in runtime Cache Storage so iOS Safari's
 * ~50 MB per-origin quota is never blown as the library scales to 20+ stories.
 */
export const MAX_CACHED_STORIES = 3

export interface LruUpdate {
  kept: string[]
  evicted: string[]
}

/** Pure LRU update: moves `storyId` to most-recent and returns kept + evicted IDs. */
export function touchStoryLru(
  current: string[],
  storyId: string,
  maxStories = MAX_CACHED_STORIES,
): LruUpdate {
  const clean = storyId.trim()
  if (!clean) {
    return { kept: [...current], evicted: [] }
  }
  const filtered = current.filter((id) => id && id !== clean)
  const next = [clean, ...filtered]
  const limit = Math.max(1, maxStories)
  return {
    kept: next.slice(0, limit),
    evicted: next.slice(limit),
  }
}

/**
 * Extract the story ID from a cached media URL belonging to a specific story
 * (`/images/<storyId>/...` or `/audio/<storyId>/...`), ignoring shared folders
 * like `audio/phrases/` or `games/`.
 */
export function storyIdFromMediaUrl(rawUrl: string): string | null {
  try {
    const pathname = rawUrl.includes('://') ? new URL(rawUrl).pathname : rawUrl.split('?')[0] ?? rawUrl
    const match = pathname.match(/\/(?:images|audio)\/([^/]+)\//)
    const bucket = match?.[1]
    if (!bucket || bucket === 'phrases' || bucket === 'zh-clips' || bucket === 'island' || bucket === 'trophies') {
      return null
    }
    return bucket
  } catch {
    return null
  }
}

function loadLruList(): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(CACHED_STORIES_LRU_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
  } catch {
    return []
  }
}

function saveLruList(list: string[]) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(CACHED_STORIES_LRU_KEY, JSON.stringify(list))
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * Keep every chapter's cover thumbnail and Page 1 media warm even when older
 * stories' later pages (p02..p24) are evicted for mobile cache quota safety.
 */
export function shouldPreserveOnEvict(rawUrl: string): boolean {
  try {
    const pathname = rawUrl.includes('://') ? new URL(rawUrl).pathname : rawUrl.split('?')[0] ?? rawUrl
    return /\/(?:cover-sm\.webp|p01\.webp|p01-(?:en|zh)\.mp3|timings\.json)$/i.test(pathname)
  } catch {
    return false
  }
}

/**
 * Record `storyId` as recently read and asynchronously prune media belonging to
 * evicted stories from runtime Cache Storage (`workbox-precache` is never touched).
 */
export async function recordAndPruneStoryCache(
  storyId: string,
  maxStories = MAX_CACHED_STORIES,
): Promise<string[]> {
  const { kept, evicted } = touchStoryLru(loadLruList(), storyId, maxStories)
  saveLruList(kept)
  if (!evicted.length || typeof caches === 'undefined') return evicted

  const evictSet = new Set(evicted)
  try {
    const names = await caches.keys()
    await Promise.all(
      names
        .filter((name) => !name.includes('precache'))
        .map(async (name) => {
          const cache = await caches.open(name)
          const requests = await cache.keys()
          await Promise.all(
            requests.map(async (req) => {
              if (shouldPreserveOnEvict(req.url)) return
              const owner = storyIdFromMediaUrl(req.url)
              if (owner && evictSet.has(owner)) {
                await cache.delete(req)
              }
            }),
          )
        }),
    )
  } catch {
    /* ignore cache API errors in private browsing */
  }
  return evicted
}
