import type { LearnItem } from '@/types/story'
import { pickWeightedWords } from '@/utils/mastery'
import { shuffleList } from '@/utils/wordMatchGarden'

export const SLINGSHOT_QUESTION_COUNT = 6
export const SLINGSHOT_MIN_WORDS = 3
export const SLING_HIT_PAD = 16

const MIN_LAUNCH_DEG = 18
const BUBBLE_BAND = 0.55
const BUBBLE_GAP = 12
const BUBBLE_BOB = 6
const LAYOUT_GAP = BUBBLE_GAP + BUBBLE_BOB * 2

export interface Point {
  x: number
  y: number
}

export interface SlingshotBubble {
  word: string
  image: string
}

export interface SlingshotQuestion {
  target: string
  bubbles: SlingshotBubble[]
}

export interface BubbleBody {
  word: string
  image: string
  x: number
  y: number
  vx: number
  baseY: number
  phase: number
  r: number
}

export interface StarBody {
  x: number
  y: number
  vx: number
  vy: number
}

export interface PlayBounds {
  left: number
  right: number
  top: number
  bottom: number
}

export interface Aim {
  dirX: number
  dirY: number
  pull: boolean
  pullDist: number
  originX: number
  originY: number
}

export interface SlingshotLayout {
  anchor: Point
  left: Point
  right: Point
  crotch: Point
  handleBottom: Point
  maxPull: number
  woodWidth: number
  handle: string
  leftProng: string
  rightProng: string
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function distractorTake(available: number) {
  if (available <= 2) return available
  return Math.random() < 0.5 ? 2 : 3
}

/** 6 questions (or fewer when the story has fewer cards). Each has 2–3 distractors. */
export function makeSlingshotRound(
  items: LearnItem[],
  count = SLINGSHOT_QUESTION_COUNT,
): SlingshotQuestion[] {
  if (items.length < SLINGSHOT_MIN_WORDS) return []
  const total = Math.min(count, items.length)
  const targets = shuffleList(pickWeightedWords(items, total))
  const questions: SlingshotQuestion[] = []
  for (const target of targets) {
    const key = target.word.toLowerCase()
    const others = shuffleList(items.filter((item) => item.word.toLowerCase() !== key))
    const picked = others.slice(0, distractorTake(others.length))
    const bubbles = shuffleList([target, ...picked]).map((item) => ({
      word: item.word,
      image: item.image || '',
    }))
    questions.push({ target: target.word, bubbles })
  }
  return questions
}

function slotFractions(count: number): Point[] {
  if (count <= 1) return [{ x: 0.5, y: 0.36 }]
  if (count === 2) {
    return [
      { x: 0.28, y: 0.34 },
      { x: 0.72, y: 0.5 },
    ]
  }
  if (count === 3) {
    return [
      { x: 0.22, y: 0.22 },
      { x: 0.78, y: 0.26 },
      { x: 0.5, y: 0.7 },
    ]
  }
  return [
    { x: 0.24, y: 0.14 },
    { x: 0.76, y: 0.2 },
    { x: 0.3, y: 0.7 },
    { x: 0.72, y: 0.8 },
  ].slice(0, count)
}

function placeBubbleCenters(width: number, band: number, fractions: Point[], radius: number): Point[] {
  const innerW = Math.max(1, width - radius * 2 - 16)
  const innerH = Math.max(1, band - radius * 2 - 16)
  return fractions.map((spot) => ({
    x: radius + 8 + spot.x * innerW,
    y: radius + 8 + spot.y * innerH,
  }))
}

function centersFit(points: Point[], radius: number) {
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const a = points[i]
      const b = points[j]
      if (!a || !b) continue
      if (Math.hypot(a.x - b.x, a.y - b.y) < radius * 2 + LAYOUT_GAP) return false
    }
  }
  return true
}

export function layoutBubbles(cards: SlingshotBubble[], width: number, height: number): BubbleBody[] {
  if (!cards.length || width < 40 || height < 40) return []
  const band = height * BUBBLE_BAND
  const fractions = slotFractions(cards.length)
  let lo = 26
  let hi = 58
  let best = 26
  for (let n = 0; n < 14; n += 1) {
    const mid = (lo + hi) / 2
    if (centersFit(placeBubbleCenters(width, band, fractions, mid), mid)) {
      best = mid
      lo = mid
    } else {
      hi = mid
    }
  }
  const points = placeBubbleCenters(width, band, fractions, best)
  return cards.map((card, index) => {
    const point = points[index] ?? { x: width / 2, y: band * 0.4 }
    const dir = index % 2 === 0 ? 1 : -1
    return {
      word: card.word,
      image: card.image,
      x: point.x,
      y: point.y,
      baseY: point.y,
      vx: dir * (16 + index * 4),
      phase: index * 1.7,
      r: best,
    }
  })
}

function heldBubble(bubble: BubbleBody, holdWord: string) {
  return holdWord !== '' && bubble.word.toLowerCase() === holdWord
}

function separateBubbles(bubbles: BubbleBody[], holdWord: string) {
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < bubbles.length; i += 1) {
      for (let j = i + 1; j < bubbles.length; j += 1) {
        const a = bubbles[i]
        const b = bubbles[j]
        if (!a || !b) continue
        let dx = b.x - a.x
        let dy = b.y - a.y
        let dist = Math.hypot(dx, dy)
        const min = a.r + b.r + BUBBLE_GAP
        if (dist >= min) continue
        if (dist < 0.01) {
          dx = 1
          dy = 0
          dist = 1
        }
        const push = (min - dist) / 2
        const nx = dx / dist
        const ny = dy / dist
        const aHold = heldBubble(a, holdWord)
        const bHold = heldBubble(b, holdWord)
        if (aHold && bHold) continue
        if (aHold) {
          b.x += nx * push * 2
          b.y += ny * push * 2
        } else if (bHold) {
          a.x -= nx * push * 2
          a.y -= ny * push * 2
        } else {
          a.x -= nx * push
          a.y -= ny * push
          b.x += nx * push
          b.y += ny * push
        }
      }
    }
  }
}

export function stepBubbles(
  bubbles: BubbleBody[],
  dt: number,
  time: number,
  width: number,
  height: number,
  reduceMotion: boolean,
  holdWord: string,
): BubbleBody[] {
  if (width < 2 || height < 2 || dt <= 0) return bubbles.map((bubble) => ({ ...bubble }))
  const band = height * BUBBLE_BAND
  const amp = reduceMotion ? 0 : BUBBLE_BOB
  const hold = holdWord.trim().toLowerCase()
  const next = bubbles.map((bubble) => ({ ...bubble }))

  for (const bubble of next) {
    if (heldBubble(bubble, hold)) continue
    if (!reduceMotion) {
      bubble.x += bubble.vx * dt
      const minX = bubble.r + 2
      const maxX = Math.max(minX, width - bubble.r - 2)
      if (bubble.x <= minX) {
        bubble.x = minX
        bubble.vx = Math.abs(bubble.vx) || 16
      } else if (bubble.x >= maxX) {
        bubble.x = maxX
        bubble.vx = -Math.abs(bubble.vx) || -16
      }
    }
    bubble.y = bubble.baseY + Math.sin(time * 0.9 + bubble.phase) * amp
  }

  const clampBodies = (writeBase: boolean) => {
    for (const bubble of next) {
      if (heldBubble(bubble, hold)) continue
      const minX = bubble.r + 2
      const maxX = Math.max(minX, width - bubble.r - 2)
      const minY = bubble.r + 4
      const maxY = Math.max(minY, band - bubble.r - 4)
      bubble.x = clamp(bubble.x, minX, maxX)
      bubble.y = clamp(bubble.y, minY, maxY)
      if (bubble.x <= minX + 0.5) bubble.vx = Math.abs(bubble.vx) || 16
      if (bubble.x >= maxX - 0.5) bubble.vx = -Math.abs(bubble.vx) || -16
      if (!writeBase) continue
      const bob = Math.sin(time * 0.9 + bubble.phase) * amp
      bubble.baseY = clamp(bubble.y - bob, minY, maxY)
    }
  }

  separateBubbles(next, hold)
  clampBodies(false)
  separateBubbles(next, hold)
  clampBodies(true)
  return next
}

/** Keep every shot at least 18° above horizontal so it travels toward the bubbles. */
export function clampUpward(dx: number, dy: number, minDeg = MIN_LAUNCH_DEG): Point {
  let x = dx
  let y = dy
  if (y > 0) y = -y
  const len = Math.hypot(x, y)
  if (len < 1e-6 || Math.abs(x) < 1e-3) return { x: 0, y: -1 }
  x /= len
  y /= len
  const above = Math.atan2(-y, Math.abs(x))
  const min = (minDeg * Math.PI) / 180
  if (above >= min - 1e-4) return { x, y }
  const sign = x < 0 ? -1 : 1
  return { x: sign * Math.cos(min), y: -Math.sin(min) }
}

/**
 * Below the anchor: classic pull-back (band stretches, shot goes the opposite way).
 * Above the anchor: aim straight at the finger. Both are clamped upward.
 */
export function computeAim(anchor: Point, pointer: Point, maxPull: number): Aim | null {
  const dx = pointer.x - anchor.x
  const dy = pointer.y - anchor.y
  const dist = Math.hypot(dx, dy)
  if (dist < 8) return null
  const pull = dy > 0
  const dir = clampUpward(pull ? -dx : dx, pull ? -dy : dy)
  const pullDist = pull ? Math.min(dist, Math.max(0, maxPull)) : 0
  const scale = pullDist / dist
  return {
    dirX: dir.x,
    dirY: dir.y,
    pull,
    pullDist,
    originX: anchor.x + dx * scale,
    originY: anchor.y + dy * scale,
  }
}

export function shotVelocity(
  stageHeight: number,
  dirX: number,
  dirY: number,
  pull: boolean,
  pullDist: number,
  maxPull: number,
): { vx: number; vy: number } {
  const base = Math.max(460, stageHeight * 1.15)
  const power = pull && maxPull > 0 ? 0.84 + 0.32 * clamp(pullDist / maxPull, 0, 1) : 1
  let speed = base * power
  const minUp = Math.max(320, stageHeight * 0.7)
  const up = -dirY
  if (up > 0.05 && up * speed < minUp) speed = minUp / up
  return { vx: dirX * speed, vy: dirY * speed }
}

export function playBounds(width: number, height: number, starR: number, top = 0): PlayBounds {
  const radius = Math.max(0, starR)
  return {
    left: radius,
    right: Math.max(radius + 1, width - radius),
    top,
    bottom: Math.max(1, height),
  }
}

/** Dotted aim line, with a single side-wall bounce when the shot would hit one. */
export function previewPath(origin: Point, dir: Point, bounds: PlayBounds): Point[] {
  const points = [{ x: origin.x, y: origin.y }]
  let x = origin.x
  let y = origin.y
  let dx = dir.x
  let dy = dir.y
  let bounces = 0
  for (let step = 0; step < 3; step += 1) {
    const len = Math.hypot(dx, dy)
    if (len < 1e-6) break
    dx /= len
    dy /= len
    let tHit = Infinity
    let wall: 'left' | 'right' | 'top' | 'bottom' | null = null
    if (dx > 1e-4) {
      const t = (bounds.right - x) / dx
      if (t > 0.01 && t < tHit) {
        tHit = t
        wall = 'right'
      }
    } else if (dx < -1e-4) {
      const t = (bounds.left - x) / dx
      if (t > 0.01 && t < tHit) {
        tHit = t
        wall = 'left'
      }
    }
    if (dy < -1e-4) {
      const t = (bounds.top - y) / dy
      if (t > 0.01 && t < tHit) {
        tHit = t
        wall = 'top'
      }
    }
    if (dy > 1e-4) {
      const t = (bounds.bottom - y) / dy
      if (t > 0.01 && t < tHit) {
        tHit = t
        wall = 'bottom'
      }
    }
    if (!wall || !Number.isFinite(tHit)) break
    x += dx * tHit
    y += dy * tHit
    points.push({ x, y })
    if (wall === 'top' || wall === 'bottom') break
    if (bounces >= 1) break
    dx = -dx
    bounces += 1
  }
  return points
}

export function advanceStar(
  body: StarBody,
  dt: number,
  bounds: PlayBounds,
): { body: StarBody; path: Point[]; missed: boolean } {
  let x = body.x
  let y = body.y
  let vx = body.vx
  let vy = body.vy
  const path = [{ x, y }]
  if (y <= bounds.top || y >= bounds.bottom) {
    return { body: { x, y, vx, vy }, path, missed: true }
  }
  let remain = Math.max(0, dt)
  let missed = false
  for (let step = 0; step < 4 && remain > 1e-5; step += 1) {
    const destX = x + vx * remain
    const destY = y + vy * remain
    let tWall = 1
    let wall: 'left' | 'right' | null = null
    if (vx < 0 && destX < bounds.left) {
      const denom = destX - x
      if (denom !== 0) {
        const t = (bounds.left - x) / denom
        if (t >= 0 && t < tWall) {
          tWall = t
          wall = 'left'
        }
      }
    } else if (vx > 0 && destX > bounds.right) {
      const denom = destX - x
      if (denom !== 0) {
        const t = (bounds.right - x) / denom
        if (t >= 0 && t < tWall) {
          tWall = t
          wall = 'right'
        }
      }
    }
    let tExit = Infinity
    if (vy < 0 && y > bounds.top) {
      const t = (bounds.top - y) / (vy * remain)
      if (t >= 0 && t <= 1) tExit = t
    }
    if (vy > 0 && y < bounds.bottom) {
      const t = (bounds.bottom - y) / (vy * remain)
      if (t >= 0 && t < tExit) tExit = t
    }
    if (tExit <= tWall && tExit <= 1) {
      x += vx * remain * tExit
      y += vy * remain * tExit
      path.push({ x, y })
      missed = true
      break
    }
    if (wall && tWall < 1) {
      const used = remain * tWall
      x += vx * used
      y += vy * used
      x = wall === 'left' ? bounds.left : bounds.right
      vx = -vx
      remain -= used
      path.push({ x, y })
      continue
    }
    x = destX
    y = destY
    path.push({ x, y })
    remain = 0
  }
  if (y <= bounds.top || y >= bounds.bottom) missed = true
  return { body: { x, y, vx, vy }, path, missed }
}

export function hitAlongPath(
  path: Point[],
  bubbles: BubbleBody[],
  ignoreWord: string,
  padding: number,
): { word: string; x: number; y: number } | null {
  const ignore = ignoreWord.trim().toLowerCase()
  const alive = bubbles.filter((bubble) => !ignore || bubble.word.toLowerCase() !== ignore)
  type Hit = { word: string; x: number; y: number; along: number }
  let best: Hit | null = null
  const nearer = (current: Hit | null, word: string, x: number, y: number, along: number): Hit => {
    if (!current || along < current.along) return { word, x, y, along }
    return current
  }

  if (path.length < 2) {
    const only = path[0]
    if (!only) return null
    for (const bubble of alive) {
      if (Math.hypot(only.x - bubble.x, only.y - bubble.y) <= bubble.r + padding) {
        best = nearer(best, bubble.word, only.x, only.y, 0)
      }
    }
    return best ? { word: best.word, x: best.x, y: best.y } : null
  }

  let alongBase = 0
  for (let index = 0; index < path.length - 1; index += 1) {
    const from = path[index]
    const to = path[index + 1]
    if (!from || !to) continue
    const dx = to.x - from.x
    const dy = to.y - from.y
    const segLen = Math.hypot(dx, dy)
    for (const bubble of alive) {
      const radius = bubble.r + padding
      let t = 0
      if (segLen < 1e-4) {
        if (Math.hypot(from.x - bubble.x, from.y - bubble.y) > radius) continue
      } else {
        t = ((bubble.x - from.x) * dx + (bubble.y - from.y) * dy) / (segLen * segLen)
        t = clamp(t, 0, 1)
        const px = from.x + dx * t
        const py = from.y + dy * t
        if (Math.hypot(px - bubble.x, py - bubble.y) > radius) continue
      }
      best = nearer(best, bubble.word, from.x + dx * t, from.y + dy * t, alongBase + segLen * t)
    }
    alongBase += segLen
  }
  return best ? { word: best.word, x: best.x, y: best.y } : null
}

export function starPixelSize(stageWidth: number) {
  return Math.max(30, Math.min(44, stageWidth * 0.09))
}

export function starRadiusFor(stageWidth: number) {
  return Math.max(14, Math.min(20, starPixelSize(stageWidth) * 0.42))
}

export function slingshotLayout(width: number, height: number): SlingshotLayout {
  const w = Math.max(width, 1)
  const h = Math.max(height, 1)
  const cx = w / 2
  const marginBottom = clamp(h * 0.035, 14, 28)
  const handleLen = clamp(h * 0.09, 34, 56)
  const prongRise = clamp(h * 0.115, 50, 78)
  const spread = clamp(w * 0.09, 32, 52)
  const crotchY = h - marginBottom - handleLen
  const tipY = crotchY - prongRise
  const anchorY = crotchY - prongRise * 0.42
  const left = { x: cx - spread, y: tipY }
  const right = { x: cx + spread, y: tipY }
  const crotch = { x: cx, y: crotchY }
  const anchor = { x: cx, y: anchorY }
  const handleBottom = { x: cx, y: h - marginBottom }
  const maxPull = Math.min(108, Math.max(40, h - anchorY - 16))
  const woodWidth = clamp(w * 0.028, 10, 16)
  const ctrlY = crotchY - prongRise * 0.15
  return {
    anchor,
    left,
    right,
    crotch,
    handleBottom,
    maxPull,
    woodWidth,
    handle: `M ${cx} ${handleBottom.y} L ${cx} ${crotchY}`,
    leftProng: `M ${cx} ${crotchY} Q ${cx - spread * 0.15} ${ctrlY} ${left.x} ${left.y}`,
    rightProng: `M ${cx} ${crotchY} Q ${cx + spread * 0.15} ${ctrlY} ${right.x} ${right.y}`,
  }
}
