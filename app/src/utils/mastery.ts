import { computed, ref } from 'vue'
import { GAME_WORD_ONLY_KEY, MASTERY_KEY, STORAGE_PREFIX, progressKey } from '@/utils/appStorage'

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
  days: string[]
}

function emptyMastery(): MasteryData {
  return {
    maxPage: {},
    completed: {},
    gameStars: {},
    words: {},
    days: [],
  }
}

function todayKey(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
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
      days: Array.isArray(parsed.days)
        ? parsed.days.filter((d): d is string => typeof d === 'string').slice(-120)
        : [],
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

function touchActivityDay(): boolean {
  const today = todayKey()
  if (state.value.days.includes(today)) return false
  state.value.days = [...state.value.days, today].sort().slice(-120)
  return true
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
  let dirty = touchActivityDay()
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
  touchActivityDay()
  state.value.maxPage[storyId] = Math.max(state.value.maxPage[storyId] ?? 0, pageCount)
  state.value.completed[storyId] = true
  saveMastery()
}

export function getStoryProgress(storyId: string, pageCount?: number) {
  const data = state.value
  let storedPage = 0
  if (typeof localStorage !== 'undefined') {
    const raw = Number(localStorage.getItem(progressKey(storyId)))
    if (Number.isInteger(raw) && raw >= 1) storedPage = raw
  }
  const maxPage = Math.max(data.maxPage[storyId] ?? 0, storedPage)
  const completed =
    Boolean(data.completed[storyId]) || (Boolean(pageCount) && maxPage >= (pageCount ?? 0))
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
  let dirty = touchActivityDay()
  const key = `${storyId}:${gameId}`
  const clamped = Math.min(3, Math.max(1, Math.round(stars)))
  const prev = state.value.gameStars[key] ?? 0
  if (clamped > prev) {
    state.value.gameStars[key] = clamped
    dirty = true
  }
  if (dirty) saveMastery()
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
  touchActivityDay()
  const stat = ensureWord(key)
  stat.gloss += 1
  saveMastery()
}

export function recordWordHit(word: string) {
  const key = normWord(word)
  if (!key) return
  touchActivityDay()
  const stat = ensureWord(key)
  stat.hits += 1
  saveMastery()
}

export function recordWordMiss(word: string) {
  const key = normWord(word)
  if (!key) return
  touchActivityDay()
  const stat = ensureWord(key)
  stat.misses += 1
  saveMastery()
}

export function getWordStat(word: string): WordStat {
  const stat = state.value.words[normWord(word)]
  return stat ? { ...stat } : { hits: 0, misses: 0, gloss: 0 }
}

export function getAllWordStats(): Record<string, WordStat> {
  return state.value.words
}

export function isWordMastered(word: string): boolean {
  const stat = state.value.words[normWord(word)]
  if (!stat) return false
  return stat.hits >= 2 && stat.hits >= stat.misses * 2
}

export function getMasteredWordCount(): number {
  let count = 0
  for (const word of Object.keys(state.value.words)) {
    if (isWordMastered(word)) count += 1
  }
  return count
}

export function getStudyStreak(now = new Date()): number {
  const daySet = new Set(state.value.days)
  if (daySet.size === 0) return 0
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!daySet.has(todayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
    if (!daySet.has(todayKey(cursor))) return 0
  }
  let streak = 0
  while (daySet.has(todayKey(cursor))) {
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export function wordNeedScore(word: string): number {
  const stat = state.value.words[normWord(word)]
  if (!stat) return 0
  return stat.misses * 3 + stat.gloss * 1.4 - stat.hits * 0.7
}

export function getWeakWords<T extends { word: string }>(items: readonly T[], limit = 12): T[] {
  const ranked = items
    .map((item) => ({ item, score: wordNeedScore(item.word), stat: getWordStat(item.word) }))
    .filter((row) => row.stat.misses > 0 || (row.stat.gloss > 0 && row.stat.hits < 2))
    .sort((a, b) => b.score - a.score)
  return ranked.slice(0, limit).map((row) => row.item)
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

// --- Advanced "Word Only" (脱图识词) game mode ---
function readWordOnly(): boolean {
  if (typeof localStorage === 'undefined') return false
  return localStorage.getItem(GAME_WORD_ONLY_KEY) === '1'
}

const wordOnlyState = ref<boolean>(readWordOnly())

export function useWordOnlyMode() {
  function setWordOnly(next: boolean) {
    wordOnlyState.value = next
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(GAME_WORD_ONLY_KEY, next ? '1' : '0')
      } catch {
        /* ignore */
      }
    }
  }
  return {
    wordOnly: wordOnlyState,
    setWordOnly,
    toggle: () => setWordOnly(!wordOnlyState.value),
    label: computed(() => (wordOnlyState.value ? 'Word Only' : 'Pictures')),
  }
}

// --- Backup & Restore Progress Code ---
const BACKUP_PREFIX = 'SWI1:'

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  const binary = atob(normalized + pad)
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function exportProgressCode(): string {
  const progress: Record<string, string> = {}
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith(`${STORAGE_PREFIX}progress:`)) {
        const val = localStorage.getItem(key)
        if (val) progress[key.slice(`${STORAGE_PREFIX}progress:`.length)] = val
      }
    }
  }
  const payload = {
    v: 1,
    m: state.value,
    p: progress,
  }
  return `${BACKUP_PREFIX}${toBase64Url(JSON.stringify(payload))}`
}

export function importProgressCode(raw: string): { ok: boolean; message: string } {
  const trimmed = String(raw || '').trim()
  if (!trimmed.startsWith(BACKUP_PREFIX)) {
    return { ok: false, message: 'Invalid backup code (must start with SWI1:).' }
  }
  try {
    const decoded = JSON.parse(fromBase64Url(trimmed.slice(BACKUP_PREFIX.length))) as {
      v?: number
      m?: Partial<MasteryData>
      p?: Record<string, string>
    }
    if (decoded.v !== 1 || !decoded.m || typeof decoded.m !== 'object') {
      return { ok: false, message: 'Backup code format not recognized.' }
    }
    const next: MasteryData = {
      maxPage: decoded.m.maxPage && typeof decoded.m.maxPage === 'object' ? { ...decoded.m.maxPage } : {},
      completed:
        decoded.m.completed && typeof decoded.m.completed === 'object' ? { ...decoded.m.completed } : {},
      gameStars:
        decoded.m.gameStars && typeof decoded.m.gameStars === 'object' ? { ...decoded.m.gameStars } : {},
      words: decoded.m.words && typeof decoded.m.words === 'object' ? { ...decoded.m.words } : {},
      days: Array.isArray(decoded.m.days)
        ? decoded.m.days.filter((d): d is string => typeof d === 'string').slice(-120)
        : [],
    }
    state.value = next
    saveMastery()
    if (typeof localStorage !== 'undefined' && decoded.p && typeof decoded.p === 'object') {
      for (const [slug, val] of Object.entries(decoded.p)) {
        if (slug && /^\d+$/.test(String(val))) {
          localStorage.setItem(progressKey(slug), String(val))
        }
      }
    }
    return { ok: true, message: 'Progress restored!' }
  } catch {
    return { ok: false, message: 'Could not read backup code. Please check you copied all of it.' }
  }
}

export function resetMasteryForTests() {
  state.value = emptyMastery()
  saveMastery()
}
