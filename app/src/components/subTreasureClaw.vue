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
import {
  CLAW_ADVANCE_MS,
  beginClawTarget,
  clawHolding,
  clawMetrics,
  createClawSim,
  dropClaw,
  makeClawRound,
  stepClaw,
  syncClawStage,
  type BubbleBit,
  type ClawCard,
  type ClawEvent,
  type ClawMetrics,
  type ClawSim,
  type TreasureBody,
} from '@/utils/subTreasureClaw'
import { collectWordCards } from '@/utils/wordMatchGarden'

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
const questions = ref<ClawCard[]>([])
const questionIndex = ref(0)
const phase = ref<Phase>('play')
const treasures = ref<TreasureBody[]>([])
const bits = ref<BubbleBit[]>([])
const burstTick = ref(0)
const praise = ref('')
const caught = ref(0)
const angle = ref(0)
const rope = ref(48)
const holding = ref(false)
const box = ref<ClawMetrics | null>(null)
const stageRef = ref<HTMLElement | null>(null)

let audio: HTMLAudioElement | null = null
let uttering: SpeechSynthesisUtterance | null = null
let advanceTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let sim: ClawSim | null = null
let metrics: ClawMetrics | null = null
let raf = 0
let lastStamp = 0
let reduceMotion = false
let mounted = true
let needsSpawn = false
let stopMotionWatch = () => {}

const current = computed(() => questions.value[questionIndex.value] ?? null)
const total = computed(() => questions.value.length)
const targetWord = computed(() => current.value?.word ?? '')
const stageBg = computed(() => mediaUrl('games/sub-treasure-claw/img/bg.webp'))
const stageStyle = computed(() => {
  const src = stageBg.value
  return src ? { backgroundImage: `url("${src}")` } : {}
})
const progressLabel = computed(() => {
  if (!total.value) return ''
  return `${Math.min(total.value, questionIndex.value + 1)} / ${total.value}`
})
const angleDeg = computed(() => (angle.value * 180) / Math.PI)
const subStyle = computed(() => {
  const size = box.value
  if (!size) return {}
  return {
    left: `${size.pivotX}px`,
    top: `${size.subTop}px`,
    width: `${size.subW}px`,
    height: `${size.subH}px`,
  }
})
const rigStyle = computed(() => {
  const size = box.value
  if (!size) return {}
  return {
    left: `${size.pivotX - 9}px`,
    top: `${size.pivotY}px`,
    height: `${rope.value}px`,
    transform: `rotate(${angleDeg.value}deg)`,
  }
})

function storiesUrl(file: string) {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function pearlLit(index: number) {
  return phase.value === 'done' || index <= caught.value
}

function pearlKind(index: number) {
  return index % 2 === 0 ? 'shell' : 'pearl'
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
  treasures.value = sim.treasures.map((item) => ({ ...item }))
  bits.value = sim.bits.map((bit) => ({ ...bit }))
  angle.value = sim.angle
  rope.value = sim.rope
  holding.value = clawHolding(sim)
}

function syncStageSize() {
  const el = stageRef.value
  if (!el) return
  const next = clawMetrics(el.clientWidth || 0, el.clientHeight || 0)
  if (sim && metrics && metrics.width > 40 && next.width > 40) syncClawStage(sim, metrics, next)
  metrics = next
  box.value = next
  const card = current.value
  if (needsSpawn && sim && card && next.width > 40 && phase.value === 'play') {
    beginClawTarget(sim, card, next)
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
    beginClawTarget(sim, card, metrics)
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
  const round = makeClawRound(pool.value)
  if (!round.length) {
    error.value = 'Need at least 1 word card to play.'
    return
  }
  questions.value = round
  questionIndex.value = 0
  caught.value = 0
  burstTick.value = 0
  praise.value = ''
  phase.value = 'play'
  sim = createClawSim(pool.value.map((item) => ({ word: item.word, image: item.image || '' })))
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

function onClawEvent(event: ClawEvent) {
  if (!mounted || phase.value === 'done') return
  if (event.type === 'correct') {
    caught.value += 1
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    if (advanceTimer) clearTimeout(advanceTimer)
    advanceTimer = setTimeout(() => {
      if (mounted) goNext()
    }, CLAW_ADVANCE_MS)
    return
  }
  if (targetWord.value) playWordAudio(targetWord.value)
}

function loop(now: number) {
  raf = requestAnimationFrame(loop)
  if (!mounted || !sim || !metrics || metrics.width < 40) return
  const dt = lastStamp ? Math.min(0.034, (now - lastStamp) / 1000) : 0.016
  lastStamp = now
  const events = stepClaw(sim, dt, metrics, reduceMotion)
  publish()
  if (phase.value === 'done') return
  for (const event of events) onClawEvent(event)
}

function startLoop() {
  if (raf) return
  lastStamp = 0
  raf = requestAnimationFrame(loop)
}

function tryDrop() {
  if (phase.value === 'done' || !sim) return
  warmCorrectChime()
  dropClaw(sim)
}

function onPointerDown() {
  tryDrop()
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== ' ' && event.key !== 'Enter') return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('button')) return
  if (phase.value === 'done') return
  event.preventDefault()
  tryDrop()
}

function treasureStyle(item: TreasureBody) {
  const size = item.r * 2
  return {
    left: `${item.x}px`,
    top: `${item.y}px`,
    width: `${size}px`,
    height: `${size}px`,
    opacity: String(item.opacity),
    zIndex: item.mode === 'held' || item.mode === 'return' ? '6' : '3',
    '--scale': String(item.scale),
    '--spin': `${item.spin}deg`,
  }
}

function bitStyle(bit: BubbleBit) {
  const size = bit.r * 2
  return {
    left: `${bit.x}px`,
    top: `${bit.y}px`,
    width: `${size}px`,
    height: `${size}px`,
    opacity: String(Math.max(0, bit.life / bit.max)),
  }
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
    error.value = err instanceof Error ? err.message : 'Failed to load submarine'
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
  stopMotionWatch()
  window.removeEventListener('keydown', onKeyDown)
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  stopAudio()
  clearTimers()
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <section class="sub">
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
        <h1>Submarine Treasure</h1>
        <p class="zh">海底寻宝潜艇</p>
      </div>
      <span v-if="total" class="progress" aria-live="polite">
        <span class="tray" aria-hidden="true">
          <span
            v-for="index in total"
            :key="index"
            class="pip"
            :class="[pearlKind(index), { lit: pearlLit(index) }]"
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
        :style="stageStyle"
        role="application"
        aria-label="Submarine stage. Tap to drop the claw on the matching treasure."
        @pointerdown.prevent="onPointerDown"
        @contextmenu.prevent
      >
        <span class="drift one" aria-hidden="true"></span>
        <span class="drift two" aria-hidden="true"></span>
        <span class="drift three" aria-hidden="true"></span>
        <span class="drift four" aria-hidden="true"></span>

        <div
          v-for="item in treasures"
          :key="item.id"
          class="treasure"
          :class="[item.kind, item.mode]"
          :style="treasureStyle(item)"
        >
          <span class="frame">
            <img :src="mediaUrl(item.image)" alt="" draggable="false" />
          </span>
        </div>

        <span
          v-for="(bit, index) in bits"
          :key="`bit-${index}`"
          class="bit"
          :style="bitStyle(bit)"
          aria-hidden="true"
        ></span>

        <div v-if="box" class="boat" :style="subStyle" aria-hidden="true">
          <svg class="boat-art" viewBox="0 0 220 128">
            <defs>
              <linearGradient id="claw-hull" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#fff09c" />
                <stop offset="0.45" stop-color="#ffca3a" />
                <stop offset="1" stop-color="#de8f14" />
              </linearGradient>
              <linearGradient id="claw-tower" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#ffe78c" />
                <stop offset="1" stop-color="#dc9818" />
              </linearGradient>
              <radialGradient id="claw-glass" cx="38%" cy="34%" r="68%">
                <stop offset="0" stop-color="#f7fdff" />
                <stop offset="0.48" stop-color="#89e0ec" />
                <stop offset="1" stop-color="#186874" />
              </radialGradient>
            </defs>
            <ellipse cx="108" cy="118" rx="64" ry="7" fill="rgba(10, 44, 54, 0.24)" />
            <g transform="translate(188 83)">
              <ellipse rx="14" ry="5" fill="#f6da8c" stroke="#6e4312" stroke-width="2.4" transform="rotate(-32)" />
              <ellipse rx="14" ry="5" fill="#e6b652" stroke="#6e4312" stroke-width="2.4" transform="rotate(58)" />
              <circle r="5.8" fill="#fff3c6" stroke="#6e4312" stroke-width="2.4" />
            </g>
            <path d="M84 56 C84 34 132 34 132 56 V66 H84 Z" fill="url(#claw-tower)" stroke="#6e4312" stroke-width="3.4" stroke-linejoin="round" />
            <rect x="102" y="21" width="11" height="20" rx="5" fill="#e2a01e" stroke="#6e4312" stroke-width="2.6" />
            <circle cx="107.5" cy="19" r="6.8" fill="#fff0a6" stroke="#6e4312" stroke-width="2.6" />
            <ellipse cx="104" cy="82" rx="86" ry="34" fill="url(#claw-hull)" stroke="#6e4312" stroke-width="3.8" />
            <ellipse cx="86" cy="69" rx="42" ry="12" fill="#fff9d2" opacity="0.78" />
            <path d="M32 86 H168" stroke="#e2684b" stroke-width="7" stroke-linecap="round" />
            <path d="M36 80 H150" stroke="#fff6d0" stroke-width="2.4" stroke-linecap="round" opacity="0.65" />
            <circle cx="72" cy="80" r="17.5" fill="#d99426" stroke="#6e4312" stroke-width="3" />
            <circle cx="72" cy="80" r="12.5" fill="url(#claw-glass)" stroke="#144e5a" stroke-width="2" />
            <ellipse cx="67" cy="75" rx="4.4" ry="2.6" fill="#ffffff" opacity="0.9" transform="rotate(-24 67 75)" />
            <circle cx="118" cy="74" r="2.8" fill="#7a4812" />
            <circle cx="132" cy="78" r="2.8" fill="#7a4812" />
            <circle cx="146" cy="82" r="2.8" fill="#7a4812" />
            <rect x="99" y="108" width="22" height="12" rx="5" fill="#e0aa4e" stroke="#6e4312" stroke-width="2.6" />
            <circle cx="110" cy="120" r="4.6" fill="#fff0b8" stroke="#6e4312" stroke-width="2.4" />
          </svg>
        </div>

        <div v-if="box" class="rig" :style="rigStyle" aria-hidden="true">
          <span class="rope"></span>
          <svg class="claw" :class="{ shut: holding }" viewBox="0 0 70 54">
            <rect x="30.5" y="0" width="9" height="12" rx="4" fill="#f4d88c" stroke="#6e4312" stroke-width="2.2" />
            <circle cx="35" cy="14" r="7.5" fill="#ffeba8" stroke="#6e4312" stroke-width="2.5" />
            <circle cx="33" cy="12" r="2.2" fill="#fff" opacity="0.88" />
            <g class="pin left">
              <path
                d="M28 16 C10 18 6 34 14 48 C20 40 22 30 32 26 Z"
                fill="#f6cc68"
                stroke="#6e4312"
                stroke-width="2.6"
                stroke-linejoin="round"
              />
            </g>
            <g class="pin right">
              <path
                d="M42 16 C60 18 64 34 56 48 C50 40 48 30 38 26 Z"
                fill="#eab846"
                stroke="#6e4312"
                stroke-width="2.6"
                stroke-linejoin="round"
              />
            </g>
          </svg>
        </div>

        <CorrectBurst :tick="burstTick" :text="praise" />
      </div>
      <p class="hint">Tap to drop the claw.</p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Treasure hauled aboard!"
        :count="`${caught} found`"
        @play-again="dealRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.sub {
  max-width: 720px;
  margin: 0 auto;
  background: linear-gradient(170deg, #e8fbff 0%, #c8f0f6 50%, #9fe0ea 100%);
  border: 3px solid #d4a054;
  border-radius: 28px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.85),
    0 16px 32px rgba(20, 70, 80, 0.16);
  padding: 22px 22px 28px;
  color: #145b6a;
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
  color: #145b6a;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.75);
}

.zh {
  margin: 2px 0 0;
  color: #9a6a2a;
  font-size: 0.92rem;
}

.back {
  min-height: 44px;
  padding: 0 14px;
  border: 2px solid #d4a054;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffdf6 0%, #f8e7c4 100%);
  color: #145b6a;
  font: inherit;
  font-weight: 700;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 #b8863a;
}

.back:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 0 0 #b8863a;
}

.back:focus-visible,
.listen:focus-visible {
  outline: 2px solid #145b6a;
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
  color: #145b6a;
  font-weight: 800;
  line-height: 1;
}

.tray {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 7px 5px;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffdf6 0%, #f6e4bc 100%);
  border: 2px solid #d4a054;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 2px 0 #b8863a;
}

.pip {
  position: relative;
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #f4ead0;
  box-shadow: inset 0 1px 2px rgba(90, 60, 20, 0.28);
}

.pip.lit {
  animation: pearl-pop 0.42s cubic-bezier(0.2, 1.45, 0.36, 1) both;
}

.pip.pearl.lit {
  background: radial-gradient(circle at 34% 30%, #ffffff 0%, #fff6d0 36%, #f3e2a2 68%, #e7c56a 100%);
  box-shadow:
    0 0 6px rgba(255, 236, 170, 0.95),
    0 0 10px rgba(255, 214, 120, 0.55);
}

.pip.shell.lit {
  border-radius: 50% 50% 42% 42%;
  background:
    repeating-conic-gradient(from -70deg at 50% 80%, #fff8ea 0 12deg, #f0c98a 12deg 22deg),
    radial-gradient(circle at 50% 70%, #fff6e4, #e7b56a);
  box-shadow: 0 0 6px rgba(255, 220, 150, 0.8);
}

.count {
  font-size: 0.68rem;
  color: #9a6a2a;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: #9a6a2a;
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
  gap: 10px;
  max-width: 100%;
  min-height: 54px;
  padding: 6px 18px 6px 10px;
  border: 3px solid #d4a054;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffffff 0%, #fff6d8 100%);
  color: #145b6a;
  font: inherit;
  font-weight: 800;
  font-size: 1.28rem;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 5px 0 #b8863a;
  user-select: none;
}

.listen:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 1px 0 #b8863a;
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
  background: radial-gradient(circle at 35% 30%, #fff8dc 0%, #f0d48a 48%, #d4a054 100%);
  color: #6b4312;
  box-shadow:
    0 2px 0 #b8863a,
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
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
  border: 3px solid #d4a054;
  background-color: #0e4c5c;
  background-size: cover;
  background-position: center bottom;
  background-repeat: no-repeat;
  box-shadow:
    inset 0 0 24px rgba(8, 40, 50, 0.28),
    0 8px 18px rgba(20, 70, 80, 0.16);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: pointer;
}

.drift {
  position: absolute;
  z-index: 2;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.75);
  background: rgba(255, 255, 255, 0.18);
  pointer-events: none;
  animation: rise 7s linear infinite;
}

.drift.one {
  left: 18%;
  bottom: 18%;
}

.drift.two {
  left: 70%;
  bottom: 28%;
  animation-duration: 8.5s;
  animation-delay: -3s;
}

.drift.three {
  left: 42%;
  bottom: 8%;
  width: 8px;
  height: 8px;
  animation-duration: 6.4s;
  animation-delay: -1.4s;
}

.drift.four {
  left: 84%;
  bottom: 14%;
  width: 9px;
  height: 9px;
  animation-duration: 9s;
  animation-delay: -5s;
}

.treasure {
  position: absolute;
  z-index: 3;
  transform: translate(-50%, -50%) scale(var(--scale)) rotate(var(--spin));
  pointer-events: none;
}

.treasure.gone {
  visibility: hidden;
}

.frame {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
}

.frame img {
  width: 76%;
  height: 76%;
  object-fit: cover;
  border-radius: 50%;
  position: relative;
  z-index: 1;
  box-shadow:
    0 2px 6px rgba(14, 34, 42, 0.22),
    inset 0 0 0 1.5px rgba(255, 255, 255, 0.85);
}

.treasure.bubble .frame {
  border-radius: 50%;
  background: radial-gradient(circle at 32% 28%, rgba(255, 255, 255, 0.96), rgba(190, 230, 245, 0.46) 46%, rgba(120, 190, 210, 0.34) 74%);
  border: 3px solid rgba(255, 255, 255, 0.92);
  box-shadow:
    inset 0 -8px 12px rgba(40, 110, 140, 0.22),
    0 8px 14px rgba(10, 40, 50, 0.24);
}

.treasure.bubble .frame::after {
  content: '';
  position: absolute;
  z-index: 2;
  left: 16%;
  top: 10%;
  width: 32%;
  height: 16%;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.82);
  transform: rotate(-26deg);
  pointer-events: none;
}

.treasure.shell .frame {
  background:
    repeating-conic-gradient(from -80deg at 50% 78%, rgba(255, 248, 230, 0.58) 0 10deg, rgba(224, 164, 80, 0.18) 10deg 18deg),
    radial-gradient(circle at 50% 72%, #fff6e4, #f0c98a 58%, #e0a45a);
  border-radius: 50% 50% 46% 46%;
  border: 3px solid #9e651c;
  box-shadow:
    inset 0 2px 0 rgba(255, 250, 235, 0.8),
    inset 0 -7px 0 rgba(160, 92, 24, 0.24),
    0 8px 14px rgba(24, 30, 20, 0.24);
}

.treasure.shell .frame img {
  width: 72%;
  height: 72%;
  border-radius: 50%;
  border: 2px solid #fff7e2;
}

.treasure.chest .frame {
  background: linear-gradient(180deg, #f8da74 0%, #e0a030 42%, #9e621c 100%);
  border-radius: 13px 13px 15px 15px;
  border: 3px solid #6e4312;
  box-shadow:
    inset 0 5px 0 rgba(255, 240, 180, 0.55),
    0 8px 14px rgba(24, 20, 8, 0.28);
}

.treasure.chest .frame img {
  width: 78%;
  height: 78%;
  border-radius: 9px;
  border: 2px solid #fff4d2;
}

.treasure.chest .frame::before {
  content: '';
  position: absolute;
  left: 6%;
  right: 6%;
  top: 46%;
  height: 4px;
  border-radius: 3px;
  background: #f6e2a8;
  box-shadow: 0 0 0 2px #6e4312;
}

.bit {
  position: absolute;
  z-index: 5;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.85);
  background: rgba(220, 246, 255, 0.35);
  pointer-events: none;
}

.boat {
  position: absolute;
  z-index: 7;
  transform: translateX(-50%);
  pointer-events: none;
  filter: drop-shadow(0 8px 8px rgba(8, 30, 40, 0.25));
}

.boat-art {
  display: block;
  width: 100%;
  height: 100%;
}

.rig {
  position: absolute;
  z-index: 5;
  width: 18px;
  transform-origin: top center;
  pointer-events: none;
}

.rope {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 18px;
  width: 3px;
  transform: translateX(-50%);
  border-radius: 2px;
  background: linear-gradient(#f6e2a8, #b8863a);
  box-shadow: 0 0 0 1px rgba(120, 70, 20, 0.25);
}

.claw {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 58px;
  height: 46px;
  transform: translateX(-50%);
  overflow: visible;
}

.pin {
  transform-box: fill-box;
  transform-origin: center top;
}

.pin.left {
  transform: rotate(-18deg);
}

.pin.right {
  transform: rotate(18deg);
}

.claw.shut .pin.left {
  transform: rotate(16deg);
}

.claw.shut .pin.right {
  transform: rotate(-16deg);
}

.hint {
  margin: 10px 0 0;
  text-align: center;
  color: #9a6a2a;
  font-weight: 700;
}

@keyframes sway {
  0%,
  100% {
    transform: rotate(-7deg);
  }
  50% {
    transform: rotate(8deg);
  }
}

.kelp.right {
  animation-name: sway-flip;
}

@keyframes sway-flip {
  0%,
  100% {
    transform: scaleX(-1) rotate(-7deg);
  }
  50% {
    transform: scaleX(-1) rotate(8deg);
  }
}

@keyframes rise {
  0% {
    transform: translateY(0) scale(0.8);
    opacity: 0;
  }
  15% {
    opacity: 0.75;
  }
  100% {
    transform: translateY(-240px) scale(1.15);
    opacity: 0;
  }
}

@keyframes pearl-pop {
  0% {
    transform: scale(0.4);
  }
  100% {
    transform: scale(1);
  }
}

@media (max-width: 480px) {
  .sub {
    padding: 16px 12px 20px;
    border-radius: 22px;
  }

  .titles h1 {
    font-size: 1.08rem;
    line-height: 1.15;
  }

  .zh {
    font-size: 0.82rem;
    white-space: nowrap;
  }

  .pip {
    width: 11px;
    height: 11px;
  }

  .tray {
    gap: 3px;
    padding: 3px 6px 4px;
  }

  .listen {
    min-height: 50px;
    font-size: 1.12rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .kelp,
  .kelp.right,
  .drift,
  .pip.lit {
    animation: none;
  }
}
</style>
