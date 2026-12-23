<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { mediaUrl } from '@/utils/mediaUrl'
import { getStoryProgress, getStoryTotalStars } from '@/utils/mastery'
import { playBellDing, playSparklePop } from '@/utils/correctChime'

const TrophyViewer3d = defineAsyncComponent(() => import('./trophyViewer3d.vue'))

const GAME_IDS = [
  'wormhole-orchard',
  'word-match-garden',
  'wormhole-spotlight',
  'star-slingshot',
  'word-rain-basket',
  'sub-treasure-claw',
  'phonics-tile-builder',
]

export interface TrophyEntry {
  index: number
  id: string
  name: string
  nameZh: string
  season: number
  model: string
  thumb: string
}

const props = defineProps<{
  stories: StoryIndexEntry[]
  initialTrophyId?: string
  returnLabel?: string
}>()

const emit = defineEmits<{
  back: []
  openStory: [storyId: string]
  openIsland: []
}>()

const catalog = ref<TrophyEntry[]>([])
const seasonFilter = ref<'all' | 1 | 2 | 3>('all')
const selectedId = ref(props.initialTrophyId || '')

const storyMap = computed(() => {
  const m = new Map<string, StoryIndexEntry>()
  for (const s of props.stories) m.set(s.id, s)
  return m
})

function trophyStats(storyId: string) {
  const entry = storyMap.value.get(storyId)
  const prog = getStoryProgress(storyId, entry?.pageCount)
  const stars = getStoryTotalStars(storyId, GAME_IDS)
  return {
    unlocked: prog.completed || stars.earned > 0,
    percent: prog.percent,
    starsEarned: stars.earned,
    starsMax: stars.max,
  }
}

const enriched = computed(() =>
  catalog.value.map((item) => {
    const story = storyMap.value.get(item.id)
    const stats = trophyStats(item.id)
    return {
      ...item,
      storyTitle: story?.title ?? item.name,
      storyTitleZh: story?.titleZh ?? '',
      ...stats,
    }
  }),
)

const seasonCounts = computed(() => {
  let s1 = 0
  let s2 = 0
  let s3 = 0
  for (const item of enriched.value) {
    if (item.season === 1) s1 += 1
    else if (item.season === 2) s2 += 1
    else s3 += 1
  }
  return { s1, s2, s3 }
})

const filtered = computed(() => {
  if (seasonFilter.value === 'all') return enriched.value
  return enriched.value.filter((item) => item.season === seasonFilter.value)
})

const unlockedCount = computed(() => enriched.value.filter((item) => item.unlocked).length)

const activeTrophy = computed(() => {
  const list = enriched.value
  if (!list.length) return null
  return list.find((item) => item.id === selectedId.value) ?? list[0] ?? null
})

function selectTrophy(id: string) {
  selectedId.value = id
  playSparklePop()
}

function stepTrophy(delta: number) {
  const list = filtered.value
  if (!list.length || !activeTrophy.value) return
  const idx = list.findIndex((item) => item.id === activeTrophy.value?.id)
  const nextIdx = (idx + delta + list.length) % list.length
  const next = list[nextIdx]
  if (next) {
    selectedId.value = next.id
    playBellDing()
  }
}

watch(
  () => props.initialTrophyId,
  (val) => {
    if (val) selectedId.value = val
  },
)

onMounted(async () => {
  try {
    const url = mediaUrl('images/trophies/catalog.json')
    if (url) {
      const res = await fetch(url)
      if (res.ok) {
        const data = (await res.json()) as TrophyEntry[]
        if (Array.isArray(data) && data.length) {
          catalog.value = data
          if (!selectedId.value || !data.some((d) => d.id === selectedId.value)) {
            selectedId.value = data[0]!.id
          }
          return
        }
      }
    }
  } catch {
    /* fallback below */
  }
  // Fallback built from story index if catalog fetch fails
  catalog.value = props.stories.map((s, idx) => ({
    index: idx + 1,
    id: s.id,
    name: s.title,
    nameZh: s.titleZh || s.title,
    season: idx < 6 ? 1 : idx < 20 ? 2 : 3,
    model: `models/trophies/${s.id}.glb`,
    thumb: `images/trophies/${s.id}.webp`,
  }))
  if (!selectedId.value && catalog.value.length) {
    selectedId.value = catalog.value[0]!.id
  }
})
</script>

<template>
  <section class="trophy-page" aria-label="3D Clay Trophy Room">
    <header class="room-top">
      <div class="room-nav">
        <button type="button" class="nav-pill back" @click="emit('back')">
          <span aria-hidden="true">←</span>
          <span>{{ returnLabel || 'Island' }}</span>
        </button>
        <button
          v-if="returnLabel === 'Story'"
          type="button"
          class="nav-pill map-jump"
          @click="emit('openIsland')"
        >
          <span aria-hidden="true">🏝️</span>
          <span>Island Home</span>
        </button>
      </div>

      <div class="room-title-row">
        <div>
          <h1>3D Clay Trophy Room <span class="zh-sub">· 3D 黏土奖杯馆</span></h1>
          <p class="subtitle">Finish stories or earn game stars to light up each Blender 3D keepsake in full color!</p>
        </div>
        <div class="collected-badge" aria-live="polite">
          <span class="badge-star" aria-hidden="true">★</span>
          <span>{{ unlockedCount }} / {{ enriched.length || 29 }} Collected</span>
        </div>
      </div>
    </header>

    <!-- Active 3D Interactive Spotlight -->
    <div v-if="activeTrophy" class="spotlight-grid">
      <div class="stage-col">
        <TrophyViewer3d
          :trophy-id="activeTrophy.id"
          :name="activeTrophy.name"
          :name-zh="activeTrophy.nameZh"
          :unlocked="activeTrophy.unlocked"
          :thumb-path="activeTrophy.thumb"
          :model-path="activeTrophy.model"
        />
      </div>

      <aside class="detail-card">
        <div class="detail-head">
          <span class="story-num">Story {{ activeTrophy.index }} · S{{ activeTrophy.season }}</span>
          <span class="unlock-pill" :class="{ unlocked: activeTrophy.unlocked }">
            {{ activeTrophy.unlocked ? '★ Unlocked · 已解锁' : '🔒 Mystery Clay · 待解锁' }}
          </span>
        </div>

        <h2 class="trophy-name">{{ activeTrophy.name }}</h2>
        <p class="trophy-zh">{{ activeTrophy.nameZh }}</p>

        <div class="story-meta-box">
          <span class="meta-label">From Storybook · 所属绘本</span>
          <strong class="meta-story">{{ activeTrophy.storyTitle }}</strong>
          <span v-if="activeTrophy.storyTitleZh" class="meta-story-zh">{{ activeTrophy.storyTitleZh }}</span>
          <div class="meta-bars">
            <span class="meta-chip">Read {{ activeTrophy.percent }}%</span>
            <span class="meta-chip stars">★ {{ activeTrophy.starsEarned }} / {{ activeTrophy.starsMax }}</span>
          </div>
        </div>

        <p v-if="!activeTrophy.unlocked" class="unlock-tip">
          Finish reading this story or win a practice star to unlock full golden clay colors!
        </p>

        <div class="detail-actions">
          <button
            type="button"
            class="primary-cta"
            @click="emit('openStory', activeTrophy.id)"
          >
            <span>{{ activeTrophy.unlocked ? 'Read Story Again' : 'Read Story to Unlock ★' }}</span>
          </button>
          <div class="step-row">
            <button type="button" class="step-btn" @click="stepTrophy(-1)">← Prev</button>
            <button type="button" class="step-btn" @click="stepTrophy(1)">Next →</button>
          </div>
        </div>
      </aside>
    </div>

    <!-- Cabinet Filters & 29-Slot Shelf -->
    <div class="shelf-head">
      <h2>Trophy Cabinet <span class="zh-sub">· 全部 {{ enriched.length || 29 }} 座奖杯</span></h2>
      <div class="filter-pills" role="tablist" aria-label="Filter trophies by season">
        <button
          type="button"
          class="filter-pill"
          :class="{ active: seasonFilter === 'all' }"
          @click="seasonFilter = 'all'"
        >All ({{ enriched.length }})</button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: seasonFilter === 1 }"
          @click="seasonFilter = 1"
        >Season 1 ({{ seasonCounts.s1 || 6 }})</button>
        <button
          type="button"
          class="filter-pill"
          :class="{ active: seasonFilter === 2 }"
          @click="seasonFilter = 2"
        >Season 2 ({{ seasonCounts.s2 || 14 }})</button>
        <button
          v-if="seasonCounts.s3 > 0"
          type="button"
          class="filter-pill"
          :class="{ active: seasonFilter === 3 }"
          @click="seasonFilter = 3"
        >Season 3 ({{ seasonCounts.s3 }})</button>
      </div>
    </div>

    <div class="cabinet-grid">
      <button
        v-for="item in filtered"
        :key="item.id"
        type="button"
        class="trophy-slot"
        :class="{
          active: activeTrophy?.id === item.id,
          unlocked: item.unlocked,
          locked: !item.unlocked,
        }"
        @click="selectTrophy(item.id)"
      >
        <span class="slot-index">#{{ item.index }}</span>
        <span v-if="item.unlocked" class="slot-star" aria-label="Unlocked">★</span>
        <span class="slot-thumb">
          <img
            :src="mediaUrl(item.thumb) ?? ''"
            :alt="item.name"
            loading="lazy"
          />
        </span>
        <span class="slot-name">{{ item.name }}</span>
        <span class="slot-zh">{{ item.nameZh }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.trophy-page {
  max-width: 1080px;
  margin: 0 auto;
  padding: 6px 4px 28px;
}

.room-top {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 18px;
}

.room-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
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
  font-size: 0.9rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.35);
  transition: transform 100ms ease;
}

.nav-pill.map-jump {
  background: linear-gradient(180deg, #dff5f2 0%, #b5e4de 100%);
  color: var(--teal-dark);
}

.nav-pill:hover {
  transform: translateY(-1px);
}

.nav-pill:active {
  transform: translateY(2px);
}

.room-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

h1 {
  margin: 0;
  color: var(--teal-dark);
  font-size: clamp(1.38rem, 3vw, 1.9rem);
  font-weight: 800;
  line-height: 1.15;
}

.zh-sub {
  color: var(--muted);
  font-size: 0.78em;
  font-weight: 700;
}

.subtitle {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 0.9rem;
  font-weight: 600;
}

.collected-badge {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  border-radius: 999px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fff9d8 0%, #f7d978 100%);
  color: #6b4108;
  font-size: 0.92rem;
  font-weight: 800;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.3);
}

.badge-star {
  color: #df8e14;
  font-size: 1.05rem;
}

.spotlight-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
  margin-bottom: 24px;
}

@media (min-width: 820px) {
  .spotlight-grid {
    grid-template-columns: 1.25fr 0.95fr;
    align-items: stretch;
  }
}

.detail-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 20px;
  border-radius: 24px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fffdf8 0%, #faf0dc 100%);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.9),
    0 5px 0 rgba(43, 60, 56, 0.22);
}

.detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.story-num {
  padding: 3px 10px;
  border-radius: 999px;
  background: #e1f3f0;
  border: 1.5px solid rgba(43, 60, 56, 0.2);
  color: var(--teal-dark);
  font-size: 0.78rem;
  font-weight: 800;
}

.unlock-pill {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1.5px solid rgba(43, 60, 56, 0.22);
  background: #efe7d6;
  color: var(--muted);
  font-size: 0.78rem;
  font-weight: 800;
}

.unlock-pill.unlocked {
  background: #fff3bd;
  border-color: #c28219;
  color: #704407;
}

.trophy-name {
  margin: 2px 0 0;
  color: var(--ink);
  font-size: 1.42rem;
  font-weight: 800;
  line-height: 1.15;
}

.trophy-zh {
  margin: -4px 0 2px;
  color: var(--coral-dark);
  font-size: 0.98rem;
  font-weight: 700;
}

.story-meta-box {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 13px;
  border-radius: 16px;
  border: 2px dashed rgba(43, 60, 56, 0.22);
  background: rgba(255, 255, 255, 0.72);
}

.meta-label {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.meta-story {
  font-size: 1rem;
  color: var(--teal-dark);
}

.meta-story-zh {
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--muted);
}

.meta-bars {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.meta-chip {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--cream);
  border: 1.5px solid rgba(43, 60, 56, 0.16);
  font-size: 0.76rem;
  font-weight: 800;
  color: var(--ink);
}

.meta-chip.stars {
  background: #fff5cc;
  color: #7d4c08;
}

.unlock-tip {
  margin: 0;
  color: var(--muted);
  font-size: 0.84rem;
  font-weight: 600;
  line-height: 1.35;
}

.detail-actions {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.primary-cta {
  width: 100%;
  min-height: 44px;
  padding: 0 16px;
  border-radius: 16px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #f18367 0%, #df6548 100%);
  color: #fff;
  font: inherit;
  font-size: 0.96rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 4px 0 var(--outline);
  transition: transform 100ms ease, box-shadow 100ms ease;
}

.primary-cta:hover {
  transform: translateY(-1px);
  box-shadow: 0 5px 0 var(--outline);
}

.primary-cta:active {
  transform: translateY(2px);
  box-shadow: 0 2px 0 var(--outline);
}

.step-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.step-btn {
  min-height: 36px;
  border-radius: 12px;
  border: 2px solid var(--outline);
  background: #fffdf7;
  color: var(--ink);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.35);
}

.step-btn:hover {
  background: #fff6dc;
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
  font-size: 1.2rem;
  font-weight: 800;
}

.filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.filter-pill {
  min-height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #fffdf7;
  color: var(--ink);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 800;
  cursor: pointer;
}

.filter-pill.active {
  background: var(--teal);
  color: #fff;
}

.cabinet-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px;
}

.trophy-slot {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 8px 12px;
  border-radius: 20px;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #ffffff 0%, #faf2e1 100%);
  color: inherit;
  font: inherit;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.22);
  transition: transform 120ms ease, box-shadow 120ms ease, border-color 140ms ease;
}

.trophy-slot:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 0 rgba(43, 60, 56, 0.22);
}

.trophy-slot.active {
  border-color: var(--coral-dark);
  background: linear-gradient(180deg, #fffdf2 0%, #fce8c7 100%);
  box-shadow: 0 0 0 3px rgba(226, 104, 75, 0.28), 0 4px 0 var(--coral-dark);
}

.slot-index {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 2;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(255, 252, 243, 0.92);
  border: 1.5px solid rgba(43, 60, 56, 0.18);
  font-size: 0.7rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.3;
}

.slot-star {
  position: absolute;
  top: 13px;
  right: 14px;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(255, 247, 212, 0.95);
  border: 1.5px solid #c28219;
  color: #e29b1c;
  font-size: 0.82rem;
}

.slot-thumb {
  width: 100%;
  aspect-ratio: 1;
  border-radius: 14px;
  overflow: hidden;
  background: #faf4e6;
  border: 1.5px solid rgba(43, 60, 56, 0.12);
}

.slot-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: filter 160ms ease, transform 180ms ease;
}

.trophy-slot.locked .slot-thumb img {
  filter: saturate(0.22) contrast(0.92) brightness(0.98);
}

.trophy-slot:hover .slot-thumb img {
  transform: scale(1.05);
}

.slot-name {
  margin-top: 3px;
  font-size: 0.86rem;
  font-weight: 800;
  line-height: 1.15;
  color: var(--ink);
}

.slot-zh {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--muted);
  line-height: 1.15;
}
</style>
