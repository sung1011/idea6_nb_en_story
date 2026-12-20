import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue'
import { playPageFlip, playWinFanfare } from '@/utils/correctChime'
import { markStoryCompleted } from '@/utils/mastery'

export const SWIPE_MIN_X = 48
export const SWIPE_MAX_MS = 700
const NAV_HOLD_MS = 500

export type SwipeAction = 'next' | 'prev' | null

/** Pure swipe gesture classifier: returns 'next', 'prev', or null when below threshold. */
export function classifySwipe(dx: number, dy: number, dt: number): SwipeAction {
  if (dt > SWIPE_MAX_MS) return null
  if (Math.abs(dx) < SWIPE_MIN_X || Math.abs(dx) < Math.abs(dy) * 1.8) return null
  return dx < 0 ? 'next' : 'prev'
}

export interface ReaderNavOptions {
  storyId: Ref<string>
  pageIndex: Ref<number>
  pageCount: Ref<number>
  onSummary: Ref<boolean>
  pageNarrating: Ref<boolean>
  hasOpenPanel: () => boolean
  closePanels: () => void
  next: () => void
  prev: () => void
  restart: () => void
}

/**
 * Encapsulates StoryReader page navigation: prev/next/first/last transitions,
 * touch swipe gestures, hold-to-jump buttons, keyboard shortcuts, and Summary fanfare.
 */
export function useReaderNav(opts: ReaderNavOptions) {
  const turnDir = ref<'next' | 'prev'>('next')

  const canPrev = computed(() => opts.onSummary.value || opts.pageIndex.value > 1)
  const canNext = computed(() => !opts.onSummary.value)
  const prevEnabled = computed(() => canPrev.value && !opts.pageNarrating.value)
  const nextEnabled = computed(() => canNext.value && !opts.pageNarrating.value)

  function goNext() {
    if (opts.pageNarrating.value || opts.onSummary.value) return
    turnDir.value = 'next'
    playPageFlip()
    if (opts.pageIndex.value >= opts.pageCount.value) {
      opts.closePanels()
      opts.onSummary.value = true
      markStoryCompleted(opts.storyId.value, opts.pageCount.value)
      playWinFanfare()
      return
    }
    opts.next()
  }

  function goPrev() {
    if (opts.pageNarrating.value) return
    turnDir.value = 'prev'
    if (opts.onSummary.value) {
      playPageFlip()
      opts.closePanels()
      opts.onSummary.value = false
      return
    }
    if (opts.pageIndex.value > 1) playPageFlip()
    opts.prev()
  }

  function goRestart() {
    if (opts.pageNarrating.value) return
    turnDir.value = 'prev'
    playPageFlip()
    opts.closePanels()
    opts.onSummary.value = false
    opts.restart()
  }

  function goLast() {
    if (opts.pageNarrating.value) return
    turnDir.value = 'next'
    playPageFlip()
    opts.closePanels()
    opts.onSummary.value = false
    opts.pageIndex.value = opts.pageCount.value
  }

  let swipeStart: { id: number; x: number; y: number; t: number } | null = null

  function onSwipeStart(event: PointerEvent) {
    if (!event.isPrimary) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, [data-gloss-panel], [data-story-interactive]')) return
    swipeStart = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
    }
  }

  function onSwipeCancel() {
    swipeStart = null
  }

  function onSwipeEnd(event: PointerEvent) {
    if (!swipeStart || event.pointerId !== swipeStart.id) return
    const dx = event.clientX - swipeStart.x
    const dy = event.clientY - swipeStart.y
    const dt = performance.now() - swipeStart.t
    swipeStart = null
    if (opts.pageNarrating.value) return
    const action = classifySwipe(dx, dy, dt)
    if (action === 'next') goNext()
    else if (action === 'prev') goPrev()
  }

  let navHoldTimer: ReturnType<typeof setTimeout> | null = null
  let navHoldConsumed = false

  function clearNavHold() {
    if (navHoldTimer == null) return
    clearTimeout(navHoldTimer)
    navHoldTimer = null
  }

  function onNavHoldStart(event: PointerEvent, action: 'prev' | 'next') {
    if (event.button !== 0) return
    if (opts.pageNarrating.value) return
    const enabled = action === 'prev' ? canPrev.value : canNext.value
    if (!enabled) return
    clearNavHold()
    navHoldConsumed = false
    navHoldTimer = setTimeout(() => {
      navHoldTimer = null
      if (opts.pageNarrating.value) return
      const stillEnabled = action === 'prev' ? canPrev.value : canNext.value
      if (!stillEnabled) return
      navHoldConsumed = true
      if (action === 'prev') goRestart()
      else goLast()
    }, NAV_HOLD_MS)
  }

  function onNavHoldClear() {
    clearNavHold()
  }

  function onNavClick(event: MouseEvent, action: 'prev' | 'next') {
    if (navHoldConsumed) {
      event.preventDefault()
      navHoldConsumed = false
      return
    }
    if (opts.pageNarrating.value) {
      event.preventDefault()
      return
    }
    if (action === 'prev') goPrev()
    else goNext()
  }

  function onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null
    if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
    if (document.querySelector('[data-story-switcher-open]')) {
      if (event.key === 'Escape') opts.closePanels()
      return
    }
    if (event.key === 'Escape' && opts.hasOpenPanel()) {
      event.preventDefault()
      opts.closePanels()
      return
    }
    if (event.key === 'ArrowRight' || event.key === 'PageDown') {
      event.preventDefault()
      if (opts.pageNarrating.value) return
      goNext()
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault()
      if (opts.pageNarrating.value) return
      goPrev()
    } else if (event.key === 'Home') {
      event.preventDefault()
      if (opts.pageNarrating.value) return
      goRestart()
    } else if (event.key === 'End') {
      event.preventDefault()
      if (opts.pageNarrating.value) return
      goLast()
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKey)
  })

  onUnmounted(() => {
    window.removeEventListener('keydown', onKey)
    clearNavHold()
  })

  return {
    turnDir,
    canPrev,
    canNext,
    prevEnabled,
    nextEnabled,
    goNext,
    goPrev,
    goRestart,
    goLast,
    onSwipeStart,
    onSwipeEnd,
    onSwipeCancel,
    onNavHoldStart,
    onNavHoldClear,
    onNavClick,
  }
}
