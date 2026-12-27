<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'
import WordAtlasDetailModal from '@/components/wordAtlasDetailModal.vue'
import { playSparklePop } from '@/utils/correctChime'
import { getAtlasSummaryCounts, useSrsPace } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import {
  loadAtlasCatalog,
  toAtlasCardView,
  type AtlasCardView,
  type AtlasWordEntry,
} from '@/utils/srs'

type StatusFilter = 'all' | 'gold' | 'growing' | 'due' | 'locked'

defineProps<{
  stories: StoryIndexEntry[]
  returnLabel?: string
}>()

const emit = defineEmits<{
  back: []
  startQuiz: [opts?: { storyId?: string; focusWord?: string }]
  openStory: [storyId: string]
}>()

const { shortLabel: paceShortLabel, toggle: togglePace } = useSrsPace()

const rawCatalog = ref<AtlasWordEntry[]>([])
const loading = ref(true)
const error = ref('')
const seasonFilter = ref<'all' | 1 | 2 | 3>('all')
const statusFilter = ref<StatusFilter>('all')
const storyFilter = ref<string>('all')
const selectedWordKey = ref<string>('')
const nowTick = ref(Date.now())

const cards = computed<AtlasCardView[]>(() =>
  rawCatalog.value.map((entry) => toAtlasCardView(entry, nowTick.value)),
)

const summary = computed(() => {
  const total = cards.value.length
  const counts = getAtlasSummaryCounts(nowTick.value)
  const gold = cards.value.filter((c) => c.srs.isUnlockedGold).length
  const growing = cards.value.filter((c) => c.srs.tier === 'growing').length
  const due = cards.value.filter((c) => c.srs.isDue).length
  const readyNew = cards.value.filter((c) => c.readyToTest).length
  const locked = total - gold - growing
  return {
    total,
    gold,
    diamond: counts.diamond,
    growing,
    due,
    readyNew,
    locked,
    goldPct: total > 0 ? Math.round((gold / total) * 100) : 0,
    growingPct: total > 0 ? Math.round((growing / total) * 100) : 0,
  }
})

const storyOptions = computed(() => {
  const seen = new Map<string, { id: string; index: number; title: string; titleZh: string; season: 1 | 2 | 3 }>()
  for (const c of cards.value) {
    if (seasonFilter.value !== 'all' && c.season !== seasonFilter.value) continue
    if (!seen.has(c.storyId)) {
      seen.set(c.storyId, {
        id: c.storyId,
        index: c.storyIndex,
        title: c.storyTitle,
        titleZh: c.storyTitleZh,
        season: c.season,
      })
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.index - b.index)
})

const filteredCards = computed(() =>
  cards.value.filter((c) => {
    if (seasonFilter.value !== 'all' && c.season !== seasonFilter.value) return false
    if (storyFilter.value !== 'all' && c.storyId !== storyFilter.value) return false
    if (statusFilter.value === 'gold') return c.srs.isUnlockedGold
    if (statusFilter.value === 'growing') return c.srs.tier === 'growing'
    if (statusFilter.value === 'due') return c.srs.isDue || c.readyToTest
    if (statusFilter.value === 'locked') return c.srs.tier === 'locked'
    return true
  }),
)

interface ChapterGroup {
  storyId: string
  storyIndex: number
  storyTitle: string
  storyTitleZh: string
  season: 1 | 2 | 3
  items: AtlasCardView[]
  goldCount: number
  totalInStory: number
  isMasteredChapter: boolean
}

const chapterGroups = computed<ChapterGroup[]>(() => {
  const totalsByStory = new Map<string, { total: number; gold: number }>()
  for (const c of cards.value) {
    const cur = totalsByStory.get(c.storyId) ?? { total: 0, gold: 0 }
    cur.total += 1
    if (c.srs.isUnlockedGold) cur.gold += 1
    totalsByStory.set(c.storyId, cur)
  }

  const byStory = new Map<string, ChapterGroup>()
  for (const c of filteredCards.value) {
    let grp = byStory.get(c.storyId)
    if (!grp) {
      const stats = totalsByStory.get(c.storyId) ?? { total: 0, gold: 0 }
      grp = {
        storyId: c.storyId,
        storyIndex: c.storyIndex,
        storyTitle: c.storyTitle,
        storyTitleZh: c.storyTitleZh,
        season: c.season,
        items: [],
        goldCount: stats.gold,
        totalInStory: stats.total,
        isMasteredChapter: stats.total > 0 && stats.gold >= stats.total,
      }
      byStory.set(c.storyId, grp)
    }
    grp.items.push(c)
  }
  return Array.from(byStory.values()).sort((a, b) => a.storyIndex - b.storyIndex)
})

const selectedCard = computed<AtlasCardView | null>(() => {
  if (!selectedWordKey.value) return null
  return cards.value.find((c) => c.key === selectedWordKey.value) ?? null
})

function openCard(card: AtlasCardView) {
  selectedWordKey.value = card.key
}

function closeCard() {
  selectedWordKey.value = ''
}

function onSeasonChange(next: 'all' | 1 | 2 | 3) {
  seasonFilter.value = next
  storyFilter.value = 'all'
  playSparklePop()
}

function onTogglePace() {
  togglePace()
  playSparklePop()
}

onMounted(async () => {
  try {
    rawCatalog.value = await loadAtlasCatalog()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load Word Card Atlas'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="atlas-page" aria-label="Word Card Atlas">
    <!-- Top Header -->
    <header class="atlas-bar">
      <button
        type="button"
        class="back-btn tap"
        :aria-label="`Back to ${returnLabel || 'Island'}`"
        @click="emit('back')"
      >
        ← {{ returnLabel || 'Island' }}
      </button>

      <div class="bar-titles">
        <h1>Word Card Atlas <span class="zh-sub">· 单词卡图鉴</span></h1>
        <p class="bar-sub">
          <span>⭐ 金卡 {{ summary.gold }}/{{ summary.total || 442 }}</span>
          <span class="sep" aria-hidden="true">·</span>
          <span>🌱 成长中 {{ summary.growing }}</span>
          <span v-if="summary.due > 0" class="sep" aria-hidden="true">·</span>
          <span v-if="summary.due > 0" class="due-text">⏰ {{ summary.due }} 待复习</span>
        </p>
      </div>

      <button
        type="button"
        class="quiz-cta tap"
        @click="emit('startQuiz')"
      >
        <span class="cta-ico" aria-hidden="true">🧠</span>
        <span>记忆挑战</span>
        <span v-if="summary.due > 0" class="due-badge">{{ summary.due }}</span>
      </button>
    </header>

    <!-- Progress & Curve Rule Banner -->
    <div class="progress-card">
      <div class="progress-head">
        <div class="legend-row">
          <span class="legend-pill gold">⭐ 典藏金卡 {{ summary.gold }}</span>
          <span class="legend-pill growing">🌱 成长中 {{ summary.growing }}</span>
          <span class="legend-pill locked">🔒 未解锁 {{ summary.locked }}</span>
        </div>
        <button
          type="button"
          class="pace-chip tap"
          title="Click to switch forgetting-curve pace"
          @click="onTogglePace"
        >
          📈 {{ paceShortLabel }}
        </button>
      </div>

      <div class="meter-track" aria-hidden="true">
        <div class="meter-gold" :style="{ width: `${summary.goldPct}%` }" />
        <div class="meter-grow" :style="{ width: `${summary.growingPct}%` }" />
      </div>

      <p class="curve-hint">
        三态收集规则：初次答对点亮 <strong>🌱 成长卡</strong> → 按记忆曲线跨天复测通过，正式解锁 <strong>⭐ 闪耀金卡</strong>！
      </p>
    </div>

    <!-- Filters -->
    <div class="filter-bar">
      <div class="season-tabs" role="tablist" aria-label="Filter by season">
        <button
          v-for="tab in ([['all', '全部'], [1, 'S1 启蒙'], [2, 'S2 进阶'], [3, 'S3 探索']] as const)"
          :key="String(tab[0])"
          type="button"
          role="tab"
          class="pill tap"
          :class="{ active: seasonFilter === tab[0] }"
          :aria-selected="seasonFilter === tab[0]"
          @click="onSeasonChange(tab[0])"
        >
          {{ tab[1] }}
        </button>
      </div>

      <div class="status-tabs" role="tablist" aria-label="Filter by card status">
        <button
          type="button"
          class="chip tap"
          :class="{ active: statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >全部</button>
        <button
          type="button"
          class="chip tap"
          :class="{ active: statusFilter === 'gold' }"
          @click="statusFilter = 'gold'"
        >⭐ 金卡 ({{ summary.gold }})</button>
        <button
          type="button"
          class="chip tap"
          :class="{ active: statusFilter === 'growing' }"
          @click="statusFilter = 'growing'"
        >🌱 成长中 ({{ summary.growing }})</button>
        <button
          type="button"
          class="chip tap"
          :class="{ active: statusFilter === 'due' }"
          @click="statusFilter = 'due'"
        >⏰ 待测 ({{ summary.due + summary.readyNew }})</button>
        <button
          type="button"
          class="chip tap"
          :class="{ active: statusFilter === 'locked' }"
          @click="statusFilter = 'locked'"
        >🔒 未解锁</button>
      </div>

      <label v-if="storyOptions.length > 1" class="story-select-wrap">
        <span class="sr-only">Filter by storybook</span>
        <select v-model="storyFilter" class="story-select">
          <option value="all">📚 全部章节 ({{ storyOptions.length }} 本绘本)</option>
          <option v-for="st in storyOptions" :key="st.id" :value="st.id">
            {{ st.index }}. {{ st.title }}{{ st.titleZh ? ` · ${st.titleZh}` : '' }}
          </option>
        </select>
      </label>
    </div>

    <!-- Loading / Error / Empty -->
    <p v-if="loading" class="status-msg">正在打开单词卡图鉴…</p>
    <p v-else-if="error" class="status-msg err">{{ error }}</p>
    <div v-else-if="chapterGroups.length === 0" class="empty-box">
      <p class="empty-title">这个分类下暂时还没有卡片哦 ✨</p>
      <p class="empty-sub">去完成一轮 6 题记忆挑战，马上点亮你的第一批手绘词卡吧！</p>
      <button type="button" class="quiz-cta tap" @click="emit('startQuiz')">
        🧠 开始记忆挑战
      </button>
    </div>

    <!-- Chapter Sections & 3-State Cards -->
    <div v-else class="chapters">
      <section v-for="group in chapterGroups" :key="group.storyId" class="chapter-block">
        <div class="chapter-head">
          <div class="chapter-meta">
            <span class="season-tag" :class="`s${group.season}`">S{{ group.season }}</span>
            <h2>
              {{ group.storyIndex }}. {{ group.storyTitle }}
              <span v-if="group.storyTitleZh" class="ch-zh">· {{ group.storyTitleZh }}</span>
            </h2>
            <span v-if="group.isMasteredChapter" class="master-seal">🏅 词卡大师</span>
            <span v-else class="ch-count">⭐ {{ group.goldCount }}/{{ group.totalInStory }}</span>
          </div>
          <button
            type="button"
            class="chapter-quiz-btn tap"
            @click="emit('startQuiz', { storyId: group.storyId })"
          >
            🎯 测本章
          </button>
        </div>

        <div class="card-grid">
          <button
            v-for="card in group.items"
            :key="card.key"
            type="button"
            class="atlas-card tap"
            :class="[
              `tier-${card.srs.tier}`,
              {
                'stage-2': card.srs.stage === 2,
                'is-due': card.srs.isDue,
                'needs-water': card.srs.needsWater,
                'ready-new': card.readyToTest,
              },
            ]"
            :aria-label="`${card.word} (${card.stageLabelZh})`"
            @click="openCard(card)"
          >
            <!-- Top Status Pill -->
            <span v-if="card.srs.needsWater" class="corner-pill water">💧 浇水</span>
            <span v-else-if="card.srs.isDue" class="corner-pill due">⏰ 复测</span>
            <span v-else-if="card.srs.tier === 'diamond'" class="corner-pill diamond">👑 星钻</span>
            <span v-else-if="card.srs.tier === 'gold'" class="corner-pill gold">⭐ 金卡</span>
            <span v-else-if="card.srs.stage === 2" class="corner-pill silver">🌿 2/3</span>
            <span v-else-if="card.srs.stage === 1" class="corner-pill copper">🌱 1/3</span>
            <span v-else-if="card.readyToTest" class="corner-pill ready">✨ 待初测</span>
            <span v-else class="corner-pill lock">🔒</span>

            <!-- Card Artwork -->
            <div class="card-art-wrap">
              <img
                v-if="card.image"
                :src="mediaUrl(card.image)"
                :alt="card.srs.tier === 'locked' ? 'Locked word card' : card.word"
                class="card-img"
                loading="lazy"
                decoding="async"
              />
              <div v-if="card.srs.tier === 'locked'" class="lock-veil" aria-hidden="true">
                <span class="lock-mark">{{ card.readyToTest ? '✨' : '?' }}</span>
              </div>
            </div>

            <!-- Card Footer -->
            <div class="card-foot">
              <span class="card-word">
                {{ card.srs.tier === 'locked' && !card.readyToTest ? '· · ·' : card.word }}
              </span>
              <span class="card-sub">
                {{ card.srs.tier === 'locked' ? (card.readyToTest ? '已读 · 点此初测' : '阅读绘本解锁') : card.gloss }}
              </span>
              <!-- 3-step Growth Pips -->
              <span class="pips" aria-hidden="true">
                <span class="pip" :class="{ on: card.srs.stage >= 1 }" />
                <span class="pip" :class="{ on: card.srs.stage >= 2 }" />
                <span class="pip gold-pip" :class="{ on: card.srs.stage >= 3 }" />
              </span>
            </div>
          </button>
        </div>
      </section>
    </div>

    <!-- Interactive 3D Flip Detail Modal -->
    <WordAtlasDetailModal
      :card="selectedCard"
      @close="closeCard"
      @start-quiz="emit('startQuiz', $event)"
      @open-story="emit('openStory', $event)"
    />
  </section>
</template>

<style scoped>
.atlas-page {
  max-width: 1080px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.atlas-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 22px;
  border: 3px solid var(--outline);
  background: var(--paper);
  box-shadow: 0 5px 0 var(--outline);
}

.back-btn {
  padding: 8px 14px;
  border-radius: 14px;
  border: 2.5px solid var(--outline);
  background: #fff8eb;
  color: var(--ink);
  font-weight: 800;
  font-size: 0.96rem;
  box-shadow: 0 3px 0 var(--outline);
}

.bar-titles {
  flex: 1 1 220px;
}

.bar-titles h1 {
  margin: 0;
  font-size: 1.32rem;
  color: var(--ink);
  line-height: 1.2;
}

.zh-sub {
  font-size: 0.92em;
  color: var(--muted);
  font-weight: 700;
}

.bar-sub {
  margin: 4px 0 0;
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--muted);
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.due-text {
  color: #c85524;
  font-weight: 800;
}

.quiz-cta {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 18px;
  border-radius: 16px;
  border: 3px solid var(--outline);
  background: linear-gradient(180deg, #ffe27a 0%, #f5b93b 100%);
  color: var(--ink);
  font-weight: 800;
  font-size: 0.98rem;
  box-shadow: 0 4px 0 var(--outline);
}

.due-badge {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 999px;
  background: #e5533d;
  color: #fff;
  font-size: 0.78rem;
  font-weight: 800;
  border: 2px solid var(--outline);
}

.progress-card {
  padding: 14px 16px;
  border-radius: 20px;
  border: 2.5px solid var(--outline);
  background: #fffaf0;
  box-shadow: 0 4px 0 rgba(74, 53, 37, 0.14);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.progress-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.legend-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.legend-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 800;
  border: 2px solid var(--outline);
}

.legend-pill.gold {
  background: #fff1b8;
  color: #6b4300;
}

.legend-pill.growing {
  background: #dff5eb;
  color: #1c5a44;
}

.legend-pill.locked {
  background: #f0e8dc;
  color: #6c5b4b;
}

.pace-chip {
  padding: 5px 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #edf6ff;
  color: #1f4d73;
  font-size: 0.82rem;
  font-weight: 800;
}

.meter-track {
  height: 14px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #ede4d5;
  overflow: hidden;
  display: flex;
}

.meter-gold {
  background: linear-gradient(90deg, #f8c842 0%, #f19d2b 100%);
  transition: width 0.35s ease;
}

.meter-grow {
  background: linear-gradient(90deg, #62c59f 0%, #3aa382 100%);
  transition: width 0.35s ease;
}

.curve-hint {
  margin: 0;
  font-size: 0.84rem;
  color: var(--muted);
  font-weight: 600;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.season-tabs,
.status-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill,
.chip {
  padding: 6px 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: var(--paper);
  color: var(--ink);
  font-size: 0.84rem;
  font-weight: 800;
}

.pill.active {
  background: #2f8f83;
  color: #fff;
}

.chip.active {
  background: #ffe184;
  color: var(--ink);
}

.story-select-wrap {
  margin-left: auto;
}

.story-select {
  padding: 6px 12px;
  border-radius: 12px;
  border: 2px solid var(--outline);
  background: var(--paper);
  color: var(--ink);
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 700;
  max-width: 280px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.status-msg,
.empty-box {
  text-align: center;
  padding: 36px 20px;
  border-radius: 22px;
  border: 2.5px dashed rgba(74, 53, 37, 0.35);
  background: #fffaf0;
}

.status-msg.err {
  color: #c83e32;
}

.empty-title {
  margin: 0 0 6px;
  font-size: 1.12rem;
  font-weight: 800;
}

.empty-sub {
  margin: 0 0 16px;
  color: var(--muted);
  font-weight: 600;
}

.chapters {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.chapter-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chapter-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.chapter-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.chapter-meta h2 {
  margin: 0;
  font-size: 1.06rem;
  color: var(--ink);
}

.ch-zh {
  color: var(--muted);
  font-weight: 600;
  font-size: 0.92em;
}

.season-tag {
  padding: 2px 8px;
  border-radius: 8px;
  border: 2px solid var(--outline);
  font-size: 0.74rem;
  font-weight: 800;
  color: #fff;
}

.season-tag.s1 {
  background: #e07b42;
}
.season-tag.s2 {
  background: #2f8f83;
}
.season-tag.s3 {
  background: #5b6cc2;
}

.master-seal {
  padding: 3px 10px;
  border-radius: 999px;
  border: 2px solid #9c6500;
  background: linear-gradient(180deg, #fff0a3 0%, #f5bd3c 100%);
  color: #5c3700;
  font-size: 0.78rem;
  font-weight: 800;
}

.ch-count {
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--muted);
}

.chapter-quiz-btn {
  padding: 5px 12px;
  border-radius: 12px;
  border: 2px solid var(--outline);
  background: #fff4d2;
  color: var(--ink);
  font-size: 0.82rem;
  font-weight: 800;
  box-shadow: 0 2px 0 var(--outline);
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 12px;
}

.atlas-card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 8px;
  border-radius: 18px;
  border: 2.5px solid var(--outline);
  background: #fbf5e6;
  text-align: center;
  box-shadow: 0 4px 0 rgba(74, 53, 37, 0.22);
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}

.atlas-card:hover {
  transform: translateY(-3px);
}

.atlas-card.tier-locked {
  background: #efe8db;
  border-style: dashed;
  box-shadow: 0 2px 0 rgba(74, 53, 37, 0.14);
}

.atlas-card.tier-locked.ready-new {
  background: #f9f2e1;
  border-style: solid;
  border-color: #b0885a;
}

.atlas-card.tier-growing {
  background: linear-gradient(180deg, #fffaf0 0%, #f7ebd7 100%);
  border-color: #a46434;
  box-shadow: 0 4px 0 #8a4f24;
}

.atlas-card.tier-growing.stage-2 {
  background: linear-gradient(180deg, #f4fcf8 0%, #e1f3ec 100%);
  border-color: #2f8572;
  box-shadow: 0 4px 0 #236556;
}

.atlas-card.tier-gold {
  background: linear-gradient(160deg, #fffbe2 0%, #ffe694 55%, #f9cc59 100%);
  border: 3px solid #9c6200;
  box-shadow: 0 4px 0 #8c5600, 0 0 14px rgba(247, 194, 62, 0.35);
}

.atlas-card.tier-diamond {
  background: linear-gradient(155deg, #f6fbff 0%, #fff0b8 48%, #d7ecff 100%);
  border: 3px solid #5267b5;
  box-shadow: 0 4px 0 #3f5094, 0 0 16px rgba(102, 134, 232, 0.35);
}

.corner-pill {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 2;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 800;
  border: 1.5px solid var(--outline);
  background: #fff;
  color: var(--ink);
}

.corner-pill.gold {
  background: #ffe478;
  color: #663d00;
}

.corner-pill.diamond {
  background: #dce7ff;
  color: #2c3e8f;
}

.corner-pill.copper {
  background: #f9dfc8;
  color: #7a4218;
}

.corner-pill.silver {
  background: #d8f4ea;
  color: #195c48;
}

.corner-pill.due {
  background: #ffdfd4;
  color: #b33818;
}

.corner-pill.water {
  background: #d7f0ff;
  color: #165682;
}

.corner-pill.ready {
  background: #fff2c4;
  color: #7c5100;
}

.corner-pill.lock {
  background: #e6dfd2;
}

.card-art-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 12px;
  overflow: hidden;
  background: #fbf5e6;
  border: 1.5px solid rgba(74, 53, 37, 0.16);
}

.card-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.tier-locked .card-img {
  filter: grayscale(1) contrast(0.45) brightness(0.88) blur(1.5px);
  opacity: 0.32;
}

.lock-veil {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.lock-mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 2px dashed rgba(74, 53, 37, 0.35);
  background: rgba(251, 245, 230, 0.85);
  font-size: 1.15rem;
  font-weight: 800;
  color: #7a6653;
}

.card-foot {
  margin-top: 7px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.card-word {
  font-size: 0.98rem;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.15;
}

.card-sub {
  font-size: 0.74rem;
  color: var(--muted);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.pips {
  margin-top: 3px;
  display: inline-flex;
  gap: 4px;
}

.pip {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid rgba(74, 53, 37, 0.45);
  background: rgba(255, 255, 255, 0.6);
}

.pip.on {
  background: #3aa382;
  border-color: #1f5c48;
}

.pip.gold-pip.on {
  background: #f5b324;
  border-color: #8f5600;
}

@media (max-width: 600px) {
  .card-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .story-select-wrap {
    margin-left: 0;
    width: 100%;
  }
  .story-select {
    width: 100%;
    max-width: none;
  }
}
</style>
