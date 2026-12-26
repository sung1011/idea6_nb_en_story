import { beforeEach, describe, expect, it } from 'vitest'
import {
  SRS_INTERVALS_MS,
  exportProgressCode,
  getAtlasSummaryCounts,
  getSrsPace,
  getWordSrs,
  importProgressCode,
  recordSrsQuizResult,
  recordStoryVisit,
  resetMasteryForTests,
  setSrsPace,
} from '@/utils/mastery'
import {
  buildMemoryQuizSession,
  chooseQuizMode,
  formatNextReviewLabel,
  toAtlasCardView,
  type AtlasWordEntry,
} from '@/utils/srs'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

function makeEntry(
  word: string,
  overrides: Partial<AtlasWordEntry> = {},
): AtlasWordEntry {
  return {
    key: word.toLowerCase(),
    word,
    gloss: `中文-${word}`,
    image: `images/flag-in-the-fog/words/${word.toLowerCase()}.webp`,
    storyId: 'flag-in-the-fog',
    storyIndex: 1,
    storyTitle: 'Flag in the Fog',
    storyTitleZh: '雾中寻旗',
    season: 1,
    exampleEn: `I see a ${word}.`,
    exampleZh: `我看到一个${word}。`,
    audioEn: 'audio/flag-in-the-fog/p01-en.mp3',
    phonics: word.toLowerCase().split(''),
    ...overrides,
  }
}

const SAMPLE_CATALOG: AtlasWordEntry[] = [
  makeEntry('flag', { phonics: ['f', 'l', 'a', 'g'] }),
  makeEntry('fog', { phonics: ['f', 'o', 'g'] }),
  makeEntry('map', { phonics: ['m', 'a', 'p'] }),
  makeEntry('den', { phonics: ['d', 'e', 'n'] }),
  makeEntry('hill', { phonics: ['h', 'i', 'll'] }),
  makeEntry('tent', { storyId: 'camp-by-the-pond', storyIndex: 7, season: 2, phonics: ['t', 'e', 'n', 't'] }),
  makeEntry('constellation', {
    storyId: 'sky-map-over-star-island',
    storyIndex: 30,
    season: 3,
    phonics: ['c', 'o', 'n', 's', 't', 'e', 'll', 'a', 't', 'i', 'o', 'n'],
  }),
]

describe('SRS memory curve & 3-state progressive Word Card Atlas', () => {
  beforeEach(() => {
    resetMasteryForTests()
    setSrsPace('standard')
  })

  it('progresses Stage 0 -> 1 -> 2 -> 3 (Gold Unlock) -> 4 (Diamond) across forgetting-curve intervals', () => {
    const t0 = 1_750_000_000_000

    // Stage 0: Locked
    expect(getWordSrs('flag', t0).stage).toBe(0)
    expect(getWordSrs('flag', t0).tier).toBe('locked')

    // Stage 0 -> 1: Immediate Copper Sprout
    const r1 = recordSrsQuizResult('flag', true, t0)
    expect(r1.promoted).toBe(true)
    expect(r1.nextStage).toBe(1)
    expect(r1.justUnlockedGold).toBe(false)
    expect(r1.warmupOnly).toBe(false)
    const s1 = getWordSrs('flag', t0)
    expect(s1.tier).toBe('growing')
    expect(s1.isDue).toBe(false)
    expect(s1.nextReviewAt).toBe(t0 + SRS_INTERVALS_MS.standard[1])

    // Early same-day warm-up does NOT skip stages
    const early = recordSrsQuizResult('flag', true, t0 + 2 * HOUR)
    expect(early.promoted).toBe(false)
    expect(early.warmupOnly).toBe(true)
    expect(early.nextStage).toBe(1)

    // After Standard Stage 1 interval (16h): due & promotes Stage 1 -> 2 (Silver Bud)
    const t1 = t0 + 16 * HOUR
    expect(getWordSrs('flag', t1).isDue).toBe(true)
    const r2 = recordSrsQuizResult('flag', true, t1)
    expect(r2.promoted).toBe(true)
    expect(r2.nextStage).toBe(2)
    expect(r2.justUnlockedGold).toBe(false)
    expect(getWordSrs('flag', t1).tier).toBe('growing')

    // After Standard Stage 2 interval (3d): promotes Stage 2 -> 3 (Gold Atlas Unlocked!)
    const t2 = t1 + 3 * DAY
    expect(getWordSrs('flag', t2).isDue).toBe(true)
    const r3 = recordSrsQuizResult('flag', true, t2)
    expect(r3.promoted).toBe(true)
    expect(r3.nextStage).toBe(3)
    expect(r3.justUnlockedGold).toBe(true)
    const s3 = getWordSrs('flag', t2)
    expect(s3.tier).toBe('gold')
    expect(s3.isUnlockedGold).toBe(true)
    expect(s3.unlockedAt).toBe(t2)

    // After Standard Stage 3 interval (7d): promotes Stage 3 -> 4 (Star Diamond!)
    const t3 = t2 + 7 * DAY
    const r4 = recordSrsQuizResult('flag', true, t3)
    expect(r4.promoted).toBe(true)
    expect(r4.nextStage).toBe(4)
    expect(r4.justUnlockedGold).toBe(false)
    expect(getWordSrs('flag', t3).tier).toBe('diamond')
  })

  it('respects Intensive pace (4h · 20h · 3d · 7d) vs Standard pace (16h · 3d · 7d · 21d)', () => {
    const t0 = 1_750_000_000_000
    setSrsPace('intensive')
    expect(getSrsPace()).toBe('intensive')

    recordSrsQuizResult('map', true, t0)
    const snap = getWordSrs('map', t0)
    expect(snap.nextReviewAt).toBe(t0 + 4 * HOUR)
    expect(getWordSrs('map', t0 + 3 * HOUR).isDue).toBe(false)
    expect(getWordSrs('map', t0 + 4 * HOUR).isDue).toBe(true)

    const r2 = recordSrsQuizResult('map', true, t0 + 4 * HOUR)
    expect(r2.promoted).toBe(true)
    expect(r2.nextStage).toBe(2)
    expect(r2.nextReviewAt).toBe(t0 + 4 * HOUR + 20 * HOUR)
  })

  it('handles misses gently: steps back Stage 2 -> 1 and NEVER revokes unlocked Gold/Diamond cards', () => {
    const t0 = 1_750_000_000_000

    // Reach Stage 2 then miss -> steps back to Stage 1 (not 0)
    recordSrsQuizResult('fog', true, t0)
    recordSrsQuizResult('fog', true, t0 + 16 * HOUR)
    expect(getWordSrs('fog', t0 + 16 * HOUR).stage).toBe(2)

    const missStage2 = recordSrsQuizResult('fog', false, t0 + 16 * HOUR + 3 * DAY)
    expect(missStage2.nextStage).toBe(1)
    expect(getWordSrs('fog', t0 + 16 * HOUR + 3 * DAY).tier).toBe('growing')

    // Reach Stage 3 Gold, then miss -> Gold stays unlocked with needsWater=true
    recordSrsQuizResult('den', true, t0)
    recordSrsQuizResult('den', true, t0 + 16 * HOUR)
    recordSrsQuizResult('den', true, t0 + 16 * HOUR + 3 * DAY)
    expect(getWordSrs('den', t0 + 16 * HOUR + 3 * DAY).tier).toBe('gold')

    const missGoldTime = t0 + 16 * HOUR + 10 * DAY
    const missGold = recordSrsQuizResult('den', false, missGoldTime)
    expect(missGold.nextStage).toBe(3)
    const wateredSnap = getWordSrs('den', missGoldTime)
    expect(wateredSnap.tier).toBe('gold')
    expect(wateredSnap.isUnlockedGold).toBe(true)
    expect(wateredSnap.needsWater).toBe(true)
    expect(wateredSnap.isDue).toBe(true)
    expect(formatNextReviewLabel(wateredSnap, missGoldTime)).toContain('需浇水')

    // Watering (answering correctly) restores Gold glow cleanly
    const watered = recordSrsQuizResult('den', true, missGoldTime + 1000)
    expect(watered.watered).toBe(true)
    expect(getWordSrs('den', missGoldTime + 1000).needsWater).toBe(false)
    expect(getWordSrs('den', missGoldTime + 1000).tier).toBe('gold')
  })

  it('migrates legacy WordStat entries cleanly and preserves SRS state in SWI1 backup codes', () => {
    const t0 = 1_750_000_000_000
    const legacyPayload = {
      v: 1,
      m: {
        maxPage: { 'flag-in-the-fog': 22 },
        completed: { 'flag-in-the-fog': true },
        gameStars: {},
        words: {
          flag: { hits: 3, misses: 0, gloss: 0 },
          map: { hits: 0, misses: 2, gloss: 1 },
        },
        days: ['2026-12-25'],
      },
      p: {},
    }
    const bytes = new TextEncoder().encode(JSON.stringify(legacyPayload))
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    const legacyCode = `SWI1:${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`
    expect(importProgressCode(legacyCode).ok).toBe(true)

    // Legacy mastered word migrates to Stage 1 due now (ready for memory curve promotion)
    const legacyFlag = getWordSrs('flag', t0)
    expect(legacyFlag.stage).toBe(1)
    expect(legacyFlag.tier).toBe('growing')
    expect(legacyFlag.isDue).toBe(true)

    // Legacy missed word starts at Stage 0 but seen=true
    const legacyMap = getWordSrs('map', t0)
    expect(legacyMap.stage).toBe(0)
    expect(legacyMap.seen).toBe(true)

    // Promote flag to Stage 3 Gold and verify SWI1 backup round-trip
    recordSrsQuizResult('flag', true, t0)
    recordSrsQuizResult('flag', true, t0 + 3 * DAY)
    expect(getWordSrs('flag', t0 + 3 * DAY).stage).toBe(3)

    const code = exportProgressCode()
    resetMasteryForTests()
    expect(getWordSrs('flag', t0 + 3 * DAY).stage).toBe(0)

    const imported = importProgressCode(code)
    expect(imported.ok).toBe(true)
    expect(getWordSrs('flag', t0 + 3 * DAY).stage).toBe(3)
    expect(getWordSrs('flag', t0 + 3 * DAY).tier).toBe('gold')
  })

  it('selects progressive quiz modes and orders due words ahead of new words in sessions', () => {
    const t0 = 1_750_000_000_000

    // Mode escalation: Stage 0 -> listen-pic, Stage 1 -> listen-word, Stage 2 -> phonics-fill
    expect(chooseQuizMode(SAMPLE_CATALOG[0]!, 0, false)).toBe('listen-pic')
    expect(chooseQuizMode(SAMPLE_CATALOG[0]!, 1, false)).toBe('listen-word')
    expect(chooseQuizMode(SAMPLE_CATALOG[0]!, 2, false)).toBe('phonics-fill')
    // Long (>7 grapheme) words gracefully fall back to listen-word
    expect(chooseQuizMode(SAMPLE_CATALOG[6]!, 2, false)).toBe('listen-word')

    // Mark Story 1 as started and create a due Stage 1 word ("hill") + a needsWater Gold word ("den")
    recordStoryVisit('flag-in-the-fog', 5, 22)
    recordSrsQuizResult('hill', true, t0)
    recordSrsQuizResult('den', true, t0)
    recordSrsQuizResult('den', true, t0 + 16 * HOUR)
    recordSrsQuizResult('den', true, t0 + 16 * HOUR + 3 * DAY)
    recordSrsQuizResult('den', false, t0 + 16 * HOUR + 10 * DAY)

    const now = t0 + 16 * HOUR + 10 * DAY + 1000
    const summary = getAtlasSummaryCounts(now)
    expect(summary.gold).toBe(1)
    expect(summary.growing).toBe(1)
    expect(summary.needsWater).toBe(1)
    expect(summary.due).toBe(2)

    const session = buildMemoryQuizSession(SAMPLE_CATALOG, { count: 4, now, rng: () => 0.42 })
    expect(session).toHaveLength(4)
    // Due/water words come first!
    expect(session[0]!.entry.key).toBe('den')
    expect(session[0]!.mode).toBe('phonics-fill')
    expect(session[0]!.puzzle).not.toBeNull()
    expect(session[1]!.entry.key).toBe('hill')
    expect(session[1]!.mode).toBe('listen-word')
    expect(session[1]!.choices).toHaveLength(4)

    // Focus word always leads the queue
    const focused = buildMemoryQuizSession(SAMPLE_CATALOG, {
      count: 3,
      focusWord: 'map',
      now,
      rng: () => 0.3,
    })
    expect(focused[0]!.entry.key).toBe('map')

    // Atlas view helper reflects readyToTest for seen/started Stage 0 words
    const mapView = toAtlasCardView(SAMPLE_CATALOG[2]!, now)
    expect(mapView.readyToTest).toBe(true)
    expect(mapView.srs.tier).toBe('locked')
  })
})
