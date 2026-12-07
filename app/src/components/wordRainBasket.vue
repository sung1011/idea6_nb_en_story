<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import hashes from 'virtual:media-manifest'
import CorrectBurst from '@/components/correctBurst.vue'
import GameWinBanner from '@/components/gameWinBanner.vue'
import type { LearnItem, Story } from '@/types/story'
import { playCorrectChime, playWrongWood, warmCorrectChime } from '@/utils/correctChime'
import { recordGameWin, recordWordHit, recordWordMiss } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { pickPraiseLine } from '@/utils/praiseLine'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'
import { collectWordCards } from '@/utils/wordMatchGarden'
import {
  BASKET_BOTTOM_MARGIN,
  RAIN_ADVANCE_MS,
  beginRainTarget,
  createRainSim,
  makeRainRound,
  rainLook,
  rainMetrics,
  setBasketGoal,
  stepRain,
  syncRainStage,
  type RainCard,
  type RainDrop,
  type RainEvent,
  type RainMetrics,
  type RainSim,
} from '@/utils/wordRainBasket'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

type Phase = 'play' | 'done'

const error = ref('')
const loading = ref(true)
const pool = ref<LearnItem[]>([])
const questions = ref<RainCard[]>([])
const questionIndex = ref(0)
const phase = ref<Phase>('play')
const drops = ref<RainDrop[]>([])
const burstTick = ref(0)
const praise = ref('')
const mistakes = ref(0)
const earnedStars = ref(3)
const basketX = ref(0)
const tilt = ref(0)
const bob = ref(0)
const dragging = ref(false)
const box = ref<RainMetrics | null>(null)
const stageRef = ref<HTMLElement | null>(null)

let audio: HTMLAudioElement | null = null
let uttering: SpeechSynthesisUtterance | null = null
let advanceTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let pointerId: number | null = null
let sim: RainSim | null = null
let metrics: RainMetrics | null = null
let raf = 0
let lastStamp = 0
let reduceMotion = false
let mounted = true
let needsSpawn = false
let stopMotionWatch = () => {}
const keys = { left: false, right: false }

const current = computed(() => questions.value[questionIndex.value] ?? null)
const total = computed(() => questions.value.length)
const targetWord = computed(() => current.value?.word ?? '')
const progressLabel = computed(() => {
  if (!total.value) return ''
  return `${Math.min(total.value, questionIndex.value + 1)} / ${total.value}`
})
const stageBg = computed(() => mediaUrl('games/word-rain-basket/img/bg.webp'))
const stageStyle = computed(() => {
  const src = stageBg.value
  return src ? { backgroundImage: `url("${src}")` } : {}
})
const pipKinds = ['apple', 'blossom', 'berry', 'butter'] as const

function pipKind(index: number) {
  return pipKinds[(index - 1) % pipKinds.length] ?? 'apple'
}

function berryLit(index: number) {
  return phase.value === 'done' || index <= questionIndex.value
}

function storiesUrl(file: string) {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function stopAudio() {
  if (audio) {
    audio.pause()
    audio = null
  }
  resetSystemTts()
  uttering = null
}

function speakFallback(word: string) {
  if (!mounted || !window.speechSynthesis) return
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
  if (advanceTimer) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
}

function publish() {
  if (!sim) return
  drops.value = sim.drops.map((drop) => ({ ...drop }))
  basketX.value = sim.basketX
  tilt.value = sim.tilt
  bob.value = sim.bob
}

function syncStageSize() {
  const el = stageRef.value
  if (!el) return
  const next = rainMetrics(el.clientWidth || 0, el.clientHeight || 0)
  if (sim && metrics && metrics.width > 40 && next.width > 40) syncRainStage(sim, metrics, next)
  metrics = next
  box.value = next
  const card = current.value
  if (needsSpawn && sim && card && next.width > 40 && phase.value === 'play') {
    beginRainTarget(sim, card, next)
    needsSpawn = false
  }
  publish()
}

function beginQuestion() {
  clearTimers()
  const card = current.value
  phase.value = 'play'
  if (!card || !sim) return
  if (metrics && metrics.width > 40) {
    beginRainTarget(sim, card, metrics)
    needsSpawn = false
  } else {
    needsSpawn = true
  }
  publish()
  playWordAudio(card.word)
}

function dealRound() {
  clearTimers()
  stopAudio()
  const round = makeRainRound(pool.value)
  if (!round.length) {
    error.value = 'Need at least 1 word card to play.'
    return
  }
  questions.value = round
  questionIndex.value = 0
  mistakes.value = 0
  earnedStars.value = 3
  burstTick.value = 0
  praise.value = ''
  sim = createRainSim(
    pool.value.map((item) => ({ word: item.word, image: item.image || '' })),
  )
  beginQuestion()
}

function goNext() {
  if (questionIndex.value + 1 < questions.value.length) {
    questionIndex.value += 1
    beginQuestion()
    return
  }
  earnedStars.value = mistakes.value <= 1 ? 3 : mistakes.value <= 3 ? 2 : 1
  recordGameWin(props.storyId, 'word-rain-basket', earnedStars.value)
  phase.value = 'done'
  stopAudio()
  publish()
}

function replay() {
  if (phase.value === 'done' || !targetWord.value) return
  playWordAudio(targetWord.value)
}

function onRainEvent(event: RainEvent) {
  if (!mounted) return
  if (event.type === 'correct') {
    recordWordHit(event.word)
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    if (advanceTimer) clearTimeout(advanceTimer)
    advanceTimer = setTimeout(() => {
      if (mounted) goNext()
    }, RAIN_ADVANCE_MS)
    return
  }
  if (event.type === 'wrong') {
    mistakes.value += 1
    if (targetWord.value) recordWordMiss(targetWord.value)
    playWrongWood()
  }
  if (targetWord.value) playWordAudio(targetWord.value)
}

function loop(now: number) {
  raf = requestAnimationFrame(loop)
  if (!mounted || !sim || !metrics || metrics.width < 40) return
  const dt = lastStamp ? Math.min(0.034, (now - lastStamp) / 1000) : 0.016
  lastStamp = now
  const dir = phase.value === 'done' ? 0 : (keys.right ? 1 : 0) - (keys.left ? 1 : 0)
  const events = stepRain(sim, dt, metrics, reduceMotion, dir)
  publish()
  for (const event of events) onRainEvent(event)
}

function startLoop() {
  if (raf) return
  lastStamp = 0
  raf = requestAnimationFrame(loop)
}

function localX(event: PointerEvent) {
  const el = stageRef.value
  if (!el) return 0
  return event.clientX - el.getBoundingClientRect().left
}

function aimAt(x: number) {
  if (!sim || !metrics || phase.value === 'done') return
  setBasketGoal(sim, x, metrics)
}

function onPointerDown(event: PointerEvent) {
  if (phase.value === 'done' || pointerId !== null) return
  const el = stageRef.value
  if (!el) return
  pointerId = event.pointerId
  dragging.value = true
  warmCorrectChime()
  aimAt(localX(event))
  try {
    el.setPointerCapture(event.pointerId)
  } catch {
    /* already captured */
  }
}

function onPointerMove(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  aimAt(localX(event))
}

function endPointer(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  pointerId = null
  dragging.value = false
  try {
    stageRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* already released */
  }
}

function keyDir(key: string) {
  if (key === 'ArrowLeft' || key === 'a' || key === 'A') return -1
  if (key === 'ArrowRight' || key === 'd' || key === 'D') return 1
  return 0
}

function onKeyDown(event: KeyboardEvent) {
  const dir = keyDir(event.key)
  if (!dir || phase.value === 'done') return
  event.preventDefault()
  warmCorrectChime()
  if (dir < 0) keys.left = true
  else keys.right = true
}

function onKeyUp(event: KeyboardEvent) {
  const dir = keyDir(event.key)
  if (!dir) return
  if (dir < 0) keys.left = false
  else keys.right = false
}

function onBlur() {
  keys.left = false
  keys.right = false
}

function dropStyle(drop: RainDrop) {
  const size = box.value
  return {
    left: `${drop.x}px`,
    top: `${drop.y}px`,
    width: `${size?.cardW ?? 80}px`,
    height: `${size?.assembly ?? 120}px`,
    opacity: String(drop.opacity),
    '--badge': `${size?.badge ?? 60}px`,
    '--scale': String(drop.scale),
    '--spin': `${drop.spin}deg`,
  }
}

function chuteId(id: number) {
  return `rain-chute-${id}`
}

function chuteClip(id: number) {
  return `rain-clip-${id}`
}

onMounted(async () => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  reduceMotion = motion.matches
  const onMotion = () => {
    reduceMotion = motion.matches
  }
  motion.addEventListener('change', onMotion)
  stopMotionWatch = () => motion.removeEventListener('change', onMotion)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  try {
    const response = await fetch(storiesUrl(`${props.storyId}.json`))
    if (!response.ok) throw new Error(`Failed to load story (${response.status})`)
    const story = (await response.json()) as Story
    if (!mounted) return
    const cards = collectWordCards(story)
    if (!cards.length) {
      error.value = 'Need at least 1 word card to play.'
      return
    }
    pool.value = cards
    loading.value = false
    await nextTick()
    if (!mounted) return
    syncStageSize()
    dealRound()
    startLoop()
  } catch (err) {
    if (!mounted) return
    error.value = err instanceof Error ? err.message : 'Failed to load basket'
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
  mounted = false
  keys.left = false
  keys.right = false
  stopMotionWatch()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onBlur)
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  stopAudio()
  clearTimers()
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <section class="rain">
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
        <h1>Word Rain Basket</h1>
        <p class="zh">小篮子接词</p>
      </div>
      <span v-if="total" class="progress" aria-live="polite">
        <span class="tray" aria-hidden="true">
          <span
            v-for="index in total"
            :key="index"
            class="pip"
            :class="[pipKind(index), { lit: berryLit(index) }]"
          ></span>
        </span>
        <span class="count">{{ progressLabel }}</span>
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
          :disabled="phase === 'done' || !targetWord"
          :aria-label="targetWord ? `Replay ${targetWord}` : 'Replay'"
          @click="replay"
        >
          <span class="emoji" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="18" height="18">
              <path
                fill="currentColor"
                d="M10.8 3.2a1 1 0 0 1 1 1v11.6a1 1 0 0 1-1.64.77L5.9 13H3.4A1.6 1.6 0 0 1 1.8 11.4V8.6A1.6 1.6 0 0 1 3.4 7h2.5l4.26-3.57a1 1 0 0 1 .64-.23Zm3.55 2.9a.9.9 0 0 1 1.27.1 6.4 6.4 0 0 1 0 7.6.9.9 0 1 1-1.38-1.15 4.6 4.6 0 0 0 0-5.3.9.9 0 0 1 .11-1.25Z"
              />
            </svg>
          </span>
          <span class="word">{{ targetWord }}</span>
        </button>
      </div>

      <div
        ref="stageRef"
        class="stage"
        :class="{ dragging }"
        :style="stageStyle"
        role="application"
        aria-label="Word rain. Slide the basket left or right to catch the matching word."
        @pointerdown.prevent="onPointerDown"
        @pointermove.prevent="onPointerMove"
        @pointerup="endPointer"
        @pointercancel="endPointer"
        @lostpointercapture="endPointer"
        @contextmenu.prevent
      >
        <div
          v-for="drop in drops"
          :key="drop.id"
          class="drop"
          :style="dropStyle(drop)"
          aria-hidden="true"
        >
          <svg class="fly" viewBox="0 0 100 84">
            <defs>
              <linearGradient :id="chuteId(drop.id)" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#fffef8" />
                <stop offset="0.2" :stop-color="rainLook(drop.look).canopy" />
                <stop offset="1" :stop-color="rainLook(drop.look).shade" />
              </linearGradient>
              <clipPath :id="chuteClip(drop.id)">
                <path
                  v-if="rainLook(drop.look).balloon"
                  d="M50 4 C76 4 94 24 91 46 C88 64 72 72 50 74 C28 72 12 64 9 46 C6 24 24 4 50 4Z"
                />
                <path
                  v-else
                  d="M7 50 C7 16 26 3 50 3 C74 3 93 16 93 50 C78 37 64 46 50 50 C36 46 22 37 7 50Z"
                />
              </clipPath>
            </defs>
            <template v-if="rainLook(drop.look).balloon">
              <path
                d="M32 70 L46 82 M68 70 L54 82 M50 74 L50 82"
                :stroke="rainLook(drop.look).string"
                stroke-width="1.15"
                fill="none"
                stroke-linecap="round"
              />
              <g :clip-path="`url(#${chuteClip(drop.id)})`">
                <rect x="0" y="0" width="100" height="80" :fill="`url(#${chuteId(drop.id)})`" />
                <rect x="18" y="0" width="9" height="80" :fill="rainLook(drop.look).shade" />
                <rect x="36" y="0" width="8" height="80" fill="#fffaf2" opacity="0.78" />
                <rect x="54" y="0" width="9" height="80" :fill="rainLook(drop.look).shade" opacity="0.82" />
                <rect x="72" y="0" width="8" height="80" fill="#fffaf2" opacity="0.58" />
                <ellipse cx="34" cy="16" rx="16" ry="8" fill="#ffffff" opacity="0.72" />
                <rect x="0" y="54" width="100" height="24" fill="#6e4416" opacity="0.12" />
              </g>
              <path
                d="M50 4 C76 4 94 24 91 46 C88 64 72 72 50 74 C28 72 12 64 9 46 C6 24 24 4 50 4Z"
                fill="none"
                :stroke="rainLook(drop.look).shade"
                stroke-width="1.7"
              />
            </template>
            <template v-else>
              <path
                d="M20 48 L46 82 M50 50 L50 82 M80 48 L54 82"
                :stroke="rainLook(drop.look).string"
                stroke-width="1.15"
                fill="none"
                stroke-linecap="round"
              />
              <g :clip-path="`url(#${chuteClip(drop.id)})`">
                <rect x="0" y="0" width="100" height="58" :fill="`url(#${chuteId(drop.id)})`" />
                <rect x="16" y="0" width="8" height="58" :fill="rainLook(drop.look).shade" opacity="0.92" />
                <rect x="32" y="0" width="7" height="58" fill="#fffaf2" opacity="0.8" />
                <rect x="48" y="0" width="8" height="58" :fill="rainLook(drop.look).shade" opacity="0.7" />
                <rect x="64" y="0" width="7" height="58" fill="#fffaf2" opacity="0.62" />
                <rect x="78" y="0" width="8" height="58" :fill="rainLook(drop.look).shade" opacity="0.5" />
                <ellipse cx="34" cy="16" rx="16" ry="7" fill="#ffffff" opacity="0.7" />
              </g>
              <path
                d="M7 50 C7 16 26 3 50 3 C74 3 93 16 93 50 C78 37 64 46 50 50 C36 46 22 37 7 50Z"
                fill="none"
                :stroke="rainLook(drop.look).shade"
                stroke-width="1.6"
              />
              <path
                d="M16 46 C28 39 38 43 50 48 C62 43 72 39 84 46"
                fill="none"
                stroke="#ffffff"
                stroke-width="1.3"
                opacity="0.55"
              />
            </template>
          </svg>
          <div class="badge" :style="{ '--accent': rainLook(drop.look).shade }">
            <img :src="mediaUrl(drop.image)" alt="" draggable="false" />
          </div>
        </div>

        <div
          v-if="box"
          class="basket"
          :style="{
            left: `${basketX}px`,
            width: `${box.basketW}px`,
            bottom: `${BASKET_BOTTOM_MARGIN}px`,
            transform: `translateX(-50%) translateY(${bob}px) rotate(${tilt}deg)`,
          }"
          aria-hidden="true"
        >
          <svg class="basket-art" viewBox="0 0 120 96">
            <defs>
              <linearGradient id="rain-willow" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#f8e2c2" />
                <stop offset="0.42" stop-color="#e2b06a" />
                <stop offset="1" stop-color="#b8753a" />
              </linearGradient>
              <pattern id="rain-weave" width="10" height="7" patternUnits="userSpaceOnUse">
                <rect width="10" height="7" fill="#e4b56c" />
                <path d="M0 3.5 Q2.5 1.1 5 3.5 T10 3.5" fill="none" stroke="#c4843c" stroke-width="1.4" />
                <path d="M0 7 Q2.5 4.7 5 7 T10 7" fill="none" stroke="#f8e6c4" stroke-width="1.15" />
                <path d="M1.6 0 V7 M6.6 0 V7" stroke="#8d5524" stroke-width="1.05" opacity="0.62" />
              </pattern>
              <pattern id="rain-gingham" width="8" height="8" patternUnits="userSpaceOnUse">
                <rect width="8" height="8" fill="#fffdf8" />
                <rect width="4" height="4" fill="#e4544a" />
                <rect x="4" y="4" width="4" height="4" fill="#e4544a" />
              </pattern>
              <clipPath id="rain-basket-body">
                <path d="M16 42 H104 L93 91 H27 Z" />
              </clipPath>
            </defs>
            <ellipse cx="60" cy="92.4" rx="38" ry="4.1" fill="rgba(92, 58, 18, 0.28)" />
            <path
              d="M34 41 C34 14 86 14 86 41"
              fill="none"
              stroke="#8d5524"
              stroke-width="8.2"
              stroke-linecap="round"
            />
            <path
              d="M34 41 C34 14 86 14 86 41"
              fill="none"
              stroke="url(#rain-willow)"
              stroke-width="6"
              stroke-linecap="round"
            />
            <path
              d="M40 35 C40 20 48 16 52 20"
              fill="none"
              stroke="#fff6e4"
              stroke-width="2"
              stroke-linecap="round"
              opacity="0.9"
            />
            <g clip-path="url(#rain-basket-body)">
              <rect x="12" y="40" width="96" height="54" fill="url(#rain-weave)" />
              <path d="M20 54 H100 M22 64 H98 M24 74 H96 M26 84 H94" stroke="#f6d7ad" stroke-width="1.25" opacity="0.5" />
              <path
                d="M32 44 C33 70 31 86 30 91 M50 44 C50 72 49 86 49 92 M72 44 C73 72 75 86 76 92 M90 44 C88 70 86 84 88 91"
                stroke="#8d5524"
                stroke-width="1.35"
                fill="none"
                opacity="0.4"
              />
            </g>
            <path
              d="M16 42 H104 L93 91 H27 Z"
              fill="none"
              stroke="#8d5524"
              stroke-width="2.4"
              stroke-linejoin="round"
            />
            <path
              d="M24 44 Q40 56 60 48 Q80 56 96 44 L94 51 Q78 61 60 55 Q42 61 26 51 Z"
              fill="url(#rain-gingham)"
              stroke="#c43c38"
              stroke-width="0.7"
            />
            <ellipse cx="60" cy="38" rx="46" ry="11" fill="#d3924a" />
            <ellipse cx="60" cy="38" rx="46" ry="11" fill="none" stroke="#8d5524" stroke-width="2.6" />
            <ellipse
              cx="60"
              cy="35.2"
              rx="40"
              ry="6.2"
              fill="none"
              stroke="#fff1d4"
              stroke-width="2"
              stroke-dasharray="3.2 2.4"
            />
            <ellipse cx="60" cy="40.4" rx="42" ry="7" fill="none" stroke="#7a4a22" stroke-width="1.5" opacity="0.55" />
            <ellipse cx="60" cy="37" rx="30" ry="5.2" fill="#a86b32" opacity="0.28" />
            <path d="M28 35.5 Q42 31.5 54 35" fill="none" stroke="#fffaf0" stroke-width="1.6" stroke-linecap="round" opacity="0.75" />
          </svg>
        </div>
        <CorrectBurst :tick="burstTick" :text="praise" />
      </div>
      <p class="hint">Slide the basket under the word.</p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Basket full of words!"
        :stars="earnedStars"
        :count="`${total} caught`"
        @play-again="dealRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.rain {
  max-width: 720px;
  margin: 0 auto;
  background: linear-gradient(170deg, #fffaf0 0%, #fef1d6 55%, #f8e5be 100%);
  border: 3px solid #d79c59;
  border-radius: 28px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.85),
    0 16px 32px rgba(120, 74, 24, 0.16);
  padding: 22px 22px 28px;
  color: #5c3518;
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
  font-size: 1.35rem;
  color: #5c3518;
  text-shadow: 0 1px 0 rgba(255, 250, 240, 0.95);
}

.zh {
  margin: 2px 0 0;
  color: #8c5e35;
  font-size: 0.92rem;
}

.back {
  min-height: 44px;
  padding: 0 14px;
  border: 2px solid #c68642;
  border-radius: 999px;
  background: linear-gradient(180deg, #fff8eb 0%, #f5dfb8 100%);
  color: #5c3518;
  font: inherit;
  font-weight: 700;
  box-shadow: 0 3px 0 #b87938;
}

.back:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow: 0 0 0 #b87938;
}

.back:focus-visible,
.listen:focus-visible {
  outline: 2px solid #c45a2a;
  outline-offset: 3px;
}

.back.idle {
  visibility: hidden;
  pointer-events: none;
}

.spacer {
  width: 72px;
}

.progress {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  min-width: 0;
  color: #5c3518;
  font-weight: 800;
  line-height: 1;
}

.tray {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 7px 5px;
  border-radius: 999px;
  background: linear-gradient(180deg, #fff8eb 0%, #f3d7a4 100%);
  border: 2px solid #c68642;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    0 2px 0 #b87938;
}

.pip {
  position: relative;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #f8ecd4;
  box-shadow: inset 0 1px 2px rgba(120, 74, 24, 0.28);
  flex: 0 0 auto;
}

.pip.lit {
  animation: berry-pop 0.42s cubic-bezier(0.2, 1.45, 0.36, 1) both;
}

.pip.apple.lit {
  background: radial-gradient(circle at 34% 30%, #ffd4c8 0%, #ef4d3a 46%, #b4232a 100%);
  box-shadow: 0 1px 0 #8d1c22;
}

.pip.apple.lit::before {
  content: '';
  position: absolute;
  top: -2px;
  left: 6px;
  width: 5px;
  height: 3px;
  background: #3c9a46;
  border-radius: 0 80% 20% 80%;
  transform: rotate(-28deg);
}

.pip.blossom.lit {
  background:
    radial-gradient(circle at 50% 50%, #fff6c2 0 2px, transparent 2.4px),
    radial-gradient(circle at 50% 15%, #ffe9a0 0 3.2px, transparent 3.6px),
    radial-gradient(circle at 85% 38%, #ffd56a 0 3.2px, transparent 3.6px),
    radial-gradient(circle at 72% 82%, #f0b429 0 3.2px, transparent 3.6px),
    radial-gradient(circle at 28% 82%, #ffe08a 0 3.2px, transparent 3.6px),
    radial-gradient(circle at 15% 38%, #ffd56a 0 3.2px, transparent 3.6px);
  box-shadow: none;
}

.pip.berry.lit {
  border-radius: 46% 54% 50% 50%;
  background:
    radial-gradient(circle at 32% 36%, #fff 0 1px, transparent 1.4px),
    radial-gradient(circle at 62% 48%, rgba(255, 255, 255, 0.7) 0 1px, transparent 1.4px),
    radial-gradient(circle at 40% 34%, #ff7b98, #d42558 68%, #8e1638);
  box-shadow: 0 1px 0 #6e1230;
}

.pip.butter.lit {
  background:
    radial-gradient(circle at 50% 50%, #fff8d4 0 2.2px, transparent 2.6px),
    conic-gradient(
      from 12deg,
      #f6c445 0 20deg,
      transparent 20deg 70deg,
      #f0b429 70deg 90deg,
      transparent 90deg 140deg,
      #ffe08a 140deg 160deg,
      transparent 160deg 210deg,
      #f6c445 210deg 230deg,
      transparent 230deg 280deg,
      #f0b429 280deg 300deg,
      transparent 300deg 360deg
    );
  box-shadow: none;
}

.count {
  font-size: 0.68rem;
  color: #8c5e35;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: #8c5e35;
  padding: 28px 8px;
}

.error {
  color: var(--coral);
}

.play {
  position: relative;
}

.prompt {
  display: flex;
  justify-content: center;
  margin: 2px 0 12px;
}

.listen {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: 100%;
  min-height: 54px;
  padding: 6px 18px 12px 8px;
  border: 3px solid #c9813d;
  border-radius: 18px;
  background: linear-gradient(180deg, #ffffff 0%, #fff4dc 100%);
  color: #5c3518;
  font: inherit;
  font-weight: 800;
  font-size: 1.28rem;
  box-shadow:
    0 0 0 2px #e07a4f,
    0 5px 0 #a9672a,
    0 8px 16px rgba(110, 68, 22, 0.18);
  user-select: none;
}

.listen::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 4px;
  height: 6px;
  border-radius: 3px;
  background: repeating-linear-gradient(90deg, #e4544a 0 4px, #fffdf8 4px 8px);
  pointer-events: none;
}

.listen:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow:
    0 0 0 2px #e07a4f,
    0 1px 0 #a9672a,
    0 3px 8px rgba(110, 68, 22, 0.16);
}

.listen:disabled {
  opacity: 0.55;
}

.emoji {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: linear-gradient(180deg, #ffb089 0%, #e86a3c 100%);
  box-shadow:
    0 2px 0 #b84e28,
    inset 0 1px 0 rgba(255, 255, 255, 0.7);
  color: #fff8f2;
  font-size: 1.05rem;
  line-height: 1;
}

.word {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 52vw;
}

.stage {
  position: relative;
  width: min(100%, 540px, calc(70vh * 5 / 6));
  aspect-ratio: 5 / 6;
  min-height: 280px;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 22px;
  border: 3px solid #d59752;
  background-color: #f6e7c4;
  background-size: cover;
  background-position: center bottom;
  background-repeat: no-repeat;
  box-shadow:
    inset 0 0 18px rgba(120, 74, 24, 0.14),
    0 8px 20px rgba(120, 74, 24, 0.16);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: grab;
}

.stage.dragging {
  cursor: grabbing;
}

.drop {
  position: absolute;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  transform: translate(-50%, calc(-100% + var(--badge) / 2)) scale(var(--scale)) rotate(var(--spin));
  transform-origin: center calc(100% - var(--badge) / 2);
  pointer-events: none;
}

.fly {
  display: block;
  width: 92%;
  height: calc(100% - var(--badge));
  flex: 0 0 auto;
}

.badge {
  width: var(--badge);
  height: var(--badge);
  flex: 0 0 auto;
  padding: 3px;
  display: grid;
  place-items: center;
  border: 2.5px solid #e2b874;
  border-radius: 15px;
  background: linear-gradient(180deg, #fffefb 0%, #fff4dc 100%);
  box-shadow:
    inset 0 0 0 1.5px #fff,
    0 0 0 2px var(--accent, #c9813d),
    0 4px 0 rgba(140, 82, 28, 0.32),
    0 8px 16px rgba(110, 68, 22, 0.18);
  overflow: hidden;
}

.badge img {
  width: 100%;
  height: 100%;
  border-radius: 10px;
  object-fit: cover;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
}

.basket {
  position: absolute;
  z-index: 4;
  transform-origin: 50% 92%;
  pointer-events: none;
  filter: drop-shadow(0 7px 5px rgba(80, 52, 16, 0.2));
}

.basket-art {
  display: block;
  width: 100%;
  height: auto;
}

.hint {
  margin: 10px 0 0;
  text-align: center;
  color: #8c5e35;
  font-size: 0.9rem;
}

.tap {
  touch-action: manipulation;
}

@media (max-width: 480px) {
  .rain {
    padding: 16px 12px 20px;
    border-radius: 22px;
  }

  .titles h1 {
    font-size: 1.12rem;
  }

  .listen {
    min-height: 50px;
    font-size: 1.12rem;
  }

  .emoji {
    width: 32px;
    height: 32px;
  }

  .pip {
    width: 11px;
    height: 11px;
  }

  .tray {
    gap: 3px;
    padding: 3px 5px 4px;
  }

  .count {
    font-size: 0.62rem;
  }

  .stage {
    border-radius: 18px;
  }
}

@keyframes berry-pop {
  0% {
    transform: scale(0.35);
  }
  62% {
    transform: scale(1.28);
  }
  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pip.lit {
    animation: none;
  }

  .back:active:not(:disabled) {
    transform: none;
    box-shadow: 0 3px 0 #b87938;
  }

  .listen:active:not(:disabled) {
    transform: none;
    box-shadow:
      0 0 0 2px #e07a4f,
      0 5px 0 #a9672a,
      0 8px 16px rgba(110, 68, 22, 0.18);
  }
}
</style>
