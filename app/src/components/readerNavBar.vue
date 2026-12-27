<script setup lang="ts">
defineProps<{
  onSummary: boolean
  pageIndex: number
  pageCount: number
  prevEnabled: boolean
  nextEnabled: boolean
  nextPageLoading: boolean
  questDone: boolean
}>()

const emit = defineEmits<{
  holdStart: [event: PointerEvent, kind: 'prev' | 'next']
  holdClear: []
  navClick: [event: MouseEvent, kind: 'prev' | 'next']
}>()
</script>

<template>
  <nav class="nav" aria-label="Page navigation">
    <button
      type="button"
      class="prev"
      :disabled="!prevEnabled"
      title="Hold to jump to first page"
      aria-label="Previous page. Hold to jump to first page"
      @pointerdown="emit('holdStart', $event, 'prev')"
      @pointerup="emit('holdClear')"
      @pointercancel="emit('holdClear')"
      @pointerleave="emit('holdClear')"
      @click="emit('navClick', $event, 'prev')"
    >
      ← Prev
    </button>
    <div
      v-if="!onSummary"
      class="count-pill"
      :style="{ '--pct': `${Math.round((pageIndex / Math.max(1, pageCount)) * 100)}%` }"
    >
      <p class="count">{{ pageIndex }} / {{ pageCount }}</p>
      <span class="count-bar" aria-hidden="true"><span class="count-fill" /></span>
    </div>
    <div v-else class="count-pill summary-pill">
      <p class="count">★ Summary</p>
    </div>
    <button
      type="button"
      class="next"
      :class="{
        loading: nextPageLoading,
        'quest-done': questDone && nextEnabled,
      }"
      :disabled="!nextEnabled"
      :aria-busy="nextPageLoading ? true : undefined"
      title="Hold to jump to last page"
      aria-label="Next page. Hold to jump to last page"
      @pointerdown="emit('holdStart', $event, 'next')"
      @pointerup="emit('holdClear')"
      @pointercancel="emit('holdClear')"
      @pointerleave="emit('holdClear')"
      @click="emit('navClick', $event, 'next')"
    >
      Next →
    </button>
  </nav>
</template>

<style scoped>
.nav {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  padding: 14px 0 4px;
}

.nav button {
  min-height: 56px;
  min-width: 124px;
  border: 3px solid var(--outline);
  border-radius: 20px;
  padding: 12px 18px;
  font-size: 1.08rem;
  font-weight: 800;
  transition: transform 90ms ease, box-shadow 90ms ease, opacity 0.2s ease, filter 0.2s ease;
}

.nav .prev {
  justify-self: start;
  background: linear-gradient(180deg, #fffdf8 0%, #efe2c6 100%);
  color: var(--ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 4px 0 var(--outline);
}

.nav .next {
  justify-self: end;
  background: linear-gradient(180deg, #27a497 0%, var(--teal) 55%, var(--teal-dark) 100%);
  color: #fff;
  text-shadow: 0 1px 0 rgba(10, 56, 51, 0.4);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.35),
    0 4px 0 var(--outline);
}

.nav button:active:not(:disabled) {
  transform: translateY(3px);
  box-shadow: 0 1px 0 var(--outline);
}

.nav button:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  box-shadow: none;
}

.nav .next.loading {
  opacity: 0.55;
  filter: saturate(0.7);
}

.nav .next.quest-done {
  animation: next-glow 1.3s ease-in-out infinite;
}

@keyframes next-glow {
  0%,
  100% {
    box-shadow:
      0 0 0 3px rgba(255, 206, 92, 0.45),
      inset 0 1px 0 rgba(255, 255, 255, 0.4),
      0 4px 0 var(--outline);
  }
  50% {
    box-shadow:
      0 0 0 6px rgba(255, 206, 92, 0.72),
      inset 0 1px 0 rgba(255, 255, 255, 0.4),
      0 4px 0 var(--outline);
  }
}

.count-pill {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  min-width: 96px;
  padding: 7px 14px 8px;
  border-radius: 999px;
  background: var(--cream);
  border: 2px solid rgba(43, 60, 56, 0.2);
  box-shadow: inset 0 1px 2px rgba(43, 60, 56, 0.08);
}

.summary-pill {
  padding: 8px 16px;
  background: var(--gold-light);
  border-color: rgba(156, 100, 18, 0.35);
}

.summary-pill .count {
  color: var(--gold-dark);
}

.count {
  margin: 0;
  font-weight: 800;
  font-size: 0.98rem;
  line-height: 1;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.count-bar {
  display: block;
  width: 64px;
  height: 5px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.12);
  overflow: hidden;
}

.count-fill {
  display: block;
  height: 100%;
  width: var(--pct, 5%);
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal) 0%, #37b7a9 100%);
  transition: width 220ms ease;
}

@media (max-width: 720px) {
  .nav button {
    min-width: 0;
    width: 100%;
    min-height: 54px;
    padding: 10px 12px;
    font-size: 1rem;
  }

  .count-pill {
    min-width: 82px;
    padding: 6px 10px 7px;
  }

  .count-bar {
    width: 50px;
  }
}

@media (min-width: 768px) {
  .nav button {
    min-height: 62px;
    min-width: 148px;
    font-size: 1.15rem;
  }
}
</style>
