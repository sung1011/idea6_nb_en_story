<script setup lang="ts">
import { computed } from 'vue'
import type {
  ChoiceOption,
  DragPropItem,
  MagicSpellTile,
  StoryBeat,
} from '@/types/storyInteraction'
import { mediaUrl } from '@/utils/mediaUrl'

const props = defineProps<{
  beat: StoryBeat
  solved: boolean
  reaction: string
  pickedOptionId: string
  shakingId: string
  selectedPropId: string
  draggingProp: { prop: DragPropItem; x: number; y: number } | null
  tapCount: number
  spellData: { slots: string[]; tiles: MagicSpellTile[] } | null
  spellPlaced: MagicSpellTile[]
}>()

const emit = defineEmits<{
  pickChoice: [option: ChoiceOption]
  selectProp: [prop: DragPropItem]
  propDragMove: [prop: DragPropItem, clientX: number, clientY: number]
  propDragEnd: [prop: DragPropItem, clientX: number, clientY: number]
  tapTarget: []
  tapSpellTile: [tile: MagicSpellTile]
}>()

const DRAG_THRESHOLD_PX = 8
let activeDrag: {
  id: number
  prop: DragPropItem
  startX: number
  startY: number
  moved: boolean
} | null = null

const placedSpellIds = computed(() => new Set(props.spellPlaced.map((t) => t.id)))

const headerBadge = computed(() => {
  switch (props.beat.type) {
    case 'prop-drag':
      return '✨ Help in Scene · 拖动道具'
    case 'magic-taps':
      return '✨ Rhythm Action · 互动节拍'
    case 'magic-spell':
      return '✨ Phonics Lock · 拼读解锁'
    default:
      return props.beat.anyValid
        ? '✨ Your Pick · 趣味二选一'
        : '✨ Story Choice · 剧情互动'
  }
})

function onPropPointerDown(prop: DragPropItem, event: PointerEvent) {
  if (props.solved) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  const el = event.currentTarget as HTMLElement | null
  el?.setPointerCapture?.(event.pointerId)
  activeDrag = {
    id: event.pointerId,
    prop,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
  }
}

function onPropPointerMove(event: PointerEvent) {
  if (!activeDrag || activeDrag.id !== event.pointerId) return
  const dx = event.clientX - activeDrag.startX
  const dy = event.clientY - activeDrag.startY
  if (!activeDrag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
    activeDrag.moved = true
  }
  if (activeDrag.moved) {
    emit('propDragMove', activeDrag.prop, event.clientX, event.clientY)
  }
}

function onPropPointerUp(event: PointerEvent) {
  if (!activeDrag || activeDrag.id !== event.pointerId) return
  const current = activeDrag
  activeDrag = null
  if (current.moved) {
    emit('propDragEnd', current.prop, event.clientX, event.clientY)
  } else {
    emit('selectProp', current.prop)
  }
}

function onPropPointerCancel(event: PointerEvent) {
  if (!activeDrag || activeDrag.id !== event.pointerId) return
  const current = activeDrag
  activeDrag = null
  if (current.moved) {
    emit('propDragEnd', current.prop, -9999, -9999)
  }
}
</script>

<template>
  <section
    class="beat-card"
    :class="{ solved }"
    data-story-interactive
    aria-label="Story interaction"
  >
    <div class="beat-head">
      <span class="beat-tag">{{ headerBadge }}</span>
      <span v-if="solved" class="done-badge">✓ Great job!</span>
    </div>

    <p class="beat-prompt">
      <span>{{ beat.prompt }}</span>
      <span v-if="beat.promptZh" class="beat-zh">{{ beat.promptZh }}</span>
    </p>

    <!-- 1. Story Choice / Convergent Micro-Branch -->
    <div v-if="beat.type === 'choice'" class="choice-grid">
      <button
        v-for="opt in beat.options"
        :key="opt.id"
        type="button"
        class="choice-btn tap"
        :class="{
          picked: pickedOptionId === opt.id,
          shake: shakingId === opt.id,
        }"
        @click="emit('pickChoice', opt)"
      >
        <span v-if="opt.image" class="choice-art">
          <img :src="mediaUrl(opt.image)" :alt="opt.label" draggable="false" />
        </span>
        <span class="choice-label">{{ opt.label }}</span>
        <span v-if="pickedOptionId === opt.id && solved" class="choice-check" aria-hidden="true">✓</span>
      </button>
    </div>

    <!-- 2. Soft-Clay Prop-to-Scene Drag (plus Tap-to-Place fallback) -->
    <div v-else-if="beat.type === 'prop-drag'" class="prop-tray">
      <button
        v-for="prop in beat.props"
        :key="prop.id"
        type="button"
        class="prop-coin"
        :class="{
          selected: selectedPropId === prop.id && !solved,
          used: solved && Boolean(prop.correct),
          shake: shakingId === prop.id,
        }"
        :disabled="solved"
        @pointerdown="onPropPointerDown(prop, $event)"
        @pointermove="onPropPointerMove"
        @pointerup="onPropPointerUp"
        @pointercancel="onPropPointerCancel"
        @keydown.enter.prevent="emit('selectProp', prop)"
        @keydown.space.prevent="emit('selectProp', prop)"
      >
        <span class="coin-art">
          <img :src="mediaUrl(prop.image)" :alt="prop.label" draggable="false" />
        </span>
        <span class="coin-label">{{ prop.label }}</span>
      </button>
    </div>

    <!-- 3. Climax Rhythm Taps -->
    <div v-else-if="beat.type === 'magic-taps'" class="taps-row">
      <div class="taps-stars" aria-hidden="true">
        <span
          v-for="n in beat.taps"
          :key="n"
          class="tap-star"
          :class="{ lit: n <= tapCount || solved }"
        >★</span>
      </div>
      <button
        type="button"
        class="magic-tap-btn tap"
        :disabled="solved"
        @click="emit('tapTarget')"
      >
        {{ solved ? '★ Done!' : `${beat.actionLabel || 'Tap!'} (${tapCount}/${beat.taps})` }}
      </button>
    </div>

    <!-- 4. Inline Phonics Magic Lock -->
    <div v-else-if="beat.type === 'magic-spell' && spellData" class="spell-box">
      <div class="spell-slots">
        <span
          v-for="(_s, idx) in spellData.slots"
          :key="`${beat.id}-slot-${idx}`"
          class="spell-slot"
          :class="{
            filled: idx < spellPlaced.length,
            active: idx === spellPlaced.length && !solved,
          }"
        >
          {{ spellPlaced[idx]?.grapheme || '•' }}
        </span>
      </div>
      <div class="spell-tiles">
        <button
          v-for="(tile, idx) in spellData.tiles"
          :key="tile.id"
          type="button"
          class="spell-tile tap"
          :class="[
            `tone-${idx % 4}`,
            {
              used: placedSpellIds.has(tile.id),
              shake: shakingId === tile.id,
            },
          ]"
          :disabled="placedSpellIds.has(tile.id) || solved"
          @click="emit('tapSpellTile', tile)"
        >
          {{ tile.grapheme }}
        </button>
      </div>
    </div>

    <p v-if="solved && reaction" class="reaction-line">
      💬 {{ reaction }}
    </p>

    <Teleport to="body">
      <div
        v-if="draggingProp"
        class="drag-ghost"
        :style="{
          left: `${draggingProp.x}px`,
          top: `${draggingProp.y}px`,
        }"
        aria-hidden="true"
      >
        <img :src="mediaUrl(draggingProp.prop.image)" alt="" draggable="false" />
        <span>{{ draggingProp.prop.label }}</span>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.beat-card {
  margin-top: 10px;
  padding: 11px 13px;
  border-radius: 20px;
  border: 2.5px solid var(--outline, #2b3c38);
  background: linear-gradient(180deg, #fffdf8 0%, #f9efd8 100%);
  box-shadow: 0 4px 0 rgba(43, 60, 56, 0.16);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.beat-card.solved {
  border-color: #4ea598;
  background: linear-gradient(180deg, #f7fffc 0%, #e7f8f3 100%);
}

.beat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.beat-tag {
  font-size: 0.78rem;
  font-weight: 900;
  color: #7c4d12;
  letter-spacing: 0.01em;
}

.done-badge {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1.5px solid #2b3c38;
  background: #8ee0d2;
  color: #153e38;
  font-size: 0.74rem;
  font-weight: 900;
}

.beat-prompt {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 800;
  color: var(--ink, #243330);
  line-height: 1.32;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.beat-zh {
  font-size: 0.82rem;
  font-weight: 700;
  color: #6b756f;
}

.choice-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.choice-btn {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  border-radius: 16px;
  border: 2.5px solid var(--outline, #2b3c38);
  background: #fffefb;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.16);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: transform 120ms ease, background 120ms ease, border-color 120ms ease;
}

.choice-btn.picked {
  border-color: #3f9c8e;
  background: #dff8f2;
}

.choice-art {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  border: 2px solid rgba(43, 60, 56, 0.18);
  background: #f7efe0;
  overflow: hidden;
}

.choice-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.choice-label {
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--ink, #243330);
  line-height: 1.2;
}

.choice-check {
  margin-left: auto;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 2px solid #2b3c38;
  background: #77d4c4;
  color: #153c36;
  font-size: 0.75rem;
  font-weight: 900;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.prop-tray {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.prop-coin {
  flex: 1 1 82px;
  max-width: 124px;
  padding: 6px 8px;
  border-radius: 16px;
  border: 2.5px solid var(--outline, #2b3c38);
  background: #fffefb;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.18);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font: inherit;
  cursor: grab;
  touch-action: none;
  user-select: none;
  transition: transform 120ms ease, box-shadow 120ms ease, border-color 120ms ease;
}

.prop-coin:active {
  cursor: grabbing;
}

.prop-coin.selected {
  border-color: var(--coral, #e46b4f);
  background: #fff1eb;
  transform: translateY(-2px);
  box-shadow: 0 0 0 3px rgba(228, 107, 79, 0.25);
}

.prop-coin.used {
  opacity: 0.55;
  cursor: default;
}

.coin-art {
  width: 46px;
  height: 46px;
  border-radius: 999px;
  border: 2px solid rgba(43, 60, 56, 0.2);
  background: #f7efe0;
  overflow: hidden;
}

.coin-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.coin-label {
  font-size: 0.85rem;
  font-weight: 900;
  color: var(--coral-dark, #b84429);
}

.taps-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.taps-stars {
  display: flex;
  gap: 6px;
}

.tap-star {
  font-size: 1.35rem;
  color: #d9ceb8;
  transition: transform 150ms ease, color 150ms ease;
}

.tap-star.lit {
  color: #f4b328;
  transform: scale(1.14);
}

.magic-tap-btn {
  padding: 7px 16px;
  border-radius: 999px;
  border: 2.5px solid var(--outline, #2b3c38);
  background: linear-gradient(180deg, #ffe28a 0%, #f6bc41 100%);
  color: #492e04;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 900;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.2);
  cursor: pointer;
}

.magic-tap-btn:disabled {
  background: #cdeee7;
  color: #1f4c45;
  cursor: default;
}

.spell-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.spell-slots {
  display: flex;
  gap: 6px;
}

.spell-slot {
  min-width: 36px;
  height: 36px;
  padding: 0 8px;
  border-radius: 11px;
  border: 2px dashed #b99f78;
  background: rgba(255, 255, 255, 0.8);
  color: #8c7a61;
  font-size: 0.98rem;
  font-weight: 900;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.spell-slot.active {
  border-color: var(--coral, #e46b4f);
  background: #fff;
}

.spell-slot.filled {
  border-style: solid;
  border-color: #2b3c38;
  background: #fff6dc;
  color: #243330;
}

.spell-tiles {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.spell-tile {
  min-width: 40px;
  height: 38px;
  padding: 0 10px;
  border-radius: 12px;
  border: 2.5px solid #2b3c38;
  font: inherit;
  font-size: 0.98rem;
  font-weight: 900;
  color: #243330;
  box-shadow: 0 3px 0 rgba(43, 60, 56, 0.22);
  cursor: pointer;
}

.spell-tile.tone-0 {
  background: #ffe39b;
}

.spell-tile.tone-1 {
  background: #b8efe3;
}

.spell-tile.tone-2 {
  background: #ffd4c4;
}

.spell-tile.tone-3 {
  background: #dce7ff;
}

.spell-tile.used {
  opacity: 0.32;
  box-shadow: none;
  cursor: default;
}

.reaction-line {
  margin: 0;
  padding: 6px 10px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.85);
  border: 1.5px solid rgba(78, 165, 152, 0.45);
  color: #1c4c44;
  font-size: 0.86rem;
  font-weight: 800;
}

.drag-ghost {
  position: fixed;
  z-index: 9999;
  transform: translate(-50%, -58%) rotate(-4deg) scale(1.06);
  pointer-events: none;
  padding: 6px 10px;
  border-radius: 18px;
  border: 3px solid #2b3c38;
  background: #fffdf8;
  box-shadow: 0 12px 24px rgba(30, 42, 39, 0.28);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}

.drag-ghost img {
  width: 54px;
  height: 54px;
  border-radius: 999px;
  object-fit: cover;
  background: #f7efe0;
}

.drag-ghost span {
  font-size: 0.84rem;
  font-weight: 900;
  color: #b84429;
}

.shake {
  animation: beat-shake 360ms ease;
}

@keyframes beat-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-5px);
  }
  75% {
    transform: translateX(5px);
  }
}
</style>
