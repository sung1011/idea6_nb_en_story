<script setup lang="ts">
export interface IslandStoryView {
  index: number
  id: string
  season: 1 | 2 | 3
  tag: string
  zone: string
  title: string
  titleZh: string
  coverThumb: string
  completed: boolean
  percent: number
  starsEarned: number
  starsMax: number
  isCurrent: boolean
  hasTrophy: boolean
}

defineProps<{
  story: IslandStoryView
  ctaLabel: string
}>()

const emit = defineEmits<{
  selectStory: [storyId: string]
  openTrophy: [storyId: string]
}>()
</script>

<template>
  <aside class="preview-card">
    <div class="preview-cover">
      <img v-if="story.coverThumb" :src="story.coverThumb" :alt="story.title" />
      <span class="cover-tag">Story {{ story.index }} · {{ story.zone }}</span>
    </div>

    <div class="preview-info">
      <div class="preview-head">
        <h2>{{ story.title }}</h2>
        <span v-if="story.titleZh" class="preview-zh">{{ story.titleZh }}</span>
      </div>

      <div class="preview-stats">
        <span class="stat-pill" :class="{ done: story.completed }">
          {{ story.completed ? '✓ Completed · 已读完' : `Progress ${story.percent}%` }}
        </span>
        <span class="stat-pill stars">★ {{ story.starsEarned }} / {{ story.starsMax }}</span>
        <span v-if="story.isCurrent" class="stat-pill current">📍 Reading</span>
      </div>

      <div class="preview-actions">
        <button type="button" class="read-btn" @click="emit('selectStory', story.id)">
          <span>{{ ctaLabel }}</span>
        </button>
        <button
          v-if="story.hasTrophy"
          type="button"
          class="trophy-btn"
          @click="emit('openTrophy', story.id)"
        >
          <span>🏆 Spin 3D Trophy</span>
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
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
</style>
