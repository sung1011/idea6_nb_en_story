<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import CorrectBurst from '@/components/correctBurst.vue'
import GameWinBanner from '@/components/gameWinBanner.vue'
import type { OrchardChapter, OrchardItem } from '@/types/games'
import { playCorrectChime, playWrongWood } from '@/utils/correctChime'
import { recordGameWin, recordWordHit, recordWordMiss } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { pickPraiseLine } from '@/utils/praiseLine'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

type Phase = 'listen' | 'choose' | 'correct' | 'wrong' | 'bloom' | 'done'

const chapter = ref<OrchardChapter | null>(null)
const error = ref('')
const roundIndex = ref(0)
const itemIndex = ref(0)
const stars = ref(0)
const phase = ref<Phase>('listen')
const shuffled = ref<string[]>([])
const shaking = ref(false)
const bloom = ref(false)
const pickedChoice = ref<string | null>(null)
const pulseStar = ref(0)
const praise = ref('')
const burstTick = ref(0)
const itemMisses = ref(0)
const totalMistakes = ref(0)
const earnedStars = ref(3)

let audio: HTMLAudioElement | null = null
let advanceTimer: ReturnType<typeof setTimeout> | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null

const round = computed(() => chapter.value?.rounds[roundIndex.value] ?? null)
const roundTotal = computed(() => chapter.value?.rounds.length ?? 0)
const item = computed(() => round.value?.items[itemIndex.value] ?? null)
const isWhole = computed(() => item.value?.mode === 'whole')
const sceneBg = computed(() => mediaUrl('games/wormhole-orchard/img/scene-clean.webp'))
const leafBg = computed(() => mediaUrl('games/wormhole-orchard/img/leaf.webp'))
const btnSpeaker = computed(() => mediaUrl('games/wormhole-orchard/img/btn-speaker.webp'))
const starOn = computed(() => mediaUrl('games/wormhole-orchard/img/star-on.webp'))
const starOff = computed(() => mediaUrl('games/wormhole-orchard/img/star-off.webp'))

function gamesUrl(path: string) {
  return `${import.meta.env.BASE_URL}games/${path}`
}

function stopAudio() {
  if (!audio) return
  audio.pause()
  audio = null
}

function playHear(word: string) {
  stopAudio()
  const src = mediaUrl(`games/wormhole-orchard/audio/${word}.mp3`)
  if (!src) return
  const el = new Audio(src)
  audio = el
  void el.play().catch(() => {})
}

function shuffleChoices(choices: string[]) {
  const next = [...choices]
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j]!, next[i]!]
  }
  return next
}

function clearTimers() {
  if (advanceTimer) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
  if (shakeTimer) {
    clearTimeout(shakeTimer)
    shakeTimer = null
  }
}

function enterItem(next: OrchardItem) {
  clearTimers()
  shaking.value = false
  bloom.value = false
  pickedChoice.value = null
  pulseStar.value = 0
  itemMisses.value = 0
  shuffled.value = shuffleChoices(next.choices)
  phase.value = 'listen'
  playHear(next.hear)
  phase.value = 'choose'
}

function replay() {
  if (phase.value === 'done' || !item.value) return
  playHear(item.value.hear)
}

function playAgain() {
  const first = chapter.value?.rounds[0]?.items[0]
  if (!first) return
  stopAudio()
  clearTimers()
  roundIndex.value = 0
  itemIndex.value = 0
  stars.value = 0
  totalMistakes.value = 0
  earnedStars.value = 3
  praise.value = ''
  burstTick.value = 0
  enterItem(first)
}

function goNext() {
  const rounds = chapter.value?.rounds ?? []
  const items = round.value?.items ?? []
  if (itemIndex.value + 1 < items.length) {
    itemIndex.value += 1
    const next = items[itemIndex.value]
    if (next) enterItem(next)
    return
  }
  if (roundIndex.value + 1 < rounds.length) {
    pickedChoice.value = null
    pulseStar.value = 0
    bloom.value = true
    phase.value = 'bloom'
    advanceTimer = setTimeout(() => {
      bloom.value = false
      roundIndex.value += 1
      itemIndex.value = 0
      stars.value = 0
      const next = chapter.value?.rounds[roundIndex.value]?.items[0]
      if (next) enterItem(next)
    }, 1100)
    return
  }
  pickedChoice.value = null
  pulseStar.value = 0
  earnedStars.value = totalMistakes.value <= 1 ? 3 : totalMistakes.value <= 3 ? 2 : 1
  recordGameWin(props.storyId, 'wormhole-orchard', earnedStars.value)
  phase.value = 'done'
}

function choose(choice: string) {
  if (phase.value !== 'choose' || !item.value) return
  if (choice === item.value.answer) {
    pickedChoice.value = choice
    recordWordHit(item.value.hear)
    if (stars.value < 3) {
      stars.value += 1
      pulseStar.value = stars.value
    } else {
      pulseStar.value = 0
    }
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
    phase.value = 'correct'
    advanceTimer = setTimeout(() => goNext(), 650)
    return
  }
  recordWordMiss(item.value.hear)
  itemMisses.value += 1
  totalMistakes.value += 1
  playWrongWood()
  if (itemMisses.value >= 2) playHear(item.value.hear)
  phase.value = 'wrong'
  shaking.value = true
  shakeTimer = setTimeout(() => {
    shaking.value = false
    phase.value = 'choose'
  }, 420)
}

onMounted(async () => {
  try {
    const response = await fetch(gamesUrl(`wormhole-orchard/chapters/${props.storyId}.json`))
    if (!response.ok) throw new Error(`Failed to load orchard (${response.status})`)
    chapter.value = (await response.json()) as OrchardChapter
    const first = chapter.value.rounds[0]?.items[0]
    if (first) enterItem(first)
    else error.value = 'No orchard items'
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load orchard'
  }
})

watch(
  () => props.storyId,
  () => {
    stopAudio()
    clearTimers()
  },
)

onUnmounted(() => {
  stopAudio()
  clearTimers()
})
</script>

<template>
  <section class="orchard">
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
        <h1>{{ chapter?.title || 'Worm Hole Orchard' }}</h1>
        <p class="zh">虫洞果园</p>
      </div>
      <div v-if="chapter" class="progress" aria-label="Stars">
        <div class="stars">
          <img
            v-for="n in 3"
            :key="n"
            class="star"
            :class="{ 'star-pulse': pulseStar === n }"
            :src="n <= stars ? starOn : starOff"
            alt=""
            draggable="false"
          />
        </div>
        <span v-if="roundTotal" class="round-count">Round {{ roundIndex + 1 }} / {{ roundTotal }}</span>
      </div>
      <span v-else class="spacer" aria-hidden="true" />
    </header>

    <p v-if="error" class="status error">{{ error }}</p>
    <p v-else-if="!chapter" class="status">Loading…</p>

    <div v-else class="play">
      <div class="stage" :class="{ bloom }">
        <img class="scene" :src="sceneBg" alt="" draggable="false" />

        <div class="hole-wrap" aria-live="polite">
          <span class="hole-text" :class="{ whole: isWhole }">{{ item?.hole }}</span>
        </div>

        <button
          type="button"
          class="speaker tap"
          aria-label="Listen again"
          title="Listen again"
          :disabled="phase === 'done'"
          @click="replay"
        >
          <img :src="btnSpeaker" alt="" draggable="false" />
        </button>

        <div class="choices" :class="{ shake: shaking }">
          <button
            v-for="choice in shuffled"
            :key="`${round?.id}-${itemIndex}-${choice}`"
            type="button"
            class="leaf tap"
            :class="{
              whole: isWhole,
              'leaf-correct': phase === 'correct' && pickedChoice === choice,
              'leaf-hint': itemMisses >= 2 && choice === item?.answer,
            }"
            :style="{ backgroundImage: `url(${leafBg})` }"
            :disabled="phase === 'done' || (phase !== 'choose' && phase !== 'wrong')"
            :aria-label="`Choose ${choice}`"
            @click="choose(choice)"
          >
            <span class="leaf-text">{{ choice }}</span>
          </button>
        </div>

        <p v-if="bloom" class="bloom-note">🍎 Fruit bloom! Next round…</p>

        <CorrectBurst :tick="burstTick" :text="praise" :show="phase === 'correct'" />

        <GameWinBanner
          v-if="phase === 'done'"
          sub="All three fruit rounds are complete."
          :stars="earnedStars"
          @play-again="playAgain"
          @back="emit('back')"
        />
      </div>
      <p class="hint">Listen and tap the leaf that completes the word.</p>
    </div>
  </section>
</template>

<style scoped>
.orchard {
  max-width: 780px;
  margin: 0 auto;
  background: linear-gradient(170deg, #fffdf6 0%, #f4f9e8 56%, #e3f1cf 100%);
  border: 3px solid #6b9349;
  border-radius: 28px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.9),
    0 6px 0 #4d7031,
    0 18px 38px rgba(38, 62, 22, 0.16);
  padding: 20px 22px 24px;
  color: #2c441d;
}

.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.titles {
  flex: 1;
  text-align: center;
  min-width: 0;
}

.titles h1 {
  margin: 0;
  font-size: 1.38rem;
  color: #3a5624;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.85);
}

.zh {
  margin: 2px 0 0;
  color: #657f4e;
  font-size: 0.92rem;
  font-weight: 600;
}

.back {
  min-height: 44px;
  padding: 0 15px;
  border: 2.5px solid #5f863f;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffffff 0%, #e7f3d5 100%);
  color: #2f4b1d;
  font: inherit;
  font-weight: 800;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 #4a6c2e;
}

.back:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 1px 0 #4a6c2e;
}

.back.idle {
  visibility: hidden;
  pointer-events: none;
}

.spacer {
  width: 78px;
}

.progress {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  flex-shrink: 0;
}

.stars {
  display: flex;
  gap: 4px;
  align-items: center;
  padding: 4px 8px;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffef8 0%, #f5e6bf 100%);
  border: 2px solid #c9923b;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 2px 0 #9f6f24;
}

.star {
  width: 22px;
  height: 22px;
  object-fit: contain;
}

.star.star-pulse {
  animation: star-pulse 0.5s ease;
}

.round-count {
  font-size: 0.7rem;
  font-weight: 800;
  color: #657f4e;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: var(--muted);
  padding: 36px 12px;
}

.error {
  color: var(--coral);
}

.play {
  position: relative;
}

.stage {
  position: relative;
  border-radius: 22px;
  border: 3px solid #6b9349;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  background: #8cc5ea;
  box-shadow:
    inset 0 0 20px rgba(24, 52, 18, 0.14),
    0 8px 20px rgba(38, 62, 22, 0.14);
}

.stage.bloom .scene {
  filter: saturate(1.22) brightness(1.06);
}

.scene {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center center;
  pointer-events: none;
  user-select: none;
}

.hole-wrap {
  position: absolute;
  left: 50.2%;
  top: 47.6%;
  transform: translate(-50%, -50%);
  z-index: 2;
  display: grid;
  place-items: center;
  min-width: 10%;
  pointer-events: none;
}

.hole-text {
  color: #fffaf0;
  font-weight: 800;
  font-size: clamp(1.45rem, 3.8vw, 2.25rem);
  letter-spacing: 0.03em;
  line-height: 1;
  text-shadow:
    0 2.5px 0 rgba(18, 10, 6, 0.82),
    0 0 12px rgba(18, 10, 6, 0.55);
}

.hole-text.whole {
  font-size: clamp(1.1rem, 2.8vw, 1.65rem);
  letter-spacing: 0.06em;
}

.speaker {
  position: absolute;
  left: 3.5%;
  bottom: 12%;
  z-index: 4;
  width: clamp(54px, 10.5vw, 74px);
  height: clamp(54px, 10.5vw, 74px);
  padding: 0;
  border: 0;
  background: transparent;
  filter: drop-shadow(0 5px 6px rgba(20, 44, 16, 0.34));
  transition: transform 90ms ease;
}

.speaker img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}

.speaker:active:not(:disabled) {
  transform: scale(0.93);
}

.choices {
  position: absolute;
  left: 50%;
  bottom: 4.5%;
  transform: translateX(-50%);
  display: flex;
  gap: clamp(10px, 2.4vw, 22px);
  z-index: 4;
}

.choices.shake {
  animation: shake 0.42s ease;
}

.leaf {
  width: clamp(68px, 13.5vw, 98px);
  height: clamp(58px, 11.5vw, 84px);
  min-width: 52px;
  min-height: 50px;
  border: 0;
  background-color: transparent;
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  display: grid;
  place-items: center;
  padding: 0;
  filter: drop-shadow(0 5px 5px rgba(22, 46, 16, 0.34));
  transition: transform 90ms ease;
}

.leaf.whole {
  width: clamp(92px, 17.5vw, 124px);
}

.leaf:disabled {
  opacity: 0.92;
}

.leaf:not(:disabled):hover {
  transform: translateY(-2px) scale(1.03);
}

.leaf:not(:disabled):active {
  transform: translateY(2px) scale(0.95);
}

.leaf.leaf-correct {
  animation: leaf-bounce 0.45s ease;
}

.leaf.leaf-hint {
  filter:
    drop-shadow(0 0 10px rgba(255, 224, 112, 0.95))
    drop-shadow(0 5px 5px rgba(22, 46, 16, 0.34));
  animation: leaf-hint-pulse 1.1s ease-in-out infinite;
}

@keyframes leaf-hint-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: translateY(-3px) scale(1.06);
  }
}

.leaf-text {
  color: #fffdf6;
  font-weight: 800;
  font-size: clamp(1.35rem, 3.4vw, 1.95rem);
  text-shadow:
    0 2px 0 rgba(20, 42, 16, 0.65),
    0 0 8px rgba(20, 42, 16, 0.35);
  text-transform: lowercase;
}

.bloom-note {
  position: absolute;
  left: 50%;
  top: 12%;
  transform: translateX(-50%);
  margin: 0;
  padding: 8px 18px;
  border-radius: 999px;
  border: 2px solid #c9923b;
  background: rgba(255, 253, 247, 0.96);
  color: #5c3816;
  font-weight: 800;
  z-index: 6;
  box-shadow: var(--shadow);
}

.hint {
  margin: 10px 0 0;
  text-align: center;
  color: #5b7644;
  font-size: 0.9rem;
  font-weight: 700;
}

.tap {
  touch-action: manipulation;
}

@keyframes shake {
  0%,
  100% {
    transform: translateX(-50%);
  }
  20% {
    transform: translateX(calc(-50% - 8px));
  }
  40% {
    transform: translateX(calc(-50% + 8px));
  }
  60% {
    transform: translateX(calc(-50% - 6px));
  }
  80% {
    transform: translateX(calc(-50% + 6px));
  }
}

@keyframes leaf-bounce {
  0% {
    transform: scale(1);
  }
  35% {
    transform: scale(1.14);
  }
  65% {
    transform: scale(0.96);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes star-pulse {
  0% {
    transform: scale(1);
  }
  40% {
    transform: scale(1.28);
  }
  100% {
    transform: scale(1);
  }
}

@media (max-width: 640px) {
  .orchard {
    padding: 16px 12px 20px;
    border-radius: 22px;
  }

  .titles h1 {
    font-size: 1.12rem;
  }

  .zh {
    font-size: 0.84rem;
  }

  .star {
    width: 18px;
    height: 18px;
  }

  .stage {
    aspect-ratio: 4 / 5;
    border-radius: 18px;
  }

  .hole-wrap {
    left: 50.4%;
    top: 47.6%;
  }

  .hole-text {
    font-size: clamp(1.6rem, 6.2vw, 2.1rem);
  }

  .speaker {
    left: 4%;
    bottom: 18%;
    width: clamp(52px, 15vw, 66px);
    height: clamp(52px, 15vw, 66px);
  }

  .choices {
    bottom: 5.5%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .choices.shake,
  .leaf.leaf-correct,
  .star.star-pulse {
    animation: none;
  }
  .leaf,
  .speaker {
    transition: none;
  }
}
</style>
