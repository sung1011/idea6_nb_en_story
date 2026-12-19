<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import CorrectBurst from './correctBurst.vue'
import GameWinBanner from './gameWinBanner.vue'
import type { LearnItem } from '@/types/story'
import { mediaUrl } from '@/utils/mediaUrl'
import {
  playCorrectChime,
  playTileTap,
  playWrongWood,
  warmCorrectChime,
} from '@/utils/correctChime'
import {
  recordGameWin,
  recordWordHit,
  recordWordMiss,
  useWordOnlyMode,
} from '@/utils/mastery'
import { pickPraiseLine } from '@/utils/praiseLine'
import { loadStoryWordPool } from '@/utils/storyWordPool'
import {
  TILE_BUILDER_ROUNDS,
  buildTilePuzzle,
  pickTileBuilderWords,
  type TileChoice,
  type TilePuzzle,
} from '@/utils/phonicsTileBuilder'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

const props = defineProps<{
  storyId: string
}>()

const emit = defineEmits<{
  back: []
}>()

const { wordOnly } = useWordOnlyMode()
const loading = ref(true)
const error = ref('')
const pool = ref<LearnItem[]>([])
const storyTitle = ref('')
const puzzles = ref<TilePuzzle[]>([])
const roundIdx = ref(0)
const placed = ref<TileChoice[]>([])
const wrongTileId = ref('')
const solved = ref(false)
const finished = ref(false)
const misses = ref(0)
const burstTick = ref(0)
const burstText = ref('')

let audio: HTMLAudioElement | null = null
let advanceTimer = 0
let wrongTimer = 0

const current = computed(() => puzzles.value[roundIdx.value] ?? null)
const placedIds = computed(() => new Set(placed.value.map((t) => t.id)))
const bgSrc = computed(() => mediaUrl('games/phonics-tile-builder/img/bg.webp'))
const showPictureHint = computed(() => !wordOnly.value || solved.value)

const earnedStars = computed(() => {
  if (misses.value <= 1) return 3
  if (misses.value <= 4) return 2
  return 1
})

function wordMp3(word: string): string {
  const key = word.trim().toLowerCase()
  const rel = `games/wormhole-orchard/audio/${key}.mp3`
  return hashes[rel] ? mediaUrl(rel) : ''
}

function stopAudio() {
  resetSystemTts()
  if (audio) {
    audio.pause()
    audio.currentTime = 0
  }
}

function speakWord(word: string) {
  const clean = word.trim()
  if (!clean) return
  stopAudio()
  const src = wordMp3(clean)
  if (src) {
    if (!audio) audio = new Audio()
    audio.src = src
    void audio.play().catch(() => {
      speakFallback(clean)
    })
    return
  }
  speakFallback(clean)
}

function speakFallback(word: string) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  const u = new SpeechSynthesisUtterance(word)
  u.lang = 'en-US'
  u.rate = 0.85
  speakSystemTts(u)
}

function startRound() {
  if (advanceTimer) {
    window.clearTimeout(advanceTimer)
    advanceTimer = 0
  }
  const chosen = pickTileBuilderWords(pool.value, TILE_BUILDER_ROUNDS)
  puzzles.value = chosen.map((item) => buildTilePuzzle(item, wordOnly.value))
  roundIdx.value = 0
  placed.value = []
  solved.value = false
  finished.value = false
  misses.value = 0
  wrongTileId.value = ''
  if (puzzles.value[0]) {
    window.setTimeout(() => speakWord(puzzles.value[0]!.word), 240)
  }
}

function onTapTile(tile: TileChoice) {
  warmCorrectChime()
  const puzzle = current.value
  if (!puzzle || solved.value || finished.value) return
  if (placedIds.value.has(tile.id)) return

  const expected = puzzle.slots[placed.value.length]
  if (tile.grapheme === expected) {
    placed.value = [...placed.value, tile]
    playTileTap(placed.value.length - 1)
    if (placed.value.length === puzzle.slots.length) {
      solved.value = true
      recordWordHit(puzzle.word)
      playCorrectChime()
      burstText.value = pickPraiseLine()
      burstTick.value += 1
      window.setTimeout(() => speakWord(puzzle.word), 220)
      advanceTimer = window.setTimeout(() => {
        advanceTimer = 0
        if (roundIdx.value + 1 >= puzzles.value.length) {
          finished.value = true
          recordGameWin(props.storyId, 'phonics-tile-builder', earnedStars.value)
        } else {
          roundIdx.value += 1
          placed.value = []
          solved.value = false
          if (current.value) speakWord(current.value.word)
        }
      }, 1150)
    }
  } else {
    misses.value += 1
    recordWordMiss(puzzle.word)
    playWrongWood()
    wrongTileId.value = tile.id
    if (wrongTimer) window.clearTimeout(wrongTimer)
    wrongTimer = window.setTimeout(() => {
      wrongTileId.value = ''
      wrongTimer = 0
    }, 420)
  }
}

function onReplay() {
  warmCorrectChime()
  if (current.value) speakWord(current.value.word)
}

onMounted(async () => {
  try {
    const loaded = await loadStoryWordPool(props.storyId)
    pool.value = loaded.items
    storyTitle.value = loaded.titleZh ? `${loaded.title} · ${loaded.titleZh}` : loaded.title
    if (pool.value.length === 0) {
      error.value = 'No practice words found for this story.'
    } else {
      startRound()
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load words'
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  stopAudio()
  if (advanceTimer) window.clearTimeout(advanceTimer)
  if (wrongTimer) window.clearTimeout(wrongTimer)
})
</script>

<template>
  <section class="builder" :style="{ '--bg': `url(${bgSrc})` }" aria-label="Phonics Tile Builder">
    <header class="hud">
      <button type="button" class="pill back tap" aria-label="Back to Games" @click="emit('back')">
        ← Games
      </button>
      <div class="hud-mid">
        <span class="game-name">Phonics Tile Builder</span>
        <span v-if="storyTitle" class="story-sub">{{ storyTitle }}</span>
      </div>
      <div class="hud-right">
        <span v-if="wordOnly" class="mode-tag">Word Only</span>
        <span class="progress-pill">{{ Math.min(roundIdx + 1, puzzles.length || 1) }}/{{ puzzles.length || TILE_BUILDER_ROUNDS }}</span>
      </div>
    </header>

    <div class="stage">
      <p v-if="loading" class="status">Preparing clay tiles…</p>
      <p v-else-if="error" class="status error">{{ error }}</p>

      <div v-else-if="current" class="board">
        <div class="prompt-card">
          <div class="picture-box" :class="{ hidden: !showPictureHint }">
            <img
              v-if="showPictureHint && current.image"
              :src="mediaUrl(current.image)"
              :alt="solved ? current.word : 'Listen and spell'"
            />
            <span v-else class="mystery-ico" aria-hidden="true">?</span>
          </div>
          <div class="prompt-meta">
            <button type="button" class="speak-btn tap" aria-label="Listen again" @click="onReplay">
              <span class="spk-ico" aria-hidden="true">🔊</span>
              <span>Listen &amp; Build</span>
            </button>
            <p v-if="current.gloss" class="gloss-hint">{{ current.gloss }}</p>
          </div>
        </div>

        <div class="tray" :class="{ solved }" role="group" aria-label="Spelling tray">
          <div
            v-for="(_slot, idx) in current.slots"
            :key="`${current.word}-${idx}`"
            class="slot"
            :class="{
              filled: idx < placed.length,
              active: idx === placed.length && !solved,
              done: solved,
            }"
          >
            <span v-if="placed[idx]" class="slot-text">{{ placed[idx]!.grapheme }}</span>
            <span v-else class="slot-dot" aria-hidden="true">•</span>
          </div>
        </div>

        <div class="bank" role="group" aria-label="Clay letter tiles">
          <button
            v-for="(tile, idx) in current.tiles"
            :key="tile.id"
            type="button"
            class="clay-tile tap"
            :class="[
              `tone-${idx % 4}`,
              {
                used: placedIds.has(tile.id),
                shake: wrongTileId === tile.id,
              },
            ]"
            :disabled="placedIds.has(tile.id) || solved"
            @click="onTapTile(tile)"
          >
            {{ tile.grapheme }}
          </button>
        </div>
      </div>

      <CorrectBurst :tick="burstTick" :text="burstText" />

      <GameWinBanner
        v-if="finished"
        :stars="earnedStars"
        :sub="`${puzzles.length} words built!`"
        @play-again="startRound"
        @back="emit('back')"
      />
    </div>
  </section>
</template>

<style scoped>
.builder {
  position: relative;
  max-width: 860px;
  margin: 0 auto;
  min-height: min(640px, 84vh);
  display: flex;
  flex-direction: column;
  border: 3px solid var(--outline);
  border-radius: 30px;
  overflow: hidden;
  background-color: #f6e7cb;
  background-image: linear-gradient(180deg, rgba(255, 249, 236, 0.28), rgba(246, 231, 203, 0.34)), var(--bg);
  background-size: cover;
  background-position: center;
  box-shadow: var(--book-stack);
}

.hud {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 18px;
  background: rgba(255, 251, 242, 0.9);
  border-bottom: 2.5px solid rgba(43, 60, 56, 0.22);
  backdrop-filter: blur(6px);
}

.hud-mid {
  flex: 1;
  min-width: 0;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.game-name {
  font-weight: 800;
  font-size: 1.08rem;
  color: var(--ink);
}

.story-sub {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hud-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pill {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #effaf8 0%, #d8f0ec 100%);
  color: var(--teal-dark);
  font: inherit;
  font-weight: 800;
  box-shadow: 0 3px 0 var(--outline);
}

.pill:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

.mode-tag {
  padding: 4px 10px;
  border-radius: 999px;
  background: #fde2d8;
  border: 1.5px solid var(--coral-dark);
  color: var(--coral-dark);
  font-size: 0.72rem;
  font-weight: 800;
}

.progress-pill {
  padding: 5px 12px;
  border-radius: 999px;
  background: #fff8e4;
  border: 2px solid var(--outline);
  color: #6b420c;
  font-weight: 800;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}

.stage {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 20px 18px 28px;
}

.status {
  padding: 12px 18px;
  border-radius: 18px;
  background: rgba(255, 253, 248, 0.94);
  border: 2px solid var(--outline);
  font-weight: 700;
}

.status.error {
  color: var(--coral-dark);
}

.board {
  width: 100%;
  max-width: 660px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
}

.prompt-card {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px 20px;
  border-radius: 26px;
  border: 3px solid var(--outline);
  background: linear-gradient(180deg, rgba(255, 254, 250, 0.97), rgba(252, 243, 224, 0.96));
  box-shadow: 0 6px 0 rgba(43, 60, 56, 0.22);
}

.picture-box {
  width: 112px;
  height: 112px;
  border-radius: 20px;
  border: 2.5px solid rgba(43, 60, 56, 0.22);
  background: #f7efe0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.picture-box img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.picture-box.hidden {
  background: linear-gradient(135deg, #fff5dc 0%, #f5dfb8 100%);
}

.mystery-ico {
  font-size: 2.6rem;
  font-weight: 900;
  color: #b47824;
}

.prompt-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.speak-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 18px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ff8b6c 0%, var(--coral) 100%);
  color: #fff;
  font: inherit;
  font-weight: 800;
  font-size: 1rem;
  box-shadow: 0 4px 0 var(--outline);
}

.speak-btn:active {
  transform: translateY(2px);
  box-shadow: 0 2px 0 var(--outline);
}

.gloss-hint {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 700;
  color: var(--muted);
}

.tray {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  padding: 16px 22px;
  border-radius: 24px;
  border: 3px solid #7d5228;
  background: linear-gradient(180deg, #dcb07a 0%, #c69258 100%);
  box-shadow:
    inset 0 3px 6px rgba(85, 50, 18, 0.25),
    0 6px 0 rgba(43, 60, 56, 0.24);
  transition: transform 180ms ease;
}

.tray.solved {
  transform: scale(1.04);
  border-color: #2c8a72;
}

.slot {
  min-width: 64px;
  height: 68px;
  padding: 0 12px;
  border-radius: 18px;
  border: 2.5px dashed rgba(94, 58, 22, 0.45);
  background: rgba(255, 249, 236, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.7rem;
  font-weight: 900;
  color: var(--ink);
  transition: transform 140ms ease, background 140ms ease, border-color 140ms ease;
}

.slot.active {
  border-style: solid;
  border-color: var(--coral);
  background: #fffdf7;
  box-shadow: 0 0 0 4px rgba(226, 104, 75, 0.2);
}

.slot.filled {
  border-style: solid;
  border-color: var(--outline);
  background: linear-gradient(180deg, #fffefb 0%, #fae9c3 100%);
  box-shadow: 0 4px 0 var(--outline);
  animation: popIn 180ms cubic-bezier(0.2, 1.3, 0.4, 1);
}

.slot.done {
  background: linear-gradient(180deg, #dff9f2 0%, #a9ead8 100%);
  color: #135547;
}

.slot-dot {
  color: rgba(125, 82, 40, 0.4);
  font-size: 1.6rem;
}

.bank {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.clay-tile {
  min-width: 68px;
  height: 68px;
  padding: 0 16px;
  border-radius: 20px;
  border: 3px solid var(--outline);
  font: inherit;
  font-size: 1.65rem;
  font-weight: 900;
  color: var(--ink);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.8),
    0 5px 0 var(--outline);
  transition: transform 110ms ease, opacity 160ms ease, box-shadow 110ms ease;
}

.clay-tile:hover:not(:disabled) {
  transform: translateY(-2px);
}

.clay-tile:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow: 0 2px 0 var(--outline);
}

.clay-tile.tone-0 {
  background: linear-gradient(180deg, #ffe3d8 0%, #f9c1ae 100%);
}
.clay-tile.tone-1 {
  background: linear-gradient(180deg, #fff4cc 0%, #fbe08e 100%);
}
.clay-tile.tone-2 {
  background: linear-gradient(180deg, #d7f5ef 0%, #a5e4d7 100%);
}
.clay-tile.tone-3 {
  background: linear-gradient(180deg, #ece3ff 0%, #d3c0fa 100%);
}

.clay-tile.used {
  opacity: 0.25;
  transform: scale(0.92);
  box-shadow: none;
}

.clay-tile.shake {
  animation: wobble 360ms ease;
  border-color: var(--coral-dark);
}

@keyframes popIn {
  from {
    transform: scale(0.75);
  }
  to {
    transform: scale(1);
  }
}

@keyframes wobble {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-7px) rotate(-3deg);
  }
  60% {
    transform: translateX(7px) rotate(3deg);
  }
}

@media (max-width: 560px) {
  .prompt-card {
    flex-direction: column;
    text-align: center;
  }
  .prompt-meta {
    align-items: center;
  }
  .slot,
  .clay-tile {
    min-width: 56px;
    height: 58px;
    font-size: 1.4rem;
  }
}
</style>
