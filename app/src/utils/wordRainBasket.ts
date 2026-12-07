import type { LearnItem } from '@/types/story'
import { pickWeightedWords } from '@/utils/mastery'
import { shuffleList } from '@/utils/wordMatchGarden'

export const RAIN_ROUND_SIZE = 6
export const FALL_SECONDS = 6.05
export const WAVE_STAGGER = 0.28
export const RAIN_ADVANCE_MS = 650
export const BASKET_WIDTH_RATIO = 0.26
export const BASKET_VIEW_W = 120
export const BASKET_VIEW_H = 96
export const BASKET_RIM_Y = 38
export const BASKET_BOTTOM_MARGIN = 6
export const MISS_RESPAWN_SEC = 0.72

export interface RainCard {
  word: string
  image: string
}

export interface RainLook {
  canopy: string
  shade: string
  string: string
  balloon: boolean
}

export const RAIN_LOOKS: RainLook[] = [
  { canopy: '#ffd4c6', shade: '#ef6a52', string: '#c45a3e', balloon: false },
  { canopy: '#ffe7a8', shade: '#f0b429', string: '#c4843c', balloon: true },
  { canopy: '#d8f6ea', shade: '#5ec8a8', string: '#3d9a7e', balloon: false },
  { canopy: '#f7c6de', shade: '#e06a9a', string: '#b84e78', balloon: true },
  { canopy: '#d5e4ff', shade: '#7aa4ef', string: '#5c78c4', balloon: false },
]

export type DropMode = 'fall' | 'catch' | 'reject' | 'miss' | 'fade'

export interface RainDrop {
  id: number
  word: string
  image: string
  lane: number
  baseX: number
  x: number
  y: number
  phase: number
  look: number
  mode: DropMode
  anim: number
  scale: number
  opacity: number
  spin: number
  fromX: number
  fromY: number
}

export interface RainMetrics {
  width: number
  height: number
  cardW: number
  badge: number
  assembly: number
  basketW: number
  basketH: number
  basketTop: number
  grass: number
  speed: number
  sway: number
  lanes: number[]
  mouth: number
}

export interface RainSim {
  drops: RainDrop[]
  nextId: number
  basketX: number
  goalX: number
  tilt: number
  wobble: number
  bounce: number
  bob: number
  time: number
  held: boolean
  respawnAt: number
  targetWord: string
  pool: RainCard[]
  placed: boolean
}

export type RainEvent =
  | { type: 'correct'; word: string }
  | { type: 'wrong'; word: string }
  | { type: 'miss-target' }

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function sameWord(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export function rainLook(index: number): RainLook {
  const look = RAIN_LOOKS[Math.abs(index) % RAIN_LOOKS.length]
  return look ?? RAIN_LOOKS[0]!
}

/** Up to 6 target words, fewer when the story has fewer cards. */
export function makeRainRound(items: LearnItem[], count = RAIN_ROUND_SIZE): RainCard[] {
  if (!items.length) return []
  const total = Math.min(count, items.length)
  return shuffleList(pickWeightedWords(items, total)).map((item) => ({
    word: item.word,
    image: item.image || '',
  }))
}

export function rainMetrics(width: number, height: number): RainMetrics {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const lanes = [w * 0.18, w * 0.5, w * 0.82]
  const gap = Math.max(1, (lanes[1] ?? w / 2) - (lanes[0] ?? 0))
  const cardW = Math.min(w * 0.22, gap - 14)
  const badge = cardW * 0.74
  const assembly = badge + cardW * 0.7
  const above = assembly - badge / 2
  const enter = -10 + above
  const grass = h - Math.max(8, badge * 0.2)
  const speed = Math.max(24, (grass - enter) / FALL_SECONDS)
  const sway = Math.max(0, (gap - cardW) / 2 - 5)
  const basketW = w * BASKET_WIDTH_RATIO
  const basketH = basketW * (BASKET_VIEW_H / BASKET_VIEW_W)
  const rimSpan = (BASKET_VIEW_H - BASKET_RIM_Y) / BASKET_VIEW_H
  const basketTop = h - BASKET_BOTTOM_MARGIN - basketH * rimSpan
  const closest = gap - sway * 2
  const mouth = Math.min(basketW * 0.42, Math.max(18, closest / 2 - 3))
  return {
    width: w,
    height: h,
    cardW,
    badge,
    assembly,
    basketW,
    basketH,
    basketTop,
    grass,
    speed,
    sway,
    lanes,
    mouth,
  }
}

export function createRainSim(pool: RainCard[]): RainSim {
  return {
    drops: [],
    nextId: 1,
    basketX: 0,
    goalX: 0,
    tilt: 0,
    wobble: 0,
    bounce: 0,
    bob: 0,
    time: 0,
    held: false,
    respawnAt: 0,
    targetWord: '',
    pool,
    placed: false,
  }
}

export function setBasketGoal(sim: RainSim, x: number, metrics: RainMetrics) {
  const edge = metrics.basketW / 2
  sim.goalX = clamp(x, edge, Math.max(edge, metrics.width - edge))
}

function enterY(metrics: RainMetrics, slot: number) {
  const above = metrics.assembly - metrics.badge / 2
  return -10 + above - metrics.speed * WAVE_STAGGER * slot
}

function spawn(sim: RainSim, card: RainCard, lane: number, metrics: RainMetrics, slot: number): RainDrop {
  const baseX = metrics.lanes[lane] ?? metrics.width / 2
  const y = enterY(metrics, slot)
  return {
    id: sim.nextId++,
    word: card.word,
    image: card.image,
    lane,
    baseX,
    x: baseX,
    y,
    phase: Math.random() * Math.PI * 2,
    look: sim.nextId % RAIN_LOOKS.length,
    mode: 'fall',
    anim: 0,
    scale: 1,
    opacity: 1,
    spin: 0,
    fromX: baseX,
    fromY: y,
  }
}

function busyWords(sim: RainSim) {
  return new Set(sim.drops.map((drop) => drop.word.toLowerCase()))
}

function freeLanes(sim: RainSim, metrics: RainMetrics) {
  const taken = new Set(sim.drops.map((drop) => drop.lane))
  return metrics.lanes.map((_, index) => index).filter((index) => !taken.has(index))
}

/** 2 or 3 cards when the story has distractors. The target is always included. */
function pickWave(target: RainCard, pool: RainCard[], slots: number, busy: Set<string>): RainCard[] {
  const others = shuffleList(
    pool.filter((card) => !sameWord(card.word, target.word) && !busy.has(card.word.toLowerCase())),
  )
  let size = 1
  if (slots >= 2 && others.length >= 1) size = 2
  if (slots >= 3 && others.length >= 2 && Math.random() < 0.58) size = 3
  size = Math.min(size, Math.max(1, slots))
  return shuffleList([target, ...others.slice(0, size - 1)])
}

function maintain(sim: RainSim, metrics: RainMetrics) {
  if (sim.held || !sim.targetWord) return
  const target = sim.pool.find((card) => sameWord(card.word, sim.targetWord))
  if (!target) return
  const falling = sim.drops.filter((drop) => drop.mode === 'fall')
  const liveTarget = falling.some((drop) => sameWord(drop.word, sim.targetWord))
  if (liveTarget) {
    if (falling.length >= 2) return
    const lane = freeLanes(sim, metrics)[0]
    if (lane === undefined) return
    const others = shuffleList(
      sim.pool.filter((card) => !sameWord(card.word, target.word) && !busyWords(sim).has(card.word.toLowerCase())),
    )
    const next = others[0]
    if (!next) return
    sim.drops.push(spawn(sim, next, lane, metrics, 0))
    return
  }
  if (sim.time < sim.respawnAt) return
  const free = freeLanes(sim, metrics)
  if (!free.length) return
  const busy = busyWords(sim)
  if (busy.has(target.word.toLowerCase())) return
  const cards = pickWave(target, sim.pool, free.length, busy)
  const lanes = shuffleList(free).slice(0, cards.length)
  cards.forEach((card, index) => {
    const lane = lanes[index]
    if (lane === undefined) return
    sim.drops.push(spawn(sim, card, lane, metrics, index))
  })
}

function placeBasket(sim: RainSim, metrics: RainMetrics) {
  const edge = metrics.basketW / 2
  if (!sim.placed) {
    sim.basketX = metrics.width / 2
    sim.goalX = sim.basketX
    sim.placed = true
    return
  }
  sim.basketX = clamp(sim.basketX, edge, Math.max(edge, metrics.width - edge))
  sim.goalX = clamp(sim.goalX, edge, Math.max(edge, metrics.width - edge))
}

export function beginRainTarget(sim: RainSim, target: RainCard, metrics: RainMetrics) {
  sim.targetWord = target.word
  sim.held = false
  sim.respawnAt = 0
  sim.drops = []
  placeBasket(sim, metrics)
  maintain(sim, metrics)
}

export function syncRainStage(sim: RainSim, prev: RainMetrics, next: RainMetrics) {
  if (prev.width < 40 || next.width < 40 || prev.height < 40 || next.height < 40) return
  const sx = next.width / prev.width
  const sy = next.height / prev.height
  const edge = next.basketW / 2
  sim.basketX = clamp(sim.basketX * sx, edge, Math.max(edge, next.width - edge))
  sim.goalX = clamp(sim.goalX * sx, edge, Math.max(edge, next.width - edge))
  for (const drop of sim.drops) {
    const prevBase = prev.lanes[drop.lane] ?? drop.baseX
    const nextBase = next.lanes[drop.lane] ?? prevBase * sx
    const dx = drop.x - prevBase
    const fromDx = drop.fromX - prevBase
    drop.baseX = nextBase
    drop.x = nextBase + dx * sx
    drop.fromX = nextBase + fromDx * sx
    drop.y *= sy
    drop.fromY *= sy
  }
}

function overBasket(drop: RainDrop, sim: RainSim, metrics: RainMetrics) {
  if (Math.abs(drop.x - sim.basketX) > metrics.mouth) return false
  const bottom = drop.y + metrics.badge / 2
  const top = drop.y - metrics.badge / 2
  return bottom >= metrics.basketTop - 2 && top <= metrics.basketTop + metrics.badge * 0.7
}

function pocket(drop: RainDrop, sim: RainSim) {
  drop.mode = 'catch'
  drop.anim = 0
  drop.fromX = drop.x
  drop.fromY = drop.y
  sim.held = true
  sim.bounce = 0.44
  for (const other of sim.drops) {
    if (other === drop || other.mode !== 'fall') continue
    other.mode = 'fade'
    other.anim = 0
  }
}

function reject(drop: RainDrop, sim: RainSim) {
  drop.mode = 'reject'
  drop.anim = 0
  drop.fromX = drop.x
  drop.fromY = drop.y
  sim.wobble = 0.46
}

function glideBasket(sim: RainSim, step: number, metrics: RainMetrics, reduceMotion: boolean, keyDir: number) {
  const edge = metrics.basketW / 2
  if (keyDir !== 0) {
    const speed = metrics.width * 1.05
    sim.goalX = clamp(sim.goalX + keyDir * speed * step, edge, Math.max(edge, metrics.width - edge))
  }
  const prev = sim.basketX
  const maxStep = metrics.width * 2.2 * step
  const delta = sim.goalX - sim.basketX
  sim.basketX += clamp(delta, -maxStep, maxStep)
  const vx = step > 0 ? (sim.basketX - prev) / step : 0
  let targetTilt = 0
  if (!reduceMotion) {
    targetTilt = clamp(vx / (metrics.width * 0.35), -7, 7)
    if (sim.wobble > 0) targetTilt += Math.sin(sim.time * 26) * 6 * Math.min(1, sim.wobble / 0.2)
  }
  if (reduceMotion) sim.tilt = 0
  else sim.tilt += (targetTilt - sim.tilt) * (1 - Math.exp(-step * 10))
  sim.wobble = Math.max(0, sim.wobble - step)
  if (sim.bounce > 0) {
    const p = 1 - sim.bounce / 0.44
    sim.bob = reduceMotion ? 0 : Math.sin(p * Math.PI) * -12
    sim.bounce = Math.max(0, sim.bounce - step)
  } else {
    sim.bob = 0
  }
}

function moveFall(drop: RainDrop, sim: RainSim, metrics: RainMetrics, step: number, reduceMotion: boolean) {
  drop.y += metrics.speed * step
  const wave = reduceMotion ? 0 : Math.sin(sim.time * 1.15 + drop.phase) * metrics.sway
  drop.x = drop.baseX + wave
  drop.opacity = 1
  drop.scale = 1
  drop.spin = reduceMotion ? 0 : Math.sin(sim.time * 0.85 + drop.phase) * 3.5
}

function animate(drop: RainDrop, sim: RainSim, metrics: RainMetrics, step: number) {
  drop.anim += step
  if (drop.mode === 'catch') {
    const t = clamp(drop.anim / 0.42, 0, 1)
    const ease = 1 - (1 - t) ** 3
    const nestY = metrics.basketTop + metrics.badge * 0.2
    drop.x = drop.fromX + (sim.basketX - drop.fromX) * ease
    drop.y = drop.fromY + (nestY - drop.fromY) * ease
    drop.scale = 1 - 0.58 * ease
    drop.opacity = 1
    drop.spin = 0
    return
  }
  if (drop.mode === 'reject') {
    const t = clamp(drop.anim / 0.48, 0, 1)
    const dir = drop.fromX < sim.basketX ? -1 : 1
    drop.y = drop.fromY - metrics.speed * 0.55 * drop.anim
    drop.x = drop.fromX + dir * metrics.cardW * 0.85 * drop.anim
    drop.spin = dir * t * 16
    drop.opacity = 1 - t
    drop.scale = 1 - 0.06 * t
    return
  }
  if (drop.mode === 'miss') {
    const t = clamp(drop.anim / 0.5, 0, 1)
    drop.y = drop.fromY + metrics.speed * 0.16 * drop.anim
    drop.opacity = 1 - t
    drop.scale = 1 - 0.05 * t
    drop.spin = 0
    return
  }
  const t = clamp(drop.anim / 0.3, 0, 1)
  drop.opacity = 1 - t
  drop.y += metrics.speed * 0.2 * step
}

function keepDrop(drop: RainDrop) {
  if (drop.mode === 'fall' || drop.mode === 'catch') return true
  if (drop.mode === 'fade') return drop.anim < 0.32
  if (drop.mode === 'reject') return drop.anim < 0.5
  return drop.anim < 0.52
}

export function stepRain(
  sim: RainSim,
  dt: number,
  metrics: RainMetrics,
  reduceMotion: boolean,
  keyDir = 0,
): RainEvent[] {
  const step = clamp(dt, 0, 0.034)
  if (metrics.width < 40 || metrics.height < 40 || step <= 0) return []
  sim.time += step
  glideBasket(sim, step, metrics, reduceMotion, keyDir)
  const events: RainEvent[] = []
  const hits: RainDrop[] = []
  for (const drop of sim.drops) {
    if (drop.mode !== 'fall') continue
    moveFall(drop, sim, metrics, step, reduceMotion)
    if (overBasket(drop, sim, metrics)) hits.push(drop)
    else if (drop.y >= metrics.grass) {
      drop.mode = 'miss'
      drop.anim = 0
      drop.fromX = drop.x
      drop.fromY = drop.y
      if (sameWord(drop.word, sim.targetWord)) {
        sim.respawnAt = sim.time + MISS_RESPAWN_SEC
        events.push({ type: 'miss-target' })
      }
    }
  }
  if (!sim.held && hits.length) {
    const correct = hits.find((drop) => sameWord(drop.word, sim.targetWord))
    if (correct) {
      pocket(correct, sim)
      events.push({ type: 'correct', word: correct.word })
    } else if (hits[0]) {
      reject(hits[0], sim)
      events.push({ type: 'wrong', word: hits[0].word })
    }
  }
  for (const drop of sim.drops) {
    if (drop.mode === 'fall') continue
    animate(drop, sim, metrics, step)
  }
  sim.drops = sim.drops.filter(keepDrop)
  maintain(sim, metrics)
  return events
}
