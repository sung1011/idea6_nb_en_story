<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { isAuthorMode } from '@/composables/useInteractiveMode'
import type { DragPropItem, PageInteraction, SceneHotspot } from '@/types/storyInteraction'
import { mediaUrl } from '@/utils/mediaUrl'

const props = defineProps<{
  interaction: PageInteraction | null
  beatSolved: boolean
  activeBubbleHotspotId: string
  selectedPropId: string
  hoveringTarget: boolean
  tapCount: number
  isDiscovered: (id: string) => boolean
}>()

const emit = defineEmits<{
  tapHotspot: [hotspot: SceneHotspot, idx: number]
  tapTarget: []
  mountEl: [el: HTMLElement | null]
}>()

const rootRef = ref<HTMLElement | null>(null)
const authorMode = isAuthorMode()
const authorCoord = ref<string>('')

const hotspots = computed(() => props.interaction?.hotspots ?? [])
const beat = computed(() => props.interaction?.beat ?? null)

const hasTargetRing = computed(() => {
  const b = beat.value
  return Boolean(b && (b.type === 'prop-drag' || b.type === 'magic-taps'))
})

const targetStyle = computed(() => {
  const b = beat.value
  if (!b || (b.type !== 'prop-drag' && b.type !== 'magic-taps')) return {}
  const r = b.targetR ?? 12
  return {
    left: `${b.targetX}%`,
    top: `${b.targetY}%`,
    width: `${r * 2}%`,
  }
})

const solvedProp = computed<DragPropItem | null>(() => {
  const b = beat.value
  if (!b || b.type !== 'prop-drag' || !props.beatSolved) return null
  return b.props.find((p) => p.correct) ?? null
})

function hotspotStyle(h: SceneHotspot) {
  const r = h.r ?? 10
  return {
    left: `${h.x}%`,
    top: `${h.y}%`,
    width: `${Math.max(13, r * 1.65)}%`,
  }
}

function bubbleAlignClass(h: SceneHotspot) {
  return {
    'align-left': h.x < 24,
    'align-right': h.x > 76,
    'place-below': h.y < 28,
  }
}

function onAuthorClick(event: MouseEvent) {
  if (!authorMode || !rootRef.value) return
  const rect = rootRef.value.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const x = Math.round(((event.clientX - rect.left) / rect.width) * 100)
  const y = Math.round(((event.clientY - rect.top) / rect.height) * 100)
  const snippet = `{ "x": ${x}, "y": ${y}, "r": 11 }`
  authorCoord.value = `x: ${x}, y: ${y}`
  void navigator.clipboard?.writeText(snippet).catch(() => {})
}

onMounted(() => {
  emit('mountEl', rootRef.value)
})

onUnmounted(() => {
  emit('mountEl', null)
})
</script>

<template>
  <div
    ref="rootRef"
    class="art-overlay"
    :class="{ 'author-on': authorMode }"
    data-story-interactive
    @click="onAuthorClick"
  >
    <div v-if="authorMode" class="author-pill">
      📍 {{ authorCoord ? `${authorCoord} (copied)` : 'Tap picture to copy (x, y)' }}
    </div>

    <button
      v-for="(spot, idx) in hotspots"
      :key="spot.id"
      type="button"
      class="hotspot"
      :class="{
        found: isDiscovered(spot.id),
        speaking: activeBubbleHotspotId === spot.id,
      }"
      :style="hotspotStyle(spot)"
      :aria-label="`Discover ${spot.label}`"
      @click.stop="emit('tapHotspot', spot, idx)"
    >
      <span class="spark-badge" aria-hidden="true">
        {{ isDiscovered(spot.id) ? '★' : '✦' }}
      </span>
      <span
        v-if="activeBubbleHotspotId === spot.id"
        class="spot-bubble"
        :class="bubbleAlignClass(spot)"
      >
        <strong class="spot-word">{{ spot.label }}</strong>
        <span v-if="spot.line" class="spot-line">{{ spot.line }}</span>
      </span>
    </button>

    <button
      v-if="hasTargetRing && beat"
      type="button"
      class="target-ring"
      :class="{
        hover: hoveringTarget,
        armed: Boolean(selectedPropId) && !beatSolved,
        solved: beatSolved,
        'is-taps': beat.type === 'magic-taps',
      }"
      :style="targetStyle"
      :aria-label="
        beat.type === 'magic-taps'
          ? `Tap target (${tapCount} of ${beat.taps})`
          : beat.type === 'prop-drag'
            ? beat.targetLabel || 'Drop prop here'
            : 'Story target'
      "
      @click.stop="emit('tapTarget')"
    >
      <span class="ring-halo" aria-hidden="true" />
      <template v-if="beat.type === 'prop-drag'">
        <span v-if="solvedProp" class="snapped-prop">
          <img :src="mediaUrl(solvedProp.image)" :alt="solvedProp.label" draggable="false" />
          <span class="snapped-check" aria-hidden="true">✓</span>
        </span>
        <span v-else class="ring-prompt">
          {{ selectedPropId ? 'Tap here!' : '✦' }}
        </span>
      </template>

      <template v-else-if="beat.type === 'magic-taps'">
        <span v-if="beatSolved" class="taps-done-pill">★ {{ beat.taps }}/{{ beat.taps }}</span>
        <span v-else class="taps-meter">
          <span class="tap-hand" aria-hidden="true">👆</span>
          <span class="tap-num">{{ tapCount }}/{{ beat.taps }}</span>
        </span>
      </template>
    </button>
  </div>
</template>

<style scoped>
.art-overlay {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
}

.art-overlay.author-on {
  pointer-events: auto;
  cursor: crosshair;
}

.author-pill {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 12;
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(34, 48, 44, 0.9);
  color: #fff8e6;
  font-size: 0.78rem;
  font-weight: 800;
  pointer-events: none;
}

.hotspot {
  position: absolute;
  transform: translate(-50%, -50%);
  aspect-ratio: 1;
  min-width: 42px;
  min-height: 42px;
  border-radius: 999px;
  border: 2px dashed rgba(255, 241, 188, 0.85);
  background: radial-gradient(circle, rgba(255, 236, 160, 0.28) 0%, rgba(255, 236, 160, 0) 72%);
  pointer-events: auto;
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  transition: transform 150ms ease, border-color 150ms ease, background 150ms ease;
  animation: spot-breathe 2.6s ease-in-out infinite;
}

.hotspot:hover,
.hotspot:focus-visible {
  transform: translate(-50%, -50%) scale(1.06);
  border-color: #ffe07d;
  outline: none;
}

.hotspot.found {
  border-style: solid;
  border-color: rgba(126, 200, 192, 0.85);
  background: radial-gradient(circle, rgba(126, 200, 192, 0.2) 0%, transparent 70%);
  animation: none;
}

.hotspot.speaking {
  z-index: 10;
  border-style: solid;
  border-color: #ffb84d;
  box-shadow: 0 0 0 5px rgba(255, 196, 86, 0.34);
}

.spark-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  border: 2px solid #2b3c38;
  background: linear-gradient(180deg, #fff6cf 0%, #ffd66b 100%);
  color: #5b3b09;
  font-size: 0.76rem;
  font-weight: 900;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.26);
}

.hotspot.found .spark-badge {
  background: linear-gradient(180deg, #e7fbf6 0%, #9de2d6 100%);
  color: #1c4c45;
}

.spot-bubble {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  min-width: 118px;
  max-width: 210px;
  padding: 6px 11px;
  border-radius: 14px;
  border: 2.5px solid #2b3c38;
  background: linear-gradient(180deg, #fffefb 0%, #fbf0d8 100%);
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.24);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  text-align: center;
  white-space: normal;
  pointer-events: none;
  animation: bubble-pop 180ms cubic-bezier(0.2, 1.3, 0.4, 1);
}

.spot-bubble.align-left {
  left: 0;
  transform: none;
}

.spot-bubble.align-right {
  left: auto;
  right: 0;
  transform: none;
}

.spot-bubble.place-below {
  bottom: auto;
  top: calc(100% + 8px);
}

.spot-word {
  color: var(--coral-dark, #c44a2d);
  font-size: 0.9rem;
  font-weight: 900;
  line-height: 1.15;
}

.spot-line {
  color: #3a4a46;
  font-size: 0.76rem;
  font-weight: 700;
  line-height: 1.22;
}

.target-ring {
  position: absolute;
  z-index: 8;
  transform: translate(-50%, -50%);
  aspect-ratio: 1;
  min-width: 58px;
  min-height: 58px;
  border-radius: 999px;
  border: none;
  background: transparent;
  pointer-events: auto;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.ring-halo {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  border: 3.5px dashed #ffd15c;
  background: radial-gradient(circle, rgba(255, 226, 122, 0.36) 0%, rgba(255, 212, 92, 0.08) 72%);
  box-shadow:
    0 0 0 4px rgba(43, 60, 56, 0.24),
    inset 0 0 14px rgba(255, 245, 196, 0.65);
  pointer-events: none;
  transition: transform 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
  animation: ring-pulse 1.6s ease-in-out infinite;
}

.target-ring.hover .ring-halo,
.target-ring.armed .ring-halo {
  border-color: #7ee2c8;
  background: radial-gradient(circle, rgba(126, 226, 200, 0.45) 0%, rgba(255, 232, 138, 0.16) 76%);
  box-shadow: 0 0 0 6px rgba(126, 226, 200, 0.38);
}

.target-ring.solved .ring-halo {
  border-style: solid;
  border-color: #62c6b7;
  background: radial-gradient(circle, rgba(255, 250, 228, 0.88) 0%, rgba(162, 232, 219, 0.35) 100%);
  animation: none;
}

.ring-prompt {
  position: relative;
  z-index: 1;
  padding: 3px 9px;
  border-radius: 999px;
  border: 2px solid #2b3c38;
  background: #fff8df;
  color: #5f3d08;
  font-size: 0.76rem;
  font-weight: 900;
  white-space: nowrap;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.22);
}

.snapped-prop {
  position: relative;
  z-index: 1;
  width: 78%;
  height: 78%;
  border-radius: 999px;
  border: 2.5px solid #2b3c38;
  background: #f7efe0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.24);
  animation: bubble-pop 240ms cubic-bezier(0.2, 1.4, 0.4, 1);
}

.snapped-prop img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.snapped-check {
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 2px solid #2b3c38;
  background: #77d4c4;
  color: #163d37;
  font-size: 0.72rem;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
}

.taps-meter,
.taps-done-pill {
  position: relative;
  z-index: 1;
  padding: 4px 10px;
  border-radius: 999px;
  border: 2px solid #2b3c38;
  background: linear-gradient(180deg, #fff9e5 0%, #ffd978 100%);
  color: #4f3307;
  font-size: 0.8rem;
  font-weight: 900;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.24);
}

.taps-done-pill {
  background: linear-gradient(180deg, #e7fbf6 0%, #8cdbd0 100%);
  color: #17443d;
}

@keyframes spot-breathe {
  0%,
  100% {
    opacity: 0.82;
  }
  50% {
    opacity: 1;
  }
}

@keyframes ring-pulse {
  0%,
  100% {
    transform: scale(0.96);
  }
  50% {
    transform: scale(1.05);
  }
}

@keyframes bubble-pop {
  0% {
    opacity: 0;
    scale: 0.84;
  }
  100% {
    opacity: 1;
    scale: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hotspot,
  .ring-halo,
  .spot-bubble,
  .snapped-prop {
    animation: none;
  }
}
</style>
