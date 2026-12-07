<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { playWinFanfare } from '@/utils/correctChime'
import { pickPraiseLine } from '@/utils/praiseLine'

const props = withDefaults(
  defineProps<{
    sub?: string
    stars?: number
    maxStars?: number
    count?: string
  }>(),
  {
    sub: '',
    maxStars: 3,
    count: '',
  },
)

const emit = defineEmits<{
  'play-again': []
  back: []
}>()

const title = pickPraiseLine()
const showStars = computed(() => typeof props.stars === 'number' && props.maxStars > 0)
const starSlots = computed(() => Array.from({ length: props.maxStars }, (_, index) => index + 1))

onMounted(() => {
  playWinFanfare()
})
</script>

<template>
  <div class="win" role="dialog" aria-modal="true" aria-label="Game complete">
    <div class="banner">
      <p v-if="showStars" class="stars" :aria-label="`${stars} of ${maxStars} stars`">
        <span
          v-for="n in starSlots"
          :key="n"
          class="star"
          :class="{ on: n <= (stars ?? 0) }"
          :style="{ '--i': n }"
          aria-hidden="true"
        >
          ★
        </span>
      </p>
      <p v-else-if="count" class="count">{{ count }}</p>
      <p class="title">{{ title }}</p>
      <p v-if="sub" class="sub">{{ sub }}</p>
      <div class="actions">
        <button type="button" class="primary tap" @click="emit('play-again')">Play again</button>
        <button type="button" class="ghost tap" @click="emit('back')">Back to Games</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.win {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 9% 14px 16px;
  background: rgba(12, 24, 22, 0.42);
  backdrop-filter: blur(2px);
  border-radius: inherit;
  pointer-events: auto;
}

.banner {
  width: min(92%, 440px);
  text-align: center;
  padding: 18px 20px 20px;
  border: 3px solid var(--outline);
  border-radius: 26px;
  background: linear-gradient(180deg, #fffef9 0%, #fdf2da 100%);
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.92),
    0 6px 0 var(--outline),
    0 22px 44px rgba(12, 24, 22, 0.34);
  animation: banner-in 0.42s ease both;
}

.stars {
  display: flex;
  justify-content: center;
  gap: 6px;
  margin: 0 0 6px;
  line-height: 1;
}

.star {
  font-size: 1.5rem;
  color: #d7d0c4;
}

.star.on {
  color: #f4b740;
  text-shadow: 0 2px 0 rgba(140, 84, 12, 0.28);
  animation: star-pop 0.55s ease both;
  animation-delay: calc(var(--i) * 0.08s);
}

.count {
  display: inline-block;
  margin: 0 0 6px;
  padding: 3px 12px;
  border-radius: 999px;
  background: var(--gold-light);
  border: 1.5px solid rgba(156, 100, 18, 0.28);
  color: var(--gold-dark);
  font-weight: 800;
  font-size: 0.88rem;
}

.title {
  margin: 0;
  font-size: clamp(1.5rem, 4.2vw, 1.9rem);
  font-weight: 800;
  color: var(--teal-dark);
  line-height: 1.15;
}

.sub {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 0.96rem;
  font-weight: 600;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  margin-top: 16px;
}

.primary,
.ghost {
  min-height: 46px;
  min-width: 138px;
  padding: 0 18px;
  border: 2.5px solid var(--outline);
  border-radius: 999px;
  font: inherit;
  font-weight: 800;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.4),
    0 3px 0 var(--outline);
}

.primary {
  background: linear-gradient(180deg, #27a497 0%, var(--teal) 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(10, 56, 51, 0.35);
}

.ghost {
  background: linear-gradient(180deg, #ffffff 0%, #f1e5ca 100%);
  color: var(--ink);
}

.tap {
  touch-action: manipulation;
}

.primary:active,
.ghost:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

@keyframes banner-in {
  0% {
    opacity: 0;
    transform: translateY(-10px) scale(0.96);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes star-pop {
  0% {
    transform: scale(0.7);
  }
  45% {
    transform: scale(1.22);
  }
  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .banner,
  .star.on {
    animation: none;
  }
}
</style>
