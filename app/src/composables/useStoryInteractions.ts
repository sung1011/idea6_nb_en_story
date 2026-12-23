import { computed, onUnmounted, ref, watch, type Ref } from 'vue'
import hashes from 'virtual:media-manifest'
import {
  buildMagicSpellTiles,
  isPointInTarget,
  parseInteractionManifest,
  type ChoiceBeat,
  type ChoiceOption,
  type DragPropItem,
  type MagicSpellTile,
  type PageInteraction,
  type PropDragBeat,
  type SceneHotspot,
  type StoryInteractionManifest,
} from '@/types/storyInteraction'
import {
  playCorrectChime,
  playTileTap,
  playWrongWood,
  warmCorrectChime,
} from '@/utils/correctChime'
import { recordWordHit, recordWordMiss } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { pickPraiseLine } from '@/utils/praiseLine'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

const manifestCache = new Map<string, StoryInteractionManifest | null>()
const inflightManifests = new Map<string, Promise<StoryInteractionManifest | null>>()

function phraseSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function fetchManifest(storyId: string): Promise<StoryInteractionManifest | null> {
  if (manifestCache.has(storyId)) return manifestCache.get(storyId) ?? null
  const running = inflightManifests.get(storyId)
  if (running) return running

  const url = `${import.meta.env.BASE_URL}stories/interactions/${storyId}.json`
  const job = fetch(url)
    .then(async (res) => {
      if (!res.ok) {
        manifestCache.set(storyId, null)
        return null
      }
      const parsed = parseInteractionManifest(await res.json())
      manifestCache.set(storyId, parsed)
      return parsed
    })
    .catch(() => {
      manifestCache.set(storyId, null)
      return null
    })
    .finally(() => {
      inflightManifests.delete(storyId)
    })

  inflightManifests.set(storyId, job)
  return job
}

export interface UseStoryInteractionsOptions {
  storyId: Ref<string>
  pageId: Ref<string | undefined>
  storyHasInteractive: Ref<boolean>
  interactiveEnabled: Ref<boolean>
  onInterruptSpeech: () => void
}

export function useStoryInteractions(opts: UseStoryInteractionsOptions) {
  const manifest = ref<StoryInteractionManifest | null>(null)
  const discoveredHotspots = ref<Set<string>>(new Set())
  const activeBubbleHotspotId = ref<string>('')
  const solvedBeats = ref<Set<string>>(new Set())
  const beatReactions = ref<Record<string, string>>({})
  const pickedOptionIds = ref<Record<string, string>>({})
  const tapCounts = ref<Record<string, number>>({})
  const spellPlaced = ref<Record<string, MagicSpellTile[]>>({})
  const shakingId = ref<string>('')
  const selectedPropId = ref<string>('')
  const draggingProp = ref<{ prop: DragPropItem; x: number; y: number } | null>(null)
  const hoveringTarget = ref(false)
  const burstTick = ref(0)
  const burstText = ref('')
  const justSolvedPageId = ref<string>('')

  let artContainerEl: HTMLElement | null = null
  let audio: HTMLAudioElement | null = null
  let bubbleTimer = 0
  let shakeTimer = 0

  function setArtElement(el: HTMLElement | null) {
    artContainerEl = el
  }

  function stopInteractionAudio() {
    if (audio) {
      audio.pause()
      audio = null
    }
    resetSystemTts()
  }

  function speakCue(word?: string, fallbackLine?: string) {
    opts.onInterruptSpeech()
    stopInteractionAudio()

    const cleanWord = String(word || '').trim().toLowerCase()
    if (cleanWord) {
      const wordRel = `games/wormhole-orchard/audio/${cleanWord}.mp3`
      if (hashes[wordRel]) {
        const el = new Audio(mediaUrl(wordRel))
        audio = el
        void el.play().catch(() => {})
        return
      }
    }

    const spokenText = String(fallbackLine || cleanWord || '').trim()
    if (!spokenText) return
    const slug = phraseSlug(spokenText)
    const phraseRel = slug ? `audio/phrases/${slug}.mp3` : ''
    if (phraseRel && hashes[phraseRel]) {
      const el = new Audio(mediaUrl(phraseRel))
      audio = el
      void el.play().catch(() => {})
      return
    }

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      const utter = new SpeechSynthesisUtterance(spokenText)
      utter.lang = 'en-US'
      utter.rate = 0.92
      utter.pitch = 1.06
      speakSystemTts(utter)
    }
  }

  const hasInteractions = computed(() => Boolean(manifest.value))

  const currentInteraction = computed<PageInteraction | null>(() => {
    if (!opts.interactiveEnabled.value || !manifest.value || !opts.pageId.value) return null
    return manifest.value.pages[opts.pageId.value] ?? null
  })

  const currentBeat = computed(() => currentInteraction.value?.beat ?? null)

  const currentBeatSolved = computed(() => {
    const beat = currentBeat.value
    return beat ? solvedBeats.value.has(beat.id) : false
  })

  const currentReaction = computed(() => {
    const beat = currentBeat.value
    return beat ? beatReactions.value[beat.id] ?? '' : ''
  })

  const currentSpellData = computed(() => {
    const beat = currentBeat.value
    if (!beat || beat.type !== 'magic-spell') return null
    return buildMagicSpellTiles(beat.word)
  })

  function triggerShake(id: string) {
    shakingId.value = id
    if (shakeTimer) window.clearTimeout(shakeTimer)
    shakeTimer = window.setTimeout(() => {
      if (shakingId.value === id) shakingId.value = ''
      shakeTimer = 0
    }, 440)
  }

  function markBeatSolved(beatId: string, reactionLine?: string, hitWord?: string) {
    const next = new Set(solvedBeats.value)
    next.add(beatId)
    solvedBeats.value = next
    if (reactionLine) {
      beatReactions.value = { ...beatReactions.value, [beatId]: reactionLine }
    }
    if (hitWord) recordWordHit(hitWord)
    playCorrectChime()
    burstText.value = pickPraiseLine()
    burstTick.value += 1
    justSolvedPageId.value = opts.pageId.value ?? ''
    selectedPropId.value = ''
    draggingProp.value = null
    hoveringTarget.value = false
  }

  function onTapHotspot(hotspot: SceneHotspot, idx = 0) {
    warmCorrectChime()
    const key = `${opts.pageId.value}:${hotspot.id}`
    const firstTime = !discoveredHotspots.value.has(key)
    if (firstTime) {
      const next = new Set(discoveredHotspots.value)
      next.add(key)
      discoveredHotspots.value = next
      if (hotspot.word) recordWordHit(hotspot.word)
    }
    playTileTap(idx)
    activeBubbleHotspotId.value = hotspot.id
    if (bubbleTimer) window.clearTimeout(bubbleTimer)
    bubbleTimer = window.setTimeout(() => {
      if (activeBubbleHotspotId.value === hotspot.id) {
        activeBubbleHotspotId.value = ''
      }
      bubbleTimer = 0
    }, 60_000)
    speakCue(hotspot.word, hotspot.line || hotspot.label)
  }

  function isHotspotDiscovered(hotspotId: string): boolean {
    return discoveredHotspots.value.has(`${opts.pageId.value}:${hotspotId}`)
  }

  function onPickChoice(beat: ChoiceBeat, option: ChoiceOption) {
    warmCorrectChime()
    if (solvedBeats.value.has(beat.id) && !beat.anyValid) {
      speakCue(option.word, option.reaction || option.label)
      return
    }
    const isRight = Boolean(beat.anyValid || option.correct)
    if (isRight) {
      pickedOptionIds.value = { ...pickedOptionIds.value, [beat.id]: option.id }
      markBeatSolved(beat.id, option.reaction || pickPraiseLine(), option.word)
      window.setTimeout(() => {
        speakCue(option.word, option.reaction || option.label)
      }, 160)
      return
    }
    const rightWord = beat.options.find((o) => o.correct)?.word
    if (rightWord) recordWordMiss(rightWord)
    playWrongWood()
    triggerShake(option.id)
    speakCue(option.word, option.label)
  }

  function evaluatePropDrop(beat: PropDragBeat, prop: DragPropItem) {
    if (solvedBeats.value.has(beat.id)) return
    if (prop.correct) {
      pickedOptionIds.value = { ...pickedOptionIds.value, [beat.id]: prop.id }
      markBeatSolved(beat.id, beat.successLine || `${prop.label}!`, prop.word)
      window.setTimeout(() => {
        speakCue(prop.word, beat.successLine || prop.label)
      }, 160)
      return
    }
    const rightWord = beat.props.find((p) => p.correct)?.word
    if (rightWord) recordWordMiss(rightWord)
    playWrongWood()
    triggerShake(prop.id)
    selectedPropId.value = ''
    speakCue(prop.word, prop.label)
  }

  function onSelectProp(prop: DragPropItem) {
    warmCorrectChime()
    const beat = currentBeat.value
    if (!beat || beat.type !== 'prop-drag' || solvedBeats.value.has(beat.id)) return
    if (selectedPropId.value === prop.id) {
      selectedPropId.value = ''
      return
    }
    selectedPropId.value = prop.id
    playTileTap(1)
    speakCue(prop.word, prop.label)
  }

  function clientToArtPct(clientX: number, clientY: number): { x: number; y: number } | null {
    if (!artContainerEl) return null
    const rect = artContainerEl.getBoundingClientRect()
    if (rect.width <= 10 || rect.height <= 10) return null
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    }
  }

  function onPropDragMove(prop: DragPropItem, clientX: number, clientY: number) {
    const beat = currentBeat.value
    if (!beat || beat.type !== 'prop-drag' || solvedBeats.value.has(beat.id)) return
    draggingProp.value = { prop, x: clientX, y: clientY }
    const pct = clientToArtPct(clientX, clientY)
    if (!pct) {
      hoveringTarget.value = false
      return
    }
    hoveringTarget.value = isPointInTarget(
      pct.x,
      pct.y,
      beat.targetX,
      beat.targetY,
      beat.targetR ?? 12,
      6,
    )
  }

  function onPropDragEnd(prop: DragPropItem, clientX: number, clientY: number) {
    const beat = currentBeat.value
    draggingProp.value = null
    const wasOverTarget = hoveringTarget.value
    hoveringTarget.value = false
    if (!beat || beat.type !== 'prop-drag' || solvedBeats.value.has(beat.id)) return

    if (wasOverTarget) {
      evaluatePropDrop(beat, prop)
      return
    }
    const pct = clientToArtPct(clientX, clientY)
    if (
      pct &&
      isPointInTarget(pct.x, pct.y, beat.targetX, beat.targetY, beat.targetR ?? 12, 6)
    ) {
      evaluatePropDrop(beat, prop)
    }
  }

  function onTapArtTarget() {
    warmCorrectChime()
    const beat = currentBeat.value
    if (!beat || solvedBeats.value.has(beat.id)) return

    if (beat.type === 'prop-drag') {
      const chosen = beat.props.find((p) => p.id === selectedPropId.value)
      if (chosen) {
        evaluatePropDrop(beat, chosen)
      } else {
        playTileTap(0)
        opts.onInterruptSpeech()
      }
      return
    }

    if (beat.type === 'magic-taps') {
      const prev = tapCounts.value[beat.id] ?? 0
      const nextCount = Math.min(beat.taps, prev + 1)
      tapCounts.value = { ...tapCounts.value, [beat.id]: nextCount }
      playTileTap(nextCount - 1)
      if (nextCount >= beat.taps) {
        markBeatSolved(beat.id, beat.successLine || pickPraiseLine(), beat.word)
        window.setTimeout(() => {
          speakCue(beat.word, beat.successLine)
        }, 150)
      } else if (beat.word) {
        speakCue(beat.word)
      }
    }
  }

  function onTapMagicSpellTile(tile: MagicSpellTile) {
    warmCorrectChime()
    const beat = currentBeat.value
    const spell = currentSpellData.value
    if (!beat || beat.type !== 'magic-spell' || !spell || solvedBeats.value.has(beat.id)) return

    const currentPlaced = spellPlaced.value[beat.id] ?? []
    if (currentPlaced.some((t) => t.id === tile.id)) return

    const expected = spell.slots[currentPlaced.length]
    if (tile.grapheme === expected) {
      const nextPlaced = [...currentPlaced, tile]
      spellPlaced.value = { ...spellPlaced.value, [beat.id]: nextPlaced }
      playTileTap(nextPlaced.length - 1)
      if (nextPlaced.length >= spell.slots.length) {
        markBeatSolved(beat.id, beat.successLine || `${beat.word}!`, beat.word)
        window.setTimeout(() => {
          speakCue(beat.word, beat.successLine || beat.word)
        }, 160)
      }
      return
    }
    recordWordMiss(beat.word)
    playWrongWood()
    triggerShake(tile.id)
  }

  function clearBubbleTimer() {
    if (!bubbleTimer) return
    window.clearTimeout(bubbleTimer)
    bubbleTimer = 0
  }

  function resetStorySession() {
    clearBubbleTimer()
    stopInteractionAudio()
    discoveredHotspots.value = new Set()
    activeBubbleHotspotId.value = ''
    solvedBeats.value = new Set()
    beatReactions.value = {}
    pickedOptionIds.value = {}
    tapCounts.value = {}
    spellPlaced.value = {}
    shakingId.value = ''
    selectedPropId.value = ''
    draggingProp.value = null
    hoveringTarget.value = false
    justSolvedPageId.value = ''
  }

  watch(
    () => opts.pageId.value,
    () => {
      clearBubbleTimer()
      activeBubbleHotspotId.value = ''
      selectedPropId.value = ''
      draggingProp.value = null
      hoveringTarget.value = false
      justSolvedPageId.value = ''
      stopInteractionAudio()
    },
  )

  watch(
    () => [opts.storyId.value, opts.storyHasInteractive.value] as const,
    async ([id, flagged]) => {
      resetStorySession()
      manifest.value = null
      if (!id || !flagged) return
      const loaded = await fetchManifest(id)
      if (opts.storyId.value === id) {
        manifest.value = loaded
      }
    },
    { immediate: true },
  )

  onUnmounted(() => {
    stopInteractionAudio()
    if (bubbleTimer) window.clearTimeout(bubbleTimer)
    if (shakeTimer) window.clearTimeout(shakeTimer)
  })

  return {
    hasInteractions,
    currentInteraction,
    currentBeat,
    currentBeatSolved,
    currentReaction,
    currentSpellData,
    activeBubbleHotspotId,
    pickedOptionIds,
    tapCounts,
    spellPlaced,
    shakingId,
    selectedPropId,
    draggingProp,
    hoveringTarget,
    burstTick,
    burstText,
    justSolvedPageId,
    setArtElement,
    isHotspotDiscovered,
    onTapHotspot,
    onPickChoice,
    onSelectProp,
    onPropDragMove,
    onPropDragEnd,
    onTapArtTarget,
    onTapMagicSpellTile,
    resetStorySession,
  }
}
