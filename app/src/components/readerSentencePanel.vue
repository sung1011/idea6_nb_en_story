<script setup lang="ts">
import EchoRecorder from '@/components/echoRecorder.vue'
import type { EnSegment, LearnItem, StoryPage } from '@/types/story'

defineProps<{
  storyId: string
  page: StoryPage
  showChinese: boolean
  openZh: boolean
  playingLang: 'en' | 'zh' | null
  playingPhrase: string | null
  enSegments: EnSegment[]
  followIndex: number | null
  activePhraseRange: [number, number] | null
  learnItems: LearnItem[]
  isOpenWord: (word: string) => boolean
}>()

const emit = defineEmits<{
  toggleZh: [event: MouseEvent]
  playEnglish: []
  lineKey: [event: KeyboardEvent]
  playPhrase: [page: StoryPage]
  openGloss: [word: string, event: MouseEvent]
  startRecord: []
}>()
</script>

<template>
  <div class="sentence-panel">
    <div class="line en" :class="{ playing: playingLang === 'en' }">
      <button
        v-if="showChinese"
        type="button"
        class="chip zh tap cn-inline"
        :class="{ open: openZh }"
        aria-label="Chinese translation"
        :aria-expanded="openZh"
        @click.stop="emit('toggleZh', $event)"
      >
        <svg class="cn-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M4.4 3.8h15.2A2.8 2.8 0 0 1 22.4 6.6v8.1a2.8 2.8 0 0 1-2.8 2.8h-7.15l-5.35 4.05v-4.05H4.4A2.8 2.8 0 0 1 1.6 14.7V6.6A2.8 2.8 0 0 1 4.4 3.8Z"
          />
        </svg>
        <span>CN</span>
      </button>
      <p
        class="line-text"
        role="button"
        tabindex="0"
        aria-label="Play English"
        :aria-pressed="playingLang === 'en'"
        @click="emit('playEnglish')"
        @keydown="emit('lineKey', $event)"
      >
        <template v-for="(seg, i) in enSegments" :key="`${page.id}-${i}`">
          <span
            :class="{
              hl: seg.highlight,
              word: seg.wordIndex != null,
              follow: followIndex === seg.wordIndex,
              'phrase-hl': activePhraseRange != null && i >= activePhraseRange[0] && i <= activePhraseRange[1],
              'phrase-hl-start': activePhraseRange != null && i === activePhraseRange[0],
              'phrase-hl-end': activePhraseRange != null && i === activePhraseRange[1],
            }"
          >{{ seg.text }}</span>
        </template>
      </p>
    </div>
    <div class="meta">
      <button
        v-if="page.phrase"
        type="button"
        class="chip phrase tap"
        :class="{ playing: playingPhrase === page.phrase }"
        :aria-label="`Play phrase ${page.phrase}`"
        :aria-pressed="playingPhrase === page.phrase"
        @click="emit('playPhrase', page)"
      >
        <svg class="chip-ico" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path
            fill="currentColor"
            d="M8.8 2.7a.8.8 0 0 1 .8.8v9a.8.8 0 0 1-1.32.6L4.9 10.3H2.8A1.3 1.3 0 0 1 1.5 9V7a1.3 1.3 0 0 1 1.3-1.3h2.1L8.28 2.9a.8.8 0 0 1 .52-.2Zm2.9 2.3a.75.75 0 0 1 1.06.08 5.2 5.2 0 0 1 0 5.84.75.75 0 1 1-1.14-.98 3.7 3.7 0 0 0 0-3.88.75.75 0 0 1 .08-1.06Z"
          />
        </svg>
        <span class="phrase-en">{{ page.phrase }}</span>
        <span v-if="page.phraseZh" class="phrase-zh">{{ page.phraseZh }}</span>
      </button>
      <button
        v-for="item in learnItems"
        :key="`${page.id}-${item.word}`"
        type="button"
        class="chip word tap"
        :class="{ open: isOpenWord(item.word) }"
        @click="emit('openGloss', item.word, $event)"
      >
        {{ item.word }}
      </button>
      <EchoRecorder :page-key="`${storyId}:${page.id}`" @start-record="emit('startRecord')" />
    </div>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 13px 16px;
  border: 2.5px solid rgba(43, 60, 56, 0.13);
  border-radius: 20px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.72) 0%, rgba(247, 237, 214, 0.45) 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9);
  text-align: left;
  color: inherit;
  font: inherit;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}

.line.en {
  display: block;
  min-height: calc(2 * 1.45em + 26px);
  font-size: 1.55rem;
  line-height: 1.45;
  font-weight: 500;
  color: var(--ink);
}

.line.en .cn-inline {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 4px;
  box-sizing: border-box;
  width: auto;
  height: 32px;
  min-width: 46px;
  min-height: 32px;
  margin: 0 0.45em 0 0;
  padding: 0 11px 0 9px;
  border: 2px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #effaf8 0%, #d5efe9 100%);
  color: var(--teal-dark);
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.03em;
  vertical-align: middle;
  cursor: pointer;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.24);
  transition: transform 80ms ease, background-color 120ms ease, box-shadow 120ms ease;
}

.line.en .cn-inline:active {
  transform: translateY(1px) scale(0.96);
  box-shadow: 0 1px 0 rgba(43, 60, 56, 0.24);
}

.line.en .cn-inline.open,
.line.en .cn-inline[aria-expanded='true'] {
  background: rgba(29, 138, 127, 0.28);
  box-shadow: 0 0 0 3px rgba(29, 138, 127, 0.28);
}

.line.en .cn-inline .cn-icon {
  display: block;
  width: 14px;
  height: 14px;
}

.line:hover,
.line:focus-visible {
  background: rgba(227, 244, 241, 0.65);
  border-color: rgba(29, 138, 127, 0.42);
}

.line.playing {
  background: var(--teal-light);
  border-color: var(--outline);
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.16);
}

.line-text {
  display: block;
  min-width: 0;
  margin: 0;
  cursor: pointer;
}

.line-text:focus-visible {
  outline: 3px solid rgba(29, 138, 127, 0.55);
  outline-offset: 2px;
  border-radius: 8px;
}

.line.en .line-text {
  display: inline;
  min-height: 0;
}

.hl {
  color: var(--coral-dark);
  font-weight: 700;
  text-decoration: underline;
  text-decoration-color: rgba(226, 104, 75, 0.35);
  text-decoration-thickness: 2.5px;
  text-underline-offset: 4px;
}

.line.en .word {
  background-color: transparent;
  border-radius: 0.22em;
  transition: background-color 120ms ease;
}

.line.en .word.follow {
  background-color: rgba(29, 138, 127, 0.18);
}

.line.en .phrase-hl {
  background-color: rgba(29, 138, 127, 0.19);
  box-shadow: inset 0 -2.5px 0 rgba(19, 102, 94, 0.52);
  padding: 0.04em 0;
  transition: background-color 140ms ease, box-shadow 140ms ease;
}

.line.en .phrase-hl-start {
  border-top-left-radius: 0.28em;
  border-bottom-left-radius: 0.28em;
  padding-left: 0.14em;
  margin-left: -0.14em;
}

.line.en .phrase-hl-end {
  border-top-right-radius: 0.28em;
  border-bottom-right-radius: 0.28em;
  padding-right: 0.14em;
  margin-right: -0.14em;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
  margin-top: 14px;
}

.chip {
  padding: 7px 14px;
  border: 2px solid rgba(19, 102, 94, 0.36);
  border-radius: 999px;
  background: linear-gradient(180deg, #f3fbf9 0%, #dff2ee 100%);
  color: var(--teal-dark);
  font-size: 0.94rem;
  font-weight: 700;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    0 2.5px 0 rgba(19, 102, 94, 0.24);
  transition: transform 80ms ease, box-shadow 80ms ease, background 120ms ease;
}

.chip:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 0.5px 0 rgba(19, 102, 94, 0.24);
}

.chip.word {
  border-color: rgba(180, 67, 41, 0.38);
  background: linear-gradient(180deg, #fff6f2 0%, #fde5dc 100%);
  color: var(--coral-dark);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 2.5px 0 rgba(180, 67, 41, 0.24);
}

.chip.word:active:not(:disabled) {
  box-shadow: 0 0.5px 0 rgba(180, 67, 41, 0.24);
}

.chip.open {
  background: #fbd7ca;
  border-color: var(--coral-dark);
  box-shadow: 0 0 0 3px rgba(226, 104, 75, 0.28);
}

.chip.zh.open {
  background: rgba(29, 138, 127, 0.28);
  box-shadow: 0 0 0 3px rgba(29, 138, 127, 0.28);
}

.chip.tap {
  min-height: 40px;
}

.chip.phrase {
  display: inline-flex;
  align-items: center;
  gap: 0.38em;
  max-width: 100%;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
}

.chip-ico {
  flex-shrink: 0;
  opacity: 0.78;
}

.chip.phrase .phrase-en {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chip.phrase .phrase-zh {
  flex-shrink: 0;
  font-size: 0.76em;
  font-weight: 600;
  color: var(--muted);
}

.chip.phrase.playing {
  background: #cdece7;
  border-color: var(--teal-dark);
  box-shadow: 0 0 0 3px rgba(29, 138, 127, 0.26);
}

.chip:disabled {
  cursor: default;
}

@media (max-width: 720px) {
  .line.en {
    font-size: 1.28rem;
  }
}

@media (min-width: 768px) {
  .line.en {
    font-size: 1.75rem;
  }
}

@media (min-width: 1080px) and (max-height: 840px) {
  .line.en {
    font-size: 1.62rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .line.en .cn-inline,
  .line,
  .chip,
  .line.en .word,
  .line.en .phrase-hl {
    transition: none;
  }

  .line.en .cn-inline:active {
    transform: none;
  }
}
</style>
