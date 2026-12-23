<script setup lang="ts">
import { defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import StoryReader from './components/storyReader.vue'
import type { Story } from './types/story'
import { parseStoryIndex, type StoryIndexEntry } from './types/storyIndex'
import { SELECTED_STORY_KEY } from './utils/appStorage'
import { REVIEW_STORY_ID } from './utils/storyWordPool'

const loadPracticeGames = () => import('./components/practiceGames.vue')
const PracticeGames = defineAsyncComponent(loadPracticeGames)
const IslandMap = defineAsyncComponent(() => import('./components/islandMap.vue'))
const TrophyRoom = defineAsyncComponent(() => import('./components/trophyRoom.vue'))
const WormholeOrchard = defineAsyncComponent(() => import('./components/wormholeOrchard.vue'))
const WordMatchGarden = defineAsyncComponent(() => import('./components/wordMatchGarden.vue'))
const WormholeSpotlight = defineAsyncComponent(() => import('./components/wormholeSpotlight.vue'))
const StarSlingshot = defineAsyncComponent(() => import('./components/starSlingshot.vue'))
const WordRainBasket = defineAsyncComponent(() => import('./components/wordRainBasket.vue'))
const SubTreasureClaw = defineAsyncComponent(() => import('./components/subTreasureClaw.vue'))
const PhonicsTileBuilder = defineAsyncComponent(() => import('./components/phonicsTileBuilder.vue'))

type Mode = 'story' | 'practice' | 'island' | 'trophies'
type PracticeView = 'games' | 'orchard' | 'garden' | 'spotlight' | 'slingshot' | 'basket' | 'claw' | 'tiles'

const GAME_ID_TO_VIEW: Record<string, Exclude<PracticeView, 'games'>> = {
  'wormhole-orchard': 'orchard',
  'word-match-garden': 'garden',
  'wormhole-spotlight': 'spotlight',
  'star-slingshot': 'slingshot',
  'word-rain-basket': 'basket',
  'sub-treasure-claw': 'claw',
  'phonics-tile-builder': 'tiles',
}

const VIEW_TO_GAME_ID: Record<Exclude<PracticeView, 'games'>, string> = {
  orchard: 'wormhole-orchard',
  garden: 'word-match-garden',
  spotlight: 'wormhole-spotlight',
  slingshot: 'star-slingshot',
  basket: 'word-rain-basket',
  claw: 'sub-treasure-claw',
  tiles: 'phonics-tile-builder',
}

const catalog = ref<StoryIndexEntry[]>([])
const story = ref<Story | null>(null)
const error = ref('')
const readerGen = ref(0)
const mode = ref<Mode>('story')
const practiceView = ref<PracticeView>('games')
const practiceStoryId = ref('')
const activeGameStoryId = ref('')
const trophyStoryId = ref('')

let navDepth = 0
let ignorePopCount = 0

function storiesUrl(file: string) {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function pickStoryId(entries: StoryIndexEntry[], wanted: string | null) {
  if (wanted && entries.some((entry) => entry.id === wanted)) return wanted
  return entries[0]?.id ?? ''
}

function buildLocationUrl(): string {
  const url = new URL(window.location.href)
  const currentStoryId =
    mode.value === 'practice'
      ? activeGameStoryId.value || practiceStoryId.value || story.value?.id
      : story.value?.id
  url.search = ''
  if (currentStoryId) {
    url.searchParams.set('story', currentStoryId)
  }
  if (mode.value === 'practice') {
    url.searchParams.set('view', 'games')
    if (practiceView.value !== 'games') {
      url.searchParams.set('game', VIEW_TO_GAME_ID[practiceView.value])
    }
  } else if (mode.value === 'island') {
    url.searchParams.set('view', 'island')
  } else if (mode.value === 'trophies') {
    url.searchParams.set('view', 'trophies')
    if (trophyStoryId.value) {
      url.searchParams.set('trophy', trophyStoryId.value)
    }
  }
  return `${url.pathname}${url.search}${url.hash}`
}

function pushNavState() {
  if (typeof window === 'undefined') return
  navDepth += 1
  window.history.pushState({ swiDepth: navDepth }, '', buildLocationUrl())
}

function replaceNavState() {
  if (typeof window === 'undefined') return
  window.history.replaceState({ swiDepth: navDepth }, '', buildLocationUrl())
}

function popOrReplace() {
  if (typeof window === 'undefined') return
  if (navDepth > 0) {
    navDepth -= 1
    ignorePopCount += 1
    window.history.back()
  } else {
    replaceNavState()
  }
}

async function loadStory(id: string) {
  const response = await fetch(storiesUrl(`${id}.json`))
  if (!response.ok) {
    throw new Error(`Failed to load story (${response.status})`)
  }
  story.value = (await response.json()) as Story
}

async function openStory(id: string, remountReader = false) {
  const nextId = pickStoryId(catalog.value, id)
  if (!nextId) return
  localStorage.setItem(SELECTED_STORY_KEY, nextId)
  error.value = ''
  try {
    await loadStory(nextId)
    if (remountReader) readerGen.value += 1
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load story'
    story.value = null
  }
}

async function selectStory(id: string) {
  await openStory(id, true)
  mode.value = 'story'
  replaceNavState()
}

function openPractice() {
  const id = story.value?.id
  if (!id) return
  practiceStoryId.value = id
  activeGameStoryId.value = ''
  practiceView.value = 'games'
  mode.value = 'practice'
  pushNavState()
}

function openIsland() {
  mode.value = 'island'
  pushNavState()
}

function openTrophies(targetId?: string) {
  trophyStoryId.value = targetId || story.value?.id || catalog.value[0]?.id || ''
  mode.value = 'trophies'
  pushNavState()
}

function openWeakReview() {
  practiceStoryId.value = REVIEW_STORY_ID
  activeGameStoryId.value = ''
  practiceView.value = 'games'
  mode.value = 'practice'
  pushNavState()
}

function backToStory() {
  mode.value = 'story'
  practiceView.value = 'games'
  activeGameStoryId.value = ''
  popOrReplace()
}

function playGame(gameId: string, storyId: string) {
  const view = GAME_ID_TO_VIEW[gameId]
  if (!view) return
  practiceStoryId.value = storyId
  activeGameStoryId.value = storyId
  practiceView.value = view
  mode.value = 'practice'
  pushNavState()
}

function backFromGame() {
  practiceView.value = 'games'
  activeGameStoryId.value = ''
  popOrReplace()
}

async function syncFromLocation(entries: StoryIndexEntry[], isInitial = false) {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams(window.location.search)
  const queryStory = params.get('story')
  const queryView = params.get('view')
  const queryGame = params.get('game')
  const queryTrophy = params.get('trophy')
  const saved = localStorage.getItem(SELECTED_STORY_KEY)
  const isReviewParam = queryStory === REVIEW_STORY_ID
  const targetStory = pickStoryId(entries, isReviewParam ? saved : queryStory || saved)

  if (!story.value || story.value.id !== targetStory) {
    await openStory(targetStory, !isInitial)
  }

  const practiceTarget = isReviewParam ? REVIEW_STORY_ID : targetStory
  const mappedGame = queryGame ? GAME_ID_TO_VIEW[queryGame] : undefined
  if (mappedGame) {
    practiceStoryId.value = practiceTarget
    activeGameStoryId.value = practiceTarget
    practiceView.value = mappedGame
    mode.value = 'practice'
  } else if (queryView === 'games') {
    practiceStoryId.value = practiceTarget
    activeGameStoryId.value = ''
    practiceView.value = 'games'
    mode.value = 'practice'
  } else if (queryView === 'island') {
    mode.value = 'island'
    practiceView.value = 'games'
    activeGameStoryId.value = ''
  } else if (queryView === 'trophies') {
    trophyStoryId.value = pickStoryId(entries, queryTrophy || targetStory)
    mode.value = 'trophies'
    practiceView.value = 'games'
    activeGameStoryId.value = ''
  } else {
    mode.value = 'story'
    practiceView.value = 'games'
    activeGameStoryId.value = ''
  }
}

function onPopState(event: PopStateEvent) {
  if (ignorePopCount > 0) {
    ignorePopCount -= 1
    return
  }
  const stateDepth =
    event.state && typeof event.state === 'object' && typeof event.state.swiDepth === 'number'
      ? event.state.swiDepth
      : 0
  navDepth = Math.max(0, stateDepth)
  if (!catalog.value.length) return
  void syncFromLocation(catalog.value, false)
}

onMounted(async () => {
  window.addEventListener('popstate', onPopState)
  try {
    const response = await fetch(storiesUrl('index.json'))
    if (!response.ok) {
      throw new Error(`Failed to load stories (${response.status})`)
    }
    const entries = parseStoryIndex(await response.json())
    if (!entries.length) {
      throw new Error('Failed to load stories')
    }
    catalog.value = entries
    await syncFromLocation(entries, true)
    replaceNavState()
    // Warm the Games Hub chunk during idle time so tapping Games feels instant
    const warmHub = () => {
      void loadPracticeGames().catch(() => {})
    }
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(warmHub, { timeout: 2500 })
    } else {
      window.setTimeout(warmHub, 1200)
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load story'
  }
})

onUnmounted(() => {
  window.removeEventListener('popstate', onPopState)
})
</script>

<template>
  <main class="shell">
    <p v-if="error" class="status error">{{ error }}</p>
    <IslandMap
      v-else-if="mode === 'island'"
      :stories="catalog"
      :current-story-id="story?.id || catalog[0]?.id || ''"
      @back="backToStory"
      @select-story="selectStory"
      @open-trophy="openTrophies"
    />
    <TrophyRoom
      v-else-if="mode === 'trophies'"
      :stories="catalog"
      :initial-trophy-id="trophyStoryId || story?.id || ''"
      @back="backToStory"
      @open-story="selectStory"
      @open-island="openIsland"
    />
    <template v-else-if="mode === 'practice'">
      <PracticeGames
        v-if="practiceView === 'games'"
        :story-id="practiceStoryId"
        :fallback-story-id="story?.id || catalog[0]?.id || ''"
        :stories="catalog"
        @back="backToStory"
        @play="playGame"
        @switch-scope="(nextId) => (practiceStoryId = nextId)"
      />
      <WormholeOrchard
        v-else-if="practiceView === 'orchard'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <WordMatchGarden
        v-else-if="practiceView === 'garden'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <WormholeSpotlight
        v-else-if="practiceView === 'spotlight'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <StarSlingshot
        v-else-if="practiceView === 'slingshot'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <WordRainBasket
        v-else-if="practiceView === 'basket'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <SubTreasureClaw
        v-else-if="practiceView === 'claw'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
      <PhonicsTileBuilder
        v-else-if="practiceView === 'tiles'"
        :story-id="activeGameStoryId"
        @back="backFromGame"
      />
    </template>
    <div v-else-if="!story" class="loading-box" role="status" aria-live="polite">
      <span class="loading-star" aria-hidden="true">★</span>
      <p class="status">Opening storybook…</p>
    </div>
    <StoryReader
      v-else
      :key="`${story.id}:${readerGen}`"
      :story="story"
      :stories="catalog"
      @select="selectStory"
      @practice="openPractice"
      @review-weak="openWeakReview"
      @island="openIsland"
      @trophies="openTrophies"
    />
  </main>
</template>

<style scoped>
.shell {
  min-height: 100vh;
  padding: 16px 16px 48px;
}

@media (min-width: 768px) {
  .shell {
    padding: 36px 28px 56px;
  }
}

@media (min-width: 920px) and (max-height: 860px) {
  .shell {
    padding: 18px 24px 24px;
  }
}

.loading-box {
  max-width: 420px;
  margin: 22vh auto 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.loading-star {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  border-radius: 50%;
  border: 3px solid var(--outline);
  background: radial-gradient(circle at 35% 30%, #fffbe0 0%, #f7cb59 58%, #df9822 100%);
  color: #fff;
  font-size: 1.7rem;
  box-shadow: 0 4px 0 var(--outline);
  animation: star-bob 1.2s ease-in-out infinite;
}

.status {
  margin: 0;
  text-align: center;
  color: var(--muted);
  font-size: 1.08rem;
  font-weight: 700;
}

.error {
  max-width: 720px;
  margin: 20vh auto 0;
  color: var(--coral);
}

@keyframes star-bob {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  50% {
    transform: translateY(-6px) scale(1.05);
  }
}

@media (prefers-reduced-motion: reduce) {
  .loading-star {
    animation: none;
  }
}
</style>
