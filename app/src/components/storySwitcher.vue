<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type { StoryIndexEntry } from '@/types/storyIndex'

const props = defineProps<{
  stories: StoryIndexEntry[]
  currentId: string
}>()

const emit = defineEmits<{
  select: [id: string]
}>()

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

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

function toggle() {
  open.value = !open.value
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

onMounted(() => {
  window.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKey)
})

onUnmounted(() => {
  window.removeEventListener('pointerdown', onPointerDown)
  window.removeEventListener('keydown', onKey)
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
      <span class="book-icon" aria-hidden="true">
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
    <ul
      v-if="open"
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
          <span class="num">{{ index + 1 }}</span>
          <span class="opt-body">
            <span class="label">{{ item.title }}</span>
            <span v-if="item.titleZh" class="opt-zh">{{ item.titleZh }}</span>
          </span>
          <span v-if="item.tag" class="tag">{{ item.tag }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.switcher {
  position: relative;
  z-index: 8;
  margin: 0 0 8px;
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
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  padding: 6px 13px 6px 11px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  background: linear-gradient(180deg, #effaf8 0%, #d8f0ec 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 var(--outline);
  font-size: 0.93rem;
  line-height: 1.2;
  transition: transform 90ms ease, box-shadow 90ms ease, background 120ms ease;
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

.book-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--teal);
  flex-shrink: 0;
}

.chevron {
  flex-shrink: 0;
  opacity: 0.78;
  transition: transform 160ms ease;
}

.chevron.flip {
  transform: rotate(180deg);
}

.menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 12;
  min-width: min(310px, calc(100vw - 48px));
  margin: 0;
  padding: 8px;
  list-style: none;
  border: 3px solid var(--outline);
  border-radius: 22px;
  background: var(--paper);
  box-shadow: var(--book-stack);
  display: grid;
  gap: 4px;
}

.option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  border-radius: 14px;
  font-size: 0.98rem;
  color: var(--ink);
  transition: background-color 120ms ease;
}

.option:hover {
  background: var(--cream);
}

.num {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--cream);
  border: 1.5px solid rgba(43, 60, 56, 0.22);
  color: var(--teal-dark);
  font-size: 0.82rem;
  font-weight: 800;
}

.opt-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.opt-zh {
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--muted);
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

.option.on {
  background: var(--teal-light);
  color: var(--teal-dark);
  box-shadow: inset 0 0 0 2px rgba(29, 138, 127, 0.35);
}

.option.on .num {
  background: var(--teal);
  border-color: var(--teal-dark);
  color: #fff;
}

@media (prefers-reduced-motion: reduce) {
  .current,
  .chevron,
  .option {
    transition: none;
  }
}
</style>
