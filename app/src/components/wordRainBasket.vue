<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import hashes from 'virtual:media-manifest'
import CorrectBurst from '@/components/correctBurst.vue'
import GameWinBanner from '@/components/gameWinBanner.vue'
import type { LearnItem, Story } from '@/types/story'
import { playCorrectChime, warmCorrectChime } from '@/utils/correctChime'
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
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    if (advanceTimer) clearTimeout(advanceTimer)
    advanceTimer = setTimeout(() => {
      if (mounted) goNext()
    }, RAIN_ADVANCE_MS)
    return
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
      <span v-if="progressLabel" class="progress" aria-live="polite">{{ progressLabel }}</span>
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
          <span class="emoji" aria-hidden="true">🔊</span>
          <span class="word">{{ targetWord }}</span>
        </button>
      </div>

      <div
        ref="stageRef"
        class="stage"
        :class="{ dragging }"
        role="application"
        aria-label="Word rain. Slide the basket left or right to catch the matching word."
        @pointerdown.prevent="onPointerDown"
        @pointermove.prevent="onPointerMove"
        @pointerup="endPointer"
        @pointercancel="endPointer"
        @lostpointercapture="endPointer"
        @contextmenu.prevent
      >
        <span class="cloud one" aria-hidden="true"></span>
        <span class="cloud two" aria-hidden="true"></span>
        <span class="hill near" aria-hidden="true"></span>
        <span class="hill far" aria-hidden="true"></span>

        <div
          v-for="drop in drops"
          :key="drop.id"
          class="drop"
          :style="dropStyle(drop)"
          aria-hidden="true"
        >
          <svg class="fly" viewBox="0 0 100 82">
            <defs>
              <linearGradient :id="chuteId(drop.id)" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" :stop-color="rainLook(drop.look).canopy" />
                <stop offset="1" :stop-color="rainLook(drop.look).shade" />
              </linearGradient>
            </defs>
            <template v-if="rainLook(drop.look).balloon">
              <line
                x1="50"
                y1="36"
                x2="50"
                y2="80"
                :stroke="rainLook(drop.look).string"
                stroke-width="1.6"
              />
              <circle cx="32" cy="28" r="16" :fill="rainLook(drop.look).canopy" />
              <circle cx="68" cy="28" r="16" :fill="rainLook(drop.look).shade" />
              <circle cx="50" cy="20" r="17" :fill="`url(#${chuteId(drop.id)})`" />
              <ellipse cx="43" cy="14" rx="5" ry="3" fill="#ffffff" opacity="0.8" />
            </template>
            <template v-else>
              <path
                :fill="`url(#${chuteId(drop.id)})`"
                d="M6 46 C6 14 26 4 50 4 C74 4 94 14 94 46 C76 34 62 42 50 46 C38 42 24 34 6 46Z"
              />
              <path
                d="M50 8 C50 22 50 34 50 46"
                :stroke="rainLook(drop.look).shade"
                stroke-width="1.5"
                fill="none"
                opacity="0.4"
              />
              <path
                d="M18 44 L50 80 M50 46 L50 80 M82 44 L50 80"
                :stroke="rainLook(drop.look).string"
                stroke-width="1.6"
                fill="none"
              />
              <ellipse cx="34" cy="20" rx="9" ry="4.5" fill="#ffffff" opacity="0.55" />
            </template>
          </svg>
          <div class="badge" :style="{ borderColor: rainLook(drop.look).shade }">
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
            <path
              d="M36 40 C36 14 84 14 84 40"
              fill="none"
              stroke="#c9843a"
              stroke-width="6"
              stroke-linecap="round"
            />
            <path
              d="M38 36 C38 18 46 14 50 18"
              fill="none"
              stroke="#f6d7ad"
              stroke-width="2.2"
              stroke-linecap="round"
            />
            <path d="M16 40 H104 L94 92 H26 Z" fill="#e8b56a" />
            <path
              d="M16 40 H104 L94 92 H26 Z"
              fill="none"
              stroke="#a86b32"
              stroke-width="3"
              stroke-linejoin="round"
            />
            <path
              d="M20 54 H100 M22 66 H98 M24 78 H96"
              stroke="#c9843a"
              stroke-width="2"
              opacity="0.55"
            />
            <path
              d="M38 42 L34 90 M60 42 L60 92 M82 42 L86 90"
              stroke="#f8e2c0"
              stroke-width="2.2"
              opacity="0.75"
            />
            <ellipse cx="60" cy="38" rx="46" ry="11" fill="#f3d09a" stroke="#a86b32" stroke-width="3" />
            <ellipse cx="60" cy="36" rx="34" ry="6" fill="#d08940" opacity="0.35" />
            <ellipse cx="48" cy="34" rx="10" ry="3" fill="#ffffff" opacity="0.35" />
          </svg>
        </div>
        <CorrectBurst :tick="burstTick" :text="praise" />
      </div>
      <p class="hint">Slide the basket under the word.</p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Basket full of words!"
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
  background: var(--paper);
  border-radius: 28px;
  box-shadow: var(--shadow);
  padding: 22px 22px 28px;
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
}

.zh {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 0.92rem;
}

.back {
  min-height: 44px;
  padding: 0 14px;
  border: 2px solid var(--outline);
  border-radius: 999px;
  background: rgba(31, 138, 128, 0.14);
  color: var(--teal-dark);
  font: inherit;
  font-weight: 700;
}

.back.idle {
  visibility: hidden;
  pointer-events: none;
}

.spacer {
  width: 72px;
}

.progress {
  min-width: 72px;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(31, 138, 128, 0.14);
  color: var(--teal-dark);
  font-weight: 800;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: var(--muted);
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
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-height: 54px;
  padding: 6px 18px 6px 12px;
  border: 3px solid var(--outline);
  border-radius: 999px;
  background: #fffdf7;
  color: var(--ink);
  font: inherit;
  font-weight: 800;
  font-size: 1.28rem;
  box-shadow: 0 5px 0 rgba(47, 63, 59, 0.12);
  user-select: none;
}

.listen:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 3px 0 rgba(47, 63, 59, 0.12);
}

.listen:disabled {
  opacity: 0.55;
}

.emoji {
  font-size: 1.35rem;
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
  background:
    radial-gradient(circle at 14% 16%, rgba(255, 255, 255, 0.78), transparent 22%),
    radial-gradient(circle at 84% 8%, rgba(255, 228, 170, 0.75), transparent 18%),
    linear-gradient(#b7e3fb 0%, #e7f6ff 40%, #e7f6d4 72%, #b7e39a 100%);
  box-shadow: inset 0 0 0 3px rgba(47, 63, 59, 0.12);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: grab;
}

.stage.dragging {
  cursor: grabbing;
}

.cloud {
  position: absolute;
  z-index: 0;
  height: 22px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  pointer-events: none;
}

.cloud::before,
.cloud::after {
  content: '';
  position: absolute;
  background: rgba(255, 255, 255, 0.92);
  border-radius: 50%;
}

.cloud.one {
  top: 8%;
  left: 8%;
  width: 78px;
}

.cloud.one::before {
  width: 28px;
  height: 28px;
  left: 12px;
  top: -14px;
}

.cloud.one::after {
  width: 22px;
  height: 22px;
  left: 36px;
  top: -10px;
}

.cloud.two {
  top: 5%;
  right: 12%;
  width: 54px;
}

.cloud.two::before {
  width: 20px;
  height: 20px;
  left: 10px;
  top: -10px;
}

.hill {
  position: absolute;
  z-index: 1;
  pointer-events: none;
  border-radius: 50%;
}

.hill.near {
  left: -18%;
  bottom: -10%;
  width: 68%;
  height: 24%;
  background: #c6eba8;
}

.hill.far {
  right: -22%;
  bottom: -14%;
  width: 78%;
  height: 26%;
  background: #9ed684;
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
  display: grid;
  place-items: center;
  border: 3px solid #fff;
  border-radius: 18px;
  background: #fffdf8;
  box-shadow:
    0 8px 0 rgba(47, 63, 59, 0.06),
    0 10px 16px rgba(70, 100, 70, 0.16);
  overflow: hidden;
}

.badge img {
  width: 84%;
  height: 84%;
  object-fit: contain;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
}

.basket {
  position: absolute;
  z-index: 4;
  transform-origin: 50% 92%;
  pointer-events: none;
  filter: drop-shadow(0 8px 0 rgba(80, 110, 60, 0.12));
}

.basket-art {
  display: block;
  width: 100%;
  height: auto;
}

.hint {
  margin: 10px 0 0;
  text-align: center;
  color: var(--muted);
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

  .stage {
    border-radius: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .listen:active:not(:disabled) {
    transform: none;
  }
}
</style>
