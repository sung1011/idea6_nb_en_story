<script setup lang="ts">
import { computed, onUnmounted, ref, toRef, watch } from 'vue'
import hashes from 'virtual:media-manifest'
import type { LearnItem, Story, StoryPhrase } from '@/types/story'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { markStoryCompleted, recordStoryVisit } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { parseEnSegments } from '@/utils/parseEn'
import { useStoryProgress } from '@/composables/useStoryProgress'
import { usePageSpeech } from '@/composables/usePageSpeech'
import { useStoryPreload } from '@/composables/useStoryPreload'
import { useAutoRead } from '@/composables/useAutoRead'
import { useReaderNav } from '@/composables/useReaderNav'
import { useGlossPopover } from '@/composables/useGlossPopover'
import { isAuthorMode, useInteractiveMode } from '@/composables/useInteractiveMode'
import { useStoryInteractions } from '@/composables/useStoryInteractions'
import PagePlaceholder from './pagePlaceholder.vue'
import PageInteractive from './pageInteractive.vue'
import GlossPanel from './glossPanel.vue'
import AppSettings from './appSettings.vue'
import StorySummary from './storySummary.vue'
import EchoRecorder from './echoRecorder.vue'
import CorrectBurst from './correctBurst.vue'
import ArtInteractionOverlay from './artInteractionOverlay.vue'
import StoryBeatCard from './storyBeatCard.vue'

const props = defineProps<{
  story: Story
  stories: StoryIndexEntry[]
}>()

const emit = defineEmits<{
  practice: []
  reviewWeak: []
  island: []
  trophies: [storyId?: string]
}>()

const storyId = computed(() => props.story.id)
const currentStoryIndex = computed(() => {
  const idx = props.stories.findIndex((item) => item.id === props.story.id)
  return idx === -1 ? 0 : idx
})
const currentStoryLabel = computed(() => `${currentStoryIndex.value + 1}. ${props.story.title}`)
const currentCoverSrc = computed(() => {
  const thumb = `images/${props.story.id}/cover-sm.webp`
  if (hashes[thumb]) return mediaUrl(thumb)
  const fallback = `images/${props.story.id}/p01.webp`
  return hashes[fallback] ? mediaUrl(fallback) : ''
})
const pageCount = computed(() => props.story.pageCount || props.story.pages.length)
const { pageIndex, ready, next, prev, restart } = useStoryProgress(props.story.id, pageCount.value)
const onSummary = ref(false)
const { cacheLabel, cacheFade, nextPageLoading } = useStoryPreload(toRef(props, 'story'), pageIndex)

const page = computed(() => {
  return props.story.pages.find((item) => item.index === pageIndex.value) ?? props.story.pages[0]
})
const pageId = computed(() => page.value?.id)
const {
  playingLang,
  playingWord,
  followIndex,
  playingPhrase,
  pageNarrating,
  playLine,
  playWordThenZh,
  playPhrase,
  stop,
} = usePageSpeech(page)
const { cancelAuto } = useAutoRead(page, onSummary, ready, playLine, stop)

const authorMode = isAuthorMode()
const { interactiveEnabled } = useInteractiveMode()
const storyHasInteractive = computed(() => {
  const entry = props.stories.find((s) => s.id === props.story.id)
  return Boolean(entry?.interactive)
})

const {
  currentInteraction,
  currentBeat,
  currentBeatSolved,
  currentReaction,
  currentSpellData,
  activeBubbleHotspotId,
  pickedOptionIds,
  tapCounts,
  spellPlaced,
  shakingId,
  selectedPropId,
  draggingProp,
  hoveringTarget,
  burstTick: interactionBurstTick,
  burstText: interactionBurstText,
  justSolvedPageId,
  setArtElement,
  isHotspotDiscovered,
  onTapHotspot,
  onPickChoice,
  onSelectProp,
  onPropDragMove,
  onPropDragEnd,
  onTapArtTarget,
  onTapMagicSpellTile,
  resetStorySession,
} = useStoryInteractions({
  storyId,
  pageId,
  storyHasInteractive,
  interactiveEnabled,
  onInterruptSpeech: () => {
    cancelAuto()
    stop()
  },
})

function openPractice() {
  stop()
  cancelAuto()
  emit('practice')
}

function openIsland() {
  stop()
  cancelAuto()
  emit('island')
}

function openTrophies(targetId?: string) {
  stop()
  cancelAuto()
  emit('trophies', targetId ?? props.story.id)
}

const learnItems = computed(() => page.value?.learnItems ?? [])
const learnWords = computed(() => learnItems.value.map((item) => item.word))
const enSegments = computed(() => parseEnSegments(page.value?.en ?? '', learnWords.value))
const uniqueWords = computed(() => {
  const seen = new Set<string>()
  const items: LearnItem[] = []
  for (const storyPage of props.story.pages) {
    for (const item of storyPage.learnItems ?? []) {
      const key = item.word.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
    }
  }
  return items
})
/** Summary cards skip words already carded in an earlier story; body taps still use uniqueWords. */
const summaryWords = computed(() => {
  const skip = new Set((props.story.summarySkipWords ?? []).map((word) => word.toLowerCase()))
  return uniqueWords.value.filter((item) => !skip.has(item.word.toLowerCase()))
})
const summaryPhrases = computed(() => {
  const seen = new Set<string>()
  const items: StoryPhrase[] = []
  for (const storyPage of props.story.pages) {
    const phrase = storyPage.phrase?.trim()
    if (!phrase) continue
    const key = phrase.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      phrase,
      phraseZh: storyPage.phraseZh ?? '',
    })
  }
  return items
})
const summaryPatterns = computed(() => {
  const seen = new Set<string>()
  const list: string[] = []
  for (const storyPage of props.story.pages) {
    const raw = String(storyPage.pattern || '').trim()
    if (!raw || raw === '—' || raw === '-') continue
    for (const part of raw.split(/\s*\/\s*/)) {
      const clean = part.trim()
      if (!clean || !clean.includes('_')) continue
      const key = clean.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      list.push(clean)
      if (list.length >= 8) return list
    }
  }
  return list
})
const showChinese = computed(() => Boolean(page.value?.zh))

const {
  openLearn,
  openZh,
  glossAnchor,
  openGloss,
  openSummaryWord,
  closeGloss,
  closeZh,
  closePanels,
  toggleZh,
  speakPanelEn,
  speakPanelZh,
  isOpenWord,
  hasOpenPanel,
} = useGlossPopover({
  uniqueWords,
  cancelAuto,
  stopSpeech: stop,
  playWordThenZh,
  playZhLine: () => playLine('zh'),
})

const {
  turnDir,
  prevEnabled,
  nextEnabled,
  goRestart: navRestart,
  onSwipeStart,
  onSwipeEnd,
  onSwipeCancel,
  onNavHoldStart,
  onNavHoldClear,
  onNavClick,
} = useReaderNav({
  storyId,
  pageIndex,
  pageCount,
  onSummary,
  pageNarrating,
  hasOpenPanel,
  closePanels,
  next,
  prev,
  restart,
})

function goRestart() {
  resetStorySession()
  navRestart()
}

function playEnglish() {
  cancelAuto()
  playLine('en')
}

function onLineTextKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  playEnglish()
}

function playPagePhrase(item: { phrase?: string; phraseZh?: string }) {
  const spoken = String(item.phrase || '').trim()
  if (!spoken) return
  cancelAuto()
  playPhrase(spoken, item.phraseZh)
}

watch(
  () => page.value?.id,
  () => {
    closePanels()
  },
)

watch(
  () => [ready.value, pageIndex.value, onSummary.value] as const,
  ([isReady, idx, summary]) => {
    if (!isReady) return
    recordStoryVisit(props.story.id, idx, pageCount.value)
    if (summary) markStoryCompleted(props.story.id, pageCount.value)
  },
  { immediate: true },
)

onUnmounted(() => {
  stop()
})
</script>

<template>
  <article
    v-if="page"
    class="reader"
    :class="{ 'is-summary': onSummary }"
    @pointerdown="onSwipeStart"
    @pointerup="onSwipeEnd"
    @pointercancel="onSwipeCancel"
  >
    <header class="top">
      <div class="top-row">
        <button
          type="button"
          class="island-picker tap"
          aria-label="Open Star Word Island to choose a story"
          title="Explore Star Word Island & choose a story"
          @click="openIsland"
        >
          <img
            v-if="currentCoverSrc"
            :src="currentCoverSrc"
            alt=""
            class="picker-cover"
          />
          <span class="picker-meta">
            <span class="picker-kicker">🗺️ Island</span>
            <span class="picker-title">{{ currentStoryLabel }}</span>
          </span>
        </button>
        <div class="top-actions">
          <button type="button" class="nav-chip trophy-btn tap" aria-label="3D Trophies" title="3D Clay Trophy Room" @click="openTrophies(story.id)">
            <span class="chip-emoji" aria-hidden="true">🏆</span>
            <span class="chip-label">3D</span>
          </button>
          <button type="button" class="practice-btn tap" aria-label="Games" @click="openPractice">
            <svg class="game-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path
                fill="currentColor"
                d="M10 1.6 12.3 6.5l5.4.7-3.9 3.8.9 5.4L10 13.8l-4.7 2.6.9-5.4-3.9-3.8 5.4-.7L10 1.6Z"
              />
            </svg>
            <span>Games</span>
          </button>
          <AppSettings
            :cache-label="cacheLabel"
            :cache-fade="cacheFade"
            @review-weak="emit('reviewWeak')"
          />
        </div>
      </div>
      <h1>
        {{ story.title }}<span v-if="story.titleZh" class="title-zh"> · {{ story.titleZh }}</span>
      </h1>
    </header>

    <template v-if="!onSummary">
      <div :key="page.id" class="art-pane" :class="`turn-${turnDir}`">
        <PageInteractive :story-id="story.id">
          <PagePlaceholder
            :page-index="page.index"
            :image="page.image"
          />
        </PageInteractive>
        <ArtInteractionOverlay
          v-if="(interactiveEnabled && currentInteraction) || authorMode"
          :interaction="currentInteraction"
          :beat-solved="currentBeatSolved"
          :active-bubble-hotspot-id="activeBubbleHotspotId"
          :selected-prop-id="selectedPropId"
          :hovering-target="hoveringTarget"
          :tap-count="currentBeat ? (tapCounts[currentBeat.id] ?? 0) : 0"
          :is-discovered="isHotspotDiscovered"
          @mount-el="setArtElement"
          @tap-hotspot="onTapHotspot"
          @tap-target="onTapArtTarget"
        />
      </div>

      <section :key="`copy-${page.id}`" class="copy" :class="`turn-${turnDir}`">
        <div class="line en" :class="{ playing: playingLang === 'en' }">
          <button
            v-if="showChinese"
            type="button"
            class="chip zh tap cn-inline"
            :class="{ open: openZh }"
            aria-label="Chinese translation"
            :aria-expanded="openZh"
            @click.stop="toggleZh"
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
            @click="playEnglish"
            @keydown="onLineTextKey"
          >
            <template v-for="(seg, i) in enSegments" :key="`${page.id}-${i}`">
              <span
                :class="{
                  hl: seg.highlight,
                  word: seg.wordIndex != null,
                  follow: followIndex === seg.wordIndex,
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
            @click="playPagePhrase(page)"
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
            @click="openGloss(item.word, $event)"
          >{{ item.word }}</button>
          <EchoRecorder
            :page-key="`${story.id}:${page.id}`"
            @start-record="
              () => {
                cancelAuto()
                stop()
              }
            "
          />
        </div>

        <StoryBeatCard
          v-if="interactiveEnabled && currentBeat"
          :beat="currentBeat"
          :solved="currentBeatSolved"
          :reaction="currentReaction"
          :picked-option-id="pickedOptionIds[currentBeat.id] ?? ''"
          :shaking-id="shakingId"
          :selected-prop-id="selectedPropId"
          :dragging-prop="draggingProp"
          :tap-count="tapCounts[currentBeat.id] ?? 0"
          :spell-data="currentSpellData"
          :spell-placed="spellPlaced[currentBeat.id] ?? []"
          @pick-choice="(opt) => currentBeat?.type === 'choice' && onPickChoice(currentBeat, opt)"
          @select-prop="onSelectProp"
          @prop-drag-move="onPropDragMove"
          @prop-drag-end="onPropDragEnd"
          @tap-target="onTapArtTarget"
          @tap-spell-tile="onTapMagicSpellTile"
        />
      </section>
    </template>

    <StorySummary
      v-else
      :story-id="story.id"
      :words="summaryWords"
      :phrases="summaryPhrases"
      :patterns="summaryPatterns"
      :playing-phrase="playingPhrase"
      :open-word="openLearn?.word"
      @open-word="openSummaryWord"
      @play-phrase="playPagePhrase"
      @open-trophy="openTrophies(story.id)"
    />

    <nav class="nav" aria-label="Page navigation">
      <button
        type="button"
        class="prev"
        :disabled="!prevEnabled"
        title="Hold to jump to first page"
        aria-label="Previous page. Hold to jump to first page"
        @pointerdown="onNavHoldStart($event, 'prev')"
        @pointerup="onNavHoldClear"
        @pointercancel="onNavHoldClear"
        @pointerleave="onNavHoldClear"
        @click="onNavClick($event, 'prev')"
      >← Prev</button>
      <div
        v-if="!onSummary"
        class="count-pill"
        :style="{ '--pct': `${Math.round((page.index / Math.max(1, pageCount)) * 100)}%` }"
      >
        <p class="count">{{ page.index }} / {{ pageCount }}</p>
        <span class="count-bar" aria-hidden="true"><span class="count-fill" /></span>
      </div>
      <div v-else class="count-pill summary-pill">
        <p class="count">★ Summary</p>
      </div>
      <button
        type="button"
        class="next"
        :class="{
          loading: nextPageLoading,
          'quest-done': justSolvedPageId === page.id && nextEnabled,
        }"
        :disabled="!nextEnabled"
        :aria-busy="nextPageLoading ? true : undefined"
        title="Hold to jump to last page"
        aria-label="Next page. Hold to jump to last page"
        @pointerdown="onNavHoldStart($event, 'next')"
        @pointerup="onNavHoldClear"
        @pointercancel="onNavHoldClear"
        @pointerleave="onNavHoldClear"
        @click="onNavClick($event, 'next')"
      >Next →</button>
    </nav>
    <div v-if="onSummary" class="summary-actions">
      <button
        type="button"
        class="again"
        @click="goRestart"
      >
        ↻ Read again
      </button>
      <button
        type="button"
        class="summary-games tap"
        @click="openPractice"
      >
        ★ Play Story Games
      </button>
    </div>

    <CorrectBurst :tick="interactionBurstTick" :text="interactionBurstText" />

    <GlossPanel
      v-if="glossAnchor && (openLearn || openZh)"
      :heading="openLearn?.word"
      :body="openLearn ? openLearn.gloss : (page.zh || '')"
      :image="openLearn?.image"
      :playing-en="Boolean(playingWord)"
      :playing-zh="playingLang === 'zh'"
      :show-cn="!openLearn"
      :anchor="glossAnchor"
      :ariaLabel="openLearn ? 'Word meaning' : 'Chinese translation'"
      @speak-en="speakPanelEn"
      @chinese="speakPanelZh"
      @close="openLearn ? closeGloss() : closeZh()"
    />
  </article>
</template>

<style scoped>
.reader {
  position: relative;
  max-width: 840px;
  margin: 0 auto;
  background: linear-gradient(180deg, #fffefb 0%, var(--paper) 64%, #fcf6e8 100%);
  border: 3px solid var(--outline);
  border-radius: 30px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.92),
    var(--book-stack);
  padding: 22px 22px 20px;
}

.top {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.top-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.island-picker {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  max-width: min(360px, calc(100% - 170px));
  min-height: 44px;
  padding: 4px 13px 4px 5px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #e5f7f4 0%, #bde7e0 100%);
  color: var(--teal-dark);
  font: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.island-picker:hover {
  filter: brightness(1.03);
}

.island-picker:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 1px 0 var(--outline);
}

.picker-cover {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: 50%;
  object-fit: cover;
  border: 2px solid var(--outline);
  background: var(--sand);
}

.picker-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.1;
}

.picker-kicker {
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  color: #1c5f56;
}

.picker-title {
  font-size: 0.88rem;
  font-weight: 800;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 540px) {
  .island-picker {
    padding: 4px 11px 4px 5px;
  }

  .picker-title {
    display: none;
  }

  .picker-kicker {
    font-size: 0.86rem;
  }
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.nav-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0 12px 0 10px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  font: inherit;
  font-size: 0.86rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.6),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.nav-chip.trophy-btn {
  background: linear-gradient(180deg, #fff6cf 0%, #f5d36c 100%);
  color: #6b4108;
}

.nav-chip:hover {
  filter: brightness(1.03);
}

.nav-chip:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.6),
    0 1px 0 var(--outline);
}

.chip-emoji {
  font-size: 1rem;
  line-height: 1;
}

@media (max-width: 640px) {
  .nav-chip {
    padding: 0 10px;
  }

  .nav-chip .chip-label {
    display: none;
  }
}

.practice-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 15px 0 12px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #ff8668 0%, var(--coral) 100%);
  color: #fff;
  font: inherit;
  font-size: 0.94rem;
  font-weight: 800;
  letter-spacing: 0.01em;
  text-shadow: 0 1px 0 rgba(130, 36, 16, 0.35);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.practice-btn:hover {
  filter: brightness(1.04);
}

.practice-btn:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 1px 0 var(--outline);
}

.game-icon {
  color: #ffe89e;
  filter: drop-shadow(0 1px 0 rgba(120, 36, 12, 0.35));
  flex-shrink: 0;
}

h1 {
  margin: 0;
  font-size: 1.7rem;
  line-height: 1.25;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.title-zh {
  display: inline-block;
  margin-left: 0.28em;
  white-space: nowrap;
  font-size: 0.62em;
  font-weight: 600;
  color: var(--muted);
}

.art-pane {
  position: relative;
}

.copy {
  padding: 18px 2px 10px;
}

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

@media (prefers-reduced-motion: reduce) {
  .line.en .cn-inline,
  .practice-btn,
  .line,
  .chip {
    transition: none;
  }

  .line.en .cn-inline:active,
  .practice-btn:active {
    transform: none;
  }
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

@media (prefers-reduced-motion: reduce) {
  .line.en .word {
    transition: none;
  }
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

.nav {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  padding: 14px 0 4px;
}

.nav button {
  min-height: 56px;
  min-width: 124px;
  border: 3px solid var(--outline);
  border-radius: 20px;
  padding: 12px 18px;
  font-size: 1.08rem;
  font-weight: 800;
  transition: transform 90ms ease, box-shadow 90ms ease, opacity 0.2s ease, filter 0.2s ease;
}

.nav .prev {
  justify-self: start;
  background: linear-gradient(180deg, #fffdf8 0%, #efe2c6 100%);
  color: var(--ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 4px 0 var(--outline);
}

.nav .next {
  justify-self: end;
  background: linear-gradient(180deg, #27a497 0%, var(--teal) 55%, var(--teal-dark) 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(10, 56, 51, 0.4);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.35),
    0 4px 0 var(--outline);
}

.nav button:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow: 0 1px 0 var(--outline);
}

.nav button:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  box-shadow: none;
}

.nav .next.loading {
  opacity: 0.55;
  filter: saturate(0.7);
}

.nav .next.quest-done {
  animation: next-glow 1.3s ease-in-out infinite;
}

@keyframes next-glow {
  0%,
  100% {
    box-shadow:
      0 0 0 3px rgba(255, 206, 92, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.4),
      0 4px 0 var(--outline);
  }
  50% {
    box-shadow:
      0 0 0 6px rgba(255, 206, 92, 0.72),
      inset 0 1px 0 rgba(255, 255, 255, 0.4),
      0 4px 0 var(--outline);
  }
}

.count-pill {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 96px;
  padding: 7px 14px 8px;
  border-radius: 999px;
  background: var(--cream);
  border: 2px solid rgba(43, 60, 56, 0.2);
  box-shadow: inset 0 1px 2px rgba(43, 60, 56, 0.08);
}

.summary-pill {
  padding: 8px 16px;
  background: var(--gold-light);
  border-color: rgba(156, 100, 18, 0.35);
}

.summary-pill .count {
  color: var(--gold-dark);
}

.count {
  margin: 0;
  font-weight: 800;
  font-size: 0.98rem;
  line-height: 1;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.count-bar {
  display: block;
  width: 64px;
  height: 5px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.12);
  overflow: hidden;
}

.count-fill {
  display: block;
  height: 100%;
  width: var(--pct, 5%);
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal) 0%, #37b7a9 100%);
  transition: width 220ms ease;
}

.summary-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin: 10px 0 0;
}

.again,
.summary-games {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 56px;
  margin: 0;
  border: 3px solid var(--outline);
  border-radius: 20px;
  padding: 12px 18px;
  font: inherit;
  font-size: 1.06rem;
  font-weight: 800;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.35),
    0 4px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease;
}

.again {
  background: linear-gradient(180deg, #fffdf8 0%, #efe2c6 100%);
  color: var(--ink);
}

.summary-games {
  background: linear-gradient(180deg, #ff8668 0%, var(--coral) 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(130, 36, 16, 0.35);
}

.again:active,
.summary-games:active {
  transform: translateY(3px);
  box-shadow: 0 1px 0 var(--outline);
}

@media (max-width: 720px) {
  .reader {
    padding: 16px 14px 14px;
    border-radius: 22px;
  }

  h1 {
    font-size: 1.35rem;
  }

  .line.en {
    font-size: 1.28rem;
  }

  .nav button {
    min-width: 0;
    width: 100%;
    min-height: 54px;
    padding: 10px 12px;
    font-size: 1rem;
  }

  .count-pill {
    min-width: 82px;
    padding: 6px 10px 7px;
  }

  .count-bar {
    width: 50px;
  }

  .summary-actions {
    grid-template-columns: 1fr;
  }
}

@media (min-width: 768px) {
  .reader {
    padding: 28px 32px 26px;
  }

  h1 {
    font-size: 1.9rem;
  }

  .line.en {
    font-size: 1.75rem;
  }

  .nav button {
    min-height: 62px;
    min-width: 148px;
    font-size: 1.15rem;
  }
}

/* iPad / Tablet & Laptop Landscape Open-Book Two-Page Spread */
@media (min-width: 1080px) and (max-height: 840px) {
  .reader:not(.is-summary) {
    max-width: 1120px;
    padding: 20px 28px 22px;
    display: grid;
    grid-template-columns: minmax(0, 1.16fr) minmax(0, 1fr);
    grid-template-rows: auto 1fr auto;
    column-gap: 32px;
    row-gap: 0;
    background:
      linear-gradient(
        90deg,
        transparent calc(53.7% - 14px),
        rgba(120, 96, 62, 0.08) calc(53.7% - 1px),
        rgba(43, 60, 56, 0.16) 53.7%,
        rgba(255, 255, 255, 0.7) calc(53.7% + 2px),
        transparent calc(53.7% + 16px)
      ),
      linear-gradient(180deg, #fffefb 0%, var(--paper) 64%, #fcf6e8 100%);
  }

  .reader:not(.is-summary) .top {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }

  .reader:not(.is-summary) .top-row {
    order: 2;
  }

  .reader:not(.is-summary) .top h1 {
    order: 1;
    font-size: 1.65rem;
  }

  .reader:not(.is-summary) .art-pane {
    grid-column: 1;
    grid-row: 2 / 4;
    align-self: center;
  }

  .reader:not(.is-summary) .copy {
    grid-column: 2;
    grid-row: 2;
    padding: 6px 0 12px;
    align-self: center;
  }

  .reader:not(.is-summary) .line.en {
    font-size: 1.62rem;
  }

  .reader:not(.is-summary) .nav {
    grid-column: 2;
    grid-row: 3;
    align-self: end;
    margin-top: 8px;
  }
}

.art-pane.turn-next,
.copy.turn-next {
  animation: page-in-next 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.art-pane.turn-prev,
.copy.turn-prev {
  animation: page-in-prev 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes page-in-next {
  0% {
    opacity: 0.72;
    transform: translateX(10px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes page-in-prev {
  0% {
    opacity: 0.72;
    transform: translateX(-10px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .art-pane.turn-next,
  .copy.turn-next,
  .art-pane.turn-prev,
  .copy.turn-prev {
    animation: none;
  }
}
</style>
