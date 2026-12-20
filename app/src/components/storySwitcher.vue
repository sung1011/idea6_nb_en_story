<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { getStoryProgress } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'

const props = defineProps<{
  stories: StoryIndexEntry[]
  currentId: string
}>()

const emit = defineEmits<{
  select: [id: string]
}>()

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const shelfLeftPx = ref(0)

function updateShelfOffset() {
  const el = rootRef.value
  if (!el || typeof window === 'undefined') {
    shelfLeftPx.value = 0
    return
  }
  const vw = window.innerWidth
  const margin = vw <= 520 ? 28 : 24
  const shelfW = vw <= 520 ? vw - 56 : Math.min(530, vw - 56)
  const rect = el.getBoundingClientRect()
  const maxLeft = vw - margin - shelfW
  shelfLeftPx.value = Math.round(Math.min(0, Math.max(margin - rect.left, maxLeft - rect.left)))
}

const currentIndex = computed(() => {
  const idx = props.stories.findIndex((item) => item.id === props.currentId)
  return idx === -1 ? 0 : idx
})

const currentStory = computed(() => props.stories[currentIndex.value] ?? props.stories[0])

const currentLabel = computed(() => {
  const story = currentStory.value
  if (!story) return 'Story'
  return `${currentIndex.value + 1}. ${story.title}`
})

const currentTag = computed(() => {
  const tag = currentStory.value?.tag
  return typeof tag === 'string' ? tag.trim() : ''
})

function coverSrc(id: string): string {
  const thumb = `images/${id}/cover-sm.webp`
  if (hashes[thumb]) return mediaUrl(thumb)
  const rel = `images/${id}/p01.webp`
  if (!hashes[rel]) return ''
  return mediaUrl(rel)
}

function progressFor(item: StoryIndexEntry) {
  return getStoryProgress(item.id, item.pageCount)
}

const currentCover = computed(() => (currentStory.value ? coverSrc(currentStory.value.id) : ''))

function toggle() {
  const next = !open.value
  if (next) updateShelfOffset()
  open.value = next
}

function close() {
  open.value = false
}

function pick(id: string) {
  close()
  emit('select', id)
}

function onPointerDown(event: PointerEvent) {
  if (!open.value) return
  const target = event.target as HTMLElement | null
  if (target && rootRef.value?.contains(target)) return
  close()
}

function onKey(event: KeyboardEvent) {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

function onResize() {
  if (open.value) updateShelfOffset()
}

onMounted(() => {
  window.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', onResize)
})

onUnmounted(() => {
  window.removeEventListener('pointerdown', onPointerDown)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div
    ref="rootRef"
    class="switcher"
    :data-story-switcher-open="open ? 'true' : undefined"
  >
    <button
      type="button"
      class="current"
      :aria-expanded="open"
      aria-haspopup="listbox"
      aria-controls="story-switcher-list"
      aria-label="Choose story"
      @click="toggle"
    >
      <img
        v-if="currentCover"
        class="mini-cover"
        :src="currentCover"
        alt=""
        draggable="false"
      />
      <span v-else class="book-icon" aria-hidden="true">
        <svg viewBox="0 0 20 20" width="16" height="16">
          <path
            fill="currentColor"
            d="M3.5 3.5A2 2 0 0 1 5.5 1.5h9.8a1.2 1.2 0 0 1 1.2 1.2v13.1a1.2 1.2 0 0 1-1.2 1.2H5.8a2.3 2.3 0 0 0-2.3 2.3V3.5Zm2.3 11.5h8.7v-2H5.8a1 1 0 1 0 0 2Z"
          />
        </svg>
      </span>
      <span class="label">{{ currentLabel }}</span>
      <span v-if="currentTag" class="tag">{{ currentTag }}</span>
      <svg class="chevron" :class="{ flip: open }" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
          d="M4 6.2 8 10.2 12 6.2"
        />
      </svg>
    </button>

    <div v-if="open" class="shelf-backdrop" aria-hidden="true" @click="close" />

    <div v-if="open" class="shelf-wrap" :style="{ left: `${shelfLeftPx}px` }">
      <div class="shelf-head">
        <span class="shelf-title">Storybook Shelf · 故事书架</span>
        <span class="shelf-count">{{ stories.length }} books</span>
      </div>
      <ul
        id="story-switcher-list"
        class="menu"
        role="listbox"
        aria-label="Stories"
      >
        <li v-for="(item, index) in stories" :key="item.id" role="none">
          <button
            type="button"
            class="option"
            role="option"
            :aria-selected="item.id === currentId"
            :class="{ on: item.id === currentId }"
            @click="pick(item.id)"
          >
            <span class="cover-box">
              <img
                v-if="coverSrc(item.id)"
                class="cover-img"
                :src="coverSrc(item.id)"
                :alt="item.title"
                loading="lazy"
                draggable="false"
              />
              <span class="num">{{ index + 1 }}</span>
              <span v-if="progressFor(item).completed" class="done-pill" aria-label="Completed">★ Done</span>
              <span v-if="item.id === currentId" class="reading-pill">Reading</span>
              <span
                v-if="progressFor(item).percent > 0 && !progressFor(item).completed"
                class="read-bar"
                aria-hidden="true"
              >
                <span class="read-fill" :style="{ width: `${progressFor(item).percent}%` }" />
              </span>
            </span>
            <span class="opt-body">
              <span class="opt-title-row">
                <span class="label">{{ item.title }}</span>
                <span v-if="item.interactive" class="tag interactive-tag" title="Interactive Story">✨ Interactive</span>
                <span v-else-if="item.tag" class="tag">{{ item.tag }}</span>
              </span>
              <span class="opt-sub-row">
                <span v-if="item.titleZh" class="opt-zh">{{ item.titleZh }}</span>
                <span v-if="item.pageCount" class="opt-pages">{{ item.pageCount }}p</span>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.switcher {
  position: relative;
  z-index: 30;
  margin: 0;
  min-width: 0;
  max-width: 100%;
}

.current,
.option {
  min-height: 44px;
  background: var(--paper);
  color: var(--teal-dark);
  font: inherit;
  font-weight: 700;
  text-align: left;
}

.current {
  position: relative;
  z-index: 32;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  padding: 5px 12px 5px 6px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #effaf8 0%, #d8f0ec 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 var(--outline);
  font-size: 0.92rem;
  line-height: 1.2;
  transition: transform 90ms ease, box-shadow 90ms ease, background 120ms ease;
}

.current .label {
  white-space: nowrap;
}

.current:hover {
  background: linear-gradient(180deg, #f4fcfb 0%, #cdebe6 100%);
}

.current:active {
  transform: translateY(2px);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 1px 0 var(--outline);
}

.mini-cover {
  width: 32px;
  height: 23px;
  border-radius: 999px;
  object-fit: cover;
  border: 1.5px solid var(--outline);
  background: var(--sand);
  flex-shrink: 0;
}

.book-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--teal);
  flex-shrink: 0;
  margin-left: 4px;
}

.chevron {
  flex-shrink: 0;
  opacity: 0.78;
  transition: transform 160ms ease;
}

.chevron.flip {
  transform: rotate(180deg);
}

.shelf-backdrop {
  position: fixed;
  inset: 0;
  z-index: 28;
  background: rgba(35, 51, 47, 0.2);
  backdrop-filter: blur(2px);
}

.shelf-wrap {
  position: absolute;
  top: calc(100% + 10px);
  left: 0;
  z-index: 34;
  width: min(530px, calc(100vw - 56px));
  max-height: min(82vh, 720px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 13px 13px;
  border: 3px solid var(--outline);
  border-radius: 26px;
  background: linear-gradient(180deg, #fffefb 0%, #fbf3e2 100%);
  box-shadow: var(--book-stack);
}

.shelf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 4px 9px;
}

.shelf-title {
  font-size: 0.92rem;
  font-weight: 800;
  color: var(--teal-dark);
}

.shelf-count {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--cream);
  border: 1.5px solid rgba(43, 60, 56, 0.16);
  color: var(--muted);
  font-size: 0.75rem;
  font-weight: 800;
}

.menu {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.option {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  height: 100%;
  padding: 7px 7px 9px;
  border: 2.5px solid rgba(43, 60, 56, 0.22);
  border-radius: 18px;
  background: linear-gradient(180deg, #ffffff 0%, #fcf6e9 100%);
  color: var(--ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 3px 0 rgba(43, 60, 56, 0.2);
  transition: transform 110ms ease, box-shadow 110ms ease, border-color 110ms ease, background 120ms ease;
}

.option:hover {
  transform: translateY(-2px);
  border-color: var(--outline);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 5px 0 var(--outline);
}

.option:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

.cover-box {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  border: 1.5px solid rgba(43, 60, 56, 0.18);
  background: var(--sand);
}

.cover-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.num {
  position: absolute;
  top: 6px;
  left: 6px;
  display: grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(255, 253, 248, 0.94);
  border: 2px solid var(--outline);
  color: var(--ink);
  font-size: 0.78rem;
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.16);
}

.done-pill {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  background: linear-gradient(180deg, #ffe28a 0%, #eca527 100%);
  border: 1.5px solid #532d14;
  color: #4a280a;
  font-size: 0.66rem;
  font-weight: 800;
  letter-spacing: 0.01em;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
}

.reading-pill {
  position: absolute;
  bottom: 6px;
  right: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--teal);
  border: 1.5px solid #fff;
  color: #fff;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.02em;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.24);
}

.read-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 5px;
  background: rgba(255, 255, 255, 0.65);
}

.read-fill {
  display: block;
  height: 100%;
  border-radius: 0 999px 999px 0;
  background: linear-gradient(90deg, #27a497, var(--teal-dark));
}

.opt-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 4px;
  min-width: 0;
}

.opt-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.label {
  min-width: 0;
  font-size: 0.94rem;
  font-weight: 800;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
}

.opt-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.opt-zh {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--muted);
}

.opt-pages {
  flex-shrink: 0;
  font-size: 0.68rem;
  font-weight: 700;
  color: rgba(43, 60, 56, 0.55);
  font-variant-numeric: tabular-nums;
}

.tag {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(20, 104, 96, 0.12);
  color: var(--muted);
  font-family: inherit;
  font-size: 0.62rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.25;
}

.tag.interactive-tag {
  background: linear-gradient(180deg, #fff4cb 0%, #fde08e 100%);
  border: 1.5px solid rgba(154, 100, 14, 0.35);
  color: #6a4308;
  font-weight: 800;
  letter-spacing: 0.01em;
}

.option.on {
  background: linear-gradient(180deg, #effaf8 0%, #dff3ee 100%);
  border-color: var(--teal-dark);
  color: var(--teal-dark);
  box-shadow:
    0 0 0 2px rgba(29, 138, 127, 0.25),
    0 4px 0 var(--teal-dark);
}

.option.on .num {
  background: var(--teal);
  border-color: #fff;
  color: #fff;
}

@media (max-width: 520px) {
  .shelf-wrap {
    width: calc(100vw - 56px);
    padding: 11px;
    border-radius: 22px;
  }

  .menu {
    grid-template-columns: 1fr;
    gap: 8px;
  }

  .option {
    display: grid;
    grid-template-columns: 106px 1fr;
    align-items: center;
    gap: 10px;
    padding: 6px 10px 6px 6px;
  }

  .opt-body {
    padding: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .current,
  .chevron,
  .option {
    transition: none;
  }
  .option:hover,
  .option:active {
    transform: none;
  }
}
</style>
