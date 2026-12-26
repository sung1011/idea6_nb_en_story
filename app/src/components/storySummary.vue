<script setup lang="ts">
import { computed, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import type { LearnItem, StoryPhrase } from '@/types/story'
import { mediaUrl } from '@/utils/mediaUrl'
import { playTileTap } from '@/utils/correctChime'

const props = defineProps<{
  storyId?: string
  words: LearnItem[]
  phrases: StoryPhrase[]
  patterns?: string[]
  playingPhrase?: string | null
  openWord?: string | null
}>()

const emit = defineEmits<{
  openWord: [item: LearnItem, event: Event]
  playPhrase: [item: StoryPhrase]
  openTrophy: []
}>()

const trophyThumbUrl = computed(() => {
  if (!props.storyId) return ''
  const rel = `images/trophies/${props.storyId}.webp`
  return hashes[rel] ? mediaUrl(rel) : ''
})

const activePattern = ref<string | null>(null)
const filledWords = ref<string[]>([])
const activeBlank = ref(0)
const popBlank = ref(-1)

const fillablePatterns = computed(() =>
  (props.patterns ?? []).filter((pat) => /_{2,}/.test(pat)),
)

const patternChunks = computed(() => {
  if (!activePattern.value) return [] as string[]
  return activePattern.value.split(/_{2,}/)
})

const blankCount = computed(() => Math.max(0, patternChunks.value.length - 1))

const builtSentence = computed(() => {
  if (!activePattern.value || blankCount.value === 0) return ''
  for (let i = 0; i < blankCount.value; i += 1) {
    if (!filledWords.value[i]) return ''
  }
  let out = ''
  for (let i = 0; i < patternChunks.value.length; i += 1) {
    out += patternChunks.value[i] ?? ''
    if (i < blankCount.value) out += filledWords.value[i] ?? ''
  }
  return out
})

function imageSrc(file: string | null) {
  return mediaUrl(file)
}

function isOpen(word: string) {
  return props.openWord?.toLowerCase() === word.trim().toLowerCase()
}

function onSelectPattern(pat: string) {
  playTileTap(0)
  if (activePattern.value === pat) {
    activePattern.value = null
    filledWords.value = []
    activeBlank.value = 0
    return
  }
  activePattern.value = pat
  const count = Math.max(0, pat.split(/_{2,}/).length - 1)
  filledWords.value = Array.from({ length: count }, () => '')
  activeBlank.value = 0
  if (count === 0) {
    emit('playPhrase', { phrase: pat, phraseZh: '' })
  }
}

function onSelectBlank(idx: number) {
  activeBlank.value = idx
  playTileTap(idx)
}

function onFillPatternWord(word: string, idx: number) {
  if (!activePattern.value || blankCount.value === 0) return
  playTileTap(idx + 1)
  const target = Math.min(activeBlank.value, blankCount.value - 1)
  const next = [...filledWords.value]
  next[target] = word
  filledWords.value = next
  popBlank.value = -1
  requestAnimationFrame(() => {
    popBlank.value = target
  })
  const nextEmpty = next.findIndex((w) => !w)
  if (nextEmpty >= 0) {
    activeBlank.value = nextEmpty
    return
  }
  activeBlank.value = (target + 1) % blankCount.value
  let sentence = ''
  for (let i = 0; i < patternChunks.value.length; i += 1) {
    sentence += patternChunks.value[i] ?? ''
    if (i < blankCount.value) sentence += next[i] ?? ''
  }
  emit('playPhrase', { phrase: sentence, phraseZh: '' })
}
</script>

<template>
  <section class="summary" aria-label="Story summary">
    <div v-if="trophyThumbUrl" class="trophy-banner">
      <div class="trophy-thumb">
        <img :src="trophyThumbUrl" alt="Story 3D clay trophy" />
      </div>
      <div class="trophy-copy">
        <span class="trophy-kicker">★ Story Complete · 3D Clay Trophy Unlocked!</span>
        <p class="trophy-desc">You earned this story’s custom Blender 3D clay keepsake. Spin it 360° in your Trophy Room!</p>
      </div>
      <button type="button" class="trophy-open-btn" @click="emit('openTrophy')">
        <span>🏆 Spin in 3D</span>
      </button>
    </div>

    <div class="sec-head">
      <h2>Words</h2>
      <span class="sec-badge">{{ words.length }}</span>
    </div>
    <div class="word-grid">
      <button
        v-for="item in words"
        :key="item.word"
        type="button"
        class="word-card"
        :class="{ open: isOpen(item.word) }"
        @click="emit('openWord', item, $event)"
      >
        <span v-if="imageSrc(item.image)" class="thumb">
          <img :src="imageSrc(item.image)" :alt="item.word" />
        </span>
        <span class="en">{{ item.word }}</span>
        <span v-if="item.gloss" class="zh">{{ item.gloss }}</span>
      </button>
    </div>

    <template v-if="patterns && patterns.length">
      <div class="sec-head sentences-head">
        <h2>Patterns · 核心句式</h2>
        <span class="sec-badge">{{ patterns.length }}</span>
        <span v-if="fillablePatterns.length" class="sec-tip">Tap to build a sentence!</span>
      </div>
      <div class="patterns">
        <button
          v-for="pat in patterns"
          :key="pat"
          type="button"
          class="pattern-pill tap"
          :class="{ active: activePattern === pat }"
          @click="onSelectPattern(pat)"
        >
          {{ pat }}
        </button>
      </div>

      <div v-if="activePattern && blankCount > 0" class="pattern-builder">
        <div class="built-line">
          <template v-for="(chunk, idx) in patternChunks" :key="`chunk-${idx}`">
            <span v-if="chunk">{{ chunk }}</span>
            <button
              v-if="idx < blankCount"
              type="button"
              class="blank-slot"
              :class="{
                filled: Boolean(filledWords[idx]),
                focused: activeBlank === idx,
                pop: popBlank === idx,
              }"
              @click="onSelectBlank(idx)"
            >
              {{ filledWords[idx] || '___' }}
            </button>
          </template>
          <button
            v-if="builtSentence"
            type="button"
            class="say-btn tap"
            aria-label="Read built sentence"
            @click="emit('playPhrase', { phrase: builtSentence, phraseZh: '' })"
          >
            🔊
          </button>
        </div>
        <div class="fill-words" aria-label="Pick a word to fill the blank">
          <button
            v-for="(item, idx) in words"
            :key="`fill-${item.word}`"
            type="button"
            class="fill-chip tap"
            :class="{ picked: filledWords.includes(item.word) }"
            @click="onFillPatternWord(item.word, idx)"
          >
            {{ item.word }}
          </button>
        </div>
      </div>
    </template>

    <div class="sec-head sentences-head">
      <h2>Phrases · 重点短语</h2>
      <span class="sec-badge">{{ phrases.length }}</span>
    </div>
    <ul class="phrases">
      <li v-for="item in phrases" :key="item.phrase">
        <button
          type="button"
          class="chip phrase"
          :class="{ playing: playingPhrase === item.phrase }"
          :aria-label="`Play phrase ${item.phrase}`"
          :aria-pressed="playingPhrase === item.phrase"
          @click="emit('playPhrase', item)"
        >
          <span class="phrase-en">{{ item.phrase }}</span>
          <span v-if="item.phraseZh" class="phrase-zh">{{ item.phraseZh }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.summary {
  padding: 6px 2px 6px;
}

.trophy-banner {
  display: grid;
  grid-template-columns: 76px 1fr auto;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
  padding: 12px 14px;
  border-radius: 22px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(135deg, #fffdf0 0%, #fcebc2 60%, #f8dfa2 100%);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.85),
    0 4px 0 rgba(43, 60, 56, 0.24);
}

.trophy-thumb {
  width: 76px;
  height: 76px;
  border-radius: 16px;
  overflow: hidden;
  border: 2px solid var(--outline);
  background: #faf4e6;
}

.trophy-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.trophy-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.trophy-kicker {
  color: #7c4909;
  font-size: 0.96rem;
  font-weight: 800;
  line-height: 1.2;
}

.trophy-desc {
  margin: 0;
  color: #6b522c;
  font-size: 0.82rem;
  font-weight: 600;
  line-height: 1.3;
}

.trophy-open-btn {
  min-height: 40px;
  padding: 0 15px;
  border-radius: 14px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #f18367 0%, #df6548 100%);
  color: #fff;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 3px 0 var(--outline);
  transition: transform 100ms ease;
}

.trophy-open-btn:hover {
  transform: translateY(-1px);
}

.trophy-open-btn:active {
  transform: translateY(2px);
}

@media (max-width: 600px) {
  .trophy-banner {
    grid-template-columns: 64px 1fr;
  }

  .trophy-thumb {
    width: 64px;
    height: 64px;
  }

  .trophy-open-btn {
    grid-column: 1 / -1;
    width: 100%;
  }
}

.sec-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 0 12px;
}

.sentences-head {
  margin-top: 22px;
}

h2 {
  margin: 0;
  color: var(--teal-dark);
  font-size: 1.22rem;
  font-weight: 800;
}

.sec-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--cream);
  border: 1.5px solid rgba(43, 60, 56, 0.18);
  color: var(--muted);
  font-size: 0.78rem;
  font-weight: 800;
}

.sec-tip {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--coral-dark);
}

.word-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  gap: 12px;
}

.word-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 8px 8px 12px;
  border: 2.5px solid var(--outline);
  border-radius: 20px;
  background: linear-gradient(180deg, #ffffff 0%, #fcf5e7 100%);
  color: inherit;
  font: inherit;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 4px 0 rgba(43, 60, 56, 0.22);
  text-align: center;
  transition: transform 100ms ease, box-shadow 100ms ease, background 120ms ease;
}

.word-card:hover {
  transform: translateY(-2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 6px 0 rgba(43, 60, 56, 0.2);
}

.word-card:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 rgba(43, 60, 56, 0.22);
}

.word-card.open {
  background: var(--coral-light);
  border-color: var(--coral-dark);
  box-shadow: 0 0 0 3px rgba(226, 104, 75, 0.28);
}

.thumb {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 14px;
  border: 1.5px solid rgba(43, 60, 56, 0.14);
  background: var(--sand);
}

.thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.en {
  margin-top: 5px;
  color: var(--coral-dark);
  font-size: 1.06rem;
  font-weight: 800;
  line-height: 1.2;
}

.zh {
  color: var(--muted);
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.2;
}

.patterns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.pattern-pill {
  padding: 7px 14px;
  border-radius: 14px;
  border: 2px dashed rgba(182, 125, 36, 0.5);
  background: linear-gradient(180deg, #fffdf6 0%, #fcf1d6 100%);
  color: #6b4512;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 800;
  transition: transform 100ms ease, border-color 120ms ease, background 120ms ease;
}

.pattern-pill.active {
  border-style: solid;
  border-color: var(--coral);
  background: linear-gradient(180deg, #fff4ef 0%, #fdd9cb 100%);
  color: var(--coral-dark);
  transform: translateY(-1px);
}

.pattern-builder {
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: 20px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fffefb 0%, #f9efda 100%);
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.18);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.built-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--ink);
}

.blank-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 66px;
  padding: 3px 12px;
  border-radius: 12px;
  border: 2px dashed var(--coral);
  background: #fff;
  color: var(--coral-dark);
  font: inherit;
  cursor: pointer;
}

.blank-slot.focused {
  box-shadow: 0 0 0 3px rgba(235, 110, 75, 0.25);
}

.blank-slot.filled {
  border-style: solid;
  background: #ffe7de;
}

.blank-slot.pop {
  animation: slotPop 220ms cubic-bezier(0.2, 1.4, 0.4, 1);
}

.say-btn {
  margin-left: 4px;
  min-width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #dff6f1;
  font-size: 0.95rem;
}

.fill-words {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.fill-chip {
  padding: 5px 12px;
  border-radius: 999px;
  border: 2px solid rgba(43, 60, 56, 0.25);
  background: #fff;
  color: var(--ink);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
}

.fill-chip.picked {
  border-color: var(--teal-dark);
  background: #d7f5ef;
  color: var(--teal-dark);
}

@keyframes slotPop {
  from {
    transform: scale(0.84);
  }
  to {
    transform: scale(1);
  }
}

.phrases {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.chip.phrase {
  display: inline-flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.38em;
  min-height: 44px;
  padding: 9px 15px;
  border: 2px solid rgba(36, 128, 120, 0.42);
  border-radius: 999px;
  background: linear-gradient(180deg, #f3fcfa 0%, #e1f4f0 100%);
  color: var(--ink);
  font: inherit;
  text-align: left;
  box-shadow: 0 3px 0 rgba(36, 128, 120, 0.22);
  transition: transform 90ms ease, background 120ms ease, border-color 120ms ease;
}

.chip.phrase:active,
.chip.phrase.playing {
  transform: translateY(2px);
  background: #c8ece5;
  border-color: var(--teal-dark);
  box-shadow: 0 1px 0 rgba(36, 128, 120, 0.28);
}

.phrase-en {
  color: var(--teal-dark);
  font-size: 0.96rem;
  font-weight: 800;
}

.phrase-zh {
  color: var(--muted);
  font-size: 0.82rem;
  font-weight: 600;
}

@media (max-width: 520px) {
  .word-grid {
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: 10px;
  }
}
</style>
