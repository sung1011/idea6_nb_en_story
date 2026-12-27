// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAutoRead, useAutoReadSetting, useReadChineseSetting } from '@/composables/useAutoRead'
import { useCanvasStage } from '@/composables/useCanvasStage'
import { useGameLoop } from '@/composables/useGameLoop'
import { classifySwipe, useReaderNav } from '@/composables/useReaderNav'
import {
  VOICE_SPEED_MAX,
  VOICE_SPEED_MIN,
  clampVoicePercent,
  useVoiceSpeed,
} from '@/composables/useVoiceSpeed'
import type { StoryPage } from '@/types/story'

function mountComposable<T>(setupFn: () => { api: T; render?: () => ReturnType<typeof h> }) {
  let exposed!: T
  const Host = defineComponent({
    setup() {
      const { api, render } = setupFn()
      exposed = api
      return render ?? (() => h('div'))
    },
  })
  const wrapper = mount(Host)
  return { api: exposed, wrapper }
}

function makePage(id: string, index: number): StoryPage {
  return {
    id,
    index,
    en: 'The red flag is in the fog.',
    zh: '红旗在雾里。',
    pattern: 'The ___ is in the ___.',
    focusWord: 'flag',
    focusNote: '',
    focusRaw: '',
    knowledge: '',
    gloss: '',
    highlights: ['flag'],
    learnItems: [{ word: 'flag', gloss: '旗', image: null }],
    image: null,
    audioEn: `audio/s1/${id}-en.mp3`,
    audioZh: `audio/s1/${id}-zh.mp3`,
    phrase: 'in the fog',
    phraseZh: '在雾里',
  }
}

describe('useGameLoop', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('runs RAF ticks with clamped dt, tracks reduced-motion changes, and stops cleanly on unmount', () => {
    const callbacks: Array<FrameRequestCallback> = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      callbacks.push(cb)
      return callbacks.length
    })
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    let mqMatches = false
    const mqHolder: { onChange?: () => void } = {}
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        get matches() {
          return mqMatches
        },
        addEventListener: (_e: string, fn: () => void) => {
          mqHolder.onChange = fn
        },
        removeEventListener: vi.fn(),
      }),
    })

    const ticks: Array<{ dt: number; rm: boolean; nowSec: number }> = []
    const { api, wrapper } = mountComposable(() => ({
      api: useGameLoop((dt, rm, nowSec) => ticks.push({ dt, rm, nowSec }), { maxDt: 0.034 }),
    }))

    api.start()
    expect(api.running.value).toBe(true)

    // First frame uses initialDt = 0.016
    callbacks[0]!(1000)
    // Second frame with 200ms jump gets clamped to maxDt = 0.034
    mqMatches = true
    mqHolder.onChange?.()
    callbacks[1]!(1200)

    expect(ticks).toHaveLength(2)
    expect(ticks[0]!.dt).toBeCloseTo(0.016)
    expect(ticks[0]!.rm).toBe(false)
    expect(ticks[1]!.dt).toBeCloseTo(0.034)
    expect(ticks[1]!.rm).toBe(true)

    wrapper.unmount()
    expect(api.isMounted.value).toBe(false)
    expect(api.running.value).toBe(false)
    expect(cancelSpy).toHaveBeenCalled()
  })
})

describe('useCanvasStage', () => {
  it('syncs stage dimensions via ResizeObserver and converts pointer coords to local space', async () => {
    const roHolder: { trigger?: () => void } = {}
    const disconnectSpy = vi.fn()
    class FakeRO {
      constructor(cb: () => void) {
        roHolder.trigger = cb
      }
      observe = vi.fn()
      disconnect = disconnectSpy
    }
    vi.stubGlobal('ResizeObserver', FakeRO)

    const resizeSpy = vi.fn()
    const { api, wrapper } = mountComposable(() => {
      const stage = useCanvasStage(resizeSpy)
      return { api: stage, render: () => h('div', { ref: stage.stageRef }) }
    })

    await nextTick()
    const el = api.stageRef.value!
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 })
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 })
    el.getBoundingClientRect = () =>
      ({ left: 40, top: 20, width: 400, height: 300 }) as DOMRect

    roHolder.trigger?.()
    expect(api.stageW.value).toBe(400)
    expect(api.stageH.value).toBe(300)
    expect(resizeSpy).toHaveBeenLastCalledWith(400, 300)

    const pt = api.localPoint({ clientX: 165, clientY: 95 } as PointerEvent)
    expect(pt).toEqual({ x: 125, y: 75 })

    // Pointer capture calls are safe even when jsdom lacks native implementation
    api.capturePointer(1)
    api.releasePointer(1)

    wrapper.unmount()
    expect(disconnectSpy).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('useVoiceSpeed', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('clamps, snaps to 10% increments, and steps slower/faster within [50, 100]', () => {
    expect(clampVoicePercent(Number.NaN)).toBe(100)
    expect(clampVoicePercent(42)).toBe(VOICE_SPEED_MIN)
    expect(clampVoicePercent(125)).toBe(VOICE_SPEED_MAX)
    expect(clampVoicePercent(74)).toBe(70)

    const speed = useVoiceSpeed()
    speed.setPercent(100)
    expect(speed.canFaster.value).toBe(false)
    expect(speed.canSlower.value).toBe(true)
    speed.slower()
    expect(speed.percent.value).toBe(90)
    expect(speed.rate.value).toBeCloseTo(0.9)
    speed.faster()
    expect(speed.percent.value).toBe(100)
  })
})

describe('useAutoRead', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('auto-reads English then schedules Chinese after 500ms and respects toggles', async () => {
    const autoSetting = useAutoReadSetting()
    const zhSetting = useReadChineseSetting()
    autoSetting.setEnabled(true)
    zhSetting.setEnabled(true)
    expect(autoSetting.label.value).toBe('On')
    expect(zhSetting.label.value).toBe('On')

    const page = ref<StoryPage | undefined>(makePage('p01', 1))
    const onSummary = ref(false)
    const ready = ref(false)
    const calls: Array<{ lang: string; onEnded?: () => void }> = []
    const playLine = vi.fn((lang: 'en' | 'zh', opts?: { onEnded?: () => void }) => {
      calls.push({ lang, onEnded: opts?.onEnded })
    })
    const stop = vi.fn()

    const { wrapper } = mountComposable(() => ({
      api: useAutoRead(page, onSummary, ready, playLine, stop),
    }))

    ready.value = true
    await nextTick()

    expect(playLine).toHaveBeenCalledTimes(1)
    expect(calls[0]?.lang).toBe('en')
    // Trigger EN completion -> ZH starts after 500ms gap
    calls[0]?.onEnded?.()
    vi.advanceTimersByTime(520)
    expect(playLine).toHaveBeenCalledTimes(2)
    expect(calls[1]?.lang).toBe('zh')

    // Toggling autoRead off stops playback
    autoSetting.toggle()
    await nextTick()
    expect(autoSetting.label.value).toBe('Off')
    expect(stop).toHaveBeenCalled()

    autoSetting.setEnabled(true)
    zhSetting.toggle()
    expect(zhSetting.label.value).toBe('Off')
    zhSetting.setEnabled(true)
    wrapper.unmount()
  })
})

describe('useReaderNav', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('classifies horizontal swipes and handles nav clicks, hold-to-jump, lock during narration, and keyboard', () => {
    expect(classifySwipe(-80, 10, 200)).toBe('next')
    expect(classifySwipe(80, 5, 200)).toBe('prev')
    expect(classifySwipe(-30, 0, 200)).toBeNull()
    expect(classifySwipe(-80, 70, 200)).toBeNull()
    expect(classifySwipe(-80, 0, 900)).toBeNull()

    const storyId = ref('flag-in-the-fog')
    const pageIndex = ref(1)
    const pageCount = ref(3)
    const onSummary = ref(false)
    const pageNarrating = ref(false)
    const closePanels = vi.fn()
    let openPanel = false

    const { api: nav, wrapper } = mountComposable(() => ({
      api: useReaderNav({
        storyId,
        pageIndex,
        pageCount,
        onSummary,
        pageNarrating,
        hasOpenPanel: () => openPanel,
        closePanels,
        next: () => {
          pageIndex.value = Math.min(pageCount.value, pageIndex.value + 1)
        },
        prev: () => {
          pageIndex.value = Math.max(1, pageIndex.value - 1)
        },
        restart: () => {
          pageIndex.value = 1
        },
      }),
    }))

    expect(nav.canPrev.value).toBe(false)
    expect(nav.canNext.value).toBe(true)

    // Locked while page is narrating
    pageNarrating.value = true
    nav.goNext()
    expect(pageIndex.value).toBe(1)

    // Unlock and advance through to summary
    pageNarrating.value = false
    nav.goNext()
    expect(pageIndex.value).toBe(2)
    nav.goNext()
    expect(pageIndex.value).toBe(3)
    nav.goNext()
    expect(onSummary.value).toBe(true)

    // Back from summary returns to page 3
    nav.goPrev()
    expect(onSummary.value).toBe(false)
    expect(pageIndex.value).toBe(3)

    // Hold prev for 500ms -> jumps to page 1 (restart)
    nav.onNavHoldStart({ button: 0 } as PointerEvent, 'prev')
    vi.advanceTimersByTime(520)
    expect(pageIndex.value).toBe(1)
    // Subsequent click after hold is consumed (no extra turn)
    nav.onNavClick(new MouseEvent('click'), 'prev')
    expect(pageIndex.value).toBe(1)

    // Keyboard End -> last page, Home -> page 1, Escape -> closes panel
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }))
    expect(pageIndex.value).toBe(3)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
    expect(pageIndex.value).toBe(1)
    openPanel = true
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(closePanels).toHaveBeenCalled()

    wrapper.unmount()
  })
})
