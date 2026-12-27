<script setup lang="ts">
import { computed, onMounted, ref, toRef } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { hasMedia, mediaUrl } from '@/utils/mediaUrl'
import { getAtlasSummaryCounts, getStoryProgress, getStoryTotalStars } from '@/utils/mastery'
import { playSparklePop } from '@/utils/correctChime'
import { useIslandPreload } from '@/composables/useStoryPreload'
import AppSettings from './appSettings.vue'
import IslandPreviewCard from './islandPreviewCard.vue'
import IslandStoryShelf from './islandStoryShelf.vue'

const GAME_IDS = [
  'wormhole-orchard',
  'word-match-garden',
  'wormhole-spotlight',
  'star-slingshot',
  'word-rain-basket',
  'sub-treasure-claw',
  'phonics-tile-builder',
]

export interface IslandLandmark {
  index: number
  id: string
  season: number
  zone: string
  x: number
  y: number
}

type IslandKey = 'main' | 's3'

const props = defineProps<{
  stories: StoryIndexEntry[]
  currentStoryId: string
}>()

const emit = defineEmits<{
  selectStory: [storyId: string]
  openTrophy: [storyId: string]
  openAtlas: []
  openQuiz: []
  practice: []
  reviewWeak: []
}>()

const atlasSummary = computed(() => getAtlasSummaryCounts())

const mainLandmarks = ref<IslandLandmark[]>([])
const s3Landmarks = ref<IslandLandmark[]>([])
const lighting = ref<'day' | 'sunset'>('day')
const seasonFilter = ref<'all' | 1 | 2 | 3>('all')
const focusedId = ref(props.currentStoryId || '')

useIslandPreload(toRef(props, 'stories'), toRef(props, 'currentStoryId'), focusedId)

function seasonFor(story: StoryIndexEntry, idx: number): 1 | 2 | 3 {
  const tag = (story.tag ?? '').trim()
  if (tag.startsWith('S3')) return 3
  if (tag.startsWith('S2')) return 2
  if (idx < 6) return 1
  if (idx < 20) return 2
  return 3
}

function initialIsland(): IslandKey {
  const idx = props.stories.findIndex((s) => s.id === props.currentStoryId)
  if (idx >= 0 && seasonFor(props.stories[idx]!, idx) === 3) return 's3'
  return 'main'
}

const activeIsland = ref<IslandKey>(initialIsland())

function coverSrc(id: string): string {
  const sm = `images/${id}/cover-sm.webp`
  if (hasMedia(sm)) return mediaUrl(sm)
  const p1 = `images/${id}/p01.webp`
  return hasMedia(p1) ? mediaUrl(p1) : ''
}

function hasTrophyFor(id: string): boolean {
  return hasMedia(`images/trophies/${id}.webp`)
}

const landmarkById = computed(() => {
  const m = new Map<string, IslandLandmark & { island: IslandKey }>()
  for (const lm of mainLandmarks.value) m.set(lm.id, { ...lm, island: 'main' })
  for (const lm of s3Landmarks.value) m.set(lm.id, { ...lm, island: 's3' })
  return m
})

const hasS3Map = computed(() => hasMedia('images/island/map-s3-day.webp'))

const mapImageUrl = computed(() => {
  if (activeIsland.value === 's3' && hasS3Map.value) {
    return (
      mediaUrl(
        lighting.value === 'day'
          ? 'images/island/map-s3-day.webp'
          : 'images/island/map-s3-sunset.webp',
      ) ?? ''
    )
  }
  return (
    mediaUrl(
      lighting.value === 'day' ? 'images/island/map-day.webp' : 'images/island/map-sunset.webp',
    ) ?? ''
  )
})

const mapAlt = computed(() =>
  activeIsland.value === 's3'
    ? 'Starlight Horizon Island Season 3 3D clay diorama map'
    : 'Star Word Island Seasons 1 and 2 3D clay diorama map',
)

/** Unified catalog across ALL 29 stories (Season 1 + Season 2 + Season 3). */
const allStories = computed(() =>
  props.stories.map((story, idx) => {
    const lm = landmarkById.value.get(story.id)
    const prog = getStoryProgress(story.id, story.pageCount)
    const stars = getStoryTotalStars(story.id, GAME_IDS)
    const season = seasonFor(story, idx)
    return {
      index: idx + 1,
      id: story.id,
      season,
      island: (season === 3 ? 's3' : 'main') as IslandKey,
      pageCount: story.pageCount || 24,
      tag: story.tag ?? (season === 1 ? 'S1 · Starter' : `S${season}`),
      zone: lm?.zone ?? (story.tag ? story.tag.replace(/^S\d+\s*·\s*/, '') : `Island #${idx + 1}`),
      title: story.title,
      titleZh: story.titleZh ?? '',
      coverThumb: coverSrc(story.id),
      completed: prog.completed,
      percent: prog.percent,
      storedPage: prog.storedPage,
      maxPage: prog.maxPage,
      starsEarned: stars.earned,
      starsMax: stars.max,
      isCurrent: story.id === props.currentStoryId,
      hasTrophy: hasTrophyFor(story.id),
      x: lm?.x,
      y: lm?.y,
    }
  }),
)

const seasonCounts = computed(() => {
  let s1 = 0
  let s2 = 0
  let s3 = 0
  for (const item of allStories.value) {
    if (item.season === 1) s1 += 1
    else if (item.season === 2) s2 += 1
    else s3 += 1
  }
  return { all: allStories.value.length, s1, s2, s3 }
})

/** Landmarks pinned onto the currently selected 2.5D Blender diorama (Island 1 or Island 2). */
const visibleLandmarks = computed(() =>
  allStories.value.filter(
    (item) => item.island === activeIsland.value && item.x != null && item.y != null,
  ),
)

/** Cards displayed in the Storybooks Shelf below (supports All, S1, S2, and S3). */
const shelfStories = computed(() => {
  if (seasonFilter.value === 'all') return allStories.value
  return allStories.value.filter((item) => item.season === seasonFilter.value)
})

const completedCount = computed(() => allStories.value.filter((item) => item.completed).length)

const focusedStory = computed(() => {
  const list = allStories.value
  if (!list.length) return null
  return (
    list.find((item) => item.id === focusedId.value) ??
    visibleLandmarks.value.find((item) => item.isCurrent) ??
    visibleLandmarks.value[0] ??
    list[0] ??
    null
  )
})

const focusedCtaLabel = computed(() => {
  const s = focusedStory.value
  if (!s) return 'Open Storybook · 开始阅读'
  if (s.completed) return 'Read Again · 再读一遍'
  if (s.storedPage > 1 || s.maxPage > 1) {
    return `Continue · 继续第 ${Math.max(1, s.storedPage)} 页`
  }
  return 'Open Storybook · 开始阅读'
})

/** Subtle SVG trail shimmer connecting landmarks on the active diorama. */
const trailPathD = computed(() => {
  const pts = visibleLandmarks.value
  if (pts.length < 2) return ''
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const mx = (((prev.x ?? 0) + (curr.x ?? 0)) / 2).toFixed(2)
    const my = (((prev.y ?? 0) + (curr.y ?? 0)) / 2).toFixed(2)
    d += ` Q ${prev.x} ${prev.y}, ${mx} ${my}`
  }
  const last = pts[pts.length - 1]!
  d += ` T ${last.x} ${last.y}`
  return d
})

function switchIsland(next: IslandKey) {
  if (activeIsland.value === next) return
  activeIsland.value = next
  const onIsland = allStories.value.filter((item) => item.island === next)
  if (!onIsland.some((item) => item.id === focusedId.value)) {
    const pick = onIsland.find((item) => item.isCurrent) ?? onIsland[0]
    if (pick) focusedId.value = pick.id
  }
  playSparklePop()
}

function setShelfFilter(next: 'all' | 1 | 2 | 3) {
  seasonFilter.value = next
  if (next === 3 && activeIsland.value !== 's3' && hasS3Map.value) {
    switchIsland('s3')
  } else if ((next === 1 || next === 2) && activeIsland.value !== 'main') {
    switchIsland('main')
  }
}

function selectPin(id: string) {
  if (focusedId.value === id) {
    playSparklePop()
    emit('selectStory', id)
    return
  }
  focusedId.value = id
  playSparklePop()
}

function openFromShelf(id: string) {
  playSparklePop()
  emit('selectStory', id)
}

function toggleLighting() {
  lighting.value = lighting.value === 'day' ? 'sunset' : 'day'
  playSparklePop()
}

async function fetchLandmarks(path: string): Promise<IslandLandmark[]> {
  const url = mediaUrl(path)
  if (!url) return []
  try {
    const res = await fetch(url)
    if (!res.ok) return []
    const data = (await res.json()) as IslandLandmark[]
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

onMounted(async () => {
  const [mainData, s3Data] = await Promise.all([
    fetchLandmarks('images/island/landmarks.json'),
    fetchLandmarks('images/island/landmarks-s3.json'),
  ])
  mainLandmarks.value = mainData
  s3Landmarks.value = s3Data
  if (!focusedId.value) {
    focusedId.value = props.currentStoryId || mainData[0]?.id || s3Data[0]?.id || ''
  }
})
</script>

<template>
  <section class="island-page" aria-label="Star Word Island Home">
    <!-- Home Top Bar -->
    <header class="home-header">
      <div class="brand-block">
        <span class="brand-star" aria-hidden="true">★</span>
        <div class="brand-text">
          <h1>Star Word Island <span class="zh-sub">· 星词岛</span></h1>
          <p class="subtitle">
            <span>🏝️ {{ completedCount }} / {{ allStories.length }} Stories Read</span>
            <span class="dot-sep" aria-hidden="true">·</span>
            <span>Tap a 3D landmark or pick any storybook below</span>
          </p>
        </div>
      </div>

      <div class="home-actions">
        <button
          type="button"
          class="top-chip quiz-chip tap"
          aria-label="Memory Curve Quiz"
          title="Memory Curve Quiz · 记忆曲线挑战"
          @click="emit('openQuiz')"
        >
          <span class="chip-emoji" aria-hidden="true">🧠</span>
          <span class="chip-label">测验</span>
          <span v-if="atlasSummary.due > 0" class="due-badge" :aria-label="`${atlasSummary.due} words due`">
            {{ atlasSummary.due }}
          </span>
        </button>

        <button
          type="button"
          class="top-chip atlas-chip tap"
          aria-label="Word Card Atlas"
          title="Word Card Atlas · 单词卡图鉴"
          @click="emit('openAtlas')"
        >
          <span class="chip-emoji" aria-hidden="true">📖</span>
          <span class="chip-label">图鉴</span>
        </button>

        <button
          type="button"
          class="top-chip trophy-chip tap"
          aria-label="3D Clay Trophies"
          title="3D Clay Trophy Room"
          @click="emit('openTrophy', focusedStory?.id || currentStoryId || 'flag-in-the-fog')"
        >
          <span class="chip-emoji" aria-hidden="true">🏆</span>
          <span class="chip-label">3D</span>
        </button>

        <button
          type="button"
          class="games-btn tap"
          aria-label="Star Word Games"
          @click="emit('practice')"
        >
          <svg class="game-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path
              fill="currentColor"
              d="M10 1.6 12.3 6.5l5.4.7-3.9 3.8.9 5.4L10 13.8l-4.7 2.6.9-5.4-3.9-3.8 5.4-.7L10 1.6Z"
            />
          </svg>
          <span>Games</span>
        </button>

        <AppSettings @review-weak="emit('reviewWeak')" @open-quiz="emit('openQuiz')" />
      </div>
    </header>

    <!-- Dual-Island Switcher & Day/Sunset Lighting Controls -->
    <div class="island-toolbar">
      <div class="island-switcher" role="tablist" aria-label="Choose island world">
        <button
          type="button"
          role="tab"
          :aria-selected="activeIsland === 'main'"
          class="island-tab"
          :class="{ active: activeIsland === 'main' }"
          @click="switchIsland('main')"
        >
          <span aria-hidden="true">🏝️</span>
          <span>Star Word Island</span>
          <span class="tab-badge">S1–S2 · #1–20</span>
        </button>
        <button
          v-if="hasS3Map && seasonCounts.s3 > 0"
          type="button"
          role="tab"
          :aria-selected="activeIsland === 's3'"
          class="island-tab s3-tab"
          :class="{ active: activeIsland === 's3' }"
          @click="switchIsland('s3')"
        >
          <span aria-hidden="true">✨</span>
          <span>Starlight Horizon</span>
          <span class="tab-badge">S3 · #21–30</span>
        </button>
      </div>

      <button
        type="button"
        class="nav-pill light-toggle"
        :class="lighting"
        @click="toggleLighting"
        :aria-label="lighting === 'day' ? 'Switch to golden sunset map' : 'Switch to sunlit day map'"
      >
        <span aria-hidden="true">{{ lighting === 'day' ? '☀️' : '🌅' }}</span>
        <span>{{ lighting === 'day' ? 'Sunlit Day' : 'Golden Sunset' }}</span>
      </button>
    </div>

    <!-- 2.5D Blender Clay Diorama + Side Preview Grid -->
    <div class="island-stage-grid">
      <div
        class="diorama-frame"
        :class="{ 'is-s3': activeIsland === 's3' }"
      >
        <div class="diorama-canvas">
          <img
            v-if="mapImageUrl"
            :src="mapImageUrl"
            :alt="mapAlt"
            class="diorama-img"
            draggable="false"
            fetchpriority="high"
          />

          <!-- Subtle golden trail shimmer complementing Blender's 3D clay stepping stones -->
          <svg class="trail-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path
              v-if="trailPathD"
              :d="trailPathD"
              fill="none"
              :stroke="activeIsland === 's3' ? 'rgba(235, 224, 255, 0.55)' : 'rgba(255, 245, 200, 0.45)'"
              stroke-width="0.48"
              stroke-linecap="round"
              stroke-dasharray="0.9 1.6"
            />
          </svg>

          <!-- Projected Story Landmarks -->
          <button
            v-for="lm in visibleLandmarks"
            :key="lm.id"
            type="button"
            class="landmark-pin"
            :class="{
              completed: lm.completed,
              current: lm.isCurrent,
              focused: focusedStory?.id === lm.id,
              s1: lm.season === 1,
              s2: lm.season === 2,
              s3: lm.season === 3,
            }"
            :style="{ left: `${lm.x}%`, top: `${lm.y}%` }"
            :aria-label="`Story ${lm.index}: ${lm.title}`"
            @click.stop="selectPin(lm.id)"
          >
            <span v-if="lm.isCurrent" class="mia-pulse" aria-hidden="true" />
            <span class="pin-badge">{{ lm.completed ? '★' : lm.index }}</span>
            <span class="pin-tip">{{ lm.zone }}</span>
          </button>
        </div>
      </div>

      <!-- Focused Story Preview Card -->
      <IslandPreviewCard
        v-if="focusedStory"
        :story="focusedStory"
        :cta-label="focusedCtaLabel"
        @select-story="emit('selectStory', $event)"
        @open-trophy="emit('openTrophy', $event)"
      />
    </div>

    <!-- Full Storybooks Grid (1-tap story selection across S1, S2, and S3) -->
    <IslandStoryShelf
      :stories="shelfStories"
      :season-filter="seasonFilter"
      :season-counts="seasonCounts"
      @filter-change="setShelfFilter"
      @open-story="openFromShelf"
    />
  </section>
</template>

<style scoped>
.island-page {
  max-width: 1120px;
  margin: 0 auto;
  padding: 2px 4px 28px;
}

/* ---------- Home Header ---------- */
.home-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.brand-block {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.brand-star {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: 50%;
  border: 2.5px solid var(--outline);
  background: radial-gradient(circle at 35% 30%, #fffbe0 0%, #f7cb59 58%, #df9822 100%);
  color: #fff;
  font-size: 1.4rem;
  box-shadow: 0 3px 0 var(--outline);
}

.brand-text {
  min-width: 0;
}

h1 {
  margin: 0;
  color: var(--teal-dark);
  font-size: clamp(1.32rem, 3vw, 1.82rem);
  font-weight: 800;
  line-height: 1.15;
}

.zh-sub {
  color: var(--muted);
  font-size: 0.78em;
  font-weight: 700;
}

.subtitle {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 0.85rem;
  font-weight: 600;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.dot-sep {
  opacity: 0.55;
}

.home-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.top-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0 13px 0 10px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.6),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.top-chip.quiz-chip {
  position: relative;
  background: linear-gradient(180deg, #e8fbf6 0%, #9ce0ce 100%);
  color: #164f45;
}

.top-chip.atlas-chip {
  position: relative;
  background: linear-gradient(180deg, #fffdf5 0%, #f3e2be 100%);
  color: #5b3e18;
}

.due-badge {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 999px;
  background: #e5533d;
  color: #fff;
  font-size: 0.72rem;
  font-weight: 900;
  line-height: 1;
  border: 1.5px solid var(--outline);
}

.top-chip.trophy-chip {
  background: linear-gradient(180deg, #fff6cf 0%, #f5d36c 100%);
  color: #6b4108;
}

.top-chip:hover {
  filter: brightness(1.03);
}

.top-chip:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.6),
    0 1px 0 var(--outline);
}

.chip-emoji {
  font-size: 1rem;
  line-height: 1;
}

.games-btn {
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
  cursor: pointer;
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.games-btn:hover {
  filter: brightness(1.04);
}

.games-btn:active {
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

/* ---------- Dual-Island Switcher Toolbar ---------- */
.island-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.island-switcher {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: #fffdf7;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.22);
}

.island-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 13px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 800;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.island-tab:hover:not(.active) {
  background: rgba(126, 200, 192, 0.2);
}

.island-tab.active {
  background: linear-gradient(180deg, #6cc2b8 0%, #4ba39a 100%);
  color: #fff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4);
}

.island-tab.s3-tab.active {
  background: linear-gradient(180deg, #8b74d6 0%, #654eb5 100%);
  color: #fff;
}

.tab-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.1);
  font-size: 0.72rem;
  font-weight: 800;
}

.island-tab.active .tab-badge {
  background: rgba(255, 255, 255, 0.24);
  color: #fff;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 0 14px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ffffff 0%, #f7edda 100%);
  color: var(--ink);
  font: inherit;
  font-size: 0.86rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.35);
  transition: transform 100ms ease;
}

.nav-pill.light-toggle.sunset {
  background: linear-gradient(180deg, #ffe2c2 0%, #f2a97e 100%);
  color: #5e270f;
}

.nav-pill:hover {
  transform: translateY(-1px);
}

.nav-pill:active {
  transform: translateY(2px);
}

/* ---------- 2.5D Diorama Frame ---------- */
.island-stage-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 14px;
  align-items: start;
}

@media (min-width: 960px) {
  .island-stage-grid {
    grid-template-columns: minmax(0, 1.7fr) 300px;
    gap: 16px;
  }
}

.diorama-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: 26px;
  border: 3px solid var(--outline);
  overflow: hidden;
  background: #87d1d6;
  box-shadow: 0 8px 0 rgba(43, 60, 56, 0.25);
  user-select: none;
}

.diorama-frame.is-s3 {
  background: #67a9d4;
}

.diorama-canvas {
  position: relative;
  width: 100%;
  height: 100%;
}

.diorama-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

.trail-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 2;
}

/* ---------- Landmark Pins ---------- */
.landmark-pin {
  position: absolute;
  transform: translate(-50%, -62%);
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
}

.landmark-pin:hover,
.landmark-pin.focused {
  transform: translate(-50%, -72%) scale(1.16);
  z-index: 7;
}

.pin-badge {
  position: relative;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fffdf6 0%, #f4e6c8 100%);
  color: var(--ink);
  font-size: 0.78rem;
  font-weight: 800;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.55);
}

.landmark-pin.s1 .pin-badge {
  background: linear-gradient(180deg, #e5f7f4 0%, #9ad9d0 100%);
  color: var(--teal-dark);
}

.landmark-pin.s3 .pin-badge {
  background: linear-gradient(180deg, #f3efff 0%, #cbbcf6 100%);
  color: #3f2d73;
}

.landmark-pin.completed .pin-badge {
  background: linear-gradient(180deg, #fff5b8 0%, #f2b733 100%);
  color: #5d3605;
}

.landmark-pin.focused .pin-badge {
  background: linear-gradient(180deg, #f58c70 0%, #e06144 100%);
  color: #fff;
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.9), 0 4px 0 rgba(43, 60, 56, 0.6);
}

.mia-pulse {
  position: absolute;
  top: -4px;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  border: 3px solid #ffe46b;
  animation: beacon-ring 2.2s ease-out infinite;
  pointer-events: none;
}

.pin-tip {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.82);
  color: #fffdf5;
  font-size: 0.64rem;
  font-weight: 700;
  white-space: nowrap;
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 140ms ease;
  pointer-events: none;
}

.landmark-pin:hover .pin-tip,
.landmark-pin.focused .pin-tip,
.landmark-pin.current .pin-tip {
  opacity: 1;
}

@keyframes beacon-ring {
  0% {
    opacity: 0.9;
    transform: scale(0.95);
  }
  100% {
    opacity: 0;
    transform: scale(1.65);
  }
}

@media (max-width: 640px) {
  .top-chip {
    padding: 0 10px;
  }

  .top-chip .chip-label {
    display: none;
  }

  .tab-badge {
    display: none;
  }

  .pin-badge {
    width: 24px;
    height: 24px;
    font-size: 0.68rem;
    border-width: 2px;
  }

  .pin-tip {
    display: none;
  }
}
</style>
