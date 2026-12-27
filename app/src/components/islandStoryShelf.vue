<script setup lang="ts">
import type { IslandStoryView } from './islandPreviewCard.vue'

defineProps<{
  stories: IslandStoryView[]
  seasonFilter: 'all' | 1 | 2 | 3
  seasonCounts: { all: number; s1: number; s2: number; s3: number }
}>()

const emit = defineEmits<{
  filterChange: [season: 'all' | 1 | 2 | 3]
  openStory: [storyId: string]
}>()
</script>

<template>
  <div class="shelf-section">
    <div class="shelf-head">
      <h2>
        All Storybooks
        <span class="zh-sub">· 点击直接打开绘本 ({{ stories.length }})</span>
      </h2>
      <div class="season-pills" role="tablist" aria-label="Filter storybooks by season">
        <button
          type="button"
          class="s-pill"
          :class="{ active: seasonFilter === 'all' }"
          @click="emit('filterChange', 'all')"
        >
          All ({{ seasonCounts.all }})
        </button>
        <button
          type="button"
          class="s-pill"
          :class="{ active: seasonFilter === 1 }"
          @click="emit('filterChange', 1)"
        >
          S1 ({{ seasonCounts.s1 }})
        </button>
        <button
          type="button"
          class="s-pill"
          :class="{ active: seasonFilter === 2 }"
          @click="emit('filterChange', 2)"
        >
          S2 ({{ seasonCounts.s2 }})
        </button>
        <button
          v-if="seasonCounts.s3 > 0"
          type="button"
          class="s-pill"
          :class="{ active: seasonFilter === 3 }"
          @click="emit('filterChange', 3)"
        >
          S3 ({{ seasonCounts.s3 }})
        </button>
      </div>
    </div>

    <div class="story-shelf-grid">
      <button
        v-for="item in stories"
        :key="item.id"
        type="button"
        class="story-card"
        :class="{
          current: item.isCurrent,
          completed: item.completed,
          s3: item.season === 3,
        }"
        @click="emit('openStory', item.id)"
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
</template>

<style scoped>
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

.zh-sub {
  color: var(--muted);
  font-size: 0.9em;
  font-weight: 700;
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
</style>
