<script setup lang="ts">
import { computed, onMounted, ref, toRef } from 'vue'
import hashes from 'virtual:media-manifest'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { mediaUrl } from '@/utils/mediaUrl'
import { getAtlasSummaryCounts, getStoryProgress, getStoryTotalStars } from '@/utils/mastery'
import { playSparklePop } from '@/utils/correctChime'
import { useIslandPreload } from '@/composables/useStoryPreload'
import AppSettings from './appSettings.vue'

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
const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)
const dragging = ref(false)
let dragStart: { x: number; y: number; px: number; py: number } | null = null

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
  if (hashes[sm]) return mediaUrl(sm)
  const p1 = `images/${id}/p01.webp`
  return hashes[p1] ? mediaUrl(p1) : ''
}

function hasTrophyFor(id: string): boolean {
  return Boolean(hashes[`images/trophies/${id}.webp`])
}

const landmarkById = computed(() => {
  const m = new Map<string, IslandLandmark & { island: IslandKey }>()
  for (const lm of mainLandmarks.value) m.set(lm.id, { ...lm, island: 'main' })
  for (const lm of s3Landmarks.value) m.set(lm.id, { ...lm, island: 's3' })
  return m
})

const hasS3Map = computed(() => Boolean(hashes['images/island/map-s3-day.webp']))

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

/** Hero Continue Reading target (last-read story & exact saved page, or Story 1 for first-timers). */
const continueStory = computed(() => {
  const list = allStories.value
  if (!list.length) return null
  return list.find((item) => item.id === props.currentStoryId) ?? list[0] ?? null
})

const continueCtaLabel = computed(() => {
  const s = continueStory.value
  if (!s) return 'Start Reading · 开始阅读'
  if (s.completed) return 'Read Again · 再读一遍'
  if (s.storedPage > 1 || s.maxPage > 1) {
    const pg = Math.max(1, s.storedPage)
    return `Continue · 继续第 ${pg} 页`
  }
  return 'Start Reading · 开始阅读'
})

const continueProgressLabel = computed(() => {
  const s = continueStory.value
  if (!s) return ''
  if (s.completed) return '★ Completed · 已读完'
  if (s.storedPage > 1 || s.maxPage > 1) {
    return `Page ${Math.max(1, s.storedPage)} / ${s.pageCount}`
  }
  return `${s.pageCount} pages · 新冒险`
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

const mapTransformStyle = computed(() => ({
  transform: `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})`,
}))

function setZoom(next: number) {
  zoom.value = Math.min(2.1, Math.max(1, Math.round(next * 100) / 100))
  if (zoom.value <= 1.01) {
    panX.value = 0
    panY.value = 0
  }
}

function resetView() {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

function switchIsland(next: IslandKey) {
  if (activeIsland.value === next) return
  activeIsland.value = next
  resetView()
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

function onPointerDown(event: PointerEvent) {
  if (zoom.value <= 1.01) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button')) return
  dragging.value = true
  dragStart = { x: event.clientX, y: event.clientY, px: panX.value, py: panY.value }
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value || !dragStart) return
  const maxOffset = (zoom.value - 1) * 380
  const nx = dragStart.px + (event.clientX - dragStart.x)
  const ny = dragStart.py + (event.clientY - dragStart.y)
  panX.value = Math.min(maxOffset, Math.max(-maxOffset, nx))
  panY.value = Math.min(maxOffset * 0.65, Math.max(-maxOffset * 0.65, ny))
}

function onPointerUp() {
  dragging.value = false
  dragStart = null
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
          class="top-chip atlas-chip tap"
          aria-label="Word Card Atlas"
          title="Word Card Atlas · 单词卡图鉴"
          @click="emit('openAtlas')"
        >
          <span class="chip-emoji" aria-hidden="true">📖</span>
          <span class="chip-label">图鉴</span>
          <span v-if="atlasSummary.due > 0" class="due-badge" :aria-label="`${atlasSummary.due} words due`">
            {{ atlasSummary.due }}
          </span>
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

    <!-- Continue Reading Hero Card -->
    <div v-if="continueStory" class="continue-banner">
      <div class="continue-left">
        <div class="continue-thumb">
          <img
            v-if="continueStory.coverThumb"
            :src="continueStory.coverThumb"
            :alt="continueStory.title"
          />
          <span class="continue-num">#{{ continueStory.index }}</span>
        </div>
        <div class="continue-meta">
          <span class="continue-kicker">
            {{ continueStory.maxPage > 1 || continueStory.completed ? 'CONTINUE READING · 继续阅读' : 'NEXT ADVENTURE · 开启绘本之旅' }}
          </span>
          <div class="continue-title-row">
            <strong class="continue-title">{{ continueStory.title }}</strong>
            <span v-if="continueStory.titleZh" class="continue-zh">{{ continueStory.titleZh }}</span>
          </div>
          <div class="continue-pills">
            <span class="stat-pill" :class="{ done: continueStory.completed }">{{ continueProgressLabel }}</span>
            <span class="stat-pill stars">★ {{ continueStory.starsEarned }} / {{ continueStory.starsMax }}</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        class="continue-cta tap"
        @click="openFromShelf(continueStory.id)"
      >
        <span class="play-tri" aria-hidden="true">{{ continueStory.completed ? '↻' : '▶' }}</span>
        <span>{{ continueCtaLabel }}</span>
      </button>
    </div>

    <!-- Memory Curve Quiz & Word Card Atlas Callout -->
    <div class="memory-banner">
      <div class="memory-left">
        <span class="memory-icon" aria-hidden="true">🧠</span>
        <div class="memory-copy">
          <div class="memory-title-row">
            <strong class="memory-title">Memory Curve Quiz · 记忆曲线挑战</strong>
            <span v-if="atlasSummary.due > 0" class="memory-due-pill">
              🔔 {{ atlasSummary.due }} 待复习
            </span>
          </div>
          <p class="memory-sub">
            <template v-if="atlasSummary.gold > 0 || atlasSummary.growing > 0">
              ⭐ 已解锁 <strong>{{ atlasSummary.gold }}</strong> 张金卡 · 🌱 成长中 <strong>{{ atlasSummary.growing }}</strong> 张
              <template v-if="atlasSummary.needsWater > 0"> · 💧 {{ atlasSummary.needsWater }} 需浇水</template>
            </template>
            <template v-else>
              按遗忘曲线闯关答对，点亮 442 张手绘单词卡典藏图鉴！
            </template>
          </p>
        </div>
      </div>
      <div class="memory-actions">
        <button
          type="button"
          class="memory-atlas-btn tap"
          @click="emit('openAtlas')"
        >
          📖 单词卡图鉴
        </button>
        <button
          type="button"
          class="memory-quiz-btn tap"
          @click="emit('openQuiz')"
        >
          {{ atlasSummary.due > 0 ? `复习 ${atlasSummary.due} 词 →` : '开始挑战 →' }}
        </button>
      </div>
    </div>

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
        :class="{ 'is-zoomed': zoom > 1.01, 'is-dragging': dragging, 'is-s3': activeIsland === 's3' }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @pointerleave="onPointerUp"
      >
        <div class="diorama-canvas" :style="mapTransformStyle">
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

        <!-- Zoom controls overlay -->
        <div class="zoom-controls" aria-label="Map zoom controls">
          <button type="button" class="z-btn" @click="setZoom(zoom + 0.3)" aria-label="Zoom in">+</button>
          <button type="button" class="z-btn" @click="resetView" aria-label="Reset zoom">1×</button>
          <button type="button" class="z-btn" @click="setZoom(zoom - 0.3)" aria-label="Zoom out">−</button>
        </div>
      </div>

      <!-- Focused Story Preview Card -->
      <aside v-if="focusedStory" class="preview-card">
        <div class="preview-cover">
          <img
            v-if="focusedStory.coverThumb"
            :src="focusedStory.coverThumb"
            :alt="focusedStory.title"
          />
          <span class="cover-tag">Story {{ focusedStory.index }} · {{ focusedStory.zone }}</span>
        </div>

        <div class="preview-info">
          <div class="preview-head">
            <h2>{{ focusedStory.title }}</h2>
            <span v-if="focusedStory.titleZh" class="preview-zh">{{ focusedStory.titleZh }}</span>
          </div>

          <div class="preview-stats">
            <span class="stat-pill" :class="{ done: focusedStory.completed }">
              {{ focusedStory.completed ? '✓ Completed · 已读完' : `Progress ${focusedStory.percent}%` }}
            </span>
            <span class="stat-pill stars">★ {{ focusedStory.starsEarned }} / {{ focusedStory.starsMax }}</span>
            <span v-if="focusedStory.isCurrent" class="stat-pill current">📍 Reading</span>
          </div>

          <div class="preview-actions">
            <button
              type="button"
              class="read-btn"
              @click="emit('selectStory', focusedStory.id)"
            >
              <span>Open Storybook · 开始阅读</span>
            </button>
            <button
              v-if="focusedStory.hasTrophy"
              type="button"
              class="trophy-btn"
              @click="emit('openTrophy', focusedStory.id)"
            >
              <span>🏆 Spin 3D Trophy</span>
            </button>
          </div>
        </div>
      </aside>
    </div>

    <!-- Full Storybooks Grid (1-tap story selection across S1, S2, and S3) -->
    <div class="shelf-section">
      <div class="shelf-head">
        <h2>
          All Storybooks
          <span class="zh-sub">· 点击直接打开绘本 ({{ shelfStories.length }})</span>
        </h2>
        <div class="season-pills" role="tablist" aria-label="Filter storybooks by season">
          <button type="button" class="s-pill" :class="{ active: seasonFilter === 'all' }" @click="setShelfFilter('all')">All ({{ seasonCounts.all }})</button>
          <button type="button" class="s-pill" :class="{ active: seasonFilter === 1 }" @click="setShelfFilter(1)">S1 ({{ seasonCounts.s1 }})</button>
          <button type="button" class="s-pill" :class="{ active: seasonFilter === 2 }" @click="setShelfFilter(2)">S2 ({{ seasonCounts.s2 }})</button>
          <button v-if="seasonCounts.s3 > 0" type="button" class="s-pill" :class="{ active: seasonFilter === 3 }" @click="setShelfFilter(3)">S3 ({{ seasonCounts.s3 }})</button>
        </div>
      </div>

      <div class="story-shelf-grid">
        <button
          v-for="item in shelfStories"
          :key="item.id"
          type="button"
          class="story-card"
          :class="{
            current: item.isCurrent,
            completed: item.completed,
            s3: item.season === 3,
          }"
          @click="openFromShelf(item.id)"
        >
          <div class="card-thumb">
            <img v-if="item.coverThumb" :src="item.coverThumb" :alt="item.title" loading="lazy" />
            <span class="card-num">#{{ item.index }}</span>
            <span v-if="item.isCurrent" class="card-flag current">Reading</span>
            <span v-else-if="item.completed" class="card-flag done">★ Done</span>
            <span v-else class="card-flag season">{{ item.tag }}</span>
          </div>
          <div class="card-body">
            <strong class="card-title">{{ item.title }}</strong>
            <span v-if="item.titleZh" class="card-zh">{{ item.titleZh }}</span>
            <span class="card-bar" aria-hidden="true">
              <span class="card-fill" :style="{ width: `${item.percent}%` }" />
            </span>
          </div>
        </button>
      </div>
    </div>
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

.top-chip.atlas-chip {
  position: relative;
  background: linear-gradient(180deg, #e8fbf6 0%, #9ce0ce 100%);
  color: #164f45;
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

/* ---------- Continue Reading Hero Card ---------- */
.continue-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 16px;
  margin-bottom: 12px;
  border-radius: 24px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(135deg, #fffefb 0%, #fbf0da 65%, #f5e6c8 100%);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.9),
    0 5px 0 rgba(43, 60, 56, 0.22);
}

/* ---------- Memory Curve Quiz & Word Card Atlas Banner ---------- */
.memory-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 16px;
  margin-bottom: 14px;
  border-radius: 22px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(135deg, #f3fcf9 0%, #e5f5ee 58%, #fbf2d8 100%);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.85),
    0 4px 0 rgba(43, 60, 56, 0.18);
}

.memory-left {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  flex: 1 1 300px;
}

.memory-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border-radius: 14px;
  border: 2px solid var(--outline);
  background: linear-gradient(180deg, #fff9de 0%, #f7d97b 100%);
  font-size: 1.35rem;
  box-shadow: 0 2px 0 var(--outline);
}

.memory-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.memory-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.memory-title {
  font-size: 0.98rem;
  font-weight: 900;
  color: var(--ink);
  line-height: 1.2;
}

.memory-due-pill {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1.5px solid #c9472a;
  background: #fde1d7;
  color: #a1341a;
  font-size: 0.74rem;
  font-weight: 800;
}

.memory-sub {
  margin: 0;
  font-size: 0.83rem;
  font-weight: 600;
  color: var(--muted);
  line-height: 1.35;
}

.memory-sub strong {
  color: var(--ink);
  font-weight: 900;
}

.memory-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.memory-atlas-btn,
.memory-quiz-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 0 15px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.5),
    0 3px 0 var(--outline);
}

.memory-atlas-btn {
  background: linear-gradient(180deg, #fffdf4 0%, #f5e6c3 100%);
  color: var(--ink);
}

.memory-quiz-btn {
  background: linear-gradient(180deg, #43b5a0 0%, #2b8e7b 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(16, 62, 54, 0.35);
}

.memory-atlas-btn:active,
.memory-quiz-btn:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

.continue-left {
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
  flex: 1 1 320px;
}

.continue-thumb {
  position: relative;
  width: 96px;
  aspect-ratio: 16 / 10;
  flex-shrink: 0;
  border-radius: 14px;
  overflow: hidden;
  border: 2px solid var(--outline);
  background: var(--sand);
}

.continue-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.continue-num {
  position: absolute;
  top: 4px;
  left: 5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.85);
  color: #fffdf5;
  font-size: 0.66rem;
  font-weight: 800;
}

.continue-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.continue-kicker {
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: var(--teal-dark);
}

.continue-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.continue-title {
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.2;
}

.continue-zh {
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--muted);
}

.continue-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.continue-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 20px;
  border-radius: 17px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ff8869 0%, #df6245 100%);
  color: #fff;
  font: inherit;
  font-size: 0.96rem;
  font-weight: 800;
  text-shadow: 0 1px 0 rgba(120, 32, 12, 0.35);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 4px 0 var(--outline);
  cursor: pointer;
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease;
}

.continue-cta:hover {
  filter: brightness(1.04);
}

.continue-cta:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.45),
    0 1px 0 var(--outline);
}

.play-tri {
  font-size: 0.9rem;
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

.diorama-frame.is-zoomed {
  cursor: grab;
}

.diorama-frame.is-dragging {
  cursor: grabbing;
}

.diorama-canvas {
  position: relative;
  width: 100%;
  height: 100%;
  transform-origin: center center;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.diorama-frame.is-dragging .diorama-canvas {
  transition: none;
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

.zoom-controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 8;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.z-btn {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  border: 2px solid var(--outline);
  background: rgba(255, 253, 245, 0.92);
  color: var(--ink);
  font: inherit;
  font-size: 0.92rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.4);
}

.z-btn:hover {
  background: #fff5d6;
}

/* ---------- Focused Preview Card ---------- */
.preview-card {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  padding: 14px;
  border-radius: 24px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fffdf8 0%, #f9efda 100%);
  box-shadow: 0 5px 0 rgba(43, 60, 56, 0.22);
}

@media (min-width: 680px) and (max-width: 959px) {
  .preview-card {
    grid-template-columns: 240px 1fr;
    align-items: center;
  }
}

.preview-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: 16px;
  overflow: hidden;
  border: 2px solid var(--outline);
  background: var(--sand);
}

.preview-cover img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-tag {
  position: absolute;
  left: 8px;
  bottom: 8px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.84);
  color: #fffdf5;
  font-size: 0.72rem;
  font-weight: 800;
}

.preview-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.preview-head h2 {
  margin: 0;
  color: var(--ink);
  font-size: 1.24rem;
  font-weight: 800;
  line-height: 1.2;
}

.preview-zh {
  color: var(--muted);
  font-size: 0.9rem;
  font-weight: 700;
}

.preview-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stat-pill {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1.5px solid rgba(43, 60, 56, 0.18);
  background: var(--cream);
  color: var(--ink);
  font-size: 0.76rem;
  font-weight: 800;
}

.stat-pill.done {
  background: #ddf6e3;
  color: #1f6b3a;
}

.stat-pill.stars {
  background: #fff5cc;
  color: #7d4c08;
}

.stat-pill.current {
  background: #ffe3d9;
  color: var(--coral-dark);
}

.preview-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.read-btn,
.trophy-btn {
  width: 100%;
  min-height: 42px;
  padding: 0 14px;
  border-radius: 15px;
  border: 2.5px solid var(--outline);
  font: inherit;
  font-size: 0.9rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 3px 0 var(--outline);
  transition: transform 100ms ease;
}

.read-btn {
  background: linear-gradient(180deg, #f18367 0%, #df6548 100%);
  color: #fff;
}

.trophy-btn {
  background: linear-gradient(180deg, #fff6cf 0%, #f5d471 100%);
  color: #6b4108;
}

.read-btn:hover,
.trophy-btn:hover {
  transform: translateY(-1px);
}

.read-btn:active,
.trophy-btn:active {
  transform: translateY(2px);
}

/* ---------- Full Storybooks Shelf ---------- */
.shelf-section {
  margin-top: 22px;
}

.shelf-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.shelf-head h2 {
  margin: 0;
  color: var(--teal-dark);
  font-size: 1.16rem;
  font-weight: 800;
}

.season-pills {
  display: inline-flex;
  padding: 2px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #fffdf7;
}

.s-pill {
  min-height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 800;
  cursor: pointer;
}

.s-pill.active {
  background: var(--teal);
  color: #fff;
}

.story-shelf-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: 12px;
}

.story-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  border-radius: 20px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ffffff 0%, #faf1de 100%);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.22);
  transition: transform 110ms ease, box-shadow 110ms ease, border-color 140ms ease;
}

.story-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 0 rgba(43, 60, 56, 0.22);
}

.story-card:active {
  transform: translateY(2px);
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.22);
}

.story-card.current {
  border-color: var(--coral-dark);
  box-shadow: 0 0 0 3px rgba(226, 104, 75, 0.24), 0 4px 0 var(--coral-dark);
}

.card-thumb {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  background: var(--sand);
  overflow: hidden;
  border-bottom: 2px solid rgba(43, 60, 56, 0.14);
}

.card-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.card-num {
  position: absolute;
  top: 7px;
  left: 7px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.82);
  color: #fffdf5;
  font-size: 0.7rem;
  font-weight: 800;
}

.card-flag {
  position: absolute;
  top: 7px;
  right: 7px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 800;
  border: 1.5px solid rgba(43, 60, 56, 0.22);
}

.card-flag.current {
  background: #ffe0d6;
  color: var(--coral-dark);
}

.card-flag.done {
  background: #fff3b8;
  color: #6b4108;
}

.card-flag.season {
  background: rgba(255, 252, 243, 0.92);
  color: var(--teal-dark);
}

.card-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 10px 10px;
}

.card-title {
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.2;
}

.card-zh {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--muted);
  line-height: 1.2;
}

.card-bar {
  display: block;
  width: 100%;
  height: 5px;
  margin-top: 6px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.12);
  overflow: hidden;
}

.card-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal) 0%, #f2b733 100%);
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

  .continue-cta {
    width: 100%;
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
