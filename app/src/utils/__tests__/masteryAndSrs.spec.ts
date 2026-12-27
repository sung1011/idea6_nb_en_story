// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  playBellDing,
  playCorrectChime,
  playMagicSweep,
  playPageFlip,
  playSparklePop,
  playTileTap,
  playWinFanfare,
  playWrongWood,
  useSfxSetting,
  warmCorrectChime,
} from '@/utils/correctChime'
import {
  SRS_INTERVALS_MS,
  exportProgressCode,
  getAllWordStats,
  getAtlasSummaryCounts,
  getGameStars,
  getMasteredWordCount,
  getSrsPace,
  getStoryProgress,
  getStoryTotalStars,
  getStudyStreak,
  getWeakWords,
  getWordSrs,
  getWordStat,
  hasStartedStory,
  importProgressCode,
  intervalForStage,
  isWordMastered,
  markStoryCompleted,
  pickWeightedWords,
  recordGameWin,
  recordSrsQuizResult,
  recordStoryVisit,
  recordWordGloss,
  recordWordHit,
  recordWordMiss,
  resetMasteryForTests,
  setSrsPace,
  tierForStage,
  useSrsPace,
  useWordOnlyMode,
  wordNeedScore,
  wordPracticeWeight,
} from '@/utils/mastery'
import {
  buildMemoryQuizSession,
  chooseQuizMode,
  createMemoryQuizQuestion,
  formatNextReviewLabel,
  loadAtlasCatalog,
  stageMetadata,
  toAtlasCardView,
  type AtlasWordEntry,
} from '@/utils/srs'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

function makeEntry(word: string, overrides: Partial<AtlasWordEntry> = {}): AtlasWordEntry {
  return {
    key: word.toLowerCase(),
    word,
    gloss: `meaning-${word}`,
    image: `images/s1/words/${word}.webp`,
    storyId: 'flag-in-the-fog',
    storyIndex: 1,
    storyTitle: 'Flag in the Fog',
    storyTitleZh: '雾中的旗帜',
    season: 1,
    exampleEn: `See the ${word}.`,
    exampleZh: `看${word}。`,
    audioEn: 'audio/flag-in-the-fog/p01-en.mp3',
    phonics: word.split(''),
    ...overrides,
  }
}

describe('mastery SRS engine & backup codes', () => {
  beforeEach(() => {
    localStorage.clear()
    resetMasteryForTests()
  })

  it('tracks SRS pace, intervals, tiers, and word-only mode toggle', () => {
    const pace = useSrsPace()
    expect(getSrsPace()).toBe('standard')
    expect(pace.label.value).toContain('Standard')
    expect(pace.shortLabel.value).toContain('标准')
    expect(intervalForStage(0)).toBe(0)
    expect(intervalForStage(1)).toBe(SRS_INTERVALS_MS.standard[1])

    pace.toggle()
    expect(getSrsPace()).toBe('intensive')
    expect(pace.label.value).toContain('Fast')
    expect(pace.shortLabel.value).toContain('强化')
    expect(intervalForStage(2)).toBe(SRS_INTERVALS_MS.intensive[2])

    setSrsPace('standard')
    expect(tierForStage(0)).toBe('locked')
    expect(tierForStage(1)).toBe('growing')
    expect(tierForStage(3)).toBe('gold')
    expect(tierForStage(4)).toBe('diamond')

    const wo = useWordOnlyMode()
    wo.setWordOnly(false)
    expect(wo.label.value).toBe('Pictures')
    wo.toggle()
    expect(wo.wordOnly.value).toBe(true)
    expect(wo.label.value).toBe('Word Only')
    wo.setWordOnly(false)
  })

  it('enforces forgetting curve intervals from Stage 0 -> 1 -> 2 -> 3 (Gold) -> 4 (Diamond) and dewdrop recovery', () => {
    const t0 = 1_700_000_000_000
    // Empty word no-op
    expect(recordSrsQuizResult('   ', true, t0).promoted).toBe(false)

    // Stage 0 -> 1
    const r1 = recordSrsQuizResult('flag', true, t0, 'standard')
    expect(r1.nextStage).toBe(1)
    expect(r1.promoted).toBe(true)
    expect(r1.justUnlockedGold).toBe(false)

    // Early warmup (1h later, before 16h interval): stays Stage 1
    const warmup = recordSrsQuizResult('flag', true, t0 + HOUR, 'standard')
    expect(warmup.warmupOnly).toBe(true)
    expect(warmup.nextStage).toBe(1)
    expect(warmup.promoted).toBe(false)

    // Due at +17h -> Stage 2
    const t2 = t0 + 17 * HOUR
    const r2 = recordSrsQuizResult('flag', true, t2, 'standard')
    expect(r2.nextStage).toBe(2)
    expect(r2.promoted).toBe(true)

    // Due at +3d -> Stage 3 (Gold Unlock!)
    const t3 = t2 + 3 * DAY + HOUR
    const r3 = recordSrsQuizResult('flag', true, t3, 'standard')
    expect(r3.nextStage).toBe(3)
    expect(r3.justUnlockedGold).toBe(true)
    expect(r3.nextTier).toBe('gold')
    expect(isWordMastered('flag')).toBe(true)
    expect(getWordSrs('flag', t3).unlockedAt).toBe(t3)

    // Miss at Stage 3 -> NEVER revokes Gold, sets needsWater = true
    const missGold = recordSrsQuizResult('flag', false, t3 + DAY, 'standard')
    expect(missGold.nextStage).toBe(3)
    expect(missGold.nextTier).toBe('gold')
    expect(getWordSrs('flag', t3 + DAY).needsWater).toBe(true)

    // Watering succeeds -> clears needsWater without skipping stage
    const watered = recordSrsQuizResult('flag', true, t3 + DAY + 1000, 'standard')
    expect(watered.watered).toBe(true)
    expect(watered.nextStage).toBe(3)
    expect(getWordSrs('flag', t3 + DAY + 2000).needsWater).toBe(false)

    // Due +7d -> Stage 4 Diamond
    const t4 = t3 + DAY + 1000 + 7 * DAY + HOUR
    const r4 = recordSrsQuizResult('flag', true, t4, 'standard')
    expect(r4.nextStage).toBe(4)
    expect(r4.nextTier).toBe('diamond')

    const summary = getAtlasSummaryCounts(t4)
    expect(summary.gold).toBe(1)
    expect(summary.diamond).toBe(1)
  })

  it('handles Stage 2 demotion on miss, game hits/misses, weak word scoring, and story progress/stars', () => {
    const t0 = 1_700_000_000_000
    recordWordHit('fog', t0)
    expect(getWordSrs('fog', t0).stage).toBe(1)

    // Spaced game hit promotes 1 -> 2
    recordWordHit('fog', t0 + 20 * HOUR)
    expect(getWordSrs('fog', t0 + 20 * HOUR).stage).toBe(2)

    // Miss at Stage 2 drops gently back to Stage 1
    recordWordMiss('fog', t0 + 21 * HOUR)
    expect(getWordSrs('fog', t0 + 21 * HOUR).stage).toBe(1)
    expect(getWordStat('fog').misses).toBe(1)
    expect(getAllWordStats().fog?.hits).toBe(2)

    recordWordGloss('hill')
    expect(wordPracticeWeight('unseen')).toBeCloseTo(1.15)
    expect(wordPracticeWeight('hill')).toBeGreaterThan(1.5)
    expect(wordNeedScore('fog')).toBeGreaterThan(0)
    expect(getWeakWords([{ word: 'fog' }, { word: 'hill' }]).length).toBe(2)

    const picked = pickWeightedWords([{ word: 'fog' }, { word: 'hill' }, { word: 'flag' }], 2, () => 0.1)
    expect(picked).toHaveLength(2)
    expect(pickWeightedWords([], 3)).toEqual([])

    recordStoryVisit('flag-in-the-fog', 5, 22)
    expect(hasStartedStory('flag-in-the-fog')).toBe(true)
    expect(getStoryProgress('flag-in-the-fog', 22).percent).toBe(Math.round((5 / 22) * 100))

    markStoryCompleted('flag-in-the-fog', 22)
    expect(getStoryProgress('flag-in-the-fog', 22).completed).toBe(true)

    recordGameWin('flag-in-the-fog', 'orchard', 2)
    recordGameWin('flag-in-the-fog', 'orchard', 3)
    recordGameWin('flag-in-the-fog', 'orchard', 1) // never downgrades
    expect(getGameStars('flag-in-the-fog', 'orchard')).toBe(3)
    expect(getStoryTotalStars('flag-in-the-fog', ['orchard', 'garden'])).toEqual({ earned: 3, max: 6 })
    expect(getStudyStreak()).toBeGreaterThanOrEqual(1)
    expect(getMasteredWordCount()).toBeGreaterThanOrEqual(0)
  })

  it('exports and imports progress codes cleanly and rejects malformed codes', () => {
    recordWordHit('flag')
    recordGameWin('flag-in-the-fog', 'garden', 3)
    localStorage.setItem('idea6_nb_en_story:progress:flag-in-the-fog', '12')

    const code = exportProgressCode()
    expect(code.startsWith('SWI1:')).toBe(true)

    resetMasteryForTests()
    localStorage.clear()
    expect(getGameStars('flag-in-the-fog', 'garden')).toBe(0)

    const ok = importProgressCode(code)
    expect(ok.ok).toBe(true)
    expect(getGameStars('flag-in-the-fog', 'garden')).toBe(3)
    expect(localStorage.getItem('idea6_nb_en_story:progress:flag-in-the-fog')).toBe('12')

    expect(importProgressCode('BAD:123').ok).toBe(false)
    expect(importProgressCode('SWI1:not-valid-base64!!!').ok).toBe(false)
    expect(importProgressCode(`SWI1:${btoa(JSON.stringify({ v: 99 }))}`).ok).toBe(false)
  })
})

describe('SRS quiz builder & atlas views', () => {
  beforeEach(() => {
    localStorage.clear()
    resetMasteryForTests()
    vi.restoreAllMocks()
  })

  it('formats review labels, stage metadata, and card views for all stages', () => {
    const now = 1_700_000_000_000
    expect(stageMetadata(0).en).toBe('Uncharted')
    expect(stageMetadata(1).en).toBe('Copper Sprout')
    expect(stageMetadata(2).en).toBe('Silver Bud')
    expect(stageMetadata(3).en).toBe('Gold Atlas')
    expect(stageMetadata(4).en).toBe('Star Diamond')

    const baseSnap = getWordSrs('flag', now)
    expect(formatNextReviewLabel(baseSnap, now)).toContain('New')
    expect(formatNextReviewLabel({ ...baseSnap, stage: 3, needsWater: true }, now)).toContain('Water Me')
    expect(formatNextReviewLabel({ ...baseSnap, stage: 1, isDue: true }, now)).toContain('Due Now')
    expect(
      formatNextReviewLabel({ ...baseSnap, stage: 1, isDue: false, nextReviewAt: now + 30 * 60 * 1000 }, now),
    ).toContain('In 1h')
    expect(
      formatNextReviewLabel({ ...baseSnap, stage: 1, isDue: false, nextReviewAt: now + 8 * HOUR }, now),
    ).toContain('In 8h')
    expect(
      formatNextReviewLabel({ ...baseSnap, stage: 2, isDue: false, nextReviewAt: now + 26 * HOUR }, now),
    ).toContain('Tomorrow')
    expect(
      formatNextReviewLabel({ ...baseSnap, stage: 3, isDue: false, nextReviewAt: now + 5 * DAY }, now),
    ).toContain('In 5d')

    recordStoryVisit('flag-in-the-fog', 2, 22)
    const view = toAtlasCardView(makeEntry('flag'), now)
    expect(view.storyStarted).toBe(true)
    expect(view.readyToTest).toBe(true)
  })

  it('selects pedagogical quiz modes and builds prioritized quiz sessions', () => {
    const now = 1_700_000_000_000
    const catalog = [
      makeEntry('flag'),
      makeEntry('fog'),
      makeEntry('hill'),
      makeEntry('den'),
      makeEntry('sun', { image: null }),
      makeEntry('butterfly', { phonics: ['b', 'u', 't', 't', 'e', 'r', 'f', 'l', 'y'] }),
    ]

    expect(chooseQuizMode(catalog[0]!, 0, false)).toBe('listen-pic')
    expect(chooseQuizMode(catalog[4]!, 0, false)).toBe('listen-word')
    expect(chooseQuizMode(catalog[0]!, 1, false)).toBe('listen-word')
    expect(chooseQuizMode(catalog[0]!, 2, false)).toBe('phonics-fill')
    expect(chooseQuizMode(catalog[5]!, 2, false)).toBe('listen-word')
    expect(chooseQuizMode(catalog[0]!, 3, true)).toBe('phonics-fill')

    // Set up 1 due word and 1 tricky word
    recordSrsQuizResult('fog', true, now - 2 * DAY)
    recordWordGloss('hill')

    const session = buildMemoryQuizSession(catalog, {
      count: 4,
      focusWord: 'den',
      now,
      rng: () => 0.25,
    })
    expect(session).toHaveLength(4)
    expect(session[0]?.entry.key).toBe('den')
    expect(session[1]?.entry.key).toBe('fog')
    expect(session[2]?.entry.key).toBe('hill')

    const q = createMemoryQuizQuestion(catalog[0]!, catalog, now, () => 0.3)
    expect(q.choices.length).toBeGreaterThanOrEqual(2)
    expect(buildMemoryQuizSession([], { count: 4 })).toEqual([])
  })

  it('loads and deduplicates atlas catalog via mocked fetch', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/stories/index.json')) {
        return new Response(
          JSON.stringify([
            { id: 's1', title: 'S1', titleZh: '一', tag: 'S1' },
            { id: 's2', title: 'S2', titleZh: '二', tag: 'S3' },
          ]),
          { status: 200 },
        )
      }
      if (url.endsWith('/stories/s1.json')) {
        return new Response(
          JSON.stringify({
            id: 's1',
            title: 'S1',
            titleZh: '一',
            pageCount: 1,
            pages: [
              {
                id: 'p01',
                index: 1,
                en: 'A **flag** in fog.',
                zh: '雾中旗。',
                focusWord: 'flag',
                learnItems: [{ word: 'flag', gloss: '旗', image: 'img/flag.webp' }],
                image: 'p01.webp',
                audioEn: 'p01.mp3',
              },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/stories/s2.json')) {
        return new Response(
          JSON.stringify({
            id: 's2',
            title: 'S2',
            titleZh: '二',
            pageCount: 1,
            pages: [
              {
                id: 'p01',
                index: 1,
                en: 'Big **harbor**.',
                zh: '港口。',
                focusWord: 'harbor',
                learnItems: [
                  { word: 'flag', gloss: 'dup', image: 'img/flag.webp' },
                  { word: 'harbor', gloss: '港', image: 'img/harbor.webp' },
                ],
                image: 'p01.webp',
                audioEn: 'p01.mp3',
              },
            ],
          }),
          { status: 200 },
        )
      }
      return new Response('', { status: 404 })
    })

    const catalog = await loadAtlasCatalog()
    expect(catalog.map((c) => c.key)).toEqual(['flag', 'harbor'])
    expect(catalog[0]?.season).toBe(1)
    expect(catalog[1]?.season).toBe(3)
    expect(catalog[0]?.exampleEn).toBe('A flag in fog.')
  })
})

describe('correctChime sound effects & setting', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('toggles SFX setting and drives WebAudio oscillators safely', () => {
    const startSpy = vi.fn()
    const stopSpy = vi.fn()
    class FakeAudioContext {
      state: AudioContextState = 'running'
      currentTime = 1
      destination = {}
      resume = vi.fn().mockResolvedValue(undefined)
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: startSpy,
          stop: stopSpy,
          onended: null as null | (() => void),
        }
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }
      }
    }
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: FakeAudioContext,
    })

    const sfx = useSfxSetting()
    sfx.setEnabled(true)
    expect(sfx.label.value).toBe('On')

    warmCorrectChime()
    playCorrectChime()
    playWrongWood()
    playPageFlip()
    playSparklePop()
    playMagicSweep()
    playBellDing()
    playTileTap()
    playWinFanfare()
    expect(startSpy).toHaveBeenCalled()

    sfx.toggle()
    expect(sfx.enabled.value).toBe(false)
    expect(sfx.label.value).toBe('Off')
    const countBeforeMuted = startSpy.mock.calls.length
    playCorrectChime()
    expect(startSpy.mock.calls.length).toBe(countBeforeMuted)
    sfx.setEnabled(true)
  })
})
