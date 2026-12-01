<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'

const HOLD_MS = 650

type BitKind = 'star' | 'dot'

type Spec = {
  kind: BitKind
  angle: number
  dist: number
  rot: number
  delay: number
  color: string
  size: number
  accent: boolean
}

type Bit = {
  id: number
  kind: BitKind
  tx: string
  ty: string
  rot: string
  delay: string
  color: string
  size: string
  accent: boolean
}

const SPECS: Spec[] = [
  { kind: 'star', angle: -90, dist: 70, rot: -24, delay: 0, color: '#ffd166', size: 16, accent: true },
  { kind: 'dot', angle: -64, dist: 98, rot: 16, delay: 16, color: '#ff6b6b', size: 8, accent: false },
  { kind: 'star', angle: -38, dist: 78, rot: 32, delay: 8, color: '#ff9f1c', size: 13, accent: false },
  { kind: 'dot', angle: -12, dist: 108, rot: -12, delay: 24, color: '#2ec4b6', size: 7, accent: false },
  { kind: 'star', angle: 14, dist: 74, rot: 48, delay: 0, color: '#ffd166', size: 15, accent: false },
  { kind: 'star', angle: 40, dist: 96, rot: -40, delay: 20, color: '#ff9f1c', size: 12, accent: true },
  { kind: 'dot', angle: 66, dist: 84, rot: 18, delay: 12, color: '#ff6b6b', size: 9, accent: false },
  { kind: 'star', angle: 92, dist: 112, rot: 28, delay: 4, color: '#2ec4b6', size: 14, accent: false },
  { kind: 'dot', angle: 118, dist: 76, rot: -20, delay: 28, color: '#ffd166', size: 8, accent: false },
  { kind: 'star', angle: 144, dist: 100, rot: -48, delay: 10, color: '#ff6b6b', size: 13, accent: false },
  { kind: 'star', angle: 168, dist: 68, rot: 22, delay: 0, color: '#ff9f1c', size: 16, accent: true },
  { kind: 'dot', angle: 194, dist: 104, rot: 14, delay: 18, color: '#2ec4b6', size: 7, accent: false },
  { kind: 'star', angle: 220, dist: 82, rot: -30, delay: 6, color: '#ffd166', size: 12, accent: false },
  { kind: 'dot', angle: 250, dist: 94, rot: 26, delay: 22, color: '#ff6b6b', size: 8, accent: false },
]

const bits: Bit[] = SPECS.map((spec, id) => {
  const rad = (spec.angle * Math.PI) / 180
  return {
    id,
    kind: spec.kind,
    tx: `${(Math.cos(rad) * spec.dist).toFixed(1)}px`,
    ty: `${(Math.sin(rad) * spec.dist).toFixed(1)}px`,
    rot: `${spec.rot}deg`,
    delay: `${spec.delay}ms`,
    color: spec.color,
    size: `${spec.size}px`,
    accent: spec.accent,
  }
})

const props = withDefaults(
  defineProps<{
    tick: number
    text: string
    show?: boolean
  }>(),
  { show: true },
)

const alive = ref(false)
let hideTimer: ReturnType<typeof setTimeout> | null = null
let playGen = 0

function clearHide() {
  if (!hideTimer) return
  clearTimeout(hideTimer)
  hideTimer = null
}

function hide() {
  playGen += 1
  clearHide()
  alive.value = false
}

function play() {
  clearHide()
  const gen = ++playGen
  if (props.tick <= 0 || !props.text || !props.show) {
    alive.value = false
    return
  }
  alive.value = false
  requestAnimationFrame(() => {
    if (gen !== playGen) return
    if (props.tick <= 0 || !props.text || !props.show) return
    alive.value = true
    hideTimer = setTimeout(() => {
      if (gen !== playGen) return
      alive.value = false
      hideTimer = null
    }, HOLD_MS)
  })
}

function bitStyle(bit: Bit) {
  return {
    '--tx': bit.tx,
    '--ty': bit.ty,
    '--rot': bit.rot,
    '--delay': bit.delay,
    '--color': bit.color,
    '--size': bit.size,
  }
}

watch(() => props.tick, play)
watch(
  () => props.show,
  (visible) => {
    if (!visible) hide()
  },
)

onUnmounted(clearHide)
</script>

<template>
  <div v-if="alive && show && text" :key="tick" class="burst">
    <div class="fx" aria-hidden="true">
      <span class="ring"></span>
      <span
        v-for="bit in bits"
        :key="bit.id"
        class="bit"
        :class="[bit.kind, { accent: bit.accent }]"
        :style="bitStyle(bit)"
      >
        <svg v-if="bit.kind === 'star'" viewBox="0 0 24 24">
          <path
            fill="currentColor"
            d="M12 1.8 14.9 8.2 21.8 8.9 16.6 13.7 18.2 20.6 12 17.1 5.8 20.6 7.4 13.7 2.2 8.9 9.1 8.2Z"
          />
        </svg>
      </span>
    </div>
    <p class="pill" role="status">{{ text }}</p>
  </div>
</template>

<style scoped>
.burst,
.burst * {
  pointer-events: none;
}

.burst {
  position: absolute;
  inset: 0;
  z-index: 8;
  overflow: hidden;
}

.fx {
  position: absolute;
  inset: 0;
}

.ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 86px;
  height: 86px;
  border: 4px solid rgba(255, 209, 102, 0.95);
  border-radius: 50%;
  box-shadow:
    0 0 0 6px rgba(255, 159, 28, 0.2),
    0 0 18px rgba(255, 209, 102, 0.7);
  animation: burst-ring 550ms ease-out both;
}

.bit {
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--size);
  height: var(--size);
  color: var(--color);
  opacity: 0;
  animation: burst-fly 640ms ease-out var(--delay) forwards;
}

.bit.dot {
  border-radius: 50%;
  background: var(--color);
}

.bit svg {
  display: block;
  width: 100%;
  height: 100%;
}

.pill {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  margin: 0;
  padding: 8px 18px;
  border: 3px solid #ff9f1c;
  border-radius: 999px;
  background: rgba(255, 253, 247, 0.96);
  color: #1f8a80;
  font-weight: 800;
  font-size: clamp(1.08rem, 3.2vw, 1.45rem);
  line-height: 1.2;
  white-space: nowrap;
  box-shadow:
    0 8px 18px rgba(107, 63, 31, 0.16),
    0 2px 0 rgba(255, 209, 102, 0.45);
  animation: burst-pill 520ms ease-out both;
}

@keyframes burst-fly {
  0% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(0.35) rotate(0deg);
  }
  72% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(calc(-50% + var(--tx)), calc(-50% + var(--ty))) scale(1) rotate(var(--rot));
  }
}

@keyframes burst-ring {
  0% {
    opacity: 0.95;
    transform: translate(-50%, -50%) scale(0.3);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(2.75);
  }
}

@keyframes burst-pill {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.6);
  }
  58% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1.12);
  }
  100% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .bit {
    animation: none;
    opacity: 0;
  }

  .bit.accent {
    opacity: 0.92;
    transform: translate(calc(-50% + var(--tx) * 0.34), calc(-50% + var(--ty) * 0.34)) rotate(var(--rot));
  }

  .ring {
    animation: none;
    opacity: 0.75;
    transform: translate(-50%, -50%) scale(1.12);
  }

  .pill {
    animation: none;
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}
</style>
