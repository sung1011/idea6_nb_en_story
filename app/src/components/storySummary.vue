<script setup lang="ts">
import type { LearnItem, StoryPhrase } from '@/types/story'
import { mediaUrl } from '@/utils/mediaUrl'

const props = defineProps<{
  words: LearnItem[]
  phrases: StoryPhrase[]
  patterns?: string[]
  playingPhrase?: string | null
  openWord?: string | null
}>()

const emit = defineEmits<{
  openWord: [item: LearnItem, event: Event]
  playPhrase: [item: StoryPhrase]
}>()

function imageSrc(file: string | null) {
  return mediaUrl(file)
}

function isOpen(word: string) {
  return props.openWord?.toLowerCase() === word.trim().toLowerCase()
}
</script>

<template>
  <section class="summary" aria-label="Story summary">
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
      </div>
      <ul class="patterns">
        <li v-for="pat in patterns" :key="pat" class="pattern-pill">
          {{ pat }}
        </li>
      </ul>
    </template>

    <div class="sec-head sentences-head">
      <h2>Sentences</h2>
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

.sec-head {
  display: flex;
  align-items: center;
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
  margin: 0;
  padding: 0;
  list-style: none;
}

.pattern-pill {
  padding: 7px 14px;
  border-radius: 14px;
  border: 2px dashed rgba(156, 100, 18, 0.42);
  background: linear-gradient(180deg, #fffdf6 0%, #faeccd 100%);
  color: #6b420c;
  font-size: 0.92rem;
  font-weight: 800;
  letter-spacing: 0.01em;
}

.phrases {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.chip {
  padding: 8px 14px;
  border: 2px solid rgba(19, 102, 94, 0.34);
  border-radius: 999px;
  background: linear-gradient(180deg, #f3fbf9 0%, #dff2ee 100%);
  color: var(--teal-dark);
  font-family: inherit;
  font-size: 0.93rem;
  font-weight: 700;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    0 2.5px 0 rgba(19, 102, 94, 0.2);
  cursor: pointer;
}

.chip:active {
  transform: translateY(2px);
  box-shadow: 0 0.5px 0 rgba(19, 102, 94, 0.2);
}

.chip.phrase {
  display: inline-flex;
  align-items: baseline;
  gap: 0.38em;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
}

.chip.phrase .phrase-en {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chip.phrase .phrase-zh {
  flex-shrink: 0;
  font-size: 0.75em;
  font-weight: 600;
  color: var(--muted);
}

.chip.phrase.playing {
  background: #cdece7;
  border-color: var(--teal-dark);
  box-shadow: 0 0 0 3px rgba(29, 138, 127, 0.28);
}

@media (max-width: 720px) {
  .word-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 768px) {
  .word-grid {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  }
}

@media (prefers-reduced-motion: reduce) {
  .word-card {
    transition: none;
  }
  .word-card:hover,
  .word-card:active,
  .chip:active {
    transform: none;
  }
}
</style>
