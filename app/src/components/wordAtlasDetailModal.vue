<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { playBellDing, playSparklePop } from '@/utils/correctChime'
import { hasMedia, mediaUrl } from '@/utils/mediaUrl'
import { phonicsSpeakCue } from '@/utils/phonics'
import { stageMetadata, type AtlasCardView } from '@/utils/srs'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

const props = defineProps<{
  card: AtlasCardView | null
}>()

const emit = defineEmits<{
  close: []
  startQuiz: [opts: { storyId: string; focusWord: string }]
  openStory: [storyId: string]
}>()

const cardFlipped = ref(false)
let wordAudio: HTMLAudioElement | null = null
let pageAudio: HTMLAudioElement | null = null

function stopAllAudio() {
  wordAudio?.pause()
  pageAudio?.pause()
}

function speakWord(word: string) {
  const key = word.trim().toLowerCase()
  const rel = `games/wormhole-orchard/audio/${key}.mp3`
  resetSystemTts()
  pageAudio?.pause()
  if (hasMedia(rel)) {
    if (!wordAudio) wordAudio = new Audio()
    wordAudio.pause()
    wordAudio.src = mediaUrl(rel)
    void wordAudio.play().catch(() => {})
    return
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(word)
    u.lang = 'en-US'
    u.rate = 0.85
    speakSystemTts(u)
  }
}

function speakPhoneme(grapheme: string) {
  playSparklePop()
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    resetSystemTts()
    const u = new SpeechSynthesisUtterance(phonicsSpeakCue(grapheme))
    u.lang = 'en-US'
    u.rate = 0.8
    speakSystemTts(u)
  }
}

function speakExample(card: AtlasCardView) {
  resetSystemTts()
  wordAudio?.pause()
  if (card.audioEn && hasMedia(card.audioEn)) {
    if (!pageAudio) pageAudio = new Audio()
    pageAudio.pause()
    pageAudio.src = mediaUrl(card.audioEn)
    void pageAudio.play().catch(() => {})
    return
  }
  if (card.exampleEn && typeof window !== 'undefined' && window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(card.exampleEn)
    u.lang = 'en-US'
    u.rate = 0.88
    speakSystemTts(u)
  }
}

function flipCard() {
  cardFlipped.value = !cardFlipped.value
  playSparklePop()
}

function closeCard() {
  cardFlipped.value = false
  stopAllAudio()
  emit('close')
}

watch(
  () => props.card?.key,
  (nextKey, prevKey) => {
    if (nextKey === prevKey) return
    cardFlipped.value = false
    stopAllAudio()
    const c = props.card
    if (!c) return
    if (c.srs.tier !== 'locked') {
      playBellDing()
      speakWord(c.word)
    } else {
      playSparklePop()
    }
  },
)

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.card) {
    e.preventDefault()
    closeCard()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  stopAllAudio()
})
</script>

<template>
  <div v-if="card" class="modal-backdrop" @click.self="closeCard">
    <div class="detail-dialog" role="dialog" :aria-label="card.word">
      <button type="button" class="close-btn tap" aria-label="Close card detail" @click="closeCard">
        ✕
      </button>

      <div class="flip-scene" :class="{ flipped: cardFlipped }">
        <!-- FRONT FACE -->
        <div class="card-face front" :class="`tier-${card.srs.tier}`">
          <div class="face-badge-row">
            <span class="stage-pill" :class="`tier-${card.srs.tier}`">
              {{ stageMetadata(card.srs.stage).icon }} {{ card.stageLabelZh }}
            </span>
            <span class="review-pill" :class="{ due: card.srs.isDue || card.srs.needsWater }">
              {{ card.nextReviewLabel }}
            </span>
          </div>

          <button
            type="button"
            class="hero-art-btn tap"
            aria-label="Play word pronunciation"
            @click="speakWord(card.word)"
          >
            <img
              v-if="card.image"
              :src="mediaUrl(card.image)"
              :alt="card.word"
              class="hero-img"
              :class="{ locked: card.srs.tier === 'locked' }"
            />
            <span v-if="card.srs.tier === 'locked'" class="hero-lock-badge">
              {{ card.readyToTest ? '✨ 通过初测即可点亮' : '🔒 去读绘本或挑战解锁' }}
            </span>
            <span v-else class="audio-fab" aria-hidden="true">🔊</span>
          </button>

          <h3 class="detail-word">{{ card.word }}</h3>
          <p class="detail-gloss">{{ card.gloss }}</p>

          <!-- Memory Curve Timeline -->
          <div class="curve-steps" aria-label="Memory curve progression">
            <div class="c-step" :class="{ done: card.srs.stage >= 1 }">
              <span class="c-dot">🌱</span>
              <span>初识</span>
            </div>
            <span class="c-line" :class="{ done: card.srs.stage >= 2 }" />
            <div class="c-step" :class="{ done: card.srs.stage >= 2 }">
              <span class="c-dot">🌿</span>
              <span>巩固</span>
            </div>
            <span class="c-line" :class="{ done: card.srs.stage >= 3 }" />
            <div class="c-step" :class="{ done: card.srs.stage >= 3 }">
              <span class="c-dot">⭐</span>
              <span>金卡</span>
            </div>
            <span class="c-line" :class="{ done: card.srs.stage >= 4 }" />
            <div class="c-step" :class="{ done: card.srs.stage >= 4 }">
              <span class="c-dot">👑</span>
              <span>星钻</span>
            </div>
          </div>

          <div class="detail-actions">
            <button type="button" class="btn-secondary tap" @click="flipCard">
              ↻ 翻转看拼读与例句
            </button>
            <button
              type="button"
              class="btn-primary tap"
              @click="emit('startQuiz', { focusWord: card.word, storyId: card.storyId })"
            >
              🧠 {{ card.srs.isDue || card.srs.stage === 0 ? '立即测验升级' : '热身复习此词' }}
            </button>
          </div>
        </div>

        <!-- BACK FACE -->
        <div class="card-face back" :class="`tier-${card.srs.tier}`">
          <div class="face-badge-row">
            <span class="stage-pill back-pill">
              📖 第 {{ card.storyIndex }} 章 · {{ card.storyTitle }}
            </span>
            <button type="button" class="mini-flip tap" @click="flipCard">↻ 返回正面</button>
          </div>

          <div class="back-word-head">
            <h3>{{ card.word }}</h3>
            <button type="button" class="mini-speak tap" @click="speakWord(card.word)">
              🔊 听发音
            </button>
          </div>
          <p class="back-gloss">{{ card.gloss }}</p>

          <div class="phonics-box">
            <p class="box-label">自然拼读切分 · 点音块跟读</p>
            <div class="phoneme-row">
              <button
                v-for="(g, i) in card.phonics"
                :key="`${g}-${i}`"
                type="button"
                class="phoneme-tile tap"
                @click="speakPhoneme(g)"
              >
                {{ g }}
              </button>
            </div>
          </div>

          <div v-if="card.exampleEn" class="example-box">
            <div class="example-head">
              <p class="box-label">绘本原句 · Story Example</p>
              <button type="button" class="mini-speak tap" @click="speakExample(card)">
                🔊 听原句
              </button>
            </div>
            <p class="example-en">{{ card.exampleEn }}</p>
            <p v-if="card.exampleZh" class="example-zh">{{ card.exampleZh }}</p>
          </div>

          <div class="stats-strip">
            <span>答对 {{ card.srs.hits }} 次</span>
            <span>·</span>
            <span>连胜 {{ card.srs.streak }}</span>
            <span>·</span>
            <span>{{ card.nextReviewLabel }}</span>
          </div>

          <div class="detail-actions">
            <button
              type="button"
              class="btn-secondary tap"
              @click="emit('openStory', card.storyId)"
            >
              📚 打开原绘本
            </button>
            <button
              type="button"
              class="btn-primary tap"
              @click="emit('startQuiz', { focusWord: card.word, storyId: card.storyId })"
            >
              🧠 测验这个词
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(45, 31, 20, 0.56);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 18px;
}

.detail-dialog {
  position: relative;
  width: min(410px, 100%);
  perspective: 1100px;
}

.close-btn {
  position: absolute;
  top: -12px;
  right: -10px;
  z-index: 10;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 2.5px solid var(--outline);
  background: #fff8eb;
  color: var(--ink);
  font-weight: 800;
  box-shadow: 0 3px 0 var(--outline);
}

.flip-scene {
  position: relative;
  transform-style: preserve-3d;
  transition: transform 0.52s cubic-bezier(0.22, 1, 0.36, 1);
  display: grid;
}

.flip-scene.flipped {
  transform: rotateY(180deg);
}

.card-face {
  grid-area: 1 / 1;
  backface-visibility: hidden;
  border-radius: 26px;
  border: 3.5px solid var(--outline);
  background: #fbf5e6;
  padding: 18px;
  box-shadow: 0 10px 28px rgba(45, 31, 20, 0.28);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card-face.tier-gold {
  border-color: #9c6200;
  background: linear-gradient(175deg, #fffdf0 0%, #fff2be 100%);
}

.card-face.tier-diamond {
  border-color: #4f63b0;
  background: linear-gradient(175deg, #f8fbff 0%, #fff2c4 65%, #e3eeff 100%);
}

.card-face.back {
  transform: rotateY(180deg);
}

.face-badge-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.stage-pill,
.review-pill {
  padding: 4px 10px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  font-size: 0.78rem;
  font-weight: 800;
  background: #fff;
}

.stage-pill.tier-gold {
  background: #ffe37b;
}

.stage-pill.tier-growing {
  background: #dcf5ea;
}

.review-pill.due {
  background: #ffe0d6;
  color: #ad3415;
}

.hero-art-btn {
  position: relative;
  width: min(230px, 72%);
  aspect-ratio: 1 / 1;
  margin: 0 auto;
  padding: 0;
  border-radius: 20px;
  border: 3px solid var(--outline);
  background: #fbf5e6;
  overflow: hidden;
  box-shadow: 0 5px 0 rgba(74, 53, 37, 0.2);
}

.hero-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hero-img.locked {
  filter: grayscale(1) blur(2px) brightness(0.9);
  opacity: 0.35;
}

.hero-lock-badge {
  position: absolute;
  inset: auto 10px 12px 10px;
  padding: 6px 10px;
  border-radius: 12px;
  border: 2px solid var(--outline);
  background: rgba(255, 250, 240, 0.94);
  font-size: 0.78rem;
  font-weight: 800;
  color: var(--ink);
}

.audio-fab {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 2px solid var(--outline);
  background: #fff8eb;
  display: grid;
  place-items: center;
  font-size: 1rem;
}

.detail-word {
  margin: 0;
  text-align: center;
  font-size: 1.75rem;
  color: var(--ink);
  line-height: 1.1;
}

.detail-gloss {
  margin: -4px 0 0;
  text-align: center;
  font-size: 1rem;
  font-weight: 700;
  color: var(--muted);
}

.curve-steps {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.65);
  border: 1.5px solid rgba(74, 53, 37, 0.16);
}

.c-step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: 0.72rem;
  font-weight: 800;
  color: #968371;
  opacity: 0.55;
}

.c-step.done {
  color: var(--ink);
  opacity: 1;
}

.c-dot {
  font-size: 1.02rem;
}

.c-line {
  flex: 1;
  height: 3px;
  max-width: 32px;
  border-radius: 999px;
  background: rgba(74, 53, 37, 0.18);
}

.c-line.done {
  background: #f0ae2c;
}

.back-word-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.back-word-head h3 {
  margin: 0;
  font-size: 1.55rem;
  color: var(--ink);
}

.back-gloss {
  margin: -6px 0 0;
  font-weight: 700;
  color: var(--muted);
}

.mini-flip,
.mini-speak {
  padding: 5px 10px;
  border-radius: 10px;
  border: 2px solid var(--outline);
  background: #fff8eb;
  color: var(--ink);
  font-size: 0.78rem;
  font-weight: 800;
}

.phonics-box,
.example-box {
  padding: 10px 12px;
  border-radius: 14px;
  border: 2px solid rgba(74, 53, 37, 0.2);
  background: rgba(255, 255, 255, 0.75);
}

.box-label {
  margin: 0 0 6px;
  font-size: 0.75rem;
  font-weight: 800;
  color: var(--muted);
}

.phoneme-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.phoneme-tile {
  padding: 6px 12px;
  border-radius: 10px;
  border: 2px solid var(--outline);
  background: #fff1bf;
  color: var(--ink);
  font-size: 1.05rem;
  font-weight: 800;
  box-shadow: 0 2px 0 var(--outline);
}

.example-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.example-en {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.35;
}

.example-zh {
  margin: 4px 0 0;
  font-size: 0.84rem;
  color: var(--muted);
  font-weight: 600;
}

.stats-strip {
  display: flex;
  justify-content: center;
  gap: 8px;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--muted);
}

.detail-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 2px;
}

.btn-secondary,
.btn-primary {
  padding: 10px 12px;
  border-radius: 14px;
  border: 2.5px solid var(--outline);
  font-weight: 800;
  font-size: 0.86rem;
  box-shadow: 0 3px 0 var(--outline);
}

.btn-secondary {
  background: #fff8eb;
  color: var(--ink);
}

.btn-primary {
  background: linear-gradient(180deg, #ffe27a 0%, #f5b93b 100%);
  color: var(--ink);
}
</style>
