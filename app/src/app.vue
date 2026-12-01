<script setup lang="ts">
import { onMounted, ref } from 'vue'
import StoryReader from './components/storyReader.vue'
import PracticeGames from './components/practiceGames.vue'
import WormholeOrchard from './components/wormholeOrchard.vue'
import WordMatchGarden from './components/wordMatchGarden.vue'
import WormholeSpotlight from './components/wormholeSpotlight.vue'
import StarSlingshot from './components/starSlingshot.vue'
import WordRainBasket from './components/wordRainBasket.vue'
import SubTreasureClaw from './components/subTreasureClaw.vue'
import type { Story } from './types/story'
import { parseStoryIndex, type StoryIndexEntry } from './types/storyIndex'
import { progressKey, SELECTED_STORY_KEY } from './utils/appStorage'

type Mode = 'story' | 'practice'
type PracticeView = 'games' | 'orchard' | 'garden' | 'spotlight' | 'slingshot' | 'basket' | 'claw'

const catalog = ref<StoryIndexEntry[]>([])
const story = ref<Story | null>(null)
const error = ref('')
const readerGen = ref(0)
const mode = ref<Mode>('story')
const practiceView = ref<PracticeView>('games')
const practiceStoryId = ref('')
const orchardStoryId = ref('')
const gardenStoryId = ref('')
const spotlightStoryId = ref('')
const slingshotStoryId = ref('')
const basketStoryId = ref('')
const clawStoryId = ref('')

function storiesUrl(file: string) {
  return `${import.meta.env.BASE_URL}stories/${file}`
}

function pickStoryId(entries: StoryIndexEntry[], wanted: string | null) {
  if (wanted && entries.some((entry) => entry.id === wanted)) return wanted
  return entries[0]?.id ?? ''
}

async function loadStory(id: string) {
  const response = await fetch(storiesUrl(`${id}.json`))
  if (!response.ok) {
    throw new Error(`Failed to load story (${response.status})`)
  }
  story.value = (await response.json()) as Story
}

async function openStory(id: string, resetProgress = false) {
  const nextId = pickStoryId(catalog.value, id)
  if (!nextId) return
  localStorage.setItem(SELECTED_STORY_KEY, nextId)
  if (resetProgress) localStorage.setItem(progressKey(nextId), '1')
  error.value = ''
  try {
    await loadStory(nextId)
    if (resetProgress) readerGen.value += 1
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load story'
    story.value = null
  }
}

async function selectStory(id: string) {
  await openStory(id, true)
}

function openPractice() {
  const id = story.value?.id
  if (!id) return
  practiceStoryId.value = id
  orchardStoryId.value = ''
  gardenStoryId.value = ''
  spotlightStoryId.value = ''
  slingshotStoryId.value = ''
  basketStoryId.value = ''
  clawStoryId.value = ''
  practiceView.value = 'games'
  mode.value = 'practice'
}

function backToStory() {
  mode.value = 'story'
  practiceView.value = 'games'
  orchardStoryId.value = ''
  gardenStoryId.value = ''
  spotlightStoryId.value = ''
  slingshotStoryId.value = ''
  basketStoryId.value = ''
  clawStoryId.value = ''
}

function playGame(gameId: string, storyId: string) {
  if (gameId === 'wormhole-orchard') {
    orchardStoryId.value = storyId
    practiceView.value = 'orchard'
    return
  }
  if (gameId === 'word-match-garden') {
    gardenStoryId.value = storyId
    practiceView.value = 'garden'
    return
  }
  if (gameId === 'wormhole-spotlight') {
    spotlightStoryId.value = storyId
    practiceView.value = 'spotlight'
    return
  }
  if (gameId === 'star-slingshot') {
    slingshotStoryId.value = storyId
    practiceView.value = 'slingshot'
    return
  }
  if (gameId === 'word-rain-basket') {
    basketStoryId.value = storyId
    practiceView.value = 'basket'
    return
  }
  if (gameId === 'sub-treasure-claw') {
    clawStoryId.value = storyId
    practiceView.value = 'claw'
    return
  }
}

function backFromOrchard() {
  practiceView.value = 'games'
  orchardStoryId.value = ''
}

function backFromGarden() {
  practiceView.value = 'games'
  gardenStoryId.value = ''
}

function backFromSpotlight() {
  practiceView.value = 'games'
  spotlightStoryId.value = ''
}

function backFromSlingshot() {
  practiceView.value = 'games'
  slingshotStoryId.value = ''
}

function backFromBasket() {
  practiceView.value = 'games'
  basketStoryId.value = ''
}

function backFromClaw() {
  practiceView.value = 'games'
  clawStoryId.value = ''
}

onMounted(async () => {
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
    const saved = localStorage.getItem(SELECTED_STORY_KEY)
    await openStory(pickStoryId(entries, saved), false)
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load story'
  }
})
</script>

<template>
  <main class="shell">
    <p v-if="error" class="status error">{{ error }}</p>
    <template v-else-if="mode === 'practice'">
      <PracticeGames
        v-if="practiceView === 'games'"
        :story-id="practiceStoryId"
        :stories="catalog"
        @back="backToStory"
        @play="playGame"
      />
      <WormholeOrchard
        v-else-if="practiceView === 'orchard'"
        :story-id="orchardStoryId"
        @back="backFromOrchard"
      />
      <WordMatchGarden
        v-else-if="practiceView === 'garden'"
        :story-id="gardenStoryId"
        @back="backFromGarden"
      />
      <WormholeSpotlight
        v-else-if="practiceView === 'spotlight'"
        :story-id="spotlightStoryId"
        @back="backFromSpotlight"
      />
      <StarSlingshot
        v-else-if="practiceView === 'slingshot'"
        :story-id="slingshotStoryId"
        @back="backFromSlingshot"
      />
      <WordRainBasket
        v-else-if="practiceView === 'basket'"
        :story-id="basketStoryId"
        @back="backFromBasket"
      />
      <SubTreasureClaw
        v-else-if="practiceView === 'claw'"
        :story-id="clawStoryId"
        @back="backFromClaw"
      />
    </template>
    <p v-else-if="!story" class="status">Loading story…</p>
    <StoryReader
      v-else
      :key="`${story.id}:${readerGen}`"
      :story="story"
      :stories="catalog"
      @select="selectStory"
      @practice="openPractice"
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

.status {
  max-width: 720px;
  margin: 20vh auto 0;
  text-align: center;
  color: var(--muted);
  font-size: 1.1rem;
}

.error {
  color: var(--coral);
}
</style>
