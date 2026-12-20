import { describe, expect, it } from 'vitest'
import { starsForMistakes } from '@/composables/useGameSession'
import type { LearnItem } from '@/types/story'
import { buildTilePuzzle, pickTileBuilderWords } from '@/utils/phonicsTileBuilder'
import { pickPraiseLine } from '@/utils/praiseLine'
import {
  clampUpward,
  computeAim,
  hitAlongPath,
  layoutBubbles,
  makeSlingshotRound,
  playBounds,
  previewPath,
  slingshotLayout,
} from '@/utils/starSlingshot'
import {
  beginClawTarget,
  clawMetrics,
  createClawSim,
  dropClaw,
  makeClawRound,
  stepClaw,
} from '@/utils/subTreasureClaw'
import { makeGardenTiles, pickWordCards } from '@/utils/wordMatchGarden'
import {
  beginRainTarget,
  createRainSim,
  makeRainRound,
  rainMetrics,
  setBasketGoal,
  stepRain,
} from '@/utils/wordRainBasket'
import { makeSpotlightRound } from '@/utils/wormholeSpotlight'

const SAMPLE_POOL: LearnItem[] = [
  { word: 'flag', gloss: '旗子', image: 'images/flag-in-the-fog/words/flag.webp' },
  { word: 'fog', gloss: '雾', image: 'images/flag-in-the-fog/words/fog.webp' },
  { word: 'map', gloss: '地图', image: 'images/flag-in-the-fog/words/map.webp' },
  { word: 'sand', gloss: '沙子', image: 'images/flag-in-the-fog/words/sand.webp' },
  { word: 'fish', gloss: '鱼', image: 'images/spot-the-cub/words/fish.webp' },
  { word: 'knight', gloss: '骑士', image: 'images/castle-on-the-cliff/words/knight.webp' },
  { word: 'bridge', gloss: '桥', image: 'images/sunny-bridge-fair/words/bridge.webp' },
  { word: 'crown', gloss: '皇冠', image: 'images/crown-at-the-fair/words/crown.webp' },
]

describe('useGameSession star rating & praise', () => {
  it('computes 3 / 2 / 1 stars across default and custom thresholds', () => {
    expect(starsForMistakes(0)).toBe(3)
    expect(starsForMistakes(1)).toBe(3)
    expect(starsForMistakes(2)).toBe(2)
    expect(starsForMistakes(3)).toBe(2)
    expect(starsForMistakes(4)).toBe(1)

    expect(starsForMistakes(2, 2, 5)).toBe(3)
    expect(starsForMistakes(5, 2, 5)).toBe(2)
    expect(starsForMistakes(6, 2, 5)).toBe(1)
  })

  it('always returns a non-empty praise line', () => {
    for (let i = 0; i < 12; i += 1) {
      expect(pickPraiseLine().trim().length).toBeGreaterThan(0)
    }
  })
})

describe('Word Match Garden', () => {
  it('picks up to 6 unique pairs and creates balanced word/picture tiles with glosses', () => {
    const picked = pickWordCards(SAMPLE_POOL)
    expect(picked).toHaveLength(6)
    const tiles = makeGardenTiles(picked)
    expect(tiles).toHaveLength(12)
    expect(tiles.filter((t) => t.kind === 'word')).toHaveLength(6)
    expect(tiles.filter((t) => t.kind === 'picture')).toHaveLength(6)
    for (const tile of tiles) {
      expect(tile.gloss).toBeTruthy()
      expect(tile.image).toBeTruthy()
    }
  })
})

describe('Wormhole Spotlight', () => {
  it('generates 6 questions with 3 distinct choices including the target word', () => {
    const round = makeSpotlightRound(SAMPLE_POOL)
    expect(round).toHaveLength(6)
    for (const q of round) {
      expect(q.cards).toHaveLength(3)
      const words = q.cards.map((c) => c.word)
      expect(new Set(words).size).toBe(3)
      expect(words).toContain(q.target)
    }
  })

  it('returns empty round when fewer than 3 words are available', () => {
    expect(makeSpotlightRound(SAMPLE_POOL.slice(0, 2))).toEqual([])
  })
})

describe('Star Slingshot', () => {
  it('generates valid rounds, non-overlapping bubble layouts, and upward aim rays', () => {
    const round = makeSlingshotRound(SAMPLE_POOL)
    expect(round).toHaveLength(6)
    const q = round[0]!
    expect(q.bubbles.some((b) => b.word === q.target)).toBe(true)

    const bodies = layoutBubbles(q.bubbles, 640, 420)
    expect(bodies).toHaveLength(q.bubbles.length)
    for (const b of bodies) {
      expect(b.x).toBeGreaterThan(0)
      expect(b.x).toBeLessThan(640)
      expect(b.y).toBeGreaterThan(0)
    }

    const sling = slingshotLayout(640, 420)
    const aim = computeAim(sling.anchor, { x: sling.anchor.x - 40, y: sling.anchor.y + 60 }, 90)
    expect(aim).not.toBeNull()
    expect(aim!.dirY).toBeLessThan(0)

    const clamped = clampUpward(10, 5)
    expect(clamped.y).toBeLessThan(0)

    const bounds = playBounds(640, 420, 14)
    const pts = previewPath(sling.anchor, { x: aim!.dirX, y: aim!.dirY }, bounds)
    expect(pts.length).toBeGreaterThanOrEqual(2)

    const target = [...bodies].sort((a, b) => b.y - a.y)[0]!
    const hit = hitAlongPath(
      [
        { x: target.x, y: target.y + 80 },
        { x: target.x, y: target.y - 80 },
      ],
      bodies,
      '',
      14,
    )
    expect(hit?.word).toBe(target.word)
  })
})

describe('Word Rain Basket', () => {
  it('spawns target drops and advances basket position toward goal', () => {
    const round = makeRainRound(SAMPLE_POOL)
    expect(round).toHaveLength(6)

    const m = rainMetrics(640, 420)
    const sim = createRainSim(round)
    beginRainTarget(sim, round[0]!, m)
    setBasketGoal(sim, m.width * 0.75, m)

    const beforeX = sim.basketX
    for (let i = 0; i < 40; i += 1) {
      stepRain(sim, 0.025, m, false, 0)
    }
    expect(sim.drops.length).toBeGreaterThan(0)
    expect(sim.basketX).toBeGreaterThan(beforeX)
  })
})

describe('Submarine Treasure Claw', () => {
  it('creates seabed treasures, swings pendulum, and drops/retracts the claw', () => {
    const round = makeClawRound(SAMPLE_POOL)
    expect(round).toHaveLength(6)

    const m = clawMetrics(640, 420)
    const sim = createClawSim(round)
    beginClawTarget(sim, round[0]!, m)
    expect(sim.treasures.length).toBeGreaterThanOrEqual(3)
    expect(sim.treasures.some((t) => t.word === round[0]!.word)).toBe(true)

    expect(dropClaw(sim)).toBe(true)
    expect(dropClaw(sim)).toBe(false)
    const ropeBefore = sim.rope
    for (let i = 0; i < 8; i += 1) {
      stepClaw(sim, 0.03, m, false)
    }
    expect(sim.rope).toBeGreaterThan(ropeBefore)
  })
})

describe('Phonics Tile Builder', () => {
  it('builds exact grapheme tiles in picture mode and adds distractors in Word-Only mode', () => {
    const picked = pickTileBuilderWords(SAMPLE_POOL, 6)
    expect(picked).toHaveLength(6)

    const knight = SAMPLE_POOL.find((i) => i.word === 'knight')!
    const normal = buildTilePuzzle(knight, false)
    expect(normal.slots).toEqual(['kn', 'igh', 't'])
    expect(normal.tiles).toHaveLength(3)
    expect(normal.tiles.every((t) => !t.isDistractor)).toBe(true)

    const hard = buildTilePuzzle(knight, true)
    expect(hard.slots).toEqual(['kn', 'igh', 't'])
    expect(hard.tiles.length).toBe(5)
    expect(hard.tiles.filter((t) => t.isDistractor)).toHaveLength(2)
  })
})
