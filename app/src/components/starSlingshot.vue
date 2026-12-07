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
import {
  SLINGSHOT_MIN_WORDS,
  SLING_HIT_PAD,
  advanceStar,
  computeAim,
  hitAlongPath,
  layoutBubbles,
  makeSlingshotRound,
  playBounds,
  previewPath,
  shotVelocity,
  slingshotLayout,
  starPixelSize,
  starRadiusFor,
  stepBubbles,
  type BubbleBody,
  type Point,
  type SlingshotQuestion,
  type StarBody,
} from '@/utils/starSlingshot'
import { collectWordCards } from '@/utils/wordMatchGarden'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

type Phase = 'aim' | 'fly' | 'correct' | 'done'

const TAP_SLOP = 18

const error = ref('')
const loading = ref(true)
const pool = ref<LearnItem[]>([])
const questions = ref<SlingshotQuestion[]>([])
const questionIndex = ref(0)
const phase = ref<Phase>('aim')
const bubbles = ref<BubbleBody[]>([])
const shakingWord = ref('')
const poppedWord = ref('')
const burstTick = ref(0)
const praise = ref('')
const mistakes = ref(0)
const earnedStars = ref(3)
const stageW = ref(0)
const stageH = ref(0)
const aiming = ref(false)
const aimPull = ref(false)
const aimOrigin = ref<Point | null>(null)
const aimPts = ref<Point[]>([])
const flightX = ref(0)
const flightY = ref(0)
const trail = ref<Point[]>([])
const stageRef = ref<HTMLElement | null>(null)

let audio: HTMLAudioElement | null = null
let uttering: SpeechSynthesisUtterance | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null
let advanceTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let pointerId: number | null = null
let moved = false
let startPoint: Point = { x: 0, y: 0 }
let body: StarBody = { x: 0, y: 0, vx: 0, vy: 0 }
let raf = 0
let lastStamp = 0
let laidW = 0
let laidH = 0
let reduceMotion = false
let mounted = true
let stopMotionWatch = () => {}

const current = computed(() => questions.value[questionIndex.value] ?? null)
const total = computed(() => questions.value.length)
const targetWord = computed(() => current.value?.target ?? '')
const progressLabel = computed(() => {
  if (!total.value) return ''
  return `${Math.min(total.value, questionIndex.value + 1)} / ${total.value}`
})
const sling = computed(() => slingshotLayout(stageW.value, stageH.value))
const aimPointStr = computed(() => {
  if (aimPts.value.length < 2) return ''
  return aimPts.value.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
})
const bandTarget = computed(() => {
  if (phase.value === 'aim' && aiming.value && aimPull.value && aimOrigin.value) return aimOrigin.value
  return sling.value.anchor
})
const bandPath = computed(() => {
  const fork = sling.value
  const target = bandTarget.value
  return `M ${fork.left.x.toFixed(1)} ${fork.left.y.toFixed(1)} L ${target.x.toFixed(1)} ${target.y.toFixed(1)} L ${fork.right.x.toFixed(1)} ${fork.right.y.toFixed(1)}`
})
const starPos = computed(() => {
  if (phase.value === 'fly') return { x: flightX.value, y: flightY.value }
  if (aiming.value && aimOrigin.value) return aimOrigin.value
  return sling.value.anchor
})
const starStyle = computed(() => ({
  left: `${starPos.value.x}px`,
  top: `${starPos.value.y}px`,
  fontSize: `${starPixelSize(stageW.value)}px`,
}))
const showStar = computed(() => (phase.value === 'aim' || phase.value === 'fly') && stageW.value > 20)
const stageBg = computed(() => mediaUrl('games/star-slingshot/img/bg.webp'))
const stageStyle = computed(() => {
  const src = stageBg.value
  return src ? { backgroundImage: `url("${src}")` } : {}
})
function starLit(index: number) {
  return phase.value === 'done' || index <= questionIndex.value
}

function storiesUrl(file: string) {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function bubbleStyle(bubble: BubbleBody) {
  const size = bubble.r * 2
  return {
    left: `${bubble.x}px`,
    top: `${bubble.y}px`,
    width: `${size}px`,
    height: `${size}px`,
  }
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
  if (shakeTimer) {
    clearTimeout(shakeTimer)
    shakeTimer = null
  }
  if (advanceTimer) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
}

function syncStageSize() {
  const el = stageRef.value
  if (!el) return
  stageW.value = el.clientWidth || 0
  stageH.value = el.clientHeight || 0
  ensureLayout(false)
  if (phase.value === 'aim' && pointerId === null) parkStar()
}

function ensureLayout(force: boolean) {
  const cards = current.value?.bubbles
  if (!cards?.length) return
  const w = stageW.value
  const h = stageH.value
  if (w < 40 || h < 40) return
  const bigChange = Math.abs(w - laidW) > 120 || Math.abs(h - laidH) > 120
  if (!force && bubbles.value.length && !bigChange) return
  if (phase.value === 'fly' && bubbles.value.length && !force) {
    const fitted = layoutBubbles(cards, w, h)
    const radius = fitted[0]?.r
    if (radius) bubbles.value = bubbles.value.map((bubble) => ({ ...bubble, r: radius }))
    laidW = w
    laidH = h
    return
  }
  bubbles.value = layoutBubbles(cards, w, h)
  laidW = w
  laidH = h
}

function parkStar() {
  const anchor = slingshotLayout(stageW.value, stageH.value).anchor
  body = { x: anchor.x, y: anchor.y, vx: 0, vy: 0 }
  flightX.value = anchor.x
  flightY.value = anchor.y
  trail.value = []
  aiming.value = false
  aimPull.value = false
  aimOrigin.value = null
  aimPts.value = []
}

function beginQuestion() {
  clearTimers()
  poppedWord.value = ''
  shakingWord.value = ''
  phase.value = 'aim'
  laidW = 0
  laidH = 0
  ensureLayout(true)
  parkStar()
  if (targetWord.value) playWordAudio(targetWord.value)
}

function dealRound() {
  clearTimers()
  stopAudio()
  const round = makeSlingshotRound(pool.value)
  if (!round.length) {
    error.value = 'Need at least 3 word cards to play.'
    return
  }
  questions.value = round
  questionIndex.value = 0
  mistakes.value = 0
  earnedStars.value = 3
  burstTick.value = 0
  praise.value = ''
  beginQuestion()
}

function goNext() {
  if (questionIndex.value + 1 < questions.value.length) {
    questionIndex.value += 1
    beginQuestion()
    return
  }
  earnedStars.value = mistakes.value <= 1 ? 3 : mistakes.value <= 4 ? 2 : 1
  recordGameWin(props.storyId, 'star-slingshot', earnedStars.value)
  phase.value = 'done'
  poppedWord.value = ''
  shakingWord.value = ''
  parkStar()
  stopAudio()
}

function replay() {
  if (phase.value === 'done' || !targetWord.value) return
  playWordAudio(targetWord.value)
}

function resolveMiss() {
  phase.value = 'aim'
  parkStar()
}

function resolveHit(word: string) {
  const target = targetWord.value
  trail.value = []
  if (word.toLowerCase() === target.toLowerCase()) {
    poppedWord.value = word
    shakingWord.value = ''
    recordWordHit(target)
    phase.value = 'correct'
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    advanceTimer = setTimeout(() => {
      if (mounted) goNext()
    }, 700)
    return
  }
  mistakes.value += 1
  if (target) recordWordMiss(target)
  playWrongWood()
  shakingWord.value = word
  phase.value = 'aim'
  parkStar()
  if (target) playWordAudio(target)
  if (shakeTimer) clearTimeout(shakeTimer)
  shakeTimer = setTimeout(() => {
    if (shakingWord.value === word) shakingWord.value = ''
  }, 480)
}

function pushTrail(point: Point) {
  const prev = trail.value[trail.value.length - 1]
  if (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < 14) return
  trail.value = [...trail.value, point].slice(-8)
}

function loop(now: number) {
  raf = requestAnimationFrame(loop)
  if (!mounted) return
  const dt = lastStamp ? Math.min(0.034, (now - lastStamp) / 1000) : 0.016
  lastStamp = now
  const w = stageW.value
  const h = stageH.value
  if (w < 40 || h < 40) return
  if (bubbles.value.length) {
    bubbles.value = stepBubbles(bubbles.value, dt, now / 1000, w, h, reduceMotion, poppedWord.value)
  }
  if (phase.value !== 'fly') return
  const radius = starRadiusFor(w)
  const advanced = advanceStar(body, dt, playBounds(w, h, radius, -radius))
  const hit = hitAlongPath(advanced.path, bubbles.value, poppedWord.value, SLING_HIT_PAD)
  if (hit) {
    body = { x: hit.x, y: hit.y, vx: 0, vy: 0 }
    flightX.value = hit.x
    flightY.value = hit.y
    resolveHit(hit.word)
    return
  }
  body = advanced.body
  flightX.value = body.x
  flightY.value = body.y
  pushTrail({ x: body.x, y: body.y })
  if (advanced.missed) resolveMiss()
}

function startLoop() {
  if (raf) return
  lastStamp = 0
  raf = requestAnimationFrame(loop)
}

function localPoint(event: PointerEvent): Point {
  const el = stageRef.value
  if (!el) return { x: 0, y: 0 }
  const box = el.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function updateAim(point: Point) {
  const layout = slingshotLayout(stageW.value, stageH.value)
  const aim = computeAim(layout.anchor, point, layout.maxPull)
  if (!aim) {
    aimOrigin.value = null
    aimPull.value = false
    aimPts.value = []
    return
  }
  aimOrigin.value = { x: aim.originX, y: aim.originY }
  aimPull.value = aim.pull
  const radius = starRadiusFor(stageW.value)
  aimPts.value = previewPath(
    { x: aim.originX, y: aim.originY },
    { x: aim.dirX, y: aim.dirY },
    playBounds(stageW.value, stageH.value, radius, 0),
  )
}

function tryLaunch(point: Point) {
  const layout = slingshotLayout(stageW.value, stageH.value)
  const aim = computeAim(layout.anchor, point, layout.maxPull)
  aiming.value = false
  aimPull.value = false
  aimOrigin.value = null
  aimPts.value = []
  if (!aim || phase.value !== 'aim') return
  shakingWord.value = ''
  const velocity = shotVelocity(
    stageH.value,
    aim.dirX,
    aim.dirY,
    aim.pull,
    aim.pullDist,
    layout.maxPull,
  )
  body = { x: aim.originX, y: aim.originY, vx: velocity.vx, vy: velocity.vy }
  flightX.value = body.x
  flightY.value = body.y
  trail.value = [{ x: body.x, y: body.y }]
  phase.value = 'fly'
}

function onPointerDown(event: PointerEvent) {
  if (phase.value !== 'aim' || pointerId !== null) return
  const el = stageRef.value
  if (!el) return
  pointerId = event.pointerId
  moved = false
  startPoint = localPoint(event)
  warmCorrectChime()
  try {
    el.setPointerCapture(event.pointerId)
  } catch {
    /* already captured */
  }
}

function onPointerMove(event: PointerEvent) {
  if (pointerId !== event.pointerId || phase.value !== 'aim') return
  const point = localPoint(event)
  if (!moved && Math.hypot(point.x - startPoint.x, point.y - startPoint.y) < TAP_SLOP) return
  moved = true
  aiming.value = true
  updateAim(point)
}

function onPointerUp(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  const point = localPoint(event)
  const wasDrag = moved
  pointerId = null
  moved = false
  try {
    stageRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* already released */
  }
  if (phase.value !== 'aim') {
    aiming.value = false
    aimPts.value = []
    return
  }
  if (!wasDrag) {
    const anchor = slingshotLayout(stageW.value, stageH.value).anchor
    if (point.y < anchor.y - 16) tryLaunch(point)
    else {
      aiming.value = false
      aimPts.value = []
      aimOrigin.value = null
    }
    return
  }
  tryLaunch(point)
}

function onPointerCancel(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  pointerId = null
  moved = false
  aiming.value = false
  aimPull.value = false
  aimOrigin.value = null
  aimPts.value = []
  try {
    stageRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    /* already released */
  }
}

function onLostCapture(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  pointerId = null
  moved = false
  aiming.value = false
  aimPull.value = false
  aimOrigin.value = null
  aimPts.value = []
}

onMounted(async () => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  reduceMotion = motion.matches
  const onMotion = () => {
    reduceMotion = motion.matches
  }
  motion.addEventListener('change', onMotion)
  stopMotionWatch = () => motion.removeEventListener('change', onMotion)
  try {
    const response = await fetch(storiesUrl(`${props.storyId}.json`))
    if (!response.ok) throw new Error(`Failed to load story (${response.status})`)
    const story = (await response.json()) as Story
    if (!mounted) return
    const cards = collectWordCards(story)
    if (cards.length < SLINGSHOT_MIN_WORDS) {
      error.value = 'Need at least 3 word cards to play.'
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
    error.value = err instanceof Error ? err.message : 'Failed to load slingshot'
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
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  stopAudio()
  clearTimers()
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <section class="sling">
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
        <h1>Star Slingshot</h1>
        <p class="zh">星星弹弓</p>
      </div>
      <span v-if="total" class="progress" aria-live="polite">
        <span class="stars" aria-hidden="true">
          <span
            v-for="index in total"
            :key="index"
            class="badge-star"
            :class="{ lit: starLit(index) }"
          >{{ starLit(index) ? '★' : '☆' }}</span>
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
        :class="{ dragging: aiming }"
        :style="stageStyle"
        role="application"
        aria-label="Slingshot stage. Drag to aim, or tap the sky to shoot the star at the matching bubble."
        @pointerdown.prevent="onPointerDown"
        @pointermove.prevent="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerCancel"
        @lostpointercapture="onLostCapture"
        @contextmenu.prevent
      >
        <div class="night-dust" aria-hidden="true">
          <span></span><span></span><span></span><span></span><span></span><span></span><span></span>
        </div>
        <div
          v-for="bubble in bubbles"
          :key="`${questionIndex}-${bubble.word}`"
          class="bubble"
          :class="{ shake: shakingWord === bubble.word, pop: poppedWord === bubble.word }"
          :style="bubbleStyle(bubble)"
        >
          <img :src="mediaUrl(bubble.image)" alt="" draggable="false" />
          <span class="gloss" aria-hidden="true"></span>
        </div>

        <svg
          v-if="stageW > 0 && stageH > 0"
          class="overlay"
          :viewBox="`0 0 ${stageW} ${stageH}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="sling-wood" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#f3d2a4" />
              <stop offset="28%" stop-color="#d4924a" />
              <stop offset="62%" stop-color="#8d4e22" />
              <stop offset="100%" stop-color="#5c3014" />
            </linearGradient>
            <linearGradient id="sling-wood-sheen" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#fff1d4" stop-opacity="0.9" />
              <stop offset="55%" stop-color="#fff1d4" stop-opacity="0.15" />
              <stop offset="100%" stop-color="#fff1d4" stop-opacity="0" />
            </linearGradient>
            <linearGradient id="sling-band" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#c9842a" />
              <stop offset="42%" stop-color="#fff4c4" />
              <stop offset="100%" stop-color="#e2a43a" />
            </linearGradient>
            <radialGradient id="sling-pouch" cx="36%" cy="32%" r="68%">
              <stop offset="0%" stop-color="#fff8dc" />
              <stop offset="55%" stop-color="#ffd56a" />
              <stop offset="100%" stop-color="#c47a14" />
            </radialGradient>
            <filter id="sling-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <ellipse
            :cx="sling.crotch.x"
            :cy="stageH - 4"
            :rx="sling.woodWidth * 4.4"
            :ry="7"
            fill="rgba(8, 8, 24, 0.32)"
          />
          <path
            :d="sling.handle"
            stroke="#3a2210"
            :stroke-width="sling.woodWidth + 3.5"
            stroke-linecap="round"
            fill="none"
            opacity="0.45"
            transform="translate(1.6 2.2)"
          />
          <path
            :d="sling.leftProng"
            stroke="#3a2210"
            :stroke-width="sling.woodWidth * 0.92 + 3"
            stroke-linecap="round"
            fill="none"
            opacity="0.4"
            transform="translate(1.4 2)"
          />
          <path
            :d="sling.rightProng"
            stroke="#3a2210"
            :stroke-width="sling.woodWidth * 0.92 + 3"
            stroke-linecap="round"
            fill="none"
            opacity="0.4"
            transform="translate(1.4 2)"
          />
          <path
            :d="sling.handle"
            stroke="url(#sling-wood)"
            :stroke-width="sling.woodWidth"
            stroke-linecap="round"
            fill="none"
          />
          <path
            :d="sling.leftProng"
            stroke="url(#sling-wood)"
            :stroke-width="sling.woodWidth * 0.92"
            stroke-linecap="round"
            fill="none"
          />
          <path
            :d="sling.rightProng"
            stroke="url(#sling-wood)"
            :stroke-width="sling.woodWidth * 0.92"
            stroke-linecap="round"
            fill="none"
          />
          <path
            :d="sling.handle"
            stroke="url(#sling-wood-sheen)"
            :stroke-width="Math.max(2.5, sling.woodWidth * 0.28)"
            stroke-linecap="round"
            fill="none"
          />
          <path
            :d="`M ${sling.handleBottom.x - 3} ${sling.handleBottom.y - 6} L ${sling.crotch.x - 3} ${sling.crotch.y + 2}`"
            stroke="#f8e2c0"
            stroke-width="2.4"
            stroke-linecap="round"
            opacity="0.8"
          />
          <ellipse
            :cx="sling.crotch.x"
            :cy="sling.crotch.y - sling.woodWidth * 0.08"
            :rx="sling.woodWidth * 1.05"
            :ry="sling.woodWidth * 0.62"
            fill="#f6c45a"
            stroke="#a86a12"
            stroke-width="1.6"
          />
          <ellipse
            :cx="sling.crotch.x"
            :cy="sling.crotch.y - sling.woodWidth * 0.22"
            :rx="sling.woodWidth * 0.55"
            :ry="sling.woodWidth * 0.28"
            fill="rgba(255, 248, 220, 0.55)"
          />
          <text
            :x="sling.crotch.x"
            :y="sling.crotch.y + 1"
            text-anchor="middle"
            dominant-baseline="middle"
            font-size="11"
            fill="#fff8dc"
          >★</text>
          <circle :cx="sling.left.x" :cy="sling.left.y" :r="sling.woodWidth * 0.42" fill="#ffe7a6" stroke="#c9842a" stroke-width="1.4" />
          <circle :cx="sling.right.x" :cy="sling.right.y" :r="sling.woodWidth * 0.42" fill="#ffe7a6" stroke="#c9842a" stroke-width="1.4" />
          <path
            :d="bandPath"
            stroke="rgba(255, 226, 140, 0.55)"
            stroke-width="7"
            fill="none"
            stroke-linecap="round"
            stroke-linejoin="round"
            filter="url(#sling-glow)"
          />
          <path :d="bandPath" stroke="url(#sling-band)" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          <circle :cx="bandTarget.x" :cy="bandTarget.y" r="8.5" fill="rgba(255, 214, 110, 0.35)" />
          <circle :cx="bandTarget.x" :cy="bandTarget.y" r="5.5" fill="url(#sling-pouch)" stroke="#a86a12" stroke-width="1" />
          <g v-if="aimPointStr">
            <polyline
              :points="aimPointStr"
              fill="none"
              stroke="rgba(255, 214, 90, 0.45)"
              stroke-width="12"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <polyline
              :points="aimPointStr"
              fill="none"
              stroke="#ffe58a"
              stroke-width="5"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-dasharray="0.6 14"
            />
          </g>
        </svg>

        <span
          v-for="(spark, index) in trail"
          v-show="phase === 'fly'"
          :key="index"
          class="spark"
          :style="{
            left: `${spark.x}px`,
            top: `${spark.y}px`,
            opacity: (index + 1) / trail.length,
          }"
        ></span>
        <div v-show="showStar" class="star" :style="starStyle" aria-hidden="true">★</div>
        <CorrectBurst :tick="burstTick" :text="praise" />
      </div>
      <p class="hint">Pull back or tap the sky.</p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Every bubble popped!"
        :stars="earnedStars"
        :count="`${total} stars`"
        @play-again="dealRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.sling {
  max-width: 720px;
  margin: 0 auto;
  background: linear-gradient(165deg, #1b1d45 0%, #252058 55%, #191a3c 100%);
  border: 2px solid rgba(255, 214, 128, 0.35);
  border-radius: 28px;
  box-shadow:
    0 18px 40px rgba(8, 8, 28, 0.42),
    inset 0 1px 0 rgba(255, 240, 200, 0.25);
  padding: 22px 22px 28px;
  color: #fff7e2;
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
  color: #fff7e2;
  text-shadow: 0 1px 0 rgba(255, 214, 128, 0.45), 0 8px 16px rgba(255, 196, 90, 0.22);
}

.zh {
  margin: 2px 0 0;
  color: #c9c2f0;
  font-size: 0.92rem;
}

.back {
  min-height: 44px;
  padding: 0 14px;
  border: 1.5px solid rgba(255, 214, 128, 0.45);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: #fff7e2;
  font: inherit;
  font-weight: 700;
  box-shadow: 0 3px 0 rgba(10, 10, 30, 0.45);
}

.back:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 1px 0 rgba(10, 10, 30, 0.45);
}

.back:focus-visible,
.listen:focus-visible {
  outline: 2px solid #ffe7a8;
  outline-offset: 2px;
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
  gap: 2px;
  min-width: 0;
  color: #fff7e2;
  font-weight: 800;
  line-height: 1;
}

.stars {
  display: flex;
  gap: 1px;
  font-size: 0.82rem;
  letter-spacing: 0;
}

.badge-star {
  color: rgba(201, 194, 240, 0.42);
}

.badge-star.lit {
  color: #ffd56a;
  text-shadow: 0 0 6px rgba(255, 210, 90, 0.95), 0 0 12px rgba(255, 176, 50, 0.45);
}

.count {
  font-size: 0.68rem;
  color: #e7e0ff;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: #e4def8;
  padding: 28px 8px;
}

.error {
  color: #ff9b9b;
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
  padding: 6px 20px 6px 10px;
  border: 3px solid #d9942a;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffdf5 0%, #ffeec2 100%);
  color: #5c3b12;
  font: inherit;
  font-weight: 800;
  font-size: 1.28rem;
  box-shadow: 0 5px 0 #9c6214, 0 8px 18px rgba(8, 8, 28, 0.42);
  user-select: none;
}

.listen:active:not(:disabled) {
  transform: translateY(4px);
  box-shadow: 0 1px 0 #9c6214, 0 3px 8px rgba(8, 8, 28, 0.35);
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
  background: radial-gradient(circle at 35% 30%, #fff8dc 0%, #ffd56a 46%, #e09a22 100%);
  color: #6b3f0e;
  box-shadow:
    0 2px 0 #a86a12,
    0 0 12px rgba(255, 196, 70, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.85);
  font-size: 1.15rem;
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
  border: 3px solid rgba(255, 216, 134, 0.42);
  background-color: #141432;
  background-size: cover;
  background-position: center bottom;
  background-repeat: no-repeat;
  box-shadow:
    inset 0 0 28px rgba(12, 10, 38, 0.35),
    0 10px 26px rgba(8, 8, 28, 0.45);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  cursor: crosshair;
}

.stage.dragging {
  cursor: grabbing;
}

.night-dust {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}

.night-dust span {
  position: absolute;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: rgba(255, 244, 214, 0.9);
  box-shadow: 0 0 7px 1px rgba(255, 214, 140, 0.7);
  animation: twinkle 3.4s ease-in-out infinite;
}

.night-dust span:nth-child(1) { left: 12%; top: 16%; }
.night-dust span:nth-child(2) { left: 27%; top: 8%; width: 2px; height: 2px; animation-delay: 0.5s; }
.night-dust span:nth-child(3) { left: 46%; top: 18%; animation-delay: 1.1s; }
.night-dust span:nth-child(4) { left: 68%; top: 11%; width: 2px; height: 2px; animation-delay: 0.2s; }
.night-dust span:nth-child(5) { left: 82%; top: 22%; animation-delay: 1.6s; }
.night-dust span:nth-child(6) { left: 18%; top: 38%; width: 2px; height: 2px; animation-delay: 2.1s; }
.night-dust span:nth-child(7) { left: 74%; top: 36%; animation-delay: 0.8s; }

.bubble {
  position: absolute;
  z-index: 2;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background:
    radial-gradient(circle at 32% 26%, rgba(255, 255, 255, 0.58), transparent 34%),
    radial-gradient(circle at 72% 78%, rgba(120, 220, 255, 0.34), transparent 44%),
    radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.16), rgba(88, 64, 160, 0.2) 72%, rgba(16, 12, 40, 0.28));
  border: 2.5px solid rgba(255, 245, 215, 0.78);
  box-shadow:
    0 0 0 1.5px rgba(130, 220, 255, 0.42),
    0 0 0 3.5px rgba(176, 120, 255, 0.22),
    inset 0 0 16px rgba(190, 240, 255, 0.46),
    inset 0 -10px 16px rgba(90, 40, 140, 0.18),
    0 8px 20px rgba(8, 8, 28, 0.35),
    0 0 18px rgba(255, 214, 140, 0.28);
  overflow: hidden;
  pointer-events: none;
}

.bubble::before {
  content: '';
  position: absolute;
  inset: 10%;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 46%, #fffdf8 0%, #fff4dd 76%, #ffe7c2 100%);
  box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.9);
}

.bubble img {
  position: absolute;
  z-index: 1;
  left: 11%;
  top: 11%;
  width: 78%;
  height: 78%;
  border-radius: 50%;
  object-fit: cover;
  box-shadow: inset 0 0 10px rgba(48, 28, 86, 0.14);
  pointer-events: none;
  user-select: none;
}

.gloss {
  position: absolute;
  z-index: 2;
  left: 15%;
  top: 8%;
  width: 44%;
  height: 24%;
  border-radius: 50%;
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.05) 72%);
  transform: rotate(-20deg);
}

.bubble.shake {
  animation: wobble 0.48s ease;
}

.bubble.pop {
  animation: pop 0.42s ease forwards;
}

.overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.spark {
  position: absolute;
  z-index: 4;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff6c8;
  box-shadow:
    0 0 8px 2px rgba(255, 214, 90, 0.95),
    0 0 16px 4px rgba(255, 170, 50, 0.35);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.star {
  position: absolute;
  z-index: 5;
  display: grid;
  place-items: center;
  width: 1.28em;
  height: 1.28em;
  border-radius: 50%;
  line-height: 1;
  color: #fff8dc;
  background: radial-gradient(circle at 34% 30%, #fffdf2 0%, #ffe9a0 30%, #ffc83a 64%, #e09012 100%);
  box-shadow:
    0 0 12px 4px rgba(255, 220, 120, 0.8),
    0 0 24px 8px rgba(255, 170, 50, 0.32),
    inset 0 2px 3px rgba(255, 255, 255, 0.85),
    inset 0 -3px 5px rgba(150, 80, 10, 0.32);
  text-shadow: 0 1px 0 rgba(176, 110, 16, 0.4);
  transform: translate(-50%, -50%);
  pointer-events: none;
  user-select: none;
}

.hint {
  margin: 10px 0 0;
  text-align: center;
  color: #c9c2f0;
  font-size: 0.9rem;
}

.tap {
  touch-action: manipulation;
}

@keyframes twinkle {
  0%,
  100% {
    opacity: 0.28;
  }
  50% {
    opacity: 1;
  }
}

@keyframes wobble {
  0%,
  100% {
    transform: translate(-50%, -50%) rotate(0);
  }
  30% {
    transform: translate(-50%, -50%) rotate(-8deg) scale(1.04);
  }
  60% {
    transform: translate(-50%, -50%) rotate(7deg);
  }
}

@keyframes pop {
  0% {
    transform: translate(-50%, -50%) scale(1);
    opacity: 1;
  }
  35% {
    transform: translate(-50%, -50%) scale(1.16);
    opacity: 1;
  }
  100% {
    transform: translate(-50%, -50%) scale(1.42);
    opacity: 0;
  }
}

@media (max-width: 480px) {
  .sling {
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

  .stars {
    font-size: 0.68rem;
  }

  .count {
    font-size: 0.62rem;
  }

  .stage {
    border-radius: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .night-dust {
    display: none;
  }

  .back:active:not(:disabled),
  .listen:active:not(:disabled) {
    transform: none;
  }

  .bubble.shake {
    animation: none;
    box-shadow:
      inset 0 0 0 3px rgba(255, 245, 215, 0.85),
      0 0 0 3px rgba(255, 209, 102, 0.95);
  }

  .bubble.pop {
    animation: none;
    opacity: 0;
  }
}
</style>
