import { computed, ref } from 'vue'
import { GAME_WORD_ONLY_KEY, MASTERY_KEY, SRS_PACE_KEY, STORAGE_PREFIX, progressKey } from '@/utils/appStorage'

export type SrsStage = 0 | 1 | 2 | 3 | 4
export type SrsPace = 'standard' | 'intensive'
export type AtlasCardTier = 'locked' | 'growing' | 'gold' | 'diamond'

export interface WordStat {
  hits: number
  misses: number
  gloss: number
  /** SRS memory stage: 0=untested, 1=sprout(copper), 2=bud(silver), 3=gold unlocked, 4=diamond */
  stage?: SrsStage
  /** Epoch ms when the next spaced review becomes due */
  nextReviewAt?: number
  /** Epoch ms of most recent SRS test or review */
  lastReviewAt?: number
  /** Consecutive correct spaced reviews */
  streak?: number
  /** Epoch ms when Gold Atlas Card (stage >= 3) was first stably unlocked */
  unlockedAt?: number
  /** Gentle review reminder on an already-unlocked Gold/Diamond card after a miss */
  needsWater?: boolean
  /** Whether the learner has seen/interacted with this word */
  seen?: boolean
}

export interface WordSrsSnapshot {
  stage: SrsStage
  tier: AtlasCardTier
  hits: number
  misses: number
  gloss: number
  streak: number
  nextReviewAt: number
  lastReviewAt: number
  unlockedAt: number
  needsWater: boolean
  seen: boolean
  isDue: boolean
  isUnlockedGold: boolean
}

export interface SrsReviewOutcome {
  word: string
  correct: boolean
  prevStage: SrsStage
  nextStage: SrsStage
  prevTier: AtlasCardTier
  nextTier: AtlasCardTier
  promoted: boolean
  justUnlockedGold: boolean
  watered: boolean
  warmupOnly: boolean
  nextReviewAt: number
}

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/**
 * Child-friendly forgetting-curve intervals.
 * - Standard: Stage 1 uses a 16h "next-day" window so studying at 8pm today & 1pm tomorrow is due;
 *   followed by 3d -> 7d -> 21d.
 * - Intensive (Holiday / Fast): 4h -> 20h -> 3d -> 7d.
 */
export const SRS_INTERVALS_MS: Record<SrsPace, Record<1 | 2 | 3 | 4, number>> = {
  standard: {
    1: 16 * HOUR_MS,
    2: 3 * DAY_MS,
    3: 7 * DAY_MS,
    4: 21 * DAY_MS,
  },
  intensive: {
    1: 4 * HOUR_MS,
    2: 20 * HOUR_MS,
    3: 3 * DAY_MS,
    4: 7 * DAY_MS,
  },
}

function readSrsPace(): SrsPace {
  if (typeof localStorage === 'undefined') return 'standard'
  return localStorage.getItem(SRS_PACE_KEY) === 'intensive' ? 'intensive' : 'standard'
}

const srsPaceState = ref<SrsPace>(readSrsPace())

export function getSrsPace(): SrsPace {
  return srsPaceState.value
}

export function setSrsPace(next: SrsPace) {
  srsPaceState.value = next
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SRS_PACE_KEY, next)
    } catch {
      /* ignore */
    }
  }
}

export function useSrsPace() {
  return {
    pace: srsPaceState,
    setPace: setSrsPace,
    toggle: () => setSrsPace(srsPaceState.value === 'standard' ? 'intensive' : 'standard'),
    label: computed(() =>
      srsPaceState.value === 'intensive' ? 'Fast · 4h/1d/3d/7d' : 'Standard · 1d/3d/7d/21d',
    ),
    shortLabel: computed(() => (srsPaceState.value === 'intensive' ? '强化 4h·1·3·7天' : '标准 1·3·7·21天')),
  }
}

export function intervalForStage(stage: SrsStage, pace: SrsPace = srsPaceState.value): number {
  if (stage === 0) return 0
  return SRS_INTERVALS_MS[pace][stage]
}

export function tierForStage(stage: SrsStage): AtlasCardTier {
  if (stage >= 4) return 'diamond'
  if (stage >= 3) return 'gold'
  if (stage >= 1) return 'growing'
  return 'locked'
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

function clampStage(val: number): SrsStage {
  if (val >= 4) return 4
  if (val === 3) return 3
  if (val === 2) return 2
  if (val === 1) return 1
  return 0
}

/** Derive effective SRS stage from a WordStat (with smooth migration for legacy stats). */
function effectiveStage(stat?: WordStat): SrsStage {
  if (!stat) return 0
  if (typeof stat.stage === 'number') return clampStage(stat.stage)
  // Smooth legacy migration: previously practiced words start as Stage 1 (due for spaced check)
  if (stat.hits >= 2 && stat.hits >= stat.misses * 2) return 1
  return 0
}

export function getWordSrs(word: string, now = Date.now()): WordSrsSnapshot {
  const key = normWord(word)
  const stat = state.value.words[key]
  const stage = effectiveStage(stat)
  const nextReviewAt = stat?.nextReviewAt ?? 0
  const lastReviewAt = stat?.lastReviewAt ?? 0
  const unlockedAt = stat?.unlockedAt ?? 0
  const needsWater = Boolean(stat?.needsWater)
  const hits = stat?.hits ?? 0
  const misses = stat?.misses ?? 0
  const gloss = stat?.gloss ?? 0
  const streak = stat?.streak ?? 0
  const seen = Boolean(stat?.seen || hits > 0 || misses > 0 || gloss > 0 || stage > 0)
  const isDue = stage > 0 && (needsWater || nextReviewAt <= 0 || now >= nextReviewAt)
  return {
    stage,
    tier: tierForStage(stage),
    hits,
    misses,
    gloss,
    streak,
    nextReviewAt,
    lastReviewAt,
    unlockedAt,
    needsWater,
    seen,
    isDue,
    isUnlockedGold: stage >= 3,
  }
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

export function hasStartedStory(storyId: string): boolean {
  const data = state.value
  if (data.completed[storyId] || (data.maxPage[storyId] ?? 0) > 0) return true
  if (typeof localStorage !== 'undefined') {
    const raw = Number(localStorage.getItem(progressKey(storyId)))
    if (Number.isInteger(raw) && raw >= 1) return true
  }
  return false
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
  stat.seen = true
  if (stat.stage === undefined) stat.stage = 0
  saveMastery()
}

export function recordWordHit(word: string, now = Date.now()) {
  const key = normWord(word)
  if (!key) return
  touchActivityDay()
  const stat = ensureWord(key)
  const curStage = effectiveStage(stat)
  stat.hits += 1
  stat.seen = true
  // First exposure hit lights up the Stage 1 Copper Growing card in the Atlas
  if (curStage === 0) {
    stat.stage = 1
    stat.streak = 1
    stat.lastReviewAt = now
    stat.nextReviewAt = now + intervalForStage(1)
  } else if (curStage === 1 && (!stat.nextReviewAt || now >= stat.nextReviewAt)) {
    // Spaced hit in games can also gently advance Stage 1 -> Stage 2
    stat.stage = 2
    stat.streak = (stat.streak ?? 1) + 1
    stat.lastReviewAt = now
    stat.nextReviewAt = now + intervalForStage(2)
  } else if (curStage >= 3 && stat.needsWater) {
    stat.needsWater = false
    stat.lastReviewAt = now
    stat.nextReviewAt = now + intervalForStage(curStage)
  }
  saveMastery()
}

export function recordWordMiss(word: string, now = Date.now()) {
  const key = normWord(word)
  if (!key) return
  touchActivityDay()
  const stat = ensureWord(key)
  const curStage = effectiveStage(stat)
  stat.misses += 1
  stat.seen = true
  stat.streak = 0
  if (curStage >= 3) {
    // Never revoke an unlocked Gold/Diamond card — apply gentle dewdrop reminder instead
    stat.stage = curStage
    stat.needsWater = true
    stat.nextReviewAt = now
  } else if (curStage === 2) {
    stat.stage = 1
    stat.nextReviewAt = now
  } else if (stat.stage === undefined) {
    stat.stage = curStage
    if (curStage > 0) stat.nextReviewAt = now
  }
  saveMastery()
}

/**
 * Record the result of a formal Memory Curve Quiz question.
 * Enforces spaced intervals (same-day early warmups never skip stages) and
 * unlocks the Gold Atlas Card upon stably passing the Stage 2 -> 3 spaced check.
 */
export function recordSrsQuizResult(
  word: string,
  correct: boolean,
  now = Date.now(),
  pace: SrsPace = srsPaceState.value,
): SrsReviewOutcome {
  const key = normWord(word)
  const prevSnap = getWordSrs(key, now)
  const prevStage = prevSnap.stage
  const prevTier = prevSnap.tier

  if (!key) {
    return {
      word,
      correct,
      prevStage: 0,
      nextStage: 0,
      prevTier: 'locked',
      nextTier: 'locked',
      promoted: false,
      justUnlockedGold: false,
      watered: false,
      warmupOnly: false,
      nextReviewAt: 0,
    }
  }

  touchActivityDay()
  const stat = ensureWord(key)
  stat.seen = true
  stat.stage = prevStage

  if (correct) {
    stat.hits += 1
    if (prevStage === 0) {
      const nextStage: SrsStage = 1
      const nextReviewAt = now + intervalForStage(nextStage, pace)
      stat.stage = nextStage
      stat.streak = 1
      stat.lastReviewAt = now
      stat.nextReviewAt = nextReviewAt
      stat.needsWater = false
      saveMastery()
      return {
        word: key,
        correct: true,
        prevStage,
        nextStage,
        prevTier,
        nextTier: tierForStage(nextStage),
        promoted: true,
        justUnlockedGold: false,
        watered: false,
        warmupOnly: false,
        nextReviewAt,
      }
    }

    if (prevSnap.needsWater && prevStage >= 3) {
      const nextReviewAt = now + intervalForStage(prevStage, pace)
      stat.needsWater = false
      stat.streak = (stat.streak ?? 0) + 1
      stat.lastReviewAt = now
      stat.nextReviewAt = nextReviewAt
      saveMastery()
      return {
        word: key,
        correct: true,
        prevStage,
        nextStage: prevStage,
        prevTier,
        nextTier: prevTier,
        promoted: false,
        justUnlockedGold: false,
        watered: true,
        warmupOnly: false,
        nextReviewAt,
      }
    }

    if (prevSnap.isDue) {
      const nextStage = clampStage(prevStage + 1)
      const nextReviewAt = now + intervalForStage(nextStage, pace)
      const justUnlockedGold = prevStage < 3 && nextStage >= 3
      stat.stage = nextStage
      stat.streak = (stat.streak ?? 0) + 1
      stat.lastReviewAt = now
      stat.nextReviewAt = nextReviewAt
      stat.needsWater = false
      if (justUnlockedGold && !stat.unlockedAt) {
        stat.unlockedAt = now
      }
      saveMastery()
      return {
        word: key,
        correct: true,
        prevStage,
        nextStage,
        prevTier,
        nextTier: tierForStage(nextStage),
        promoted: nextStage > prevStage,
        justUnlockedGold,
        watered: false,
        warmupOnly: false,
        nextReviewAt,
      }
    }

    // Practiced before interval elapsed: counts as positive warm-up without skipping forgetting curve
    stat.lastReviewAt = now
    saveMastery()
    return {
      word: key,
      correct: true,
      prevStage,
      nextStage: prevStage,
      prevTier,
      nextTier: prevTier,
      promoted: false,
      justUnlockedGold: false,
      watered: false,
      warmupOnly: true,
      nextReviewAt: stat.nextReviewAt ?? now,
    }
  }

  // Incorrect answer: gentle recovery, never drop Stage 2 below 1 and never revoke Gold/Diamond
  stat.misses += 1
  stat.streak = 0
  stat.lastReviewAt = now
  let nextStage: SrsStage = prevStage
  if (prevStage >= 3) {
    stat.needsWater = true
    stat.nextReviewAt = now
  } else if (prevStage === 2) {
    nextStage = 1
    stat.stage = 1
    stat.nextReviewAt = now
  } else {
    stat.stage = prevStage
    if (prevStage === 1) stat.nextReviewAt = now
  }
  saveMastery()
  return {
    word: key,
    correct: false,
    prevStage,
    nextStage,
    prevTier,
    nextTier: tierForStage(nextStage),
    promoted: false,
    justUnlockedGold: false,
    watered: false,
    warmupOnly: false,
    nextReviewAt: stat.nextReviewAt ?? now,
  }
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
  if (typeof stat.stage === 'number' && stat.stage >= 3) return true
  return stat.hits >= 2 && stat.hits >= stat.misses * 2
}

export function getMasteredWordCount(): number {
  let count = 0
  for (const word of Object.keys(state.value.words)) {
    if (isWordMastered(word)) count += 1
  }
  return count
}

export function getAtlasSummaryCounts(now = Date.now()) {
  let gold = 0
  let diamond = 0
  let growing = 0
  let due = 0
  let needsWater = 0
  for (const word of Object.keys(state.value.words)) {
    const snap = getWordSrs(word, now)
    if (snap.tier === 'diamond') {
      gold += 1
      diamond += 1
    } else if (snap.tier === 'gold') {
      gold += 1
    } else if (snap.tier === 'growing') {
      growing += 1
    }
    if (snap.isDue) due += 1
    if (snap.needsWater) needsWater += 1
  }
  return { gold, diamond, growing, due, needsWater }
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

export function wordNeedScore(word: string, now = Date.now()): number {
  const stat = state.value.words[normWord(word)]
  if (!stat) return 0
  const snap = getWordSrs(word, now)
  const srsBoost = snap.needsWater ? 4.5 : snap.isDue && snap.stage >= 1 ? 2.8 : 0
  return stat.misses * 3 + stat.gloss * 1.4 - stat.hits * 0.7 + srsBoost
}

export function getWeakWords<T extends { word: string }>(items: readonly T[], limit = 12): T[] {
  const ranked = items
    .map((item) => ({ item, score: wordNeedScore(item.word), stat: getWordStat(item.word) }))
    .filter((row) => row.stat.misses > 0 || (row.stat.gloss > 0 && row.stat.hits < 2))
    .sort((a, b) => b.score - a.score)
  return ranked.slice(0, limit).map((row) => row.item)
}

export function wordPracticeWeight(word: string, now = Date.now()): number {
  const key = normWord(word)
  const stat = state.value.words[key]
  if (!stat) return 1.15
  const snap = getWordSrs(key, now)
  if (snap.needsWater) return 3.4
  if (stat.misses > 0) {
    const netMiss = Math.max(0, stat.misses - Math.floor(stat.hits / 2))
    if (netMiss > 0) return Math.min(3.2, 1.8 + netMiss * 0.6)
  }
  if (snap.isDue && snap.stage >= 1) return 2.4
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
  setSrsPace('standard')
  saveMastery()
}
