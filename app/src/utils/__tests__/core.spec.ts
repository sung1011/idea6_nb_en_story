import { beforeEach, describe, expect, it } from 'vitest'
import { asWordCues, followWordAt } from '@/utils/followCue'
import {
  exportProgressCode,
  getGameStars,
  getMasteredWordCount,
  getStoryProgress,
  getStudyStreak,
  getWeakWords,
  importProgressCode,
  markStoryCompleted,
  pickWeightedWords,
  recordGameWin,
  recordStoryVisit,
  recordWordGloss,
  recordWordHit,
  recordWordMiss,
  resetMasteryForTests,
  wordPracticeWeight,
} from '@/utils/mastery'
import { findPhraseSegmentRange, parseEnSegments } from '@/utils/parseEn'
import { phonicsSpeakCue, segmentPhonics } from '@/utils/phonics'
import { buildTilePuzzle } from '@/utils/phonicsTileBuilder'
import { clawMetrics, makeClawRound } from '@/utils/subTreasureClaw'
import { collectWordCards, makeGardenTiles } from '@/utils/wordMatchGarden'

describe('segmentPhonics', () => {
  it('segments CVC, blends, digraphs, and doubled endings cleanly', () => {
    expect(segmentPhonics('map')).toEqual(['m', 'a', 'p'])
    expect(segmentPhonics('flag')).toEqual(['f', 'l', 'a', 'g'])
    expect(segmentPhonics('fish')).toEqual(['f', 'i', 'sh'])
    expect(segmentPhonics('deck')).toEqual(['d', 'e', 'ck'])
    expect(segmentPhonics('hill')).toEqual(['h', 'i', 'll'])
    expect(segmentPhonics('cook')).toEqual(['c', 'oo', 'k'])
    expect(segmentPhonics('fence')).toEqual(['f', 'e', 'n', 'ce'])
    expect(segmentPhonics('frog')).toEqual(['f', 'r', 'o', 'g'])
    expect(segmentPhonics('plant')).toEqual(['p', 'l', 'a', 'n', 't'])
    expect(segmentPhonics('cake')).toEqual(['c', 'a', 'ke'])
    expect(segmentPhonics('juice')).toEqual(['j', 'ui', 'ce'])
    expect(segmentPhonics('orange')).toEqual(['or', 'a', 'n', 'ge'])
    expect(segmentPhonics('horse')).toEqual(['h', 'or', 'se'])
    expect(segmentPhonics('store')).toEqual(['s', 't', 'ore'])
    expect(segmentPhonics('pie')).toEqual(['p', 'ie'])
    expect(segmentPhonics('fruit')).toEqual(['f', 'r', 'ui', 't'])
    expect(segmentPhonics('glue')).toEqual(['g', 'l', 'ue'])
    expect(segmentPhonics('house')).toEqual(['h', 'ou', 'se'])
    expect(segmentPhonics('knight')).toEqual(['kn', 'igh', 't'])
    expect(segmentPhonics('wrap')).toEqual(['wr', 'a', 'p'])
    expect(segmentPhonics('lamb')).toEqual(['l', 'a', 'mb'])
    expect(segmentPhonics('thumb')).toEqual(['th', 'u', 'mb'])
    expect(phonicsSpeakCue('sh')).toBe('shhh')
    expect(phonicsSpeakCue('igh')).toBe('eye')
  })
})

describe('mastery & adaptive weighting', () => {
  beforeEach(() => {
    resetMasteryForTests()
  })

  it('tracks story reading progress and completion', () => {
    expect(getStoryProgress('flag-in-the-fog', 22).completed).toBe(false)
    recordStoryVisit('flag-in-the-fog', 11, 22)
    expect(getStoryProgress('flag-in-the-fog', 22).percent).toBe(50)
    markStoryCompleted('flag-in-the-fog', 22)
    const done = getStoryProgress('flag-in-the-fog', 22)
    expect(done.completed).toBe(true)
    expect(done.percent).toBe(100)
    expect(getStudyStreak()).toBeGreaterThanOrEqual(1)
  })

  it('retains highest earned game stars per story', () => {
    expect(getGameStars('spot-the-cub', 'wormhole-orchard')).toBe(0)
    recordGameWin('spot-the-cub', 'wormhole-orchard', 2)
    expect(getGameStars('spot-the-cub', 'wormhole-orchard')).toBe(2)
    recordGameWin('spot-the-cub', 'wormhole-orchard', 1)
    expect(getGameStars('spot-the-cub', 'wormhole-orchard')).toBe(2)
    recordGameWin('spot-the-cub', 'wormhole-orchard', 3)
    expect(getGameStars('spot-the-cub', 'wormhole-orchard')).toBe(3)
  })

  it('boosts practice weight for missed or newly-glossed words and lowers mastered words', () => {
    const base = wordPracticeWeight('sand')
    recordWordGloss('flag')
    expect(wordPracticeWeight('flag')).toBeGreaterThan(base)

    recordWordMiss('sack')
    recordWordMiss('sack')
    expect(wordPracticeWeight('sack')).toBeGreaterThan(wordPracticeWeight('flag'))

    recordWordHit('map')
    recordWordHit('map')
    recordWordHit('map')
    expect(wordPracticeWeight('map')).toBeLessThan(base)
    expect(getMasteredWordCount()).toBe(1)

    const items = [{ word: 'map' }, { word: 'sack' }, { word: 'sand' }, { word: 'flag' }]
    const weak = getWeakWords(items, 5)
    expect(weak.map((x) => x.word)).toEqual(['sack', 'flag'])

    const picked = pickWeightedWords(items, 2, () => 0.45)
    expect(picked).toHaveLength(2)
    expect(new Set(picked.map((x) => x.word)).size).toBe(2)
  })

  it('exports and restores progress backup codes cleanly', () => {
    recordGameWin('mia-can-cook', 'phonics-tile-builder', 3)
    recordWordMiss('trap')
    const code = exportProgressCode()
    expect(code.startsWith('SWI1:')).toBe(true)

    resetMasteryForTests()
    expect(getGameStars('mia-can-cook', 'phonics-tile-builder')).toBe(0)

    const res = importProgressCode(code)
    expect(res.ok).toBe(true)
    expect(getGameStars('mia-can-cook', 'phonics-tile-builder')).toBe(3)
    expect(importProgressCode('BAD').ok).toBe(false)
  })
})

describe('followCue & parseEnSegments', () => {
  it('matches spoken word indices at audio timestamps', () => {
    const cues = asWordCues([
      [0, 300, 0],
      [320, 620, 1],
      [650, 1000, 2],
    ])
    expect(cues).toHaveLength(3)
    expect(followWordAt(cues, 150)).toBe(0)
    expect(followWordAt(cues, 450)).toBe(1)
    expect(followWordAt(cues, 800)).toBe(2)
  })

  it('highlights bolded target words and assigns word indices', () => {
    const segs = parseEnSegments('An old **map** is by the **sand**.', ['map', 'sand'])
    const highlighted = segs.filter((s) => s.highlight).map((s) => s.text)
    expect(highlighted).toEqual(['map', 'sand'])
  })

  it('locates verbatim phrase segment ranges across bolded words and avoids sentence boundaries', () => {
    const segs = parseEnSegments('An old **map** is by the **sand**.', ['map', 'sand'])
    const range = findPhraseSegmentRange(segs, 'by the sand')
    expect(range).not.toBeNull()
    const matched = segs
      .slice(range![0], range![1] + 1)
      .map((s) => s.text)
      .join('')
    expect(matched).toBe('by the sand')

    const multi = parseEnSegments('Ben sat. Look! Ben sat on the **mat**.', ['mat'])
    const multiRange = findPhraseSegmentRange(multi, 'sat on the mat')
    expect(multiRange).not.toBeNull()
    const multiMatched = multi
      .slice(multiRange![0], multiRange![1] + 1)
      .map((s) => s.text)
      .join('')
    expect(multiMatched).toBe('sat on the mat')
    expect(findPhraseSegmentRange(segs, 'not in text')).toBeNull()
  })

  it('keeps a single wordIndex across bolded stems with suffixes and matches phrases spanning them', () => {
    const segs = parseEnSegments(
      'The **fox** **wink**s. It **wag**s. Then it runs off!',
      ['fox', 'wink', 'wag'],
    )
    const grouped: Record<number, string> = {}
    for (const seg of segs) {
      if (seg.wordIndex == null) continue
      grouped[seg.wordIndex] = (grouped[seg.wordIndex] ?? '') + seg.text
    }
    expect(Object.keys(grouped).map(Number)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(Object.values(grouped)).toEqual([
      'The',
      'fox',
      'winks',
      'It',
      'wags',
      'Then',
      'it',
      'runs',
      'off',
    ])

    const plumSegs = parseEnSegments(
      'Mia sets out sweet **plum**s and cold **milk**.',
      ['plum', 'milk'],
    )
    const plumRange = findPhraseSegmentRange(plumSegs, 'sweet plums')
    expect(plumRange).not.toBeNull()
    const plumMatched = plumSegs
      .slice(plumRange![0], plumRange![1] + 1)
      .map((s) => s.text)
      .join('')
    expect(plumMatched).toBe('sweet plums')
  })
})

describe('game round & geometry helpers', () => {
  it('builds balanced word/picture pairs and submarine pivot geometry', () => {
    const cards = collectWordCards({
      id: 'test',
      title: 'Test',
      titleZh: '',
      version: 'v1',
      label: '',
      scene: '',
      structure: '',
      notes: '',
      source: '',
      pageCount: 1,
      pages: [
        {
          id: 'P01',
          index: 1,
          en: 'A **map** and **flag**.',
          zh: '',
          pattern: 'There is a ___ .',
          focusWord: 'map',
          focusNote: '',
          focusRaw: 'map',
          knowledge: '',
          gloss: '地图',
          highlights: ['map', 'flag'],
          learnItems: [
            { word: 'map', gloss: '地图', image: 'images/flag-in-the-fog/words/map.webp' },
            { word: 'flag', gloss: '旗子', image: 'images/flag-in-the-fog/words/flag.webp' },
          ],
          image: null,
          audioEn: null,
          phrase: 'A map and flag.',
          phraseZh: '地图和旗子。',
        },
      ],
    })
    expect(cards).toHaveLength(2)
    expect(makeGardenTiles(cards)).toHaveLength(4)

    const metrics = clawMetrics(640, 420)
    expect(metrics.pivotY).toBeGreaterThan(0)
    expect(makeClawRound(cards, 2)).toHaveLength(2)
  })

  it('builds Phonics Tile Builder puzzles with optional distractors', () => {
    const item = { word: 'fish', gloss: '鱼', image: 'images/spot-the-cub/words/fish.webp' }
    const standard = buildTilePuzzle(item, false)
    expect(standard.slots).toEqual(['f', 'i', 'sh'])
    expect(standard.tiles).toHaveLength(3)

    const advanced = buildTilePuzzle(item, true)
    expect(advanced.slots).toEqual(['f', 'i', 'sh'])
    expect(advanced.tiles.length).toBeGreaterThan(3)
    expect(advanced.tiles.filter((t) => !t.isDistractor)).toHaveLength(3)
  })
})

describe('storyMagic', () => {
  it('provides themed atmospheres and safe-zone hotspot coordinates', async () => {
    const { getPageHotspots, getStoryAtmosphere, STORY_MINI_BEATS } = await import('@/utils/storyMagic')
    expect(getStoryAtmosphere('flag-in-the-fog').kind).toBe('mist')
    expect(getStoryAtmosphere('star-island-parade').kind).toBe('confetti')
    expect(getStoryAtmosphere('unknown-story').kind).toBe('sparkles')
    expect(STORY_MINI_BEATS).toHaveLength(20)

    const spots = getPageHotspots('flag-in-the-fog', 5, [
      { word: 'flag', gloss: '旗子', image: null },
      { word: 'fog', gloss: '浓雾', image: null },
      { word: 'hill', gloss: '小山', image: null },
    ])
    expect(spots).toHaveLength(3)
    for (const s of spots) {
      expect(s.x).toBeGreaterThanOrEqual(18)
      expect(s.x).toBeLessThanOrEqual(82)
      expect(s.y).toBeGreaterThanOrEqual(22)
      expect(s.y).toBeLessThanOrEqual(72)
    }
  })
})

