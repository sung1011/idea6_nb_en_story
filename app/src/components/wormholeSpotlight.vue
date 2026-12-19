<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import hashes from 'virtual:media-manifest'
import CorrectBurst from '@/components/correctBurst.vue'
import GameWinBanner from '@/components/gameWinBanner.vue'
import type { LearnItem } from '@/types/story'
import { playCorrectChime, playWrongWood } from '@/utils/correctChime'
import { recordGameWin, recordWordHit, recordWordMiss, useWordOnlyMode } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { loadStoryWordPool } from '@/utils/storyWordPool'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'
import { pickPraiseLine } from '@/utils/praiseLine'
import {
  SPOTLIGHT_MIN_WORDS,
  makeSpotlightRound,
  type SpotlightQuestion,
} from '@/utils/wormholeSpotlight'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

type Phase = 'play' | 'correct' | 'done'

const TAP_SLOP = 12

const error = ref('')
const loading = ref(true)
const storyTitle = ref('')
const pool = ref<LearnItem[]>([])
const questions = ref<SpotlightQuestion[]>([])
const questionIndex = ref(0)
const phase = ref<Phase>('play')
const shakingWord = ref('')
const burstTick = ref(0)
const praise = ref('')
const spot = ref({ x: 0.5, y: 0.42 })
const stageW = ref(320)
const stageH = ref(240)
const dragging = ref(false)
const itemMisses = ref(0)
const mistakes = ref(0)
const earnedStars = ref(3)

const stageRef = ref<HTMLElement | null>(null)
const stageBg = computed(() => mediaUrl('games/wormhole-spotlight/img/bg.webp'))

let audio: HTMLAudioElement | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null
let advanceTimer: ReturnType<typeof setTimeout> | null = null
let uttering: SpeechSynthesisUtterance | null = null
let resizeObserver: ResizeObserver | null = null
let pointerId: number | null = null
let startClient = { x: 0, y: 0 }
let startSpot = { x: 0.5, y: 0.42 }
let moved = false

const current = computed(() => questions.value[questionIndex.value] ?? null)
const total = computed(() => questions.value.length || 6)
const questionLabel = computed(() => `${Math.min(total.value, questionIndex.value + 1)} / ${total.value}`)
const radius = computed(() => Math.round(Math.max(76, Math.min(stageW.value, stageH.value) * 0.23)))

const stageVars = computed(() => {
  const src = stageBg.value
  return {
    '--spot-x': `${spot.value.x * 100}%`,
    '--spot-y': `${spot.value.y * 100}%`,
    '--spot-r': `${radius.value}px`,
    ...(src ? { backgroundImage: `url("${src}")` } : {}),
  }
})

const veilStyle = computed(() => {
  const r = radius.value
  const inner = Math.max(0, r - 12)
  const outer = r + 20
  const mask = `radial-gradient(circle at ${spot.value.x * 100}% ${spot.value.y * 100}%, transparent ${inner}px, rgba(0, 0, 0, 0.52) ${r}px, #000 ${outer}px)`
  return {
    WebkitMaskImage: mask,
    maskImage: mask,
  }
})

const { wordOnly } = useWordOnlyMode()

function stopAudio() {
  if (audio) {
    audio.pause()
    audio = null
  }
  resetSystemTts()
  uttering = null
}

function speakFallback(word: string) {
  if (!window.speechSynthesis) return
  const utter = new SpeechSynthesisUtterance(word)
  utter.lang = 'en-US'
  utter.rate = 1
  utter.pitch = 1
  uttering = utter
  speakSystemTts(utter, () => uttering === utter)
}

function playWordAudio(word: string) {
  stopAudio()
  const key = word.trim().toLowerCase()
  if (!key) return
  const file = `games/wormhole-orchard/audio/${key}.mp3`
  if (!hashes[file]) {
    speakFallback(key)
    return
  }
  const src = mediaUrl(file)
  if (!src) {
    speakFallback(key)
    return
  }
  const el = new Audio(src)
  audio = el
  void el.play().catch(() => {
    if (audio === el) speakFallback(key)
  })
}

function clearTimers() {
  if (shakeTimer) {
    clearTimeout(shakeTimer)
    shakeTimer = null
  }
  if (advanceTimer) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function syncStageSize() {
  const el = stageRef.value
  if (!el) return
  stageW.value = el.clientWidth || 320
  stageH.value = el.clientHeight || 240
}

function resetSpot() {
  spot.value = { x: 0.5, y: 0.42 }
}

function enterQuestion() {
  resetSpot()
  shakingWord.value = ''
  itemMisses.value = 0
  burstTick.value = 0
  const word = current.value?.target
  if (word) playWordAudio(word)
}

function dealRound() {
  clearTimers()
  stopAudio()
  shakingWord.value = ''
  itemMisses.value = 0
  mistakes.value = 0
  earnedStars.value = 3
  burstTick.value = 0
  praise.value = ''
  questions.value = makeSpotlightRound(pool.value)
  questionIndex.value = 0
  phase.value = 'play'
  void nextTick(() => {
    syncStageSize()
    enterQuestion()
  })
}

function replay() {
  const word = current.value?.target
  if (!word || phase.value === 'done') return
  playWordAudio(word)
}

function goNext() {
  if (questionIndex.value + 1 < questions.value.length) {
    questionIndex.value += 1
    phase.value = 'play'
    enterQuestion()
    return
  }
  earnedStars.value = mistakes.value <= 1 ? 3 : mistakes.value <= 3 ? 2 : 1
  recordGameWin(props.storyId, 'wormhole-spotlight', earnedStars.value)
  phase.value = 'done'
}

function pickCard(word: string) {
  if (phase.value !== 'play' || !current.value) return
  if (word.toLowerCase() === current.value.target.toLowerCase()) {
    shakingWord.value = ''
    recordWordHit(current.value.target)
    phase.value = 'correct'
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    advanceTimer = setTimeout(() => goNext(), 720)
    return
  }
  recordWordMiss(current.value.target)
  itemMisses.value += 1
  mistakes.value += 1
  playWrongWood()
  if (itemMisses.value >= 2) playWordAudio(current.value.target)
  shakingWord.value = word
  if (shakeTimer) clearTimeout(shakeTimer)
  shakeTimer = setTimeout(() => {
    shakingWord.value = ''
  }, 420)
}

function pointInSpot(clientX: number, clientY: number) {
  const el = stageRef.value
  if (!el) return false
  const box = el.getBoundingClientRect()
  const px = clientX - box.left
  const py = clientY - box.top
  const cx = spot.value.x * box.width
  const cy = spot.value.y * box.height
  return Math.hypot(px - cx, py - cy) <= radius.value
}

function cardAtPoint(clientX: number, clientY: number) {
  const root = stageRef.value
  if (!root) return ''
  const pics = root.querySelectorAll<HTMLElement>('[data-word]')
  for (const pic of pics) {
    const box = pic.getBoundingClientRect()
    if (clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom) {
      return pic.dataset.word || ''
    }
  }
  return ''
}

function onPointerDown(event: PointerEvent) {
  if (phase.value === 'done' || phase.value === 'correct') return
  const el = stageRef.value
  if (!el) return
  pointerId = event.pointerId
  moved = false
  dragging.value = false
  startClient = { x: event.clientX, y: event.clientY }
  startSpot = { ...spot.value }
  el.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  const dx = event.clientX - startClient.x
  const dy = event.clientY - startClient.y
  if (!moved && Math.hypot(dx, dy) < TAP_SLOP) return
  moved = true
  dragging.value = true
  const w = stageW.value || 1
  const h = stageH.value || 1
  const mX = radius.value / w
  const mY = radius.value / h
  spot.value = {
    x: clamp(startSpot.x + dx / w, mX, 1 - mX),
    y: clamp(startSpot.y + dy / h, mY, 1 - mY),
  }
}

function endPointer(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  const wasMoved = moved
  pointerId = null
  dragging.value = false
  moved = false
  try {
    stageRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* already released */
  }
  if (wasMoved || phase.value !== 'play') return
  if (!pointInSpot(event.clientX, event.clientY)) return
  const word = cardAtPoint(event.clientX, event.clientY)
  if (word) pickCard(word)
}

onMounted(async () => {
  try {
    const loaded = await loadStoryWordPool(props.storyId)
    storyTitle.value = loaded.title || ''
    const cards = loaded.items
    if (cards.length < SPOTLIGHT_MIN_WORDS) {
      error.value = 'Need at least 3 word cards to play.'
      return
    }
    pool.value = cards
    loading.value = false
    await nextTick()
    dealRound()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load spotlight'
  } finally {
    loading.value = false
  }
})

watch(stageRef, (el) => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!el || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => syncStageSize())
  resizeObserver.observe(el)
  syncStageSize()
})

onUnmounted(() => {
  stopAudio()
  clearTimers()
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <section class="spotlight">
    <header class="bar">
      <button
        type="button"
        class="back tap"
        :class="{ idle: phase === 'done' }"
        aria-label="Back to Games"
        :disabled="phase === 'done'"
        :tabindex="phase === 'done' ? -1 : undefined"
        @click="emit('back')"
      >
        ← Back
      </button>
      <div class="titles">
        <h1>Wormhole Spotlight</h1>
        <p class="zh">虫洞探照灯</p>
      </div>
      <span v-if="questions.length" class="progress" aria-live="polite">
        <span class="tray" aria-hidden="true">
          <span
            v-for="idx in questions.length"
            :key="idx"
            class="pip"
            :class="{ lit: phase === 'done' || idx <= questionIndex }"
          />
        </span>
        <span class="count">{{ questionLabel }}</span>
      </span>
      <span v-else class="spacer" aria-hidden="true" />
    </header>

    <p v-if="error" class="status error">{{ error }}</p>
    <p v-else-if="loading" class="status">Loading…</p>

    <div v-else class="play">
      <div class="prompt">
        <button
          type="button"
          class="listen tap"
          aria-label="Listen again"
          title="Listen again"
          :disabled="phase === 'done'"
          @click="replay"
        >
          <span class="medallion" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="18" height="18">
              <path
                fill="currentColor"
                d="M10.8 3.2a1 1 0 0 1 1 1v11.6a1 1 0 0 1-1.64.77L5.9 13H3.4A1.6 1.6 0 0 1 1.8 11.4V8.6A1.6 1.6 0 0 1 3.4 7h2.5l4.26-3.57a1 1 0 0 1 .64-.23Zm3.55 2.9a.9.9 0 0 1 1.27.1 6.4 6.4 0 0 1 0 7.6.9.9 0 1 1-1.38-1.15 4.6 4.6 0 0 0 0-5.3.9.9 0 0 1 .11-1.25Z"
              />
            </svg>
          </span>
          <span class="listen-label">Tap to listen</span>
        </button>
      </div>

      <div
        ref="stageRef"
        class="stage"
        :class="{ dragging }"
        :style="stageVars"
        role="application"
        aria-label="Dark stage with a draggable spotlight. Tap a picture inside the light."
        @pointerdown.prevent="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="endPointer"
        @pointercancel="endPointer"
      >
        <div
          v-for="card in current?.cards || []"
          :key="`${questionIndex}-${card.word}`"
          class="pic"
          :class="{
            shake: shakingWord === card.word,
            correct: phase === 'correct' && card.word === current?.target,
            'hint-glow': itemMisses >= 2 && card.word === current?.target,
          }"
          :data-word="card.word"
          :style="{ left: `${card.left}%`, top: `${card.top}%` }"
        >
          <span v-if="wordOnly" class="word-only-face">{{ card.word }}</span>
          <img v-else :src="mediaUrl(card.image)" :alt="card.word" draggable="false" />
        </div>
        <div class="veil" :style="veilStyle" aria-hidden="true" />
        <div class="beam" aria-hidden="true" />
        <CorrectBurst :tick="burstTick" :text="praise" />
      </div>
      <p class="hint">
        {{
          wordOnly
            ? 'Drag the warm flashlight beam · tap the matching English word inside it'
            : 'Drag the warm flashlight beam · tap the matching picture inside it'
        }}
      </p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Six pictures found in the light."
        :stars="earnedStars"
        :count="questions.length ? `${questions.length} pictures` : ''"
        @play-again="dealRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.spotlight {
  max-width: 740px;
  margin: 0 auto;
  background: linear-gradient(168deg, #182536 0%, #1e3046 56%, #142030 100%);
  border: 3px solid rgba(244, 198, 104, 0.48);
  border-radius: 28px;
  box-shadow:
    inset 0 1px 0 rgba(255, 244, 210, 0.25),
    0 6px 0 #0e1824,
    0 20px 44px rgba(8, 14, 24, 0.42);
  padding: 20px 22px 26px;
  color: #fff8e6;
}

.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.titles {
  flex: 1;
  text-align: center;
  min-width: 0;
}

.titles h1 {
  margin: 0;
  font-size: 1.36rem;
  color: #fff8e6;
  text-shadow: 0 1px 0 rgba(255, 214, 128, 0.35), 0 6px 14px rgba(255, 196, 86, 0.18);
}

.zh {
  margin: 2px 0 0;
  color: #b7c8df;
  font-size: 0.92rem;
  font-weight: 600;
}

.back {
  min-height: 44px;
  padding: 0 15px;
  border: 2px solid rgba(244, 198, 104, 0.5);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.11);
  backdrop-filter: blur(8px);
  color: #fff8e6;
  font: inherit;
  font-weight: 800;
  box-shadow: 0 3px 0 rgba(8, 14, 24, 0.5);
}

.back:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 1px 0 rgba(8, 14, 24, 0.5);
}

.back.idle {
  visibility: hidden;
  pointer-events: none;
}

.play {
  position: relative;
}

.spacer {
  width: 72px;
}

.progress {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  min-width: 0;
  font-weight: 800;
  line-height: 1;
}

.tray {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(12, 20, 32, 0.55);
  border: 1.5px solid rgba(244, 198, 104, 0.42);
}

.pip {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: rgba(183, 200, 223, 0.25);
}

.pip.lit {
  background: radial-gradient(circle at 35% 32%, #fffef4 0%, #ffe078 46%, #eba020 100%);
  box-shadow: 0 0 8px rgba(255, 214, 96, 0.92);
}

.count {
  margin: 0;
  font-size: 0.68rem;
  color: #d6e2f2;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: #d6e2f2;
  padding: 28px 8px;
}

.error {
  color: #ff9b9b;
}

.prompt {
  display: flex;
  justify-content: center;
  margin: 2px 0 12px;
}

.listen {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  padding: 6px 20px 6px 8px;
  border: 3px solid #d9942a;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffdf5 0%, #ffedc0 100%);
  color: #5c3b12;
  font: inherit;
  font-weight: 800;
  font-size: 1.08rem;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 5px 0 #9c6214,
    0 8px 18px rgba(8, 14, 24, 0.4);
  user-select: none;
}

.listen:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow:
    0 1px 0 #9c6214,
    0 3px 8px rgba(8, 14, 24, 0.35);
}

.listen:disabled {
  opacity: 0.55;
}

.medallion {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff8dc 0%, #ffd56a 48%, #dc941c 100%);
  color: #6b3f0e;
  box-shadow:
    0 2px 0 #a86a12,
    inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.stage {
  position: relative;
  overflow: hidden;
  height: min(62vh, 500px);
  min-height: 280px;
  border-radius: 22px;
  border: 3px solid rgba(244, 198, 104, 0.45);
  background-color: #101b2a;
  background-size: cover;
  background-position: center bottom;
  background-repeat: no-repeat;
  box-shadow:
    inset 0 0 28px rgba(6, 10, 18, 0.5),
    0 10px 26px rgba(6, 10, 18, 0.42);
  touch-action: none;
  user-select: none;
  cursor: grab;
}

.stage.dragging {
  cursor: grabbing;
}

.pic {
  position: absolute;
  width: 31%;
  max-width: 168px;
  aspect-ratio: 1;
  padding: 5px;
  border: 3px solid #f5deb0;
  border-radius: 22px;
  overflow: hidden;
  background: linear-gradient(180deg, #fffefb 0%, #f9ebd0 100%);
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.48),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  pointer-events: none;
}

.pic img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 15px;
  pointer-events: none;
}

.pic.shake {
  z-index: 1;
  border-color: var(--coral);
  animation: shake 0.42s ease;
}

.pic.correct {
  z-index: 2;
  border-color: #ffd166;
  animation: pic-glow 0.55s ease;
  box-shadow:
    0 0 0 3px rgba(46, 196, 182, 0.92),
    0 0 22px 6px rgba(255, 209, 102, 0.8);
}

.pic.hint-glow {
  border-color: #ffe285;
  box-shadow:
    0 0 0 3px rgba(255, 224, 120, 0.95),
    0 0 20px 5px rgba(255, 209, 102, 0.72);
}

.veil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: rgba(6, 11, 20, 0.84);
}

.beam {
  position: absolute;
  width: calc(var(--spot-r) * 2);
  height: calc(var(--spot-r) * 2);
  left: var(--spot-x);
  top: var(--spot-y);
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 246, 204, 0.14) 0%, rgba(255, 224, 130, 0.06) 62%, transparent 74%);
  border: 3px solid rgba(255, 232, 162, 0.92);
  box-shadow:
    0 0 0 2px rgba(217, 148, 42, 0.42),
    0 0 28px rgba(255, 226, 144, 0.42),
    inset 0 0 26px rgba(255, 248, 218, 0.24);
  pointer-events: none;
}

.hint {
  margin: 12px 0 0;
  text-align: center;
  color: #b7c8df;
  font-size: 0.9rem;
  font-weight: 600;
}

.tap {
  touch-action: manipulation;
}

@keyframes shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-8px);
  }
  40% {
    transform: translateX(8px);
  }
  60% {
    transform: translateX(-6px);
  }
  80% {
    transform: translateX(6px);
  }
}

@keyframes pic-glow {
  0% {
    transform: scale(1);
  }
  45% {
    transform: scale(1.08);
  }
  100% {
    transform: scale(1);
  }
}

@media (max-width: 480px) {
  .spotlight {
    padding: 16px 12px 20px;
    border-radius: 22px;
  }

  .titles h1 {
    font-size: 1.12rem;
  }

  .stage {
    height: min(58vh, 450px);
    min-height: 260px;
    border-radius: 18px;
  }

  .pic {
    width: 36%;
    border-radius: 18px;
  }

  .pic img {
    border-radius: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pic.shake,
  .pic.correct {
    animation: none;
  }
}
</style>
