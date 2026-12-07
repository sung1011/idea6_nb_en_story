import { ref } from 'vue'
import { MASTERY_KEY, progressKey } from '@/utils/appStorage'

export interface WordStat {
  hits: number
  misses: number
  gloss: number
}

export interface MasteryData {
  maxPage: Record<string, number>
  completed: Record<string, boolean>
  gameStars: Record<string, number>
  words: Record<string, WordStat>
}

function emptyMastery(): MasteryData {
  return {
    maxPage: {},
    completed: {},
    gameStars: {},
    words: {},
  }
}

function loadMastery(): MasteryData {
  if (typeof localStorage === 'undefined') return emptyMastery()
  try {
    const raw = localStorage.getItem(MASTERY_KEY)
    if (!raw) return emptyMastery()
    const parsed = JSON.parse(raw) as Partial<MasteryData>
    return {
      maxPage: parsed.maxPage && typeof parsed.maxPage === 'object' ? { ...parsed.maxPage } : {},
      completed:
        parsed.completed && typeof parsed.completed === 'object' ? { ...parsed.completed } : {},
      gameStars:
        parsed.gameStars && typeof parsed.gameStars === 'object' ? { ...parsed.gameStars } : {},
      words: parsed.words && typeof parsed.words === 'object' ? { ...parsed.words } : {},
    }
  } catch {
    return emptyMastery()
  }
}

const state = ref<MasteryData>(loadMastery())

function saveMastery() {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(MASTERY_KEY, JSON.stringify(state.value))
  } catch {
    /* ignore quota / private mode */
  }
}

function normWord(word: string): string {
  return word.trim().toLowerCase()
}

function ensureWord(key: string): WordStat {
  let entry = state.value.words[key]
  if (!entry) {
    entry = { hits: 0, misses: 0, gloss: 0 }
    state.value.words[key] = entry
  }
  return entry
}

export function recordStoryVisit(storyId: string, pageIndex: number, pageCount: number) {
  if (!storyId || pageCount <= 0) return
  const clamped = Math.min(Math.max(1, pageIndex), pageCount)
  const prev = state.value.maxPage[storyId] ?? 0
  let dirty = false
  if (clamped > prev) {
    state.value.maxPage[storyId] = clamped
    dirty = true
  }
  if (clamped >= pageCount && !state.value.completed[storyId]) {
    state.value.completed[storyId] = true
    dirty = true
  }
  if (dirty) saveMastery()
}

export function markStoryCompleted(storyId: string, pageCount: number) {
  if (!storyId) return
  state.value.maxPage[storyId] = Math.max(state.value.maxPage[storyId] ?? 0, pageCount)
  state.value.completed[storyId] = true
  saveMastery()
}

export function getStoryProgress(storyId: string, pageCount?: number) {
  // Touch reactive state
  const data = state.value
  let storedPage = 0
  if (typeof localStorage !== 'undefined') {
    const raw = Number(localStorage.getItem(progressKey(storyId)))
    if (Number.isInteger(raw) && raw >= 1) storedPage = raw
  }
  const maxPage = Math.max(data.maxPage[storyId] ?? 0, storedPage)
  const completed = Boolean(data.completed[storyId]) || (Boolean(pageCount) && maxPage >= (pageCount ?? 0))
  const total = pageCount && pageCount > 0 ? pageCount : 0
  const percent = completed
    ? 100
    : total > 0 && maxPage > 1
      ? Math.min(96, Math.round((maxPage / total) * 100))
      : 0
  return {
    storedPage: storedPage || 1,
    maxPage,
    completed,
    percent,
  }
}

export function recordGameWin(storyId: string, gameId: string, stars = 3) {
  if (!storyId || !gameId) return
  const key = `${storyId}:${gameId}`
  const clamped = Math.min(3, Math.max(1, Math.round(stars)))
  const prev = state.value.gameStars[key] ?? 0
  if (clamped > prev) {
    state.value.gameStars[key] = clamped
    saveMastery()
  }
}

export function getGameStars(storyId: string, gameId: string): number {
  return state.value.gameStars[`${storyId}:${gameId}`] ?? 0
}

export function getStoryTotalStars(storyId: string, gameIds: string[]) {
  let earned = 0
  for (const gameId of gameIds) {
    earned += getGameStars(storyId, gameId)
  }
  return {
    earned,
    max: gameIds.length * 3,
  }
}

export function recordWordGloss(word: string) {
  const key = normWord(word)
  if (!key) return
  const stat = ensureWord(key)
  stat.gloss += 1
  saveMastery()
}

export function recordWordHit(word: string) {
  const key = normWord(word)
  if (!key) return
  const stat = ensureWord(key)
  stat.hits += 1
  saveMastery()
}

export function recordWordMiss(word: string) {
  const key = normWord(word)
  if (!key) return
  const stat = ensureWord(key)
  stat.misses += 1
  saveMastery()
}

export function wordPracticeWeight(word: string): number {
  const key = normWord(word)
  const stat = state.value.words[key]
  if (!stat) return 1.15
  if (stat.misses > 0) {
    const netMiss = Math.max(0, stat.misses - Math.floor(stat.hits / 2))
    if (netMiss > 0) return Math.min(3.2, 1.8 + netMiss * 0.6)
  }
  if (stat.gloss > 0 && stat.hits < 2) return 2.1
  if (stat.hits >= 3 && stat.misses === 0) return 0.65
  return 1
}

/**
 * Sample up to `limit` items without replacement, weighting missed or newly-glossed
 * words higher while keeping healthy variety across rounds.
 */
export function pickWeightedWords<T extends { word: string }>(
  items: readonly T[],
  limit: number,
  rng: () => number = Math.random,
): T[] {
  const cap = Math.min(Math.max(0, limit), items.length)
  if (cap === 0) return []
  const pool = [...items]
  const picked: T[] = []

  while (picked.length < cap && pool.length > 0) {
    const weights = pool.map((item) => Math.max(0.1, wordPracticeWeight(item.word)))
    const total = weights.reduce((acc, w) => acc + w, 0)
    let roll = rng() * total
    let chosenIdx = pool.length - 1
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i]!
      if (roll <= 0) {
        chosenIdx = i
        break
      }
    }
    const [chosen] = pool.splice(chosenIdx, 1)
    if (chosen) picked.push(chosen)
  }

  return picked
}

export function resetMasteryForTests() {
  state.value = emptyMastery()
  saveMastery()
}
