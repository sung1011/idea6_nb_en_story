import type { LearnItem, Story } from '@/types/story'
import { parseStoryIndex } from '@/types/storyIndex'
import { collectWordCards } from '@/utils/wordMatchGarden'
import { wordNeedScore } from '@/utils/mastery'

export const REVIEW_STORY_ID = '__review__'

export interface StoryWordPool {
  storyId: string
  title: string
  titleZh: string
  items: LearnItem[]
  isReview: boolean
}

let allStoriesCache: Promise<LearnItem[]> | null = null

function storiesBaseUrl(file: string): string {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

export async function loadAllStoryWords(): Promise<LearnItem[]> {
  if (!allStoriesCache) {
    allStoriesCache = (async () => {
      const idxRes = await fetch(storiesBaseUrl('index.json'))
      if (!idxRes.ok) throw new Error(`Failed to load story index (${idxRes.status})`)
      const entries = parseStoryIndex(await idxRes.json())
      const stories = await Promise.all(
        entries.map(async (entry) => {
          const res = await fetch(storiesBaseUrl(`${entry.id}.json`))
          if (!res.ok) return null
          return (await res.json()) as Story
        }),
      )
      const seen = new Set<string>()
      const merged: LearnItem[] = []
      for (const st of stories) {
        if (!st) continue
        for (const item of collectWordCards(st)) {
          const key = item.word.toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          merged.push(item)
        }
      }
      return merged
    })()
  }
  return allStoriesCache
}

export async function loadStoryWordPool(storyId: string): Promise<StoryWordPool> {
  if (storyId === REVIEW_STORY_ID) {
    const all = await loadAllStoryWords()
    const sorted = [...all].sort((a, b) => wordNeedScore(b.word) - wordNeedScore(a.word))
    const weakOnly = sorted.filter((item) => wordNeedScore(item.word) > 0)
    // If child has >= 6 weak/glossed words, focus tightly on top 14 weakest; else draw from full island pool
    const items = weakOnly.length >= 6 ? sorted.slice(0, Math.min(16, Math.max(10, weakOnly.length))) : all
    return {
      storyId: REVIEW_STORY_ID,
      title: 'All-Island Review',
      titleZh: '全岛错词复习',
      items,
      isReview: true,
    }
  }
  const res = await fetch(storiesBaseUrl(`${storyId}.json`))
  if (!res.ok) throw new Error(`Failed to load story (${res.status})`)
  const story = (await res.json()) as Story
  return {
    storyId: story.id,
    title: story.title,
    titleZh: story.titleZh || '',
    items: collectWordCards(story),
    isReview: false,
  }
}
