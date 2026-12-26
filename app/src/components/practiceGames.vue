<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { parseGamesIndex, type GameIndexEntry } from '@/types/games'
import { getGameStars, getStoryTotalStars, useWordOnlyMode } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { REVIEW_STORY_ID } from '@/utils/storyWordPool'
import LearningReport from './learningReport.vue'

const props = defineProps<{
  storyId: string
  fallbackStoryId?: string
  stories: StoryIndexEntry[]
  returnLabel?: string
}>()

const emit = defineEmits<{
  back: []
  play: [gameId: string, storyId: string]
  switchScope: [nextStoryId: string]
  openQuiz: []
}>()

const { wordOnly, toggle: toggleWordOnly } = useWordOnlyMode()
const games = ref<GameIndexEntry[]>([])
const error = ref('')
const showReport = ref(false)

const isReview = computed(() => props.storyId === REVIEW_STORY_ID)
const story = computed(() =>
  props.stories.find((item) => item.id === (isReview.value ? props.fallbackStoryId : props.storyId)),
)

const openGameIds = computed(() =>
  games.value.filter((item) => isOpen(item)).map((item) => item.id),
)

const totalStars = computed(() => getStoryTotalStars(props.storyId, openGameIds.value))

function gamesUrl(file: string) {
  return `${import.meta.env.BASE_URL}games/${file}`
}

function isOpen(game: GameIndexEntry) {
  if (isReview.value) {
    // Wormhole Orchard uses chapter-specific phonics hole files; all 6 word-pool games support All-Island Review!
    return game.id !== 'wormhole-orchard'
  }
  return game.openStoryIds.includes(props.storyId)
}

function starsFor(gameId: string) {
  return getGameStars(props.storyId, gameId)
}

function onToggleScope() {
  if (isReview.value) {
    emit('switchScope', props.fallbackStoryId || props.stories[0]?.id || '')
  } else {
    emit('switchScope', REVIEW_STORY_ID)
  }
}

onMounted(async () => {
  try {
    const response = await fetch(gamesUrl('index.json'))
    if (!response.ok) throw new Error(`Failed to load games (${response.status})`)
    games.value = parseGamesIndex(await response.json())
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load games'
  }
})
</script>

<template>
  <section class="games">
    <header class="bar">
      <button
        type="button"
        class="back tap"
        :aria-label="`Back to ${returnLabel || 'Story'}`"
        @click="emit('back')"
      >
        ← {{ returnLabel || 'Story' }}
      </button>
      <div class="titles">
        <h1>Star Word Games</h1>
        <p v-if="isReview" class="sub review-sub">
          All-Island Weak Words<span class="sub-zh"> · 全岛错词复习</span>
        </p>
        <p v-else-if="story" class="sub">
          {{ story.title }}<span v-if="story.titleZh" class="sub-zh"> · {{ story.titleZh }}</span>
        </p>
      </div>
      <button
        type="button"
        class="star-tally tap"
        :aria-expanded="showReport"
        aria-label="Open learning report"
        @click="showReport = !showReport"
      >
        <span class="tally-ico" aria-hidden="true">★</span>
        <span>{{ totalStars.earned }}/{{ totalStars.max || 21 }}</span>
      </button>
    </header>

    <div class="hub-controls">
      <button
        type="button"
        class="ctrl-pill tap"
        :class="{ active: isReview }"
        @click="onToggleScope"
      >
        {{ isReview ? '🌟 All-Island Review · 全岛错词' : '📚 This Story · 当前绘本' }}
      </button>
      <button
        type="button"
        class="ctrl-pill tap"
        :class="{ active: wordOnly }"
        :aria-pressed="wordOnly"
        @click="toggleWordOnly"
      >
        {{ wordOnly ? '🔤 Word Only · 脱图进阶' : '🖼️ Pictures · 看图模式' }}
      </button>
      <button
        type="button"
        class="ctrl-pill tap"
        :class="{ active: showReport }"
        @click="showReport = !showReport"
      >
        📊 Report · 成长报告
      </button>
    </div>

    <div v-if="showReport" class="report-drawer">
      <LearningReport
        @practice-weak="
          () => {
            showReport = false
            emit('switchScope', REVIEW_STORY_ID)
          }
        "
        @open-quiz="
          () => {
            showReport = false
            emit('openQuiz')
          }
        "
      />
    </div>

    <p v-if="error" class="status error">{{ error }}</p>
    <p v-else-if="!games.length" class="status">Loading games…</p>
    <ul v-else class="list">
      <li v-for="game in games" :key="game.id">
        <button
          type="button"
          class="card tap"
          :class="{ locked: !isOpen(game) }"
          :disabled="!isOpen(game)"
          :aria-label="isOpen(game) ? game.title : `${game.title}, Story mode only`"
          @click="isOpen(game) && emit('play', game.id, storyId)"
        >
          <span class="cover-wrap">
            <img class="cover" :src="mediaUrl(game.cover)" :alt="game.title" loading="lazy" />
            <span
              v-if="isOpen(game) && starsFor(game.id) > 0"
              class="card-stars"
              :aria-label="`${starsFor(game.id)} of 3 stars`"
            >
              <span v-for="n in 3" :key="n" class="cs" :class="{ lit: n <= starsFor(game.id) }">★</span>
            </span>
          </span>
          <span class="meta">
            <span class="meta-text">
              <span class="title">{{ game.title }}</span>
              <span v-if="game.titleZh" class="zh">{{ game.titleZh }}</span>
            </span>
            <span v-if="!isOpen(game)" class="badge">Story only</span>
            <span v-else class="badge open">▶ Play</span>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.games {
  max-width: 840px;
  margin: 0 auto;
  background: linear-gradient(180deg, #fffefb 0%, var(--paper) 60%, #fbf3e2 100%);
  border: 3px solid var(--outline);
  border-radius: 30px;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.92),
    var(--book-stack);
  padding: 22px 22px 28px;
}

.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.titles {
  flex: 1;
  text-align: center;
  min-width: 0;
}

.titles h1 {
  margin: 0;
  font-size: 1.55rem;
  letter-spacing: -0.01em;
  white-space: nowrap;
}

.sub {
  margin: 3px 0 0;
  color: var(--muted);
  font-size: 0.95rem;
  font-weight: 600;
}

.sub-zh {
  display: inline-block;
  margin-left: 0.22em;
  white-space: nowrap;
}

.back {
  min-height: 44px;
  padding: 0 15px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #effaf8 0%, #d8f0ec 100%);
  color: var(--teal-dark);
  font: inherit;
  font-weight: 800;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease;
}

.back:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

.spacer {
  width: 84px;
}

.star-tally {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 82px;
  min-height: 38px;
  padding: 0 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: linear-gradient(180deg, #fffdf4 0%, #fae6b6 100%);
  color: #6b420c;
  font-size: 0.88rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.85),
    0 2.5px 0 var(--outline);
}

.tally-ico {
  color: #e69d18;
  font-size: 1rem;
  line-height: 1;
}

.review-sub {
  color: var(--coral-dark);
}

.hub-controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-bottom: 16px;
}

.ctrl-pill {
  min-height: 38px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: linear-gradient(180deg, #fffefb 0%, #f8eed8 100%);
  color: var(--ink);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 800;
  box-shadow: 0 2.5px 0 rgba(43, 60, 56, 0.25);
  transition: transform 90ms ease, background 120ms ease, border-color 120ms ease;
}

.ctrl-pill:active {
  transform: translateY(1.5px);
}

.ctrl-pill.active {
  border-color: var(--coral-dark);
  background: linear-gradient(180deg, #fff2ec 0%, #fcd7c8 100%);
  color: var(--coral-dark);
}

.report-drawer {
  margin-bottom: 18px;
  padding: 16px;
  border-radius: 22px;
  border: 2.5px solid var(--outline);
  background: #fffdf8;
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.16);
}

.status {
  text-align: center;
  color: var(--muted);
  padding: 28px 8px;
}

.error {
  color: var(--coral);
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.card {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 10px 10px 14px;
  border: 2.5px solid var(--outline);
  border-radius: 24px;
  background: linear-gradient(180deg, #ffffff 0%, #fcf4e4 100%);
  color: inherit;
  font: inherit;
  text-align: left;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 5px 0 var(--outline),
    0 12px 24px rgba(35, 51, 47, 0.08);
  transition: transform 120ms ease, box-shadow 120ms ease, filter 120ms ease;
}

.card:not(:disabled):hover {
  transform: translateY(-3px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 7px 0 var(--outline),
    0 16px 28px rgba(35, 51, 47, 0.13);
}

.card:disabled {
  cursor: not-allowed;
  opacity: 0.72;
}

.card:not(:disabled):active {
  transform: translateY(3px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 2px 0 var(--outline);
}

.cover-wrap {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 16px;
  overflow: hidden;
  border: 2px solid rgba(43, 60, 56, 0.18);
  background: var(--sand);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.4);
}

.cover {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 240ms ease;
}

.card:not(:disabled):hover .cover {
  transform: scale(1.03);
}

.card-stars {
  position: absolute;
  top: 8px;
  right: 8px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(255, 253, 245, 0.94);
  border: 2px solid var(--outline);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
  line-height: 1;
}

.cs {
  font-size: 0.85rem;
  color: #d7d0c2;
}

.cs.lit {
  color: #f4b740;
  text-shadow: 0 1px 0 rgba(140, 84, 12, 0.35);
}

.meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 4px 0;
  min-width: 0;
}

.meta-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.title {
  font-weight: 800;
  font-size: 1.1rem;
  line-height: 1.2;
  color: var(--ink);
}

.zh {
  color: var(--muted);
  font-size: 0.88rem;
  font-weight: 600;
}

.badge {
  flex-shrink: 0;
  padding: 7px 14px;
  border-radius: 999px;
  border: 2px solid rgba(43, 60, 56, 0.25);
  background: rgba(92, 111, 106, 0.14);
  color: var(--muted);
  font-size: 0.86rem;
  font-weight: 800;
  white-space: nowrap;
}

.badge.open {
  border-color: var(--outline);
  background: linear-gradient(180deg, #27a497 0%, var(--teal) 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(10, 56, 51, 0.35);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.35),
    0 2.5px 0 var(--outline);
}

.tap {
  touch-action: manipulation;
}

@media (max-width: 599px) {
  .games {
    padding: 16px 14px 22px;
    border-radius: 24px;
  }

  .spacer {
    width: 68px;
  }

  .titles h1 {
    font-size: 1.3rem;
  }

  .list {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .card {
    display: grid;
    grid-template-columns: 124px 1fr;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 20px;
  }

  .cover-wrap {
    width: 124px;
    aspect-ratio: 16 / 10;
    border-radius: 13px;
  }

  .meta {
    padding: 0;
  }

  .title {
    font-size: 1rem;
  }

  .zh {
    font-size: 0.84rem;
  }

  .badge {
    padding: 6px 11px;
    font-size: 0.8rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card,
  .cover,
  .back {
    transition: none;
  }
  .card:not(:disabled):hover,
  .card:not(:disabled):active,
  .card:not(:disabled):hover .cover {
    transform: none;
  }
}
</style>
