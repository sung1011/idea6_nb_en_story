import { onMounted, onUnmounted, ref, type Ref } from 'vue'
import type { GlossAnchor } from '@/components/glossPanel.vue'
import type { LearnItem } from '@/types/story'
import { recordWordGloss } from '@/utils/mastery'

export interface GlossPopoverOptions {
  uniqueWords: Ref<LearnItem[]>
  cancelAuto: () => void
  stopSpeech: () => void
  playWordThenZh: (word: string, gloss?: string) => void
  playZhLine: () => void
}

/**
 * Manages the floating GlossPanel state for both vocabulary cards and Chinese
 * line translations, including outside-click and viewport dismissal.
 */
export function useGlossPopover(opts: GlossPopoverOptions) {
  const openLearn = ref<LearnItem | null>(null)
  const openZh = ref(false)
  const glossAnchor = ref<GlossAnchor | null>(null)

  function findLearnItem(word: string): LearnItem | null {
    const key = word.trim().toLowerCase()
    return opts.uniqueWords.value.find((item) => item.word.toLowerCase() === key) ?? null
  }

  function openGloss(word: string, event: Event) {
    const item = findLearnItem(word)
    if (!item) return
    opts.cancelAuto()
    openZh.value = false
    const target = event.currentTarget as HTMLElement | null
    if (target) glossAnchor.value = target.getBoundingClientRect()
    openLearn.value = item
    recordWordGloss(item.word)
    opts.playWordThenZh(item.word, item.gloss)
  }

  function openSummaryWord(item: LearnItem, event: Event) {
    openGloss(item.word, event)
  }

  function closeGloss() {
    opts.stopSpeech()
    openLearn.value = null
    if (!openZh.value) glossAnchor.value = null
  }

  function closeZh() {
    openZh.value = false
    if (!openLearn.value) glossAnchor.value = null
  }

  function closePanels() {
    if (openLearn.value) opts.stopSpeech()
    openLearn.value = null
    openZh.value = false
    glossAnchor.value = null
  }

  function toggleZh(event: Event) {
    event.stopPropagation()
    opts.cancelAuto()
    if (openZh.value) {
      closeZh()
      return
    }
    openLearn.value = null
    const target = event.currentTarget as HTMLElement | null
    if (target) glossAnchor.value = target.getBoundingClientRect()
    openZh.value = true
    opts.playZhLine()
  }

  function speakPanelEn() {
    if (!openLearn.value) return
    opts.cancelAuto()
    opts.playWordThenZh(openLearn.value.word, openLearn.value.gloss)
  }

  function speakPanelZh() {
    opts.cancelAuto()
    if (openZh.value) opts.playZhLine()
  }

  function isOpenWord(word: string) {
    return openLearn.value?.word.toLowerCase() === word.trim().toLowerCase()
  }

  function hasOpenPanel() {
    return Boolean(openLearn.value || openZh.value)
  }

  function onPointerDown(event: PointerEvent) {
    if (!hasOpenPanel()) return
    const target = event.target as HTMLElement | null
    if (!target) return
    if (target.closest('[data-gloss-panel]')) return
    if (target.closest('.chip.tap, .word-card')) return
    closePanels()
  }

  function onViewportChange() {
    if (hasOpenPanel()) closePanels()
  }

  onMounted(() => {
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('scroll', onViewportChange, true)
    window.addEventListener('resize', onViewportChange)
  })

  onUnmounted(() => {
    window.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('scroll', onViewportChange, true)
    window.removeEventListener('resize', onViewportChange)
  })

  return {
    openLearn,
    openZh,
    glossAnchor,
    openGloss,
    openSummaryWord,
    closeGloss,
    closeZh,
    closePanels,
    toggleZh,
    speakPanelEn,
    speakPanelZh,
    isOpenWord,
    hasOpenPanel,
  }
}
