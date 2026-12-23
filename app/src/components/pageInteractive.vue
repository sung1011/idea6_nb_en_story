<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { getStoryAtmosphere } from '@/utils/storyMagic'

const props = defineProps<{
  storyId: string
}>()

const stageEl = ref<HTMLElement | null>(null)
const reducedMotion = ref(false)
const tiltX = ref(0)
const tiltY = ref(0)
const sheenX = ref(50)
const sheenY = ref(50)
const hovering = ref(false)

const atmosphere = computed(() => getStoryAtmosphere(props.storyId))

const tiltStyle = computed(() => {
  if (reducedMotion.value || !hovering.value) {
    return {
      '--tilt-x': '0deg',
      '--tilt-y': '0deg',
      '--sheen-x': '50%',
      '--sheen-y': '50%',
      '--atmo-tint': atmosphere.value.tint,
    }
  }
  return {
    '--tilt-x': `${tiltX.value.toFixed(2)}deg`,
    '--tilt-y': `${tiltY.value.toFixed(2)}deg`,
    '--sheen-x': `${sheenX.value.toFixed(1)}%`,
    '--sheen-y': `${sheenY.value.toFixed(1)}%`,
    '--atmo-tint': atmosphere.value.tint,
  }
})

function onStageMove(event: PointerEvent) {
  if (reducedMotion.value || event.pointerType !== 'mouse') return
  const el = stageEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const nx = (event.clientX - rect.left) / rect.width - 0.5
  const ny = (event.clientY - rect.top) / rect.height - 0.5
  hovering.value = true
  tiltY.value = nx * 2.2
  tiltX.value = -ny * 1.9
  sheenX.value = (nx + 0.5) * 100
  sheenY.value = (ny + 0.5) * 100
}

function onStageLeave() {
  hovering.value = false
  tiltX.value = 0
  tiltY.value = 0
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    reducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }
})
</script>

<template>
  <div
    ref="stageEl"
    class="magic-stage"
    :class="{ 'is-hovering': hovering && !reducedMotion }"
    :style="tiltStyle"
    @pointermove="onStageMove"
    @pointerleave="onStageLeave"
  >
    <div class="tilt-body">
      <slot />

      <!-- Soft paper sheen following pointer on desktop -->
      <div v-if="!reducedMotion" class="paper-sheen" aria-hidden="true" />

      <!-- Lightweight story-matched ambient particles (pure CSS, pointer-events: none) -->
      <div
        v-if="!reducedMotion"
        class="atmosphere-layer"
        :class="`atmo-${atmosphere.kind}`"
        aria-hidden="true"
      >
        <span v-for="n in 8" :key="n" class="atmo-mote" :class="`m-${n}`" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.magic-stage {
  position: relative;
  perspective: 1100px;
}

.tilt-body {
  position: relative;
  border-radius: var(--radius-xl);
  transform: rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg));
  transform-style: preserve-3d;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.paper-sheen {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-xl);
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(
    circle 340px at var(--sheen-x, 50%) var(--sheen-y, 50%),
    rgba(255, 252, 240, 0.2),
    rgba(255, 252, 240, 0) 70%
  );
  transition: opacity 260ms ease;
  z-index: 2;
}

.magic-stage.is-hovering .paper-sheen {
  opacity: 1;
}

.atmosphere-layer {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-xl);
  overflow: hidden;
  pointer-events: none;
  z-index: 2;
}

.atmo-mote {
  position: absolute;
  border-radius: 50%;
  opacity: 0;
  background: var(--atmo-tint, #f7cb59);
}

.atmo-fireflies .atmo-mote,
.atmo-sparkles .atmo-mote {
  width: 8px;
  height: 8px;
  box-shadow: 0 0 10px 2px var(--atmo-tint, #ffe374);
  animation: mote-float 7.5s ease-in-out infinite;
}

.atmo-fireflies .m-1, .atmo-sparkles .m-1 { left: 12%; top: 72%; animation-delay: 0s; }
.atmo-fireflies .m-2, .atmo-sparkles .m-2 { left: 26%; top: 38%; animation-delay: 1.1s; width: 6px; height: 6px; }
.atmo-fireflies .m-3, .atmo-sparkles .m-3 { left: 44%; top: 64%; animation-delay: 2.3s; }
.atmo-fireflies .m-4, .atmo-sparkles .m-4 { left: 62%; top: 28%; animation-delay: 0.7s; width: 7px; height: 7px; }
.atmo-fireflies .m-5, .atmo-sparkles .m-5 { left: 78%; top: 56%; animation-delay: 3.2s; }
.atmo-fireflies .m-6, .atmo-sparkles .m-6 { left: 86%; top: 24%; animation-delay: 1.8s; width: 6px; height: 6px; }
.atmo-fireflies .m-7, .atmo-sparkles .m-7 { left: 34%; top: 82%; animation-delay: 4.1s; width: 5px; height: 5px; }
.atmo-fireflies .m-8, .atmo-sparkles .m-8 { left: 68%; top: 78%; animation-delay: 2.7s; width: 6px; height: 6px; }

.atmo-mist .atmo-mote {
  width: 150px;
  height: 44px;
  border-radius: 999px;
  filter: blur(16px);
  background: rgba(255, 252, 245, 0.36);
  animation: mist-drift 13s ease-in-out infinite;
}

.atmo-mist .m-1 { left: -10%; top: 18%; animation-delay: 0s; }
.atmo-mist .m-2 { left: 25%; top: 66%; animation-delay: 2.4s; width: 190px; }
.atmo-mist .m-3 { left: 55%; top: 26%; animation-delay: 4.8s; }
.atmo-mist .m-4 { left: 72%; top: 72%; animation-delay: 1.5s; width: 160px; }
.atmo-mist .m-5, .atmo-mist .m-6, .atmo-mist .m-7, .atmo-mist .m-8 { display: none; }

.atmo-rain-sun .atmo-mote {
  width: 2px;
  height: 18px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.5);
  transform: rotate(16deg);
  animation: rain-fall 2.8s linear infinite;
}

.atmo-rain-sun .m-1 { left: 14%; top: -10%; animation-delay: 0s; }
.atmo-rain-sun .m-2 { left: 28%; top: -10%; animation-delay: 0.6s; }
.atmo-rain-sun .m-3 { left: 42%; top: -10%; animation-delay: 1.3s; }
.atmo-rain-sun .m-4 { left: 56%; top: -10%; animation-delay: 0.3s; }
.atmo-rain-sun .m-5 { left: 70%; top: -10%; animation-delay: 1.8s; }
.atmo-rain-sun .m-6 { left: 84%; top: -10%; animation-delay: 0.9s; }
.atmo-rain-sun .m-7 { left: 22%; top: -10%; animation-delay: 2.1s; }
.atmo-rain-sun .m-8 { left: 64%; top: -10%; animation-delay: 1.5s; }

.atmo-confetti .atmo-mote,
.atmo-petals .atmo-mote {
  width: 9px;
  height: 6px;
  border-radius: 3px;
  animation: petal-drift 8.5s ease-in-out infinite;
}

.atmo-confetti .m-1, .atmo-petals .m-1 { left: 10%; top: -6%; background: #f2785c; animation-delay: 0s; }
.atmo-confetti .m-2, .atmo-petals .m-2 { left: 24%; top: -6%; background: #f5c34b; animation-delay: 1.4s; }
.atmo-confetti .m-3, .atmo-petals .m-3 { left: 38%; top: -6%; background: #74c4bc; animation-delay: 2.6s; }
.atmo-confetti .m-4, .atmo-petals .m-4 { left: 54%; top: -6%; background: #f08ca8; animation-delay: 0.8s; }
.atmo-confetti .m-5, .atmo-petals .m-5 { left: 68%; top: -6%; background: #9b89dc; animation-delay: 3.5s; }
.atmo-confetti .m-6, .atmo-petals .m-6 { left: 82%; top: -6%; background: #f5c34b; animation-delay: 1.9s; }
.atmo-confetti .m-7, .atmo-petals .m-7 { left: 46%; top: -6%; background: #81c784; animation-delay: 4.4s; }
.atmo-confetti .m-8, .atmo-petals .m-8 { left: 90%; top: -6%; background: #f2785c; animation-delay: 2.9s; }

@keyframes mote-float {
  0%, 100% { opacity: 0; transform: translate(0, 10px) scale(0.75); }
  25%, 70% { opacity: 0.62; }
  50% { transform: translate(12px, -18px) scale(1.1); }
}

@keyframes mist-drift {
  0%, 100% { opacity: 0.12; transform: translateX(-18px); }
  50% { opacity: 0.42; transform: translateX(36px); }
}

@keyframes rain-fall {
  0% { opacity: 0; transform: translate(0, 0) rotate(16deg); }
  15%, 80% { opacity: 0.42; }
  100% { opacity: 0; transform: translate(-34px, 340px) rotate(16deg); }
}

@keyframes petal-drift {
  0% { opacity: 0; transform: translate(0, 0) rotate(0deg); }
  15%, 80% { opacity: 0.56; }
  100% { opacity: 0; transform: translate(28px, 340px) rotate(220deg); }
}

@media (prefers-reduced-motion: reduce) {
  .tilt-body,
  .paper-sheen {
    transition: none;
    transform: none;
  }
}
</style>
