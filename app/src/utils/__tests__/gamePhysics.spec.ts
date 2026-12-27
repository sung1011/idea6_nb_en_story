import { describe, expect, it } from 'vitest'
import type { LearnItem } from '@/types/story'
import {
  SLING_HIT_PAD,
  advanceStar,
  clampUpward,
  computeAim,
  hitAlongPath,
  layoutBubbles,
  makeSlingshotRound,
  playBounds,
  previewPath,
  shotVelocity,
  slingshotLayout,
  starPixelSize,
  starRadiusFor,
  stepBubbles,
} from '@/utils/starSlingshot'
import {
  beginClawTarget,
  clawHolding,
  clawMetrics,
  createClawSim,
  dropClaw,
  makeClawRound,
  stepClaw,
  syncClawStage,
} from '@/utils/subTreasureClaw'
import {
  beginRainTarget,
  createRainSim,
  makeRainRound,
  rainLook,
  rainMetrics,
  setBasketGoal,
  stepRain,
  syncRainStage,
} from '@/utils/wordRainBasket'

const SAMPLE_ITEMS: LearnItem[] = [
  { word: 'flag', gloss: '旗', image: 'flag.webp' },
  { word: 'fog', gloss: '雾', image: 'fog.webp' },
  { word: 'hill', gloss: '山', image: 'hill.webp' },
  { word: 'den', gloss: '窝', image: 'den.webp' },
  { word: 'cub', gloss: '幼崽', image: 'cub.webp' },
  { word: 'sun', gloss: '太阳', image: 'sun.webp' },
]

describe('starSlingshot physics & geometry', () => {
  it('computes upward aim, launch velocity, layout, and preview bounce path', () => {
    const layout = slingshotLayout(420, 640)
    expect(layout.anchor.x).toBe(210)
    expect(layout.handle).toContain('M 210')
    expect(starPixelSize(420)).toBeGreaterThanOrEqual(30)
    expect(starRadiusFor(420)).toBeGreaterThanOrEqual(14)

    // Too close to anchor -> null
    expect(computeAim(layout.anchor, { x: layout.anchor.x + 2, y: layout.anchor.y + 2 }, layout.maxPull)).toBeNull()

    // Pull below anchor -> fires upward opposite to drag
    const pullAim = computeAim(layout.anchor, { x: layout.anchor.x - 50, y: layout.anchor.y + 60 }, layout.maxPull)
    expect(pullAim?.pull).toBe(true)
    expect(pullAim!.dirX).toBeGreaterThan(0)
    expect(pullAim!.dirY).toBeLessThan(0)

    // Tap above anchor -> aims directly toward finger
    const directAim = computeAim(layout.anchor, { x: layout.anchor.x + 80, y: layout.anchor.y - 120 }, layout.maxPull)
    expect(directAim?.pull).toBe(false)
    expect(directAim!.dirY).toBeLessThan(0)

    // Horizontal drag gets clamped >= 18 deg upward
    const clamped = clampUpward(100, 2)
    expect(clamped.y).toBeLessThan(-0.3)
    expect(clampUpward(0, 0)).toEqual({ x: 0, y: -1 })

    const vel = shotVelocity(640, pullAim!.dirX, pullAim!.dirY, true, pullAim!.pullDist, layout.maxPull)
    expect(vel.vy).toBeLessThan(0)

    const bounds = playBounds(420, 640, 16)
    const bouncePreview = previewPath({ x: 360, y: 500 }, { x: 0.92, y: -0.39 }, bounds)
    expect(bouncePreview.length).toBeGreaterThanOrEqual(3)
  })

  it('advances star with side-wall bounce, detects bubble hits, and steps bubbles cleanly', () => {
    const round = makeSlingshotRound(SAMPLE_ITEMS, 4)
    expect(round).toHaveLength(4)
    expect(makeSlingshotRound(SAMPLE_ITEMS.slice(0, 2))).toEqual([])

    const bubbles = layoutBubbles(
      SAMPLE_ITEMS.slice(0, 4).map((i) => ({ word: i.word, image: i.image ?? '' })),
      420,
      640,
    )
    expect(bubbles).toHaveLength(4)
    const stepped = stepBubbles(bubbles, 0.03, 1.2, 420, 640, false, bubbles[0]!.word)
    expect(stepped[0]!.x).toBe(bubbles[0]!.x)
    const reduced = stepBubbles(bubbles, 0.03, 1.2, 420, 640, true, '')
    expect(reduced).toHaveLength(4)

    const bounds = playBounds(420, 640, 16)
    // Wall bounce
    const bounced = advanceStar({ x: 398, y: 300, vx: 600, vy: -200 }, 0.05, bounds)
    expect(bounced.missed).toBe(false)
    expect(bounced.body.vx).toBeLessThan(0)
    expect(bounced.path.length).toBeGreaterThanOrEqual(3)

    // Exit top
    const exited = advanceStar({ x: 200, y: 10, vx: 0, vy: -500 }, 0.05, bounds)
    expect(exited.missed).toBe(true)

    // Hit detection along path & single-point fallback
    const target = bubbles[3]!
    const hit = hitAlongPath(
      [
        { x: target.x, y: target.y + 40 },
        { x: target.x, y: target.y - 10 },
      ],
      bubbles,
      '',
      SLING_HIT_PAD,
    )
    expect(hit?.word).toBe(target.word)
    const ignored = hitAlongPath([{ x: target.x, y: target.y }], bubbles, target.word, 0)
    expect(ignored).toBeNull()
  })
})

describe('wordRainBasket simulation', () => {
  it('catches correct target, rejects wrong distractor, handles misses, and rescales on resize', () => {
    expect(rainLook(-3)).toBeDefined()
    const cards = makeRainRound(SAMPLE_ITEMS, 4)
    expect(cards).toHaveLength(4)
    expect(makeRainRound([])).toEqual([])

    const metrics = rainMetrics(420, 560)
    const sim = createRainSim(cards)
    beginRainTarget(sim, cards[0]!, metrics)
    expect(sim.drops.length).toBeGreaterThanOrEqual(1)

    // Resize stage cleanly
    const bigger = rainMetrics(540, 680)
    syncRainStage(sim, metrics, bigger)
    expect(sim.basketX).toBeGreaterThan(0)

    // Test wrong catch
    const wrong = sim.drops.find((d) => d.word !== cards[0]!.word)
    if (wrong) {
      setBasketGoal(sim, wrong.baseX, bigger)
      sim.basketX = wrong.baseX
      wrong.x = wrong.baseX
      wrong.y = bigger.basketTop
      const wrongEvts = stepRain(sim, 0.016, bigger, true, 0)
      expect(wrongEvts.some((e) => e.type === 'wrong')).toBe(true)
      // Step through reject animation
      for (let i = 0; i < 20; i += 1) stepRain(sim, 0.03, bigger, false, 1)
    }

    // Test correct catch
    beginRainTarget(sim, cards[0]!, metrics)
    const targetDrop = sim.drops.find((d) => d.word === cards[0]!.word)!
    sim.basketX = targetDrop.baseX
    sim.goalX = targetDrop.baseX
    targetDrop.x = targetDrop.baseX
    targetDrop.y = metrics.basketTop
    const catchEvts = stepRain(sim, 0.016, metrics, true, 0)
    expect(catchEvts).toEqual([{ type: 'correct', word: cards[0]!.word }])
    stepRain(sim, 0.03, metrics, false, 0)

    // Test target falling past grass -> miss-target & respawn
    beginRainTarget(sim, cards[0]!, metrics)
    sim.basketX = 20
    sim.goalX = 20
    const fallingTarget = sim.drops.find((d) => d.word === cards[0]!.word)!
    fallingTarget.baseX = metrics.width - 20
    fallingTarget.x = metrics.width - 20
    fallingTarget.y = metrics.grass + 10
    const missEvts = stepRain(sim, 0.016, metrics, true, 0)
    expect(missEvts.some((e) => e.type === 'miss-target')).toBe(true)
  })
})

describe('subTreasureClaw simulation', () => {
  it('swings, drops, grabs correct/wrong treasures, misses sand, and syncs resize', () => {
    const cards = makeClawRound(SAMPLE_ITEMS, 4)
    expect(cards).toHaveLength(4)
    expect(makeClawRound([])).toEqual([])

    const m = clawMetrics(440, 560)
    const sim = createClawSim(cards)
    beginClawTarget(sim, cards[0]!, m)
    expect(sim.treasures.length).toBeGreaterThanOrEqual(2)
    expect(clawHolding(sim)).toBe(false)

    // Resize
    const m2 = clawMetrics(520, 620)
    syncClawStage(sim, m, m2)
    expect(sim.rope).toBeGreaterThan(0)

    // Aim directly at target treasure and drop -> correct grab + clamp + retract + bubble bits
    const target = sim.treasures.find((t) => t.word === cards[0]!.word)!
    sim.angle = Math.atan2(target.x - m2.pivotX, target.y - m2.pivotY)
    expect(dropClaw(sim)).toBe(true)
    expect(dropClaw(sim)).toBe(false) // already busy

    const allEvents: string[] = []
    for (let i = 0; i < 80; i += 1) {
      for (const e of stepClaw(sim, 0.03, m2, false)) allEvents.push(e.type)
      if (sim.phase === 'clamp' || sim.phase === 'retract') {
        expect(clawHolding(sim)).toBe(true)
      }
    }
    expect(allEvents).toContain('correct')

    // Wrong grab -> clamp -> release -> return animation
    beginClawTarget(sim, cards[0]!, m2)
    const wrong = sim.treasures.find((t) => t.word !== cards[0]!.word)
    if (wrong) {
      // Clear any blocking treasure along ray
      for (const t of sim.treasures) {
        if (t !== wrong) t.mode = 'gone'
      }
      sim.angle = Math.atan2(wrong.x - m2.pivotX, wrong.y - m2.pivotY)
      dropClaw(sim)
      const wrongEvts: string[] = []
      for (let i = 0; i < 90; i += 1) {
        for (const e of stepClaw(sim, 0.03, m2, true)) wrongEvts.push(e.type)
      }
      expect(wrongEvts).toContain('wrong')
      expect(sim.phase).toBe('swing')
    }

    // Empty drop hits sand -> miss & respawns fresh layout
    beginClawTarget(sim, cards[0]!, m2)
    sim.treasures = []
    sim.angle = 0
    dropClaw(sim)
    const missEvts: string[] = []
    for (let i = 0; i < 80; i += 1) {
      for (const e of stepClaw(sim, 0.03, m2, false)) missEvts.push(e.type)
    }
    expect(missEvts).toContain('miss')
    expect(sim.treasures.length).toBeGreaterThanOrEqual(1)
  })
})
