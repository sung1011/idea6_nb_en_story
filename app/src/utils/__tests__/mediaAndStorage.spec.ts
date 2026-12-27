// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addToHomeKind,
  canUseInstallPrompt,
  captureInstallPrompt,
  hasInstallPrompt,
  isInAppBrowser,
  isIosSafariFamily,
  isStandalone,
  promptInstall,
  shouldHideAddToHome,
  wasAppInstalled,
} from '@/utils/addToHome'
import {
  CACHED_STORIES_LRU_KEY,
  DISPLAY_MODE_KEY,
  LEGACY_SHOW_ZH_PREFIX,
  SELECTED_STORY_KEY,
  STALE_SLOW_SPEED_KEY,
  ZH_VOICE_KEY,
  clearAppStorage,
  clearStaleDisplayModeKeys,
  progressKey,
  storageKey,
} from '@/utils/appStorage'
import {
  hasMedia,
  loadMediaManifest,
  mediaRel,
  mediaUrl,
  mediaUrlIfExists,
  resetMediaManifest,
  setMediaManifest,
} from '@/utils/mediaUrl'
import { recordWordGloss, recordWordMiss, resetMasteryForTests } from '@/utils/mastery'
import {
  MAX_CACHED_STORIES,
  recordAndPruneStoryCache,
  shouldPreserveOnEvict,
  storyIdFromMediaUrl,
  touchStoryLru,
} from '@/utils/storyCacheLru'
import { REVIEW_STORY_ID, loadStoryWordPool } from '@/utils/storyWordPool'
import { pickBestZhVoice, resetSystemTts, speakSystemTts, zhClipHash } from '@/utils/systemTts'

describe('mediaUrl & external manifest loader', () => {
  beforeEach(() => {
    resetMediaManifest()
    vi.restoreAllMocks()
  })

  it('normalizes relative media paths and resolves hashed URLs', () => {
    expect(mediaRel('  /images/s1/p01.webp  ')).toBe('images/s1/p01.webp')
    expect(mediaRel(null)).toBe('')
    expect(mediaUrl('')).toBe('')
    expect(hasMedia('images/s1/p01.webp')).toBe(false)
    expect(mediaUrlIfExists('images/s1/p01.webp')).toBe('')

    setMediaManifest({ 'images/s1/p01.webp': 'abc12345' })
    expect(hasMedia('/images/s1/p01.webp')).toBe(true)
    const base = import.meta.env.BASE_URL
    expect(mediaUrl('/images/s1/p01.webp')).toBe(`${base}images/s1/p01.webp?v=abc12345`)
    expect(mediaUrlIfExists('images/s1/p01.webp')).toContain('?v=abc12345')
    expect(mediaUrl('images/s1/unhashed.webp')).toBe(`${base}images/s1/unhashed.webp`)
  })

  it('loads manifest via fetch once and memoizes promise', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ 'audio/phrases/in-the-fog.mp3': '99aa88bb' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await Promise.all([loadMediaManifest(), loadMediaManifest()])
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(hasMedia('audio/phrases/in-the-fog.mp3')).toBe(true)
    expect(mediaUrl('audio/phrases/in-the-fog.mp3')).toContain('?v=99aa88bb')
  })

  it('degrades gracefully when manifest fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    await expect(loadMediaManifest()).resolves.toBeUndefined()
    expect(hasMedia('images/s1/p01.webp')).toBe(false)
    expect(mediaUrl('images/s1/p01.webp')).toBe(`${import.meta.env.BASE_URL}images/s1/p01.webp`)
  })
})

describe('appStorage helpers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('generates prefixed keys and clears stale display mode keys only', () => {
    expect(storageKey('foo')).toBe('idea6_nb_en_story:foo')
    expect(progressKey('flag-in-the-fog')).toBe('idea6_nb_en_story:progress:flag-in-the-fog')

    localStorage.setItem(DISPLAY_MODE_KEY, 'bilingual')
    localStorage.setItem(ZH_VOICE_KEY, 'xiaoxiao')
    localStorage.setItem(STALE_SLOW_SPEED_KEY, '1')
    localStorage.setItem(`${LEGACY_SHOW_ZH_PREFIX}flag-in-the-fog`, '1')
    localStorage.setItem(SELECTED_STORY_KEY, 'flag-in-the-fog')
    localStorage.setItem('unrelated_key', 'keep')

    clearStaleDisplayModeKeys()

    expect(localStorage.getItem(DISPLAY_MODE_KEY)).toBeNull()
    expect(localStorage.getItem(ZH_VOICE_KEY)).toBeNull()
    expect(localStorage.getItem(STALE_SLOW_SPEED_KEY)).toBeNull()
    expect(localStorage.getItem(`${LEGACY_SHOW_ZH_PREFIX}flag-in-the-fog`)).toBeNull()
    expect(localStorage.getItem(SELECTED_STORY_KEY)).toBe('flag-in-the-fog')
    expect(localStorage.getItem('unrelated_key')).toBe('keep')

    clearAppStorage()
    expect(localStorage.getItem(SELECTED_STORY_KEY)).toBeNull()
    expect(localStorage.getItem('unrelated_key')).toBe('keep')
  })
})

describe('storyCacheLru', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('orders stories by recency and evicts beyond limit', () => {
    expect(touchStoryLru(['a', 'b'], '  ')).toEqual({ kept: ['a', 'b'], evicted: [] })
    const r1 = touchStoryLru(['s2', 's1'], 's3', 3)
    expect(r1).toEqual({ kept: ['s3', 's2', 's1'], evicted: [] })
    const r2 = touchStoryLru(r1.kept, 's4', MAX_CACHED_STORIES)
    expect(r2).toEqual({ kept: ['s4', 's3', 's2'], evicted: ['s1'] })
    const r3 = touchStoryLru(r2.kept, 's2', 3)
    expect(r3).toEqual({ kept: ['s2', 's4', 's3'], evicted: [] })
  })

  it('identifies story ownership and preserves cover/p01 assets on eviction', () => {
    expect(storyIdFromMediaUrl('https://example.com/idea6_nb_en_story/images/flag-in-the-fog/p05.webp?v=1')).toBe(
      'flag-in-the-fog',
    )
    expect(storyIdFromMediaUrl('/audio/spot-the-cub/p03-en.mp3')).toBe('spot-the-cub')
    expect(storyIdFromMediaUrl('/audio/phrases/in-the-fog.mp3')).toBeNull()
    expect(storyIdFromMediaUrl('/audio/zh-clips/12345678.mp3')).toBeNull()
    expect(storyIdFromMediaUrl('/images/island/map.webp')).toBeNull()
    expect(storyIdFromMediaUrl('/images/trophies/s01.webp')).toBeNull()

    expect(shouldPreserveOnEvict('/images/flag-in-the-fog/cover-sm.webp?v=1')).toBe(true)
    expect(shouldPreserveOnEvict('/images/flag-in-the-fog/p01.webp')).toBe(true)
    expect(shouldPreserveOnEvict('/audio/flag-in-the-fog/p01-en.mp3')).toBe(true)
    expect(shouldPreserveOnEvict('/audio/flag-in-the-fog/timings.json')).toBe(true)
    expect(shouldPreserveOnEvict('/images/flag-in-the-fog/p08.webp')).toBe(false)
  })

  it('prunes evicted story runtime cache entries while sparing precache and p01', async () => {
    const deleted: string[] = []
    const runtimeUrls = [
      'https://app.test/idea6_nb_en_story/images/s1/p01.webp',
      'https://app.test/idea6_nb_en_story/images/s1/p09.webp',
      'https://app.test/idea6_nb_en_story/audio/s1/p09-en.mp3',
      'https://app.test/idea6_nb_en_story/images/s2/p09.webp',
    ]
    const fakeCaches = {
      keys: vi.fn().mockResolvedValue(['workbox-precache-v2', 'story-image-cache']),
      open: vi.fn().mockResolvedValue({
        keys: vi.fn().mockResolvedValue(runtimeUrls.map((url) => ({ url }))),
        delete: vi.fn().mockImplementation(async (req: { url: string }) => {
          deleted.push(req.url)
          return true
        }),
      }),
    }
    vi.stubGlobal('caches', fakeCaches)
    localStorage.setItem(CACHED_STORIES_LRU_KEY, JSON.stringify(['s3', 's2', 's1']))

    const evicted = await recordAndPruneStoryCache('s4', 3)
    expect(evicted).toEqual(['s1'])
    expect(JSON.parse(localStorage.getItem(CACHED_STORIES_LRU_KEY) ?? '[]')).toEqual(['s4', 's3', 's2'])
    expect(deleted).toEqual([
      'https://app.test/idea6_nb_en_story/images/s1/p09.webp',
      'https://app.test/idea6_nb_en_story/audio/s1/p09-en.mp3',
    ])
  })
})

describe('storyWordPool', () => {
  beforeEach(() => {
    localStorage.clear()
    resetMasteryForTests()
    vi.restoreAllMocks()
  })

  it('loads a single story word pool and handles HTTP failure', async () => {
    const storyPayload = {
      id: 'flag-in-the-fog',
      title: 'Flag in the Fog',
      titleZh: '雾中的旗帜',
      pageCount: 2,
      pages: [
        {
          id: 'p01',
          index: 1,
          en: 'A red flag.',
          zh: '红旗。',
          focusWord: 'flag',
          learnItems: [
            { word: 'flag', gloss: '旗帜', image: 'images/flag-in-the-fog/words/flag.webp' },
            { word: 'fog', gloss: '雾', image: 'images/flag-in-the-fog/words/fog.webp' },
          ],
          image: 'images/flag-in-the-fog/p01.webp',
          audioEn: 'audio/flag-in-the-fog/p01-en.mp3',
        },
      ],
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/stories/flag-in-the-fog.json')) {
        return new Response(JSON.stringify(storyPayload), { status: 200 })
      }
      return new Response('missing', { status: 404 })
    })

    const pool = await loadStoryWordPool('flag-in-the-fog')
    expect(pool.isReview).toBe(false)
    expect(pool.storyId).toBe('flag-in-the-fog')
    expect(pool.items.map((i) => i.word)).toEqual(['flag', 'fog'])

    await expect(loadStoryWordPool('nonexistent')).rejects.toThrow('Failed to load story (404)')
  })

  it('loads all-island review pool and prioritizes weak words when >= 6 exist', async () => {
    const makeItems = (words: string[]) =>
      words.map((w) => ({ word: w, gloss: w, image: `images/s/${w}.webp` }))
    const s1 = {
      id: 's1',
      title: 'S1',
      titleZh: '一',
      pageCount: 1,
      pages: [
        {
          id: 'p01',
          index: 1,
          en: 'Words',
          zh: '词',
          focusWord: 'ant',
          learnItems: makeItems(['ant', 'bat', 'cat', 'dog', 'elk', 'fox', 'gum', 'hat']),
          image: 'p01.webp',
          audioEn: 'p01.mp3',
        },
      ],
    }
    const s2 = {
      id: 's2',
      title: 'S2',
      titleZh: '二',
      pageCount: 1,
      pages: [
        {
          id: 'p01',
          index: 1,
          en: 'More',
          zh: '更多',
          focusWord: 'ant',
          learnItems: makeItems(['ant', 'ink', 'jam', 'kit', 'log', 'map']),
          image: 'p01.webp',
          audioEn: 'p01.mp3',
        },
      ],
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/stories/index.json')) {
        return new Response(
          JSON.stringify([
            { id: 's1', title: 'S1', titleZh: '一' },
            { id: 's2', title: 'S2', titleZh: '二' },
          ]),
          { status: 200 },
        )
      }
      if (url.endsWith('/stories/s1.json')) return new Response(JSON.stringify(s1), { status: 200 })
      if (url.endsWith('/stories/s2.json')) return new Response(JSON.stringify(s2), { status: 200 })
      return new Response('', { status: 404 })
    })

    // Cold-start review returns all unique words (13)
    const fullReview = await loadStoryWordPool(REVIEW_STORY_ID)
    expect(fullReview.isReview).toBe(true)
    expect(fullReview.items).toHaveLength(13)

    // Mark 6 weak words -> focused pool of 10 highest-need words with weak ones first
    for (const w of ['fox', 'gum', 'hat', 'ink', 'jam', 'kit']) {
      recordWordMiss(w)
    }
    recordWordGloss('fox')
    const focused = await loadStoryWordPool(REVIEW_STORY_ID)
    expect(focused.items).toHaveLength(10)
    expect(focused.items[0]?.word).toBe('fox')
  })
})

describe('addToHome helpers', () => {
  it('classifies browsers, iOS Safari, iPadOS desktop UA, and in-app webviews', () => {
    const wechat = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) MicroMessenger/8.0'
    const androidWv = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/120'
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1'
    const ipadDesktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15'
    const chromeDesktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36'
    const firefoxDesktop = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'

    expect(isInAppBrowser(wechat)).toBe(true)
    expect(isInAppBrowser(androidWv)).toBe(true)
    expect(isInAppBrowser(chromeDesktop)).toBe(false)

    expect(isIosSafariFamily(iphone)).toBe(true)
    expect(isIosSafariFamily(ipadDesktop, { maxTouchPoints: 5 })).toBe(true)
    expect(isIosSafariFamily(ipadDesktop, { maxTouchPoints: 0 })).toBe(false)

    expect(canUseInstallPrompt(chromeDesktop)).toBe(true)
    expect(canUseInstallPrompt(iphone)).toBe(false)
    expect(canUseInstallPrompt(firefoxDesktop)).toBe(false)

    expect(addToHomeKind(wechat)).toBe('inApp')
    expect(addToHomeKind(iphone)).toBe('ios')
    expect(addToHomeKind(chromeDesktop)).toBe('prompt')
    expect(addToHomeKind(firefoxDesktop)).toBe('inApp')
  })

  it('detects standalone mode and captures beforeinstallprompt / appinstalled events', async () => {
    expect(
      isStandalone({
        matchMedia: () => ({ matches: true }) as MediaQueryList,
        navigator: {} as Navigator,
      }),
    ).toBe(true)
    expect(
      isStandalone({
        matchMedia: () => ({ matches: false }) as MediaQueryList,
        navigator: { standalone: true } as unknown as Navigator,
      }),
    ).toBe(true)

    const target = new EventTarget()
    captureInstallPrompt(target)
    expect(hasInstallPrompt()).toBe(false)
    expect(await promptInstall()).toBe('missing')

    const promptSpy = vi.fn().mockResolvedValue(undefined)
    const evt = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: promptSpy,
    })
    target.dispatchEvent(evt)
    expect(evt.defaultPrevented).toBe(true)
    expect(hasInstallPrompt()).toBe(true)
    expect(await promptInstall()).toBe('ok')
    expect(promptSpy).toHaveBeenCalledTimes(1)
    expect(hasInstallPrompt()).toBe(false)

    target.dispatchEvent(new Event('appinstalled'))
    expect(wasAppInstalled()).toBe(true)
    expect(shouldHideAddToHome()).toBe(true)
  })
})

describe('systemTts helpers', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('produces stable 8-hex FNV-1a zhClipHash for ASCII, BMP, and surrogate codepoints', () => {
    const h1 = zhClipHash('雾中的旗帜')
    const h2 = zhClipHash('雾中的旗帜')
    const h3 = zhClipHash('🌟星星')
    expect(h1).toMatch(/^[0-9a-f]{8}$/)
    expect(h1).toBe(h2)
    expect(h3).toMatch(/^[0-9a-f]{8}$/)
    expect(h3).not.toBe(h1)
  })

  it('scores Chinese voices and prefers natural zh-CN neural voices', () => {
    const voices = [
      { name: 'English US', voiceURI: 'en', lang: 'en-US' },
      { name: 'eSpeak Compact', voiceURI: 'espeak', lang: 'zh-CN' },
      { name: 'Microsoft Huihui', voiceURI: 'huihui', lang: 'zh-CN' },
      { name: 'Microsoft Xiaoxiao Online (Natural)', voiceURI: 'xiaoxiao', lang: 'zh-CN' },
      { name: 'Ting-Ting Enhanced', voiceURI: 'tingting', lang: 'zh-TW' },
    ] as SpeechSynthesisVoice[]

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        paused: true,
        getVoices: () => voices,
        cancel: vi.fn(),
        resume: vi.fn(),
        speak: vi.fn(),
      },
    })

    const best = pickBestZhVoice()
    expect(best?.name).toContain('Xiaoxiao')

    vi.useFakeTimers()
    const utter = { text: '你好' } as SpeechSynthesisUtterance
    speakSystemTts(utter, () => true)
    expect(window.speechSynthesis.cancel).toHaveBeenCalled()
    vi.advanceTimersByTime(60)
    expect(window.speechSynthesis.speak).toHaveBeenCalledWith(utter)

    resetSystemTts()
    expect(window.speechSynthesis.resume).toHaveBeenCalled()
  })
})
