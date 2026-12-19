<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { mediaUrl } from '@/utils/mediaUrl'
import { phonicsSpeakCue, segmentPhonics } from '@/utils/phonics'
import { playTileTap } from '@/utils/correctChime'
import { speakSystemTts } from '@/utils/systemTts'

export type GlossAnchor = Pick<DOMRect, 'top' | 'left' | 'width' | 'height' | 'bottom' | 'right'>

const props = defineProps<{
  heading?: string
  body: string
  image?: string | null
  playingEn?: boolean
  playingZh?: boolean
  showCn?: boolean
  anchor: GlossAnchor
  ariaLabel?: string
}>()

const imageSrc = computed(() => mediaUrl(props.image))
const graphemes = computed(() => (props.heading ? segmentPhonics(props.heading) : []))
const activeGrapheme = ref(-1)
let stepTimers: number[] = []

function clearStepTimers() {
  for (const id of stepTimers) window.clearTimeout(id)
  stepTimers = []
  activeGrapheme.value = -1
}

function animateGraphemes() {
  clearStepTimers()
  const count = graphemes.value.length
  if (count <= 1) return
  for (let idx = 0; idx < count; idx += 1) {
    stepTimers.push(
      window.setTimeout(() => {
        activeGrapheme.value = idx
      }, idx * 170),
    )
  }
  stepTimers.push(
    window.setTimeout(() => {
      activeGrapheme.value = -1
    }, count * 170 + 260),
  )
}

const emit = defineEmits<{
  chinese: []
  speakEn: []
  close: []
}>()

function onSpeakWord() {
  animateGraphemes()
  emit('speakEn')
}

function onTapPhoneme(part: string, idx: number) {
  clearStepTimers()
  activeGrapheme.value = idx
  playTileTap(idx)
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    const utter = new SpeechSynthesisUtterance(phonicsSpeakCue(part))
    utter.lang = 'en-US'
    utter.rate = 0.85
    utter.pitch = 1.1
    speakSystemTts(utter)
  }
  stepTimers.push(
    window.setTimeout(() => {
      if (activeGrapheme.value === idx) activeGrapheme.value = -1
    }, 360),
  )
}

const panelRef = ref<HTMLElement | null>(null)
const placement = ref<'above' | 'below'>('above')
const panelStyle = ref<Record<string, string>>({
  top: '0px',
  left: '0px',
})
const arrowOffset = ref(24)

const MARGIN = 8
const GAP = 12

function positionPanel() {
  const el = panelRef.value
  if (!el) return
  const box = el.getBoundingClientRect()
  const width = box.width || 240
  const height = box.height || 120
  const vw = window.innerWidth
  const vh = window.innerHeight
  const { anchor } = props

  let left = anchor.left + anchor.width / 2 - width / 2
  left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - width - MARGIN))

  let top = anchor.top - height - GAP
  let nextPlacement: 'above' | 'below' = 'above'
  if (top < MARGIN) {
    top = anchor.bottom + GAP
    nextPlacement = 'below'
  }
  if (top + height > vh - MARGIN) {
    top = Math.max(MARGIN, vh - height - MARGIN)
  }

  const centerX = anchor.left + anchor.width / 2
  arrowOffset.value = Math.min(Math.max(16, centerX - left), width - 16)
  placement.value = nextPlacement
  panelStyle.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    '--arrow-x': `${Math.round(arrowOffset.value)}px`,
  }
}

watch(
  () => [
    props.heading,
    props.body,
    props.image,
    props.anchor.top,
    props.anchor.left,
    props.anchor.width,
    props.anchor.height,
  ],
  async () => {
    await nextTick()
    positionPanel()
  },
)

watch(
  () => props.playingEn,
  (playing) => {
    if (playing) animateGraphemes()
  },
)

onMounted(async () => {
  await nextTick()
  positionPanel()
  if (props.heading) animateGraphemes()
})

onUnmounted(() => {
  clearStepTimers()
})
</script>

<template>
  <Teleport to="body">
    <aside
      ref="panelRef"
      class="gloss"
      :class="[placement, { 'no-cn': !showCn }]"
      :style="panelStyle"
      role="dialog"
      :aria-label="ariaLabel || 'Word meaning'"
      data-gloss-panel
    >
      <button type="button" class="close" aria-label="Close" @click="emit('close')">
        ✕
      </button>
      <div v-if="imageSrc" class="art">
        <img :src="imageSrc" :alt="heading || body" @load="positionPanel" />
      </div>
      <button
        v-if="heading"
        type="button"
        class="word"
        :aria-pressed="playingEn"
        :aria-label="`Play ${heading}`"
        @click="onSpeakWord"
      >
        <svg class="word-ico" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path
            fill="currentColor"
            d="M8.8 2.7a.8.8 0 0 1 .8.8v9a.8.8 0 0 1-1.32.6L4.9 10.3H2.8A1.3 1.3 0 0 1 1.5 9V7a1.3 1.3 0 0 1 1.3-1.3h2.1L8.28 2.9a.8.8 0 0 1 .52-.2Zm2.9 2.3a.75.75 0 0 1 1.06.08 5.2 5.2 0 0 1 0 5.84.75.75 0 1 1-1.14-.98 3.7 3.7 0 0 0 0-3.88.75.75 0 0 1 .08-1.06Z"
          />
        </svg>
        <span>{{ heading }}</span>
      </button>
      <div v-if="graphemes.length > 1" class="phonics" aria-label="Tap letters to sound out">
        <button
          v-for="(part, idx) in graphemes"
          :key="`${part}-${idx}`"
          type="button"
          class="phoneme"
          :class="{ lit: activeGrapheme === idx }"
          :aria-label="`Sound ${part}`"
          @click.stop="onTapPhoneme(part, idx)"
        >{{ part }}</button>
      </div>
      <p class="meaning" :class="{ solo: !heading }">{{ body }}</p>
      <button
        v-if="showCn"
        type="button"
        class="chip zh tap side-chip"
        :class="{ open: playingZh }"
        aria-label="Play Chinese"
        :aria-pressed="playingZh"
        @click="emit('chinese')"
      >
        <svg class="side-icon icon-bubble" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M4.4 3.8h15.2A2.8 2.8 0 0 1 22.4 6.6v8.1a2.8 2.8 0 0 1-2.8 2.8h-7.15l-5.35 4.05v-4.05H4.4A2.8 2.8 0 0 1 1.6 14.7V6.6A2.8 2.8 0 0 1 4.4 3.8Z"
          />
        </svg>
        <span>CN</span>
      </button>
      <span class="arrow" aria-hidden="true" />
    </aside>
  </Teleport>
</template>

<style scoped>
.gloss {
  position: fixed;
  z-index: 80;
  box-sizing: border-box;
  min-width: 212px;
  max-width: min(332px, calc(100vw - 16px));
  padding: 16px 56px 16px 16px;
  border-radius: 24px;
  border: 3px solid var(--outline);
  background: linear-gradient(180deg, #fffefb 0%, #fcf4e3 100%);
  color: var(--ink);
  box-shadow: var(--book-stack);
  font-family: inherit;
}

.art {
  width: clamp(128px, 36vw, 156px);
  height: clamp(128px, 36vw, 156px);
  margin: 0 0 12px;
  overflow: hidden;
  border-radius: 18px;
  border: 2.5px solid rgba(43, 60, 56, 0.22);
  background: var(--sand);
  box-shadow: 0 4px 10px rgba(43, 60, 56, 0.12);
}

.art img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.word {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  max-width: 100%;
  margin: 0;
  padding: 4px 10px 4px 8px;
  border: 1.5px solid rgba(180, 67, 41, 0.28);
  border-radius: 999px;
  background: var(--coral-light);
  color: var(--coral-dark);
  font-family: inherit;
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}

.word-ico {
  flex-shrink: 0;
  opacity: 0.85;
}

.word[aria-pressed='true'] {
  background: #fbd6c8;
  box-shadow: 0 0 0 3px rgba(226, 104, 75, 0.28);
}

.phonics {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 7px 0 0 2px;
  cursor: pointer;
}

.phoneme {
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 8px;
  border: 1.5px solid rgba(43, 60, 56, 0.22);
  background: #fffdf7;
  color: var(--teal-dark);
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.14);
  transition: transform 110ms ease, background 110ms ease, border-color 110ms ease;
}

.phoneme.lit {
  transform: translateY(-2px) scale(1.08);
  background: #ffe89e;
  border-color: var(--outline);
  color: #5c3708;
}

.meaning {
  margin: 8px 0 12px 2px;
  color: var(--ink);
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1.38;
}

.meaning.solo {
  margin-top: 2px;
}

.gloss.no-cn .meaning {
  margin-bottom: 0;
}

.chip {
  padding: 8px 12px;
  border: 2px solid var(--outline);
  border-radius: 999px;
  background: var(--teal-light);
  color: var(--teal-dark);
  font-family: inherit;
  font-size: 0.92rem;
  font-weight: 800;
}

.chip.tap {
  min-height: 40px;
}

.chip.zh.open,
.chip.zh[aria-pressed='true'] {
  background: rgba(29, 138, 127, 0.28);
  box-shadow: 0 0 0 3px rgba(29, 138, 127, 0.28);
}

.side-chip {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  width: 46px;
  min-width: 46px;
  min-height: 48px;
  padding: 6px 4px 5px;
  font-size: 0.72rem;
  line-height: 1;
  letter-spacing: 0.02em;
}

.side-icon {
  display: block;
  width: 16px;
  height: 16px;
}

.close {
  position: absolute;
  top: 10px;
  right: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 2.5px solid var(--outline);
  border-radius: 50%;
  background: var(--cream);
  color: var(--ink);
  font-family: inherit;
  font-size: 1rem;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 2px 0 var(--outline);
}

.close:active {
  transform: translateY(2px);
  box-shadow: none;
}

.arrow {
  position: absolute;
  left: var(--arrow-x, 24px);
  width: 14px;
  height: 14px;
  background: #fcf4e3;
  border: 3px solid var(--outline);
  transform: translateX(-50%) rotate(45deg);
}

.gloss.above .arrow {
  bottom: -10px;
  border-top: 0;
  border-left: 0;
}

.gloss.below .arrow {
  top: -10px;
  background: #fffefb;
  border-bottom: 0;
  border-right: 0;
}
</style>
