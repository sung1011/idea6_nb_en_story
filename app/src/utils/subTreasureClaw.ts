import type { LearnItem } from '@/types/story'
import { pickWeightedWords } from '@/utils/mastery'
import { shuffleList } from '@/utils/wordMatchGarden'

export const CLAW_ROUND_SIZE = 6
export const CLAW_ADVANCE_MS = 650
export const CLAW_SWING_PERIOD = 5.2
export const CLAW_MAX_ANGLE = 0.92

const LOADED_SPEED = 2.4
const EMPTY_SPEED = 3.2
const DROP_SPEED = 1.05

export type TreasureKind = 'bubble' | 'shell' | 'chest'
export type TreasureMode = 'rest' | 'held' | 'return' | 'gone'

export interface ClawCard {
  word: string
  image: string
}

export interface TreasureBody {
  id: number
  word: string
  image: string
  kind: TreasureKind
  x: number
  y: number
  homeX: number
  homeY: number
  fromX: number
  fromY: number
  r: number
  bob: number
  mode: TreasureMode
  anim: number
  opacity: number
  scale: number
  spin: number
}

export interface BubbleBit {
  x: number
  y: number
  vy: number
  life: number
  max: number
  r: number
}

export interface ClawMetrics {
  width: number
  height: number
  pivotX: number
  pivotY: number
  swingRope: number
  sandY: number
  subTop: number
  subW: number
  subH: number
}

type ClawPhase = 'swing' | 'drop' | 'clamp' | 'retract' | 'release'
type ClawOutcome = 'none' | 'correct' | 'wrong' | 'miss'

export interface ClawSim {
  phase: ClawPhase
  time: number
  swingClock: number
  angle: number
  lockedAngle: number
  rope: number
  treasures: TreasureBody[]
  bits: BubbleBit[]
  nextId: number
  heldId: number
  targetWord: string
  pool: ClawCard[]
  busy: boolean
  outcome: ClawOutcome
  clamp: number
  fade: number
  bitWait: number
}

export type ClawEvent =
  | { type: 'correct'; word: string }
  | { type: 'wrong'; word: string }
  | { type: 'miss' }

const KINDS: TreasureKind[] = ['bubble', 'shell', 'chest']

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function sameWord(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Up to 6 target words, fewer when the story has fewer cards. */
export function makeClawRound(items: LearnItem[], count = CLAW_ROUND_SIZE): ClawCard[] {
  if (!items.length) return []
  const total = Math.min(count, items.length)
  return shuffleList(pickWeightedWords(items, total)).map((item) => ({
    word: item.word,
    image: item.image || '',
  }))
}

export function clawMetrics(width: number, height: number): ClawMetrics {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const subW = Math.min(w * 0.44, 210)
  const subH = subW * 0.58
  const subTop = h * 0.02
  const pivotX = w / 2
  const pivotY = subTop + subH * (120 / 128)
  const swingRope = clamp(h * 0.2, 70, 118)
  const sandY = h * 0.9
  return { width: w, height: h, pivotX, pivotY, swingRope, sandY, subTop, subW, subH }
}

export function createClawSim(pool: ClawCard[]): ClawSim {
  return {
    phase: 'swing',
    time: 0,
    swingClock: 0,
    angle: 0,
    lockedAngle: 0,
    rope: 0,
    treasures: [],
    bits: [],
    nextId: 1,
    heldId: 0,
    targetWord: '',
    pool,
    busy: false,
    outcome: 'none',
    clamp: 0,
    fade: 0,
    bitWait: 0,
  }
}

function tipAt(pivotX: number, pivotY: number, angle: number, rope: number) {
  return {
    x: pivotX + Math.sin(angle) * rope,
    y: pivotY + Math.cos(angle) * rope,
  }
}

function sandRope(metrics: ClawMetrics, angle: number) {
  const cos = Math.cos(angle)
  if (cos < 0.25) return metrics.height
  return Math.max(metrics.swingRope + 8, (metrics.sandY - metrics.pivotY) / cos)
}

function treasureCount(poolSize: number) {
  const max = Math.min(4, Math.max(1, poolSize))
  const min = Math.min(3, max)
  if (max <= min) return max
  return min + Math.floor(Math.random() * (max - min + 1))
}

function blocksTarget(
  pivotX: number,
  pivotY: number,
  target: TreasureBody,
  otherX: number,
  otherY: number,
  otherR: number,
) {
  const dx = target.homeX - pivotX
  const dy = target.homeY - pivotY
  const len = Math.hypot(dx, dy)
  if (len < 1) return true
  const ox = otherX - pivotX
  const oy = otherY - pivotY
  const t = (ox * dx + oy * dy) / (len * len)
  if (t <= 0.08 || t >= 0.96) return false
  const dist = Math.hypot(ox - dx * t, oy - dy * t)
  return dist < otherR + target.r * 0.45
}

function separateHomes(bodies: TreasureBody[], metrics: ClawMetrics) {
  const yMin = metrics.pivotY + metrics.swingRope + 24
  const yMax = metrics.sandY - 6
  const target = bodies[0]
  for (let pass = 0; pass < 14; pass += 1) {
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const a = bodies[i]
        const b = bodies[j]
        if (!a || !b) continue
        let dx = b.homeX - a.homeX
        let dy = b.homeY - a.homeY
        let dist = Math.hypot(dx, dy)
        const min = a.r + b.r + 12
        if (dist >= min) continue
        if (dist < 0.01) {
          dx = 1
          dy = 0
          dist = 1
        }
        const push = (min - dist) / 2
        const nx = dx / dist
        const ny = dy / dist
        a.homeX -= nx * push
        a.homeY -= ny * push
        b.homeX += nx * push
        b.homeY += ny * push
      }
    }
    for (const body of bodies) {
      body.homeY = clamp(body.homeY, yMin, Math.max(yMin + 4, yMax))
      const drop = Math.max(24, body.homeY - metrics.pivotY)
      const limit = Math.tan(CLAW_MAX_ANGLE * 0.9) * drop
      body.homeX = clamp(body.homeX, metrics.pivotX - limit, metrics.pivotX + limit)
      body.homeX = clamp(body.homeX, body.r + 6, metrics.width - body.r - 6)
    }
    if (!target) continue
    for (const body of bodies) {
      if (body === target) continue
      if (!blocksTarget(metrics.pivotX, metrics.pivotY, target, body.homeX, body.homeY, body.r)) continue
      const side = body.homeX < target.homeX ? -1 : 1
      body.homeX += side * (body.r * 0.45 + 6)
    }
  }
  for (const body of bodies) {
    body.x = body.homeX
    body.y = body.homeY
    body.fromX = body.homeX
    body.fromY = body.homeY
  }
}

export function layoutTreasures(
  target: ClawCard,
  pool: ClawCard[],
  metrics: ClawMetrics,
  startId: number,
): { treasures: TreasureBody[]; nextId: number } {
  const others = shuffleList(pool.filter((card) => !sameWord(card.word, target.word)))
  const count = treasureCount(others.length + 1)
  const cards = [target, ...others.slice(0, count - 1)]
  const radius = clamp(metrics.width * 0.072, 24, 38)
  const yMin = metrics.pivotY + metrics.swingRope + radius + 16
  const yMax = Math.max(yMin + 20, metrics.sandY - radius * 0.45)
  const bodies: TreasureBody[] = []
  let id = startId

  cards.forEach((card, index) => {
    const friendly = index === 0
    let spot: { x: number; y: number } | null = null
    for (let attempt = 0; attempt < 90 && !spot; attempt += 1) {
      const y = yMin + Math.random() * (yMax - yMin) * (friendly ? 0.82 : 1)
      const drop = Math.max(24, y - metrics.pivotY)
      const limit = Math.tan(CLAW_MAX_ANGLE * (friendly ? 0.58 : 0.88)) * drop
      const x = metrics.pivotX + (Math.random() * 2 - 1) * limit
      if (x < radius + 8 || x > metrics.width - radius - 8) continue
      const crowded = bodies.some((body) => Math.hypot(body.homeX - x, body.homeY - y) < radius + body.r + 14)
      if (crowded) continue
      const lead = bodies[0]
      if (lead && blocksTarget(metrics.pivotX, metrics.pivotY, lead, x, y, radius)) continue
      spot = { x, y }
    }
    if (!spot) {
      const span = Math.max(1, cards.length - 1)
      const along = friendly ? 0.5 : index / (span + 1)
      const y = yMin + (yMax - yMin) * (friendly ? 0.62 : 0.28 + (index % 3) * 0.24)
      const drop = Math.max(24, y - metrics.pivotY)
      const limit = Math.tan(CLAW_MAX_ANGLE * 0.82) * drop
      spot = {
        x: metrics.pivotX + (along * 2 - 1) * limit * 0.85,
        y,
      }
    }
    const kind = KINDS[(id + index) % KINDS.length] ?? 'bubble'
    bodies.push({
      id: id++,
      word: card.word,
      image: card.image,
      kind,
      x: spot.x,
      y: spot.y,
      homeX: spot.x,
      homeY: spot.y,
      fromX: spot.x,
      fromY: spot.y,
      r: radius,
      bob: index * 1.35,
      mode: 'rest',
      anim: 0,
      opacity: 1,
      scale: 1,
      spin: 0,
    })
  })

  separateHomes(bodies, metrics)
  return { treasures: bodies, nextId: id }
}

function placeFresh(sim: ClawSim, metrics: ClawMetrics) {
  const target = sim.pool.find((card) => sameWord(card.word, sim.targetWord))
  if (!target) {
    sim.treasures = []
    return
  }
  const laid = layoutTreasures(target, sim.pool, metrics, sim.nextId)
  sim.treasures = laid.treasures
  sim.nextId = laid.nextId
  sim.fade = 0.34
  sim.bits = []
  sim.heldId = 0
}

export function beginClawTarget(sim: ClawSim, target: ClawCard, metrics: ClawMetrics) {
  sim.targetWord = target.word
  sim.phase = 'swing'
  sim.busy = false
  sim.outcome = 'none'
  sim.clamp = 0
  sim.rope = metrics.swingRope
  sim.heldId = 0
  placeFresh(sim, metrics)
}

export function syncClawStage(sim: ClawSim, prev: ClawMetrics, next: ClawMetrics) {
  if (prev.width < 40 || next.width < 40 || prev.height < 40 || next.height < 40) return
  const sx = next.width / prev.width
  const sy = next.height / prev.height
  const edgeScale = (sx + sy) / 2
  sim.rope *= sy
  for (const item of sim.treasures) {
    item.x *= sx
    item.y *= sy
    item.homeX *= sx
    item.homeY *= sy
    item.fromX *= sx
    item.fromY *= sy
    item.r *= edgeScale
  }
  for (const bit of sim.bits) {
    bit.x *= sx
    bit.y *= sy
  }
}

export function dropClaw(sim: ClawSim): boolean {
  if (sim.busy || sim.phase !== 'swing' || !sim.targetWord) return false
  sim.busy = true
  sim.phase = 'drop'
  sim.lockedAngle = sim.angle
  sim.outcome = 'none'
  sim.heldId = 0
  return true
}

function liveAngle(sim: ClawSim) {
  return sim.phase === 'swing' ? sim.angle : sim.lockedAngle
}

function grabBetween(sim: ClawSim, metrics: ClawMetrics, fromRope: number, toRope: number) {
  const angle = sim.lockedAngle
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  let best: { item: TreasureBody; rope: number } | null = null
  for (const item of sim.treasures) {
    if (item.mode !== 'rest') continue
    const dx = item.x - metrics.pivotX
    const dy = item.y - metrics.pivotY
    const along = dx * sin + dy * cos
    const miss = Math.hypot(dx - sin * along, dy - cos * along)
    const reach = item.r * 0.52
    if (miss > reach || along < metrics.swingRope * 0.8) continue
    const offset = Math.sqrt(Math.max(0, reach * reach - miss * miss))
    const hitRope = along - offset
    if (hitRope > toRope + 1.5 || hitRope < fromRope - 6) continue
    if (!best || hitRope < best.rope) best = { item, rope: clamp(hitRope, fromRope, toRope) }
  }
  return best
}

function pose(sim: ClawSim, metrics: ClawMetrics, step: number, reduceMotion: boolean) {
  const angle = liveAngle(sim)
  const tip = tipAt(metrics.pivotX, metrics.pivotY, angle, sim.rope)
  const amp = reduceMotion ? 0 : 3.2
  const fade = sim.fade > 0 ? 1 - sim.fade / 0.34 : 1
  for (const item of sim.treasures) {
    if (item.mode === 'gone') {
      item.opacity = 0
      continue
    }
    if (item.mode === 'held') {
      item.x = tip.x
      item.y = tip.y
      item.spin = 0
      if (sim.outcome === 'correct' && (sim.phase === 'retract' || sim.phase === 'clamp')) {
        const span = Math.max(1, sandRope(metrics, sim.lockedAngle) - metrics.swingRope)
        const rise = clamp(1 - (sim.rope - metrics.swingRope) / span, 0, 1)
        item.scale = 1 - 0.5 * rise
        item.opacity = rise > 0.86 ? 1 - (rise - 0.86) / 0.14 : 1
      } else {
        item.scale = 1
        item.opacity = 1
      }
      continue
    }
    if (item.mode === 'return') {
      item.anim += step
      const t = clamp(item.anim / 0.48, 0, 1)
      const ease = 1 - (1 - t) ** 3
      item.x = item.fromX + (item.homeX - item.fromX) * ease
      item.y = item.fromY + (item.homeY - item.fromY) * ease - Math.sin(t * Math.PI) * (reduceMotion ? 6 : 16)
      item.opacity = 0.62 + 0.38 * ease
      item.scale = 1
      item.spin = (1 - t) * 8
      if (t >= 1) {
        item.mode = 'rest'
        item.x = item.homeX
        item.y = item.homeY
        item.opacity = fade
        item.spin = 0
        item.scale = 1
      }
      continue
    }
    item.x = item.homeX
    item.y = item.homeY + Math.sin(sim.time * 1.35 + item.bob) * amp
    item.spin = reduceMotion ? 0 : Math.sin(sim.time * 0.8 + item.bob) * 3
    item.scale = 1
    item.opacity = fade
  }
}

function stepBits(sim: ClawSim, step: number) {
  for (const bit of sim.bits) {
    bit.life -= step
    bit.y -= bit.vy * step
    bit.x += Math.sin(bit.y * 0.08) * 8 * step
  }
  sim.bits = sim.bits.filter((bit) => bit.life > 0)
}

function spawnBit(sim: ClawSim, metrics: ClawMetrics, step: number) {
  sim.bitWait -= step
  if (sim.bitWait > 0) return
  sim.bitWait = 0.06
  const tip = tipAt(metrics.pivotX, metrics.pivotY, sim.lockedAngle, sim.rope)
  sim.bits.push({
    x: tip.x + (Math.random() - 0.5) * 12,
    y: tip.y,
    vy: 26 + Math.random() * 22,
    life: 0.72,
    max: 0.72,
    r: 3 + Math.random() * 3.5,
  })
}

function finishRetract(sim: ClawSim, metrics: ClawMetrics) {
  if (sim.outcome === 'miss') placeFresh(sim, metrics)
  if (sim.outcome === 'correct') {
    const held = sim.treasures.find((item) => item.id === sim.heldId)
    if (held) held.mode = 'gone'
    sim.heldId = 0
    sim.busy = true
    sim.outcome = 'correct'
  } else {
    sim.busy = false
    sim.outcome = 'none'
  }
  sim.phase = 'swing'
  sim.rope = metrics.swingRope
}

export function stepClaw(
  sim: ClawSim,
  dt: number,
  metrics: ClawMetrics,
  reduceMotion: boolean,
): ClawEvent[] {
  const step = clamp(dt, 0, 0.034)
  if (metrics.width < 40 || metrics.height < 40 || step <= 0) return []
  sim.time += step
  if (sim.fade > 0) sim.fade = Math.max(0, sim.fade - step)
  const events: ClawEvent[] = []
  const period = reduceMotion ? 6.0 : CLAW_SWING_PERIOD

  if (sim.phase === 'swing') {
    sim.swingClock += step
    sim.angle = CLAW_MAX_ANGLE * Math.sin((sim.swingClock * Math.PI * 2) / period)
    sim.rope = metrics.swingRope
  } else if (sim.phase === 'drop') {
    const from = sim.rope
    const limit = sandRope(metrics, sim.lockedAngle)
    const to = Math.min(limit, from + metrics.height * DROP_SPEED * step)
    const grabbed = grabBetween(sim, metrics, from, to)
    if (grabbed) {
      sim.rope = grabbed.rope
      grabbed.item.mode = 'held'
      sim.heldId = grabbed.item.id
      sim.phase = 'clamp'
      sim.clamp = 0.14
      const correct = sameWord(grabbed.item.word, sim.targetWord)
      sim.outcome = correct ? 'correct' : 'wrong'
      events.push({ type: correct ? 'correct' : 'wrong', word: grabbed.item.word })
    } else if (to >= limit - 0.4) {
      sim.rope = limit
      sim.phase = 'retract'
      sim.outcome = 'miss'
      sim.heldId = 0
      events.push({ type: 'miss' })
    } else {
      sim.rope = to
    }
  } else if (sim.phase === 'clamp') {
    sim.clamp -= step
    if (sim.clamp <= 0) {
      if (sim.outcome === 'wrong') {
        const item = sim.treasures.find((treasure) => treasure.id === sim.heldId)
        if (item) {
          item.mode = 'return'
          item.anim = 0
          item.fromX = item.x
          item.fromY = item.y
        }
        sim.heldId = 0
        sim.phase = 'release'
      } else {
        sim.phase = 'retract'
        sim.bitWait = 0
      }
    }
  } else if (sim.phase === 'retract' || sim.phase === 'release') {
    const loaded = sim.phase === 'retract' && sim.outcome === 'correct'
    const speed = metrics.height * (loaded ? LOADED_SPEED : EMPTY_SPEED)
    sim.rope = Math.max(metrics.swingRope, sim.rope - speed * step)
    if (loaded) spawnBit(sim, metrics, step)
    const returning = sim.treasures.some((item) => item.mode === 'return')
    if (sim.rope <= metrics.swingRope + 0.6 && !returning) finishRetract(sim, metrics)
  }

  pose(sim, metrics, step, reduceMotion)
  stepBits(sim, step)
  return events
}

export function clawHolding(sim: ClawSim) {
  if (sim.phase === 'clamp') return sim.outcome === 'correct' || sim.outcome === 'wrong'
  return sim.phase === 'retract' && sim.outcome === 'correct'
}
