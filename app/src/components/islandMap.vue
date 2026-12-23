<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { mediaUrl } from '@/utils/mediaUrl'
import { getStoryProgress, getStoryTotalStars } from '@/utils/mastery'
import { playSparklePop } from '@/utils/correctChime'

const GAME_IDS = [
  'wormhole-orchard',
  'word-match-garden',
  'wormhole-spotlight',
  'star-slingshot',
  'word-rain-basket',
  'sub-treasure-claw',
]

export interface IslandLandmark {
  index: number
  id: string
  season: number
  zone: string
  x: number
  y: number
}

const props = defineProps<{
  stories: StoryIndexEntry[]
  currentStoryId: string
}>()

const emit = defineEmits<{
  back: []
  selectStory: [storyId: string]
  openTrophy: [storyId: string]
}>()

const landmarks = ref<IslandLandmark[]>([])
const lighting = ref<'day' | 'sunset'>('day')
const seasonFilter = ref<'all' | 1 | 2>('all')
const focusedId = ref(props.currentStoryId || '')
const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)
const dragging = ref(false)
let dragStart: { x: number; y: number; px: number; py: number } | null = null

const storyMap = computed(() => {
  const m = new Map<string, StoryIndexEntry>()
  for (const s of props.stories) m.set(s.id, s)
  return m
})

const mapImageUrl = computed(() =>
  mediaUrl(lighting.value === 'day' ? 'images/island/map-day.webp' : 'images/island/map-sunset.webp') ?? '',
)

const enrichedLandmarks = computed(() =>
  landmarks.value.map((lm) => {
    const story = storyMap.value.get(lm.id)
    const prog = getStoryProgress(lm.id, story?.pageCount)
    const stars = getStoryTotalStars(lm.id, GAME_IDS)
    return {
      ...lm,
      title: story?.title ?? lm.zone,
      titleZh: story?.titleZh ?? '',
      coverThumb: mediaUrl(`images/${lm.id}/cover-sm.webp`) ?? mediaUrl(`images/${lm.id}/p01.webp`) ?? '',
      completed: prog.completed,
      percent: prog.percent,
      starsEarned: stars.earned,
      starsMax: stars.max,
      isCurrent: lm.id === props.currentStoryId,
    }
  }),
)

const visibleLandmarks = computed(() => {
  if (seasonFilter.value === 'all') return enrichedLandmarks.value
  return enrichedLandmarks.value.filter((lm) => lm.season === seasonFilter.value)
})

const completedCount = computed(() => enrichedLandmarks.value.filter((lm) => lm.completed).length)

const focusedLandmark = computed(() => {
  const list = enrichedLandmarks.value
  if (!list.length) return null
  return list.find((lm) => lm.id === focusedId.value) ?? list.find((lm) => lm.isCurrent) ?? list[0] ?? null
})

/** Smooth SVG trail connecting landmarks in story order (percentage space 0..100). */
const trailPathD = computed(() => {
  const pts = visibleLandmarks.value
  if (pts.length < 2) return ''
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const mx = ((prev.x + curr.x) / 2).toFixed(2)
    const my = ((prev.y + curr.y) / 2).toFixed(2)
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
  focusedId.value = id
  playSparklePop()
}

function toggleLighting() {
  lighting.value = lighting.value === 'day' ? 'sunset' : 'day'
  playSparklePop()
}

onMounted(async () => {
  try {
    const url = mediaUrl('images/island/landmarks.json')
    if (url) {
      const res = await fetch(url)
      if (res.ok) {
        const data = (await res.json()) as IslandLandmark[]
        if (Array.isArray(data) && data.length) {
          landmarks.value = data
          if (!focusedId.value) focusedId.value = props.currentStoryId || data[0]!.id
          return
        }
      }
    }
  } catch {
    /* ignore */
  }
})
</script>

<template>
  <section class="island-page" aria-label="Star Word Island 2.5D Explorer">
    <header class="map-top">
      <div class="map-nav-row">
        <div class="left-nav">
          <button type="button" class="nav-pill" @click="emit('back')">
            <span aria-hidden="true">←</span>
            <span>Story</span>
          </button>
          <button
            type="button"
            class="nav-pill trophy-jump"
            @click="emit('openTrophy', focusedLandmark?.id || currentStoryId)"
          >
            <span aria-hidden="true">🏆</span>
            <span>3D Trophies</span>
          </button>
        </div>

        <div class="right-controls">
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

          <div class="season-pills" role="tablist" aria-label="Filter island zones by season">
            <button type="button" class="s-pill" :class="{ active: seasonFilter === 'all' }" @click="seasonFilter = 'all'">All</button>
            <button type="button" class="s-pill" :class="{ active: seasonFilter === 1 }" @click="seasonFilter = 1">S1</button>
            <button type="button" class="s-pill" :class="{ active: seasonFilter === 2 }" @click="seasonFilter = 2">S2</button>
          </div>
        </div>
      </div>

      <div class="title-strip">
        <div>
          <h1>Star Word Island <span class="zh-sub">· 星词岛 2.5D 黏土探索地图</span></h1>
          <p class="subtitle">Tap any sculpted landmark to preview its storybook, jump right in, or inspect its 3D clay trophy.</p>
        </div>
        <div class="progress-chip">
          <span>🏝️ {{ completedCount }} / {{ landmarks.length || 20 }} Explored</span>
        </div>
      </div>
    </header>

    <!-- 2.5D Blender Clay Diorama + Side Preview Grid -->
    <div class="island-stage-grid">
      <div
        class="diorama-frame"
        :class="{ 'is-zoomed': zoom > 1.01, 'is-dragging': dragging }"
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
            alt="Star Word Island 3D clay diorama map"
            class="diorama-img"
            draggable="false"
          />

          <!-- Subtle golden trail shimmer complementing Blender's 3D clay stepping stones -->
          <svg class="trail-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path
              v-if="trailPathD"
              :d="trailPathD"
              fill="none"
              stroke="rgba(255, 245, 200, 0.45)"
              stroke-width="0.45"
              stroke-linecap="round"
              stroke-dasharray="0.9 1.6"
            />
          </svg>

          <!-- 20 Projected Story Landmarks -->
          <button
            v-for="lm in visibleLandmarks"
            :key="lm.id"
            type="button"
            class="landmark-pin"
            :class="{
              completed: lm.completed,
              current: lm.isCurrent,
              focused: focusedLandmark?.id === lm.id,
              s1: lm.season === 1,
              s2: lm.season === 2,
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

      <!-- Focused Landmark Preview Card -->
      <aside v-if="focusedLandmark" class="preview-card">
        <div class="preview-cover">
          <img
            v-if="focusedLandmark.coverThumb"
            :src="focusedLandmark.coverThumb"
            :alt="focusedLandmark.title"
          />
          <span class="cover-tag">Story {{ focusedLandmark.index }} · {{ focusedLandmark.zone }}</span>
        </div>

        <div class="preview-info">
          <div class="preview-head">
            <h2>{{ focusedLandmark.title }}</h2>
            <span v-if="focusedLandmark.titleZh" class="preview-zh">{{ focusedLandmark.titleZh }}</span>
          </div>

          <div class="preview-stats">
            <span class="stat-pill" :class="{ done: focusedLandmark.completed }">
              {{ focusedLandmark.completed ? '✓ Completed · 已读完' : `Progress ${focusedLandmark.percent}%` }}
            </span>
            <span class="stat-pill stars">★ {{ focusedLandmark.starsEarned }} / {{ focusedLandmark.starsMax }} Stars</span>
            <span v-if="focusedLandmark.isCurrent" class="stat-pill current">📍 Mia is here</span>
          </div>

          <div class="preview-actions">
            <button
              type="button"
              class="read-btn"
              @click="emit('selectStory', focusedLandmark.id)"
            >
              <span>Open Storybook · 开始阅读</span>
            </button>
            <button
              type="button"
              class="trophy-btn"
              @click="emit('openTrophy', focusedLandmark.id)"
            >
              <span>🏆 Spin 3D Trophy</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.island-page {
  max-width: 1120px;
  margin: 0 auto;
  padding: 6px 4px 28px;
}

.map-top {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 14px;
}

.map-nav-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.left-nav,
.right-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 13px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ffffff 0%, #f7edda 100%);
  color: var(--ink);
  font: inherit;
  font-size: 0.88rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.35);
  transition: transform 100ms ease;
}

.nav-pill.trophy-jump {
  background: linear-gradient(180deg, #fff5cc 0%, #f6d573 100%);
  color: #6b4108;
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

.title-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

h1 {
  margin: 0;
  color: var(--teal-dark);
  font-size: clamp(1.36rem, 3vw, 1.88rem);
  font-weight: 800;
  line-height: 1.15;
}

.zh-sub {
  color: var(--muted);
  font-size: 0.78em;
  font-weight: 700;
}

.subtitle {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 0.88rem;
  font-weight: 600;
}

.progress-chip {
  padding: 6px 13px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #dff5f2;
  color: var(--teal-dark);
  font-size: 0.86rem;
  font-weight: 800;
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
