import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import hashes from 'virtual:media-manifest'
import type { Story, StoryPage } from '@/types/story'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { getStoryProgress } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import {
  recordAndPruneStoryCache,
  shouldPreserveOnEvict,
  storyIdFromMediaUrl,
} from '@/utils/storyCacheLru'

const WARM_CONCURRENCY = 2
const LOOKAHEAD_PAGES = 2
const IDLE_TIMEOUT_MS = 1500
const IDLE_FALLBACK_MS = 200
const CACHE_FADE_MS = 1800

const warmedStories = new Set<string>()
const warmingStories = new Set<string>()
const cachedUrls = new Set<string>()
const inflight = new Map<string, Promise<void>>()

function forgetEvictedStories(evicted: string[]) {
  if (!evicted.length) return
  const evictSet = new Set(evicted)
  for (const id of evicted) warmedStories.delete(id)
  for (const url of [...cachedUrls]) {
    if (shouldPreserveOnEvict(url)) continue
    const owner = storyIdFromMediaUrl(url)
    if (owner && evictSet.has(owner)) cachedUrls.delete(url)
  }
}

function uniqueUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const list: string[] = []
  for (const url of urls) {
    const value = String(url || '').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    list.push(value)
  }
  return list
}

function timingsRelFromAudio(audioEn: string | null | undefined): string {
  const clean = String(audioEn || '').trim().replace(/^\//, '')
  const slash = clean.lastIndexOf('/')
  if (slash <= 0) return ''
  const rel = `${clean.slice(0, slash)}/timings.json`
  return hashes[rel] ? rel : ''
}

export function pageWarmUrls(page: StoryPage): string[] {
  const timingsRel = timingsRelFromAudio(page.audioEn)
  const urls = [
    mediaUrl(page.image),
    mediaUrl(page.audioEn),
    mediaUrl(page.audioZh),
    timingsRel ? mediaUrl(timingsRel) : '',
  ]
  for (const item of page.learnItems ?? []) {
    urls.push(mediaUrl(item.image))
    const wordKey = String(item.word || '').trim().toLowerCase()
    const wordAudioRel = wordKey ? `games/wormhole-orchard/audio/${wordKey}.mp3` : ''
    if (wordAudioRel && hashes[wordAudioRel]) {
      urls.push(mediaUrl(wordAudioRel))
    }
  }
  return uniqueUrls(urls)
}

function saveDataOn(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return Boolean(connection?.saveData)
}

function whenIdle(callback: () => void): number {
  if (typeof requestIdleCallback === 'function') {
    return requestIdleCallback(() => callback(), { timeout: IDLE_TIMEOUT_MS })
  }
  return window.setTimeout(callback, IDLE_FALLBACK_MS)
}

function cancelIdle(handle: number) {
  if (typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(handle)
    return
  }
  window.clearTimeout(handle)
}

function absoluteUrl(url: string): string {
  if (typeof window === 'undefined') return url
  return new URL(url, window.location.origin).href
}

async function urlInCache(url: string): Promise<boolean> {
  if (!url) return false
  if (cachedUrls.has(url)) return true
  if (typeof caches === 'undefined') return false
  try {
    const hit = await caches.match(absoluteUrl(url))
    if (hit) {
      cachedUrls.add(url)
      return true
    }
  } catch {
    /* ignore */
  }
  return false
}

function warmUrl(url: string, signal?: AbortSignal, onCached?: () => void): Promise<void> {
  if (!url) return Promise.resolve()
  if (cachedUrls.has(url)) {
    onCached?.()
    return Promise.resolve()
  }
  const existing = inflight.get(url)
  if (existing && !signal) return existing
  if (existing && signal) {
    if (signal.aborted) return Promise.resolve()
    return new Promise((resolve) => {
      const finish = () => resolve()
      signal.addEventListener('abort', finish, { once: true })
      existing.finally(() => {
        signal.removeEventListener('abort', finish)
        resolve()
      })
    })
  }

  const job = fetch(url, { signal, credentials: 'same-origin' })
    .then(async (response) => {
      if (!response.ok) return
      await response.blob()
      cachedUrls.add(url)
      onCached?.()
    })
    .catch((error: unknown) => {
      const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
      if (name === 'AbortError') return
    })
    .finally(() => {
      inflight.delete(url)
    })
  inflight.set(url, job)
  return job
}

async function runQueue(
  urls: string[],
  signal?: AbortSignal,
  concurrency = WARM_CONCURRENCY,
  onCached?: () => void,
) {
  let cursor = 0
  async function worker() {
    while (cursor < urls.length) {
      if (signal?.aborted) return
      const url = urls[cursor]
      cursor += 1
      await warmUrl(url, signal, onCached)
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  await Promise.all(workers)
}

function upcomingPages(story: Story, pageIndex: number): StoryPage[] {
  const pages: StoryPage[] = []
  for (let step = 1; step <= LOOKAHEAD_PAGES; step += 1) {
    const next = story.pages.find((item) => item.index === pageIndex + step)
    if (next) pages.push(next)
  }
  return pages
}

function orderedWarmPages(story: Story, pageIndex: number): StoryPage[] {
  const prefer = new Set<number>([pageIndex, pageIndex + 1, pageIndex + 2])
  const first = story.pages.filter((item) => prefer.has(item.index))
  const rest = story.pages.filter((item) => !prefer.has(item.index))
  return [...first, ...rest]
}

function pageFullyCached(page: StoryPage): boolean {
  const urls = pageWarmUrls(page)
  return urls.every((url) => cachedUrls.has(url))
}

export function useStoryPreload(story: Ref<Story>, pageIndex: Ref<number>) {
  const cacheTick = ref(0)
  const cacheDone = ref(0)
  const cacheTotal = ref(0)
  const cacheSkipped = ref(false)
  const cacheComplete = ref(false)
  const cacheFade = ref(false)
  let warmAbort: AbortController | null = null
  let idleHandle = 0
  let fadeTimer = 0

  function recount() {
    if (cacheSkipped.value) return
    const pages = story.value.pages
    cacheTotal.value = pages.length
    cacheDone.value = pages.filter((page) => pageFullyCached(page)).length
    const complete = cacheTotal.value > 0 && cacheDone.value >= cacheTotal.value
    if (complete) {
      if (!cacheComplete.value) {
        cacheComplete.value = true
        cacheFade.value = false
        if (fadeTimer) window.clearTimeout(fadeTimer)
        fadeTimer = window.setTimeout(() => {
          cacheFade.value = true
        }, CACHE_FADE_MS)
      }
    } else {
      cacheComplete.value = false
      cacheFade.value = false
      if (fadeTimer) {
        window.clearTimeout(fadeTimer)
        fadeTimer = 0
      }
    }
    cacheTick.value += 1
  }

  const cacheLabel = computed(() => {
    if (cacheSkipped.value) return ''
    if (!cacheTotal.value) return ''
    if (cacheComplete.value) return 'Cached ✓'
    return `Cached ${cacheDone.value}/${cacheTotal.value} pages`
  })

  const nextPageLoading = computed(() => {
    cacheTick.value
    if (cacheSkipped.value) return false
    const next = story.value.pages.find((page) => page.index === pageIndex.value + 1)
    if (!next) return false
    return !pageFullyCached(next)
  })

  function preloadAhead() {
    const pages = upcomingPages(story.value, pageIndex.value)
    const urls = uniqueUrls(pages.flatMap((page) => pageWarmUrls(page)))
    void runQueue(urls, undefined, LOOKAHEAD_PAGES, recount)
  }

  async function scanExisting() {
    if (saveDataOn()) {
      cacheSkipped.value = true
      cacheDone.value = 0
      cacheTotal.value = 0
      cacheComplete.value = false
      cacheFade.value = false
      return
    }
    cacheSkipped.value = false
    const urls = uniqueUrls(
      orderedWarmPages(story.value, pageIndex.value).flatMap((page) => pageWarmUrls(page)),
    )
    await Promise.all(urls.map(urlInCache))
    recount()
  }

  function startWarmup() {
    const id = story.value.id
    if (!id || cacheSkipped.value || warmedStories.has(id) || warmingStories.has(id) || saveDataOn()) {
      return
    }
    void recordAndPruneStoryCache(id).then(forgetEvictedStories)
    warmingStories.add(id)
    warmAbort?.abort()
    warmAbort = new AbortController()
    const signal = warmAbort.signal
    const urls = uniqueUrls(
      orderedWarmPages(story.value, pageIndex.value).flatMap((page) => pageWarmUrls(page)),
    )
    void runQueue(urls, signal, WARM_CONCURRENCY, recount).then(() => {
      if (signal.aborted) {
        warmingStories.delete(id)
        return
      }
      warmingStories.delete(id)
      warmedStories.add(id)
      recount()
    })
  }

  watch(
    () => [story.value.id, pageIndex.value] as const,
    () => {
      preloadAhead()
    },
    { immediate: true },
  )

  watch(
    () => story.value.id,
    (id) => {
      if (id) void recordAndPruneStoryCache(id).then(forgetEvictedStories)
      void scanExisting().then(() => {
        if (idleHandle) cancelIdle(idleHandle)
        idleHandle = whenIdle(startWarmup)
      })
    },
  )

  onMounted(() => {
    void nextTick(() => {
      if (story.value.id) void recordAndPruneStoryCache(story.value.id).then(forgetEvictedStories)
      void scanExisting().then(() => {
        idleHandle = whenIdle(startWarmup)
      })
    })
  })

  onUnmounted(() => {
    warmAbort?.abort()
    if (idleHandle) cancelIdle(idleHandle)
    if (fadeTimer) window.clearTimeout(fadeTimer)
    warmingStories.delete(story.value.id)
  })

  return {
    cacheLabel,
    cacheFade,
    nextPageLoading,
  }
}

function pageAssetUrls(storyId: string, pageNum: number): string[] {
  const num = Math.max(1, Math.floor(pageNum))
  const pad = String(num).padStart(2, '0')
  const rels = [
    `images/${storyId}/p${pad}.webp`,
    `audio/${storyId}/p${pad}-en.mp3`,
    `audio/${storyId}/p${pad}-zh.mp3`,
  ]
  const out: string[] = []
  for (const rel of rels) {
    if (hashes[rel]) out.push(mediaUrl(rel))
  }
  return out
}

/** Build the ordered Page 1 (and optional resume-page) media URLs for a single chapter. */
export function chapterFirstPageUrls(storyId: string, resumePage = 1): string[] {
  const clean = storyId.trim()
  if (!clean) return []
  const urls: string[] = []
  if (resumePage > 1) {
    urls.push(...pageAssetUrls(clean, resumePage))
  }
  urls.push(...pageAssetUrls(clean, 1))
  const timingsRel = `audio/${clean}/timings.json`
  if (hashes[timingsRel]) urls.push(mediaUrl(timingsRel))
  return uniqueUrls(urls)
}

let islandFirstPagesWarmed = false

/**
 * Gently warm Page 1 (illustration + EN/ZH neural audio + timings) of every
 * chapter in the background while the user is browsing Star Word Island Home.
 * Prioritizes the Continue-Reading story's exact page and the currently
 * focused landmark, yields to visible map assets first, respects Save-Data,
 * and aborts immediately when leaving the Island screen.
 */
export function useIslandPreload(
  stories: Ref<StoryIndexEntry[]>,
  currentStoryId: Ref<string>,
  focusedStoryId: Ref<string>,
) {
  let abortCtrl: AbortController | null = null
  let startTimer = 0
  let idleHandle = 0

  function buildPriorityUrls(): string[] {
    const list = stories.value
    if (!list.length) return []
    const seen = new Set<string>()
    const ordered: StoryIndexEntry[] = []

    const pushById = (id: string) => {
      if (!id || seen.has(id)) return
      const found = list.find((s) => s.id === id)
      if (found) {
        seen.add(id)
        ordered.push(found)
      }
    }

    pushById(currentStoryId.value)
    pushById(focusedStoryId.value)
    for (const entry of list) {
      if (!seen.has(entry.id)) {
        seen.add(entry.id)
        ordered.push(entry)
      }
    }

    const urls: string[] = []
    for (const entry of ordered) {
      const resumePage =
        entry.id === currentStoryId.value
          ? getStoryProgress(entry.id, entry.pageCount).storedPage
          : 1
      urls.push(...chapterFirstPageUrls(entry.id, resumePage))
    }

    // Gently warm alternate island maps too so switching Island 1 <-> Island 2 is instant
    for (const mapRel of ['images/island/map-day.webp', 'images/island/map-s3-day.webp']) {
      if (hashes[mapRel]) urls.push(mediaUrl(mapRel))
    }
    return uniqueUrls(urls)
  }

  function startBackgroundWarm() {
    if (typeof window === 'undefined' || saveDataOn() || !stories.value.length) return
    if (islandFirstPagesWarmed) return
    abortCtrl?.abort()
    abortCtrl = new AbortController()
    const signal = abortCtrl.signal
    const urls = buildPriorityUrls()
    if (!urls.length) return

    void (async () => {
      const missing: string[] = []
      for (const url of urls) {
        if (signal.aborted) return
        if (!(await urlInCache(url))) missing.push(url)
      }
      if (signal.aborted) return
      if (!missing.length) {
        islandFirstPagesWarmed = true
        return
      }
      await runQueue(missing, signal, WARM_CONCURRENCY)
      if (!signal.aborted) {
        islandFirstPagesWarmed = true
      }
    })()
  }

  function scheduleWarm() {
    if (typeof window === 'undefined' || saveDataOn()) return
    if (startTimer) window.clearTimeout(startTimer)
    if (idleHandle) cancelIdle(idleHandle)
    // Yield briefly so the visible 2.5D island diorama & cover thumbs finish first
    startTimer = window.setTimeout(() => {
      startTimer = 0
      idleHandle = whenIdle(startBackgroundWarm)
    }, 900)
  }

  watch(
    () => focusedStoryId.value,
    (id) => {
      if (!id || typeof window === 'undefined' || saveDataOn()) return
      const entry = stories.value.find((s) => s.id === id)
      const resumePage =
        id === currentStoryId.value
          ? getStoryProgress(id, entry?.pageCount).storedPage
          : 1
      const urls = chapterFirstPageUrls(id, resumePage)
      if (!urls.length) return
      void runQueue(urls, abortCtrl?.signal, WARM_CONCURRENCY)
    },
  )

  watch(
    () => stories.value.length,
    (len) => {
      if (len > 0) scheduleWarm()
    },
  )

  onMounted(() => {
    if (stories.value.length > 0) scheduleWarm()
  })

  onUnmounted(() => {
    if (startTimer) {
      window.clearTimeout(startTimer)
      startTimer = 0
    }
    if (idleHandle) {
      cancelIdle(idleHandle)
      idleHandle = 0
    }
    abortCtrl?.abort()
    abortCtrl = null
  })
}

