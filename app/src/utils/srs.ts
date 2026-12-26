import type { Story } from '@/types/story'
import { parseStoryIndex } from '@/types/storyIndex'
import {
  getWordSrs,
  hasStartedStory,
  wordNeedScore,
  type AtlasCardTier,
  type SrsStage,
  type WordSrsSnapshot,
} from '@/utils/mastery'
import { segmentPhonics } from '@/utils/phonics'
import { buildTilePuzzle, type TilePuzzle } from '@/utils/phonicsTileBuilder'
import { collectWordCards, shuffleList } from '@/utils/wordMatchGarden'

export interface AtlasWordEntry {
  key: string
  word: string
  gloss: string
  image: string | null
  storyId: string
  storyIndex: number
  storyTitle: string
  storyTitleZh: string
  season: 1 | 2 | 3
  exampleEn: string
  exampleZh: string
  audioEn: string | null
  phonics: string[]
}

export interface AtlasCardView extends AtlasWordEntry {
  srs: WordSrsSnapshot
  storyStarted: boolean
  /** Ready for initial Stage 0 -> 1 test (seen in a read story or glossed) */
  readyToTest: boolean
  nextReviewLabel: string
  stageLabel: string
  stageLabelZh: string
}

export type QuizQuestionMode = 'listen-pic' | 'listen-word' | 'phonics-fill'

export interface MemoryQuizChoice {
  word: string
  gloss: string
  image: string | null
}

export interface MemoryQuizQuestion {
  id: string
  entry: AtlasWordEntry
  mode: QuizQuestionMode
  stageBefore: SrsStage
  tierBefore: AtlasCardTier
  isDue: boolean
  needsWater: boolean
  /** 4 choices for listen-pic and listen-word modes */
  choices: MemoryQuizChoice[]
  /** Phonics tile puzzle for phonics-fill mode (Stage 2 -> 3 Gold unlock & Stage 3+ checks) */
  puzzle: TilePuzzle | null
  /** Whether this question is a gentle same-round retry after an earlier miss */
  isRetry?: boolean
}

export interface BuildQuizOptions {
  count?: number
  storyId?: string
  focusWord?: string
  now?: number
  rng?: () => number
}

let atlasCatalogCache: Promise<AtlasWordEntry[]> | null = null

function storiesBaseUrl(file: string): string {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function seasonForEntry(tag: string | undefined, idx: number): 1 | 2 | 3 {
  const clean = (tag ?? '').trim()
  if (clean.startsWith('S3')) return 3
  if (clean.startsWith('S2')) return 2
  if (idx < 6) return 1
  if (idx < 20) return 2
  return 3
}

function stripMarkdown(raw: string): string {
  return raw.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
}

/**
 * Load all unique vocabulary cards across all 30 storybooks, enriched with story origin,
 * example sentence, and phonics breakdown for the Word Card Atlas and Memory Curve Quiz.
 */
export async function loadAtlasCatalog(): Promise<AtlasWordEntry[]> {
  if (!atlasCatalogCache) {
    atlasCatalogCache = (async () => {
      const idxRes = await fetch(storiesBaseUrl('index.json'))
      if (!idxRes.ok) throw new Error(`Failed to load story index (${idxRes.status})`)
      const entries = parseStoryIndex(await idxRes.json())
      const stories = await Promise.all(
        entries.map(async (entry, idx) => {
          const res = await fetch(storiesBaseUrl(`${entry.id}.json`))
          if (!res.ok) return null
          const story = (await res.json()) as Story
          return { story, entry, idx }
        }),
      )

      const seen = new Set<string>()
      const catalog: AtlasWordEntry[] = []

      for (const row of stories) {
        if (!row) continue
        const { story, entry, idx } = row
        const season = seasonForEntry(entry.tag, idx)
        const cards = collectWordCards(story)

        for (const item of cards) {
          const key = item.word.trim().toLowerCase()
          if (!key || seen.has(key)) continue
          seen.add(key)

          // Find the story page where this word appears as a learnItem or focusWord
          const page =
            story.pages.find(
              (p) =>
                p.focusWord.trim().toLowerCase() === key ||
                p.learnItems.some((li) => li.word.trim().toLowerCase() === key),
            ) ?? story.pages[0]

          catalog.push({
            key,
            word: item.word.trim(),
            gloss: item.gloss || '',
            image: item.image || null,
            storyId: story.id,
            storyIndex: idx + 1,
            storyTitle: story.title,
            storyTitleZh: story.titleZh || '',
            season,
            exampleEn: page ? stripMarkdown(page.en) : '',
            exampleZh: page?.zh?.trim() || '',
            audioEn: page?.audioEn || null,
            phonics: segmentPhonics(item.word),
          })
        }
      }

      return catalog
    })()
  }
  return atlasCatalogCache
}

export function formatNextReviewLabel(srs: WordSrsSnapshot, now = Date.now()): string {
  if (srs.stage === 0) return '待初测 · New'
  if (srs.needsWater) return '需浇水 · Water Me'
  if (srs.isDue) return '到期可测 · Due Now'
  const diffMs = Math.max(0, srs.nextReviewAt - now)
  const hours = Math.ceil(diffMs / (60 * 60 * 1000))
  if (hours <= 1) return '1小时后 · In 1h'
  if (hours < 20) return `${hours}小时后 · In ${hours}h`
  const days = Math.max(1, Math.round(diffMs / (24 * 60 * 60 * 1000)))
  if (days === 1) return '明天可测 · Tomorrow'
  return `${days}天后 · In ${days}d`
}

export function stageMetadata(stage: SrsStage): { en: string; zh: string; icon: string } {
  switch (stage) {
    case 4:
      return { en: 'Star Diamond', zh: '星钻稳固卡', icon: '👑' }
    case 3:
      return { en: 'Gold Atlas', zh: '典藏金卡', icon: '⭐' }
    case 2:
      return { en: 'Silver Bud', zh: '巩固成长卡', icon: '🌿' }
    case 1:
      return { en: 'Copper Sprout', zh: '初识萌芽卡', icon: '🌱' }
    default:
      return { en: 'Uncharted', zh: '未解锁剪影', icon: '🔒' }
  }
}

export function toAtlasCardView(entry: AtlasWordEntry, now = Date.now()): AtlasCardView {
  const srs = getWordSrs(entry.key, now)
  const storyStarted = hasStartedStory(entry.storyId)
  const meta = stageMetadata(srs.stage)
  return {
    ...entry,
    srs,
    storyStarted,
    readyToTest: srs.stage === 0 && (storyStarted || srs.seen),
    nextReviewLabel: formatNextReviewLabel(srs, now),
    stageLabel: meta.en,
    stageLabelZh: meta.zh,
  }
}

/**
 * Pick the pedagogical test mode appropriate for a word's current SRS memory stage:
 * - Stage 0 (New): Listen & pick picture (sound <-> meaning)
 * - Stage 1 (Copper Sprout): Listen & pick English word without picture (sound <-> spelling)
 * - Stage 2+ (Gold Unlock Exam / Retention): Phonics tile spelling (recall & spelling mastery)
 *   Falls back to listen-word for very long (>7 grapheme) words so young learners aren't overwhelmed.
 */
export function chooseQuizMode(entry: AtlasWordEntry, stage: SrsStage, needsWater: boolean): QuizQuestionMode {
  if (needsWater) {
    return entry.phonics.length >= 2 && entry.phonics.length <= 7 ? 'phonics-fill' : 'listen-word'
  }
  if (stage === 0) {
    return entry.image ? 'listen-pic' : 'listen-word'
  }
  if (stage === 1) {
    return 'listen-word'
  }
  if (entry.phonics.length >= 2 && entry.phonics.length <= 7) {
    return 'phonics-fill'
  }
  return 'listen-word'
}

function pickDistractors(
  target: AtlasWordEntry,
  pool: readonly AtlasWordEntry[],
  count: number,
  requireImage: boolean,
  rng: () => number,
): AtlasWordEntry[] {
  const candidates = pool.filter(
    (item) => item.key !== target.key && (!requireImage || Boolean(item.image)),
  )
  // Prefer same-season words of roughly similar length for realistic yet fair choices
  const sameSeason = candidates.filter((c) => c.season === target.season)
  const others = candidates.filter((c) => c.season !== target.season)
  const ordered = [...shuffleList(sameSeason, rng), ...shuffleList(others, rng)]
  return ordered.slice(0, count)
}

export function createMemoryQuizQuestion(
  entry: AtlasWordEntry,
  catalog: readonly AtlasWordEntry[],
  now = Date.now(),
  rng: () => number = Math.random,
  idSuffix = '',
): MemoryQuizQuestion {
  const srs = getWordSrs(entry.key, now)
  const mode = chooseQuizMode(entry, srs.stage, srs.needsWater)
  const distractors = pickDistractors(entry, catalog, 3, mode === 'listen-pic', rng)
  const choices: MemoryQuizChoice[] = shuffleList(
    [entry, ...distractors].map((item) => ({
      word: item.word,
      gloss: item.gloss,
      image: item.image,
    })),
    rng,
  )
  const puzzle =
    mode === 'phonics-fill'
      ? buildTilePuzzle(
          { word: entry.word, gloss: entry.gloss, image: entry.image },
          srs.stage >= 2,
        )
      : null

  return {
    id: `${entry.key}-${mode}${idSuffix}`,
    entry,
    mode,
    stageBefore: srs.stage,
    tierBefore: srs.tier,
    isDue: srs.isDue,
    needsWater: srs.needsWater,
    choices,
    puzzle,
  }
}

/**
 * Build a balanced 5–8 question daily Memory Curve Quiz session.
 * Priority:
 *   1. Focus word (if child tapped "Test this word" inside Atlas)
 *   2. Overdue & needs-water SRS words (most overdue first)
 *   3. Tricky/glossed Stage 0 words
 *   4. New Stage 0 words from stories the child has already started
 *   5. Cold-start fallback from Season 1 starter stories (or scoped story)
 */
export function buildMemoryQuizSession(
  catalog: readonly AtlasWordEntry[],
  options: BuildQuizOptions = {},
): MemoryQuizQuestion[] {
  const { count = 6, storyId, focusWord, now = Date.now(), rng = Math.random } = options
  if (!catalog.length || count <= 0) return []

  const scoped = storyId ? catalog.filter((item) => item.storyId === storyId) : catalog
  const workingPool = scoped.length > 0 ? scoped : catalog
  const picked: AtlasWordEntry[] = []
  const used = new Set<string>()

  const addEntry = (item: AtlasWordEntry | undefined) => {
    if (!item || used.has(item.key) || picked.length >= count) return
    used.add(item.key)
    picked.push(item)
  }

  // 1. Optional focus word tapped directly from the Atlas
  if (focusWord) {
    const key = focusWord.trim().toLowerCase()
    addEntry(catalog.find((item) => item.key === key))
  }

  const annotated = workingPool.map((entry) => ({
    entry,
    srs: getWordSrs(entry.key, now),
    started: hasStartedStory(entry.storyId),
    need: wordNeedScore(entry.key, now),
  }))

  // 2. Due SRS words (needsWater first, then most overdue)
  const dueRows = annotated
    .filter((row) => row.srs.isDue)
    .sort((a, b) => {
      if (a.srs.needsWater !== b.srs.needsWater) return a.srs.needsWater ? -1 : 1
      return a.srs.nextReviewAt - b.srs.nextReviewAt
    })
  for (const row of dueRows) addEntry(row.entry)

  // 3. Missed or glossed Stage 0 words
  const trickyNew = annotated
    .filter((row) => row.srs.stage === 0 && (row.srs.misses > 0 || row.srs.gloss > 0))
    .sort((a, b) => b.need - a.need)
  for (const row of trickyNew) addEntry(row.entry)

  // 4. New Stage 0 words from stories the child has already read/started
  const startedNew = annotated
    .filter((row) => row.srs.stage === 0 && row.started)
    .sort((a, b) => a.entry.storyIndex - b.entry.storyIndex)
  for (const row of shuffleList(startedNew.slice(0, 24), rng)) addEntry(row.entry)

  // 5. Fallback for scoped story (even warm-up practice on non-due words) or brand-new learners (Season 1)
  if (picked.length < count) {
    const fallbackPool = storyId
      ? shuffleList(annotated, rng)
      : shuffleList(
          annotated.filter((row) => row.srs.stage === 0 && row.entry.season === 1),
          rng,
        )
    for (const row of fallbackPool) addEntry(row.entry)
  }

  if (picked.length < count) {
    for (const row of shuffleList(annotated, rng)) addEntry(row.entry)
  }

  return picked.map((entry, idx) =>
    createMemoryQuizQuestion(entry, catalog, now, rng, `-${idx}`),
  )
}
