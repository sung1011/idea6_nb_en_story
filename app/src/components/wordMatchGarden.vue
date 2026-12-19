<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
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
  WORD_MATCH_MIN_PAIRS,
  makeGardenTiles,
  pickWordCards,
  type GardenTile,
} from '@/utils/wordMatchGarden'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

type Phase = 'play' | 'done'

const error = ref('')
const loading = ref(true)
const storyTitle = ref('')
const pool = ref<LearnItem[]>([])
const tiles = ref<GardenTile[]>([])
const cleared = ref<Set<string>>(new Set())
const selectedId = ref<string | null>(null)
const shakingIds = ref<string[]>([])
const matchingIds = ref<string[]>([])
const phase = ref<Phase>('play')
const burstTick = ref(0)
const praise = ref('')
const mistakes = ref(0)
const earnedStars = ref(3)

let audio: HTMLAudioElement | null = null
let shakeTimer: ReturnType<typeof setTimeout> | null = null
let matchTimer: ReturnType<typeof setTimeout> | null = null
let uttering: SpeechSynthesisUtterance | null = null

const remaining = computed(() => tiles.value.filter((tile) => !cleared.value.has(tile.id)).length)
const pairCount = computed(() => Math.floor(tiles.value.length / 2))
const matchedPairs = computed(() => Math.floor(cleared.value.size / 2))
const boardBg = computed(() => mediaUrl('games/word-match-garden/img/bg.webp'))
const boardStyle = computed(() => {
  const src = boardBg.value
  return src ? { backgroundImage: `url("${src}")` } : {}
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
  if (matchTimer) {
    clearTimeout(matchTimer)
    matchTimer = null
  }
}

function dealRound() {
  clearTimers()
  stopAudio()
  selectedId.value = null
  shakingIds.value = []
  matchingIds.value = []
  burstTick.value = 0
  praise.value = ''
  mistakes.value = 0
  earnedStars.value = 3
  const picked = pickWordCards(pool.value)
  tiles.value = makeGardenTiles(picked)
  cleared.value = new Set()
  phase.value = 'play'
}

function isCleared(id: string) {
  return cleared.value.has(id)
}

function isSelected(id: string) {
  return selectedId.value === id
}

function isShaking(id: string) {
  return shakingIds.value.includes(id)
}

function isMatching(id: string) {
  return matchingIds.value.includes(id)
}

function tileById(id: string | null) {
  if (!id) return null
  return tiles.value.find((tile) => tile.id === id) ?? null
}

function finishMatch(first: GardenTile, second: GardenTile) {
  selectedId.value = null
  matchingIds.value = [first.id, second.id]
  recordWordHit(first.word)
  praise.value = pickPraiseLine()
  burstTick.value += 1
  playCorrectChime()
  matchTimer = setTimeout(() => {
    const next = new Set(cleared.value)
    next.add(first.id)
    next.add(second.id)
    cleared.value = next
    matchingIds.value = []
    selectedId.value = null
    if (next.size >= tiles.value.length) {
      earnedStars.value = mistakes.value <= 2 ? 3 : mistakes.value <= 5 ? 2 : 1
      recordGameWin(props.storyId, 'word-match-garden', earnedStars.value)
      phase.value = 'done'
    }
  }, 480)
}

function mismatch(first: GardenTile, second: GardenTile) {
  selectedId.value = null
  mistakes.value += 1
  recordWordMiss(first.word)
  playWrongWood()
  shakingIds.value = [first.id, second.id]
  shakeTimer = setTimeout(() => {
    shakingIds.value = []
  }, 420)
}

function tapTile(tile: GardenTile) {
  if (phase.value !== 'play') return
  if (isCleared(tile.id) || isMatching(tile.id)) return
  playWordAudio(tile.word)
  if (matchingIds.value.length) return
  if (shakingIds.value.length) shakingIds.value = []
  if (selectedId.value === tile.id) {
    selectedId.value = null
    return
  }
  const first = tileById(selectedId.value)
  if (!first) {
    selectedId.value = tile.id
    return
  }
  if (first.word.toLowerCase() === tile.word.toLowerCase() && first.kind !== tile.kind) {
    finishMatch(first, tile)
    return
  }
  mismatch(first, tile)
}

onMounted(async () => {
  try {
    const loaded = await loadStoryWordPool(props.storyId)
    storyTitle.value = loaded.title || ''
    const cards = loaded.items
    if (cards.length < WORD_MATCH_MIN_PAIRS) {
      error.value = 'Need at least 2 word cards to play.'
      return
    }
    pool.value = cards
    dealRound()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load garden'
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  stopAudio()
  clearTimers()
})
</script>

<template>
  <section class="garden">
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
        <h1>Word Match Garden</h1>
        <p class="zh">词卡小园</p>
      </div>
      <span v-if="pairCount" class="progress" aria-live="polite">
        <span class="tray" aria-hidden="true">
          <span
            v-for="idx in pairCount"
            :key="idx"
            class="pip"
            :class="{ lit: phase === 'done' || idx <= matchedPairs }"
          />
        </span>
        <span class="count">{{ matchedPairs }} / {{ pairCount }}</span>
      </span>
      <span v-else class="spacer" aria-hidden="true" />
    </header>

    <p v-if="error" class="status error">{{ error }}</p>
    <p v-else-if="loading" class="status">Loading…</p>

    <div v-else class="stage">
      <CorrectBurst :tick="burstTick" :text="praise" />
      <ul
        class="board"
        :class="{ 'has-selected': selectedId !== null && phase !== 'done' }"
        :style="boardStyle"
        aria-label="Word and picture tiles"
      >
        <li v-for="tile in tiles" :key="tile.id">
          <button
            type="button"
            class="tile tap"
            :class="[
              tile.kind,
              {
                selected: isSelected(tile.id),
                shake: isShaking(tile.id),
                matching: isMatching(tile.id),
                cleared: isCleared(tile.id) && phase !== 'done',
              },
            ]"
            :disabled="isCleared(tile.id) || phase === 'done'"
            :aria-label="tile.kind === 'word' ? `Word ${tile.word}` : wordOnly && tile.gloss ? `Meaning ${tile.gloss}` : `Picture ${tile.word}`"
            :aria-pressed="isSelected(tile.id)"
            @click="tapTile(tile)"
          >
            <span class="face">
              <span v-if="tile.kind === 'picture' && wordOnly && tile.gloss" class="word-only-face">
                {{ tile.gloss }}
              </span>
              <img
                v-else-if="tile.kind === 'picture'"
                class="art"
                :src="mediaUrl(tile.image)"
                :alt="tile.word"
                draggable="false"
              />
              <span v-else class="word">{{ tile.word }}</span>
            </span>
            <span v-if="isSelected(tile.id)" class="selected-badge" aria-hidden="true">★</span>
          </button>
        </li>
      </ul>
      <p class="hint">
        {{
          wordOnly
            ? `${remaining} tiles left · match each English word to its Chinese meaning`
            : `${remaining} tiles left · tap a word and its matching picture`
        }}
      </p>
      <GameWinBanner
        v-if="phase === 'done'"
        sub="Every word found its picture."
        :stars="earnedStars"
        :count="pairCount ? `${pairCount} pairs` : ''"
        @play-again="dealRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.garden {
  max-width: 720px;
  margin: 0 auto;
  background: linear-gradient(170deg, #fafef5 0%, #ecf7df 55%, #dceec9 100%);
  border: 3px solid #699b4c;
  border-radius: 28px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.9),
    0 6px 0 #497431,
    0 18px 36px rgba(38, 66, 24, 0.16);
  padding: 20px 22px 26px;
  color: #28421b;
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
  font-size: 1.36rem;
  color: #2e4c1e;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.85);
}

.zh {
  margin: 2px 0 0;
  color: #5e7c48;
  font-size: 0.92rem;
  font-weight: 600;
}

.back {
  min-height: 44px;
  padding: 0 15px;
  border: 2.5px solid #5c8a3e;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffffff 0%, #e6f4d3 100%);
  color: #2a461b;
  font: inherit;
  font-weight: 800;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 #456c2c;
}

.back:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 1px 0 #456c2c;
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
  font-weight: 800;
  line-height: 1;
}

.tray {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: linear-gradient(180deg, #fffef8 0%, #edf6dc 100%);
  border: 2px solid #699b4c;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 2px 0 #497431;
}

.pip {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #d7e7c4;
  box-shadow: inset 0 1px 2px rgba(45, 75, 28, 0.25);
}

.pip.lit {
  background: radial-gradient(circle at 35% 32%, #fffdf2 0%, #ffe27a 45%, #f0a824 100%);
  box-shadow: 0 0 6px rgba(244, 183, 64, 0.85);
}

.count {
  font-size: 0.68rem;
  color: #597643;
  font-variant-numeric: tabular-nums;
}

.status {
  text-align: center;
  color: #597643;
  padding: 28px 8px;
}

.error {
  color: var(--coral);
}

.stage {
  position: relative;
}

.board {
  list-style: none;
  max-width: 540px;
  margin: 0 auto;
  padding: 24px 22px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  border-radius: 24px;
  border: 3px solid #699b4c;
  overflow: visible;
  background-color: #6ea850;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  box-shadow:
    inset 0 0 22px rgba(28, 56, 18, 0.22),
    0 10px 22px rgba(36, 66, 22, 0.16);
}

.board > li {
  position: relative;
  min-width: 0;
  overflow: visible;
}

.board > li:has(.tile.selected) {
  z-index: 2;
}

.board.has-selected .tile:not(.selected):not(.cleared):not(.matching):not(.shake) {
  opacity: 0.82;
}

.tile {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  padding: 0;
  border: 3px solid #354a2b;
  border-radius: 20px;
  background: linear-gradient(180deg, #ffffff 0%, #faf2df 100%);
  color: inherit;
  font: inherit;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.92),
    0 5px 0 rgba(32, 54, 20, 0.34),
    0 8px 14px rgba(24, 44, 14, 0.18);
  overflow: visible;
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease,
    border-color 0.18s ease,
    opacity 0.18s ease,
    background-color 0.18s ease;
}

.tile.word {
  background: linear-gradient(180deg, #fffef9 0%, #ffefc8 100%);
}

.tile.word .face::after {
  content: '';
  position: absolute;
  inset: 6px;
  border-radius: 12px;
  border: 1.5px dashed rgba(180, 114, 42, 0.35);
  pointer-events: none;
}

.tile.picture .face {
  inset: 5px;
  border-radius: 13px;
  border: 1.5px solid rgba(53, 74, 43, 0.14);
}

.tile.selected {
  z-index: 2;
  border-color: #ef9216;
  background: #fffdf7;
  box-shadow:
    0 0 0 3px #fffdf7,
    0 0 0 7px #ffd166,
    0 12px 22px rgba(32, 54, 20, 0.32);
  transform: translateY(-4px) scale(1.05);
}

.tile.word.selected {
  background: linear-gradient(180deg, #fffdf2 0%, #ffe89e 100%);
}

.tile.shake,
.tile.matching {
  transition: none;
}

.tile.matching {
  animation: match-pop 0.48s ease;
  border-color: var(--teal-dark);
  background: #e7f6ef;
}

.tile.shake {
  animation: shake 0.42s ease;
}

.tile.cleared {
  visibility: hidden;
  pointer-events: none;
}

.tile:not(:disabled):hover:not(.selected) {
  transform: translateY(-2px);
}

.tile:not(:disabled):active {
  transform: translateY(2px) scale(0.98);
}

.tile.selected:not(:disabled):active {
  transform: translateY(-4px) scale(1.05);
}

.face {
  position: absolute;
  inset: 0;
  display: block;
  border-radius: 17px;
  overflow: hidden;
  pointer-events: none;
}

.art {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

.selected-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  z-index: 3;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 2.5px solid #fff;
  border-radius: 50%;
  background: linear-gradient(180deg, #ffb62e 0%, #ef8a12 100%);
  color: #fff;
  font-size: 13px;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 3px 6px rgba(40, 28, 8, 0.28);
  pointer-events: none;
}

.word {
  display: grid;
  place-items: center;
  height: 100%;
  padding: 10px;
  color: #a83c24;
  font-size: clamp(1.04rem, 4.2vw, 1.48rem);
  font-weight: 800;
  line-height: 1.15;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.8);
  text-transform: lowercase;
}

.hint {
  margin: 12px 0 0;
  text-align: center;
  color: #557240;
  font-size: 0.9rem;
  font-weight: 700;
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

@keyframes match-pop {
  0% {
    transform: scale(1);
  }
  35% {
    transform: scale(1.08);
  }
  100% {
    transform: scale(0.92);
    opacity: 0.35;
  }
}

@media (max-width: 480px) {
  .garden {
    padding: 16px 12px 20px;
    border-radius: 22px;
  }

  .board {
    gap: 9px;
    padding: 15px 13px;
    border-radius: 20px;
  }

  .titles h1 {
    font-size: 1.12rem;
  }

  .pip {
    width: 10px;
    height: 10px;
  }

  .word {
    font-size: clamp(0.92rem, 4.8vw, 1.2rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .tile,
  .tile.selected,
  .tile:not(:disabled):hover:not(.selected),
  .tile:not(:disabled):active,
  .tile.selected:not(:disabled):active {
    transition: none;
    transform: none;
  }

  .tile.shake,
  .tile.matching {
    animation: none;
  }
}
</style>
