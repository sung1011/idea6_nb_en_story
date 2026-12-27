<script setup lang="ts">
import { computed, onUnmounted, ref, toRef, watch } from 'vue'
import type { LearnItem, Story, StoryPhrase } from '@/types/story'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { markStoryCompleted, recordStoryVisit } from '@/utils/mastery'
import { findPhraseSegmentRange, parseEnSegments } from '@/utils/parseEn'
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
import CorrectBurst from './correctBurst.vue'
import ArtInteractionOverlay from './artInteractionOverlay.vue'
import StoryBeatCard from './storyBeatCard.vue'
import ReaderNavBar from './readerNavBar.vue'
import ReaderSentencePanel from './readerSentencePanel.vue'

const props = defineProps<{
  story: Story
  stories: StoryIndexEntry[]
}>()

const emit = defineEmits<{
  practice: []
  reviewWeak: []
  openQuiz: []
  island: []
  trophies: [storyId?: string]
}>()

const storyId = computed(() => props.story.id)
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
const activePhraseRange = computed(() => {
  const phrase = page.value?.phrase?.trim()
  if (!phrase || playingPhrase.value !== phrase) return null
  return findPhraseSegmentRange(enSegments.value, phrase)
})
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
          class="island-home-btn tap"
          aria-label="Back to Star Word Island home"
          title="Back to Star Word Island"
          @click="openIsland"
        >
          <span class="home-arrow" aria-hidden="true">←</span>
          <span class="home-emoji" aria-hidden="true">🏝️</span>
          <span class="home-label">Island</span>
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
            @open-quiz="emit('openQuiz')"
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
        <ReaderSentencePanel
          :story-id="story.id"
          :page="page"
          :show-chinese="showChinese"
          :open-zh="openZh"
          :playing-lang="playingLang"
          :playing-phrase="playingPhrase"
          :en-segments="enSegments"
          :follow-index="followIndex"
          :active-phrase-range="activePhraseRange"
          :learn-items="learnItems"
          :is-open-word="isOpenWord"
          @toggle-zh="toggleZh"
          @play-english="playEnglish"
          @line-key="onLineTextKey"
          @play-phrase="playPagePhrase"
          @open-gloss="openGloss"
          @start-record="
            () => {
              cancelAuto()
              stop()
            }
          "
        />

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

    <ReaderNavBar
      :on-summary="onSummary"
      :page-index="page.index"
      :page-count="pageCount"
      :prev-enabled="prevEnabled"
      :next-enabled="nextEnabled"
      :next-page-loading="nextPageLoading"
      :quest-done="justSolvedPageId === page.id"
      @hold-start="onNavHoldStart"
      @hold-clear="onNavHoldClear"
      @nav-click="onNavClick"
    />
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
      :aria-label="openLearn ? 'Word meaning' : 'Chinese translation'"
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

.island-home-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 15px 0 12px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #e5f7f4 0%, #bde7e0 100%);
  color: var(--teal-dark);
  font: inherit;
  font-size: 0.94rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.island-home-btn:hover {
  filter: brightness(1.03);
}

.island-home-btn:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    0 1px 0 var(--outline);
}

.home-arrow {
  font-size: 1rem;
  line-height: 1;
}

.home-emoji {
  font-size: 1.02rem;
  line-height: 1;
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

@media (prefers-reduced-motion: reduce) {
  .practice-btn {
    transition: none;
  }

  .practice-btn:active {
    transform: none;
  }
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
