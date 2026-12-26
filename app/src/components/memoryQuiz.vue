<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import { playBellDing, playSparklePop } from '@/utils/correctChime'
import {
  getWordSrs,
  recordSrsQuizResult,
  type SrsReviewOutcome,
} from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { phonicsSpeakCue } from '@/utils/phonics'
import {
  buildMemoryQuizSession,
  createMemoryQuizQuestion,
  formatNextReviewLabel,
  loadAtlasCatalog,
  type AtlasWordEntry,
  type MemoryQuizChoice,
  type MemoryQuizQuestion,
} from '@/utils/srs'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

const props = defineProps<{
  storyId?: string
  focusWord?: string
  returnLabel?: string
}>()

const emit = defineEmits<{
  back: []
  openAtlas: []
}>()

const ROUND_SIZE = 6

const catalog = ref<AtlasWordEntry[]>([])
const questions = ref<MemoryQuizQuestion[]>([])
const qIndex = ref(0)
const loading = ref(true)
const error = ref('')

// Per-question interaction state
const wrongChoiceWord = ref('')
const revealedCorrect = ref(false)
const lastOutcome = ref<SrsReviewOutcome | null>(null)
const hadMissOnCurrent = ref(false)

// Phonics-fill state
const filledSlots = ref<string[]>([])
const usedTileIds = ref<string[]>([])
const shakingTileId = ref('')
const tileMissCount = ref(0)

// Round summary tracking
const completed = ref(false)
const firstTryCorrect = ref(0)
const totalPrimary = ref(0)
const newlyUnlockedGold = ref<AtlasWordEntry[]>([])
const promotedCards = ref<Array<{ entry: AtlasWordEntry; nextStage: number }>>([])
const wateredCards = ref<AtlasWordEntry[]>([])

let wordAudio: HTMLAudioElement | null = null
let autoPlayTimer = 0
let wrongClearTimer = 0

const currentQuestion = computed<MemoryQuizQuestion | null>(
  () => questions.value[qIndex.value] ?? null,
)

const modeBadge = computed(() => {
  const q = currentQuestion.value
  if (!q) return { icon: '🧠', text: '记忆挑战' }
  if (q.isRetry) return { icon: '🔁', text: '温和复现 · Retry' }
  if (q.needsWater) return { icon: '💧', text: '金卡浇水 · Water Review' }
  if (q.mode === 'phonics-fill') {
    return q.stageBefore === 2 && q.isDue
      ? { icon: '⭐', text: '金卡解锁终测 · Phonics Spell' }
      : { icon: '✨', text: '拼读巩固 · Phonics Check' }
  }
  if (q.mode === 'listen-word') return { icon: '🌿', text: '脱图识词 · Word Check' }
  return { icon: '🌱', text: '初识听音 · Listen & Pick' }
})

const progressPct = computed(() => {
  if (!questions.value.length) return 0
  return Math.min(100, Math.round(((qIndex.value + (revealedCorrect.value ? 1 : 0)) / questions.value.length) * 100))
})

const roundStars = computed(() => {
  if (totalPrimary.value <= 0) return 3
  const ratio = firstTryCorrect.value / totalPrimary.value
  if (ratio >= 0.85) return 3
  if (ratio >= 0.55) return 2
  return 1
})

function speakWord(word: string) {
  const key = word.trim().toLowerCase()
  const rel = `games/wormhole-orchard/audio/${key}.mp3`
  resetSystemTts()
  if (hashes[rel]) {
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

function speakCue(grapheme: string) {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    resetSystemTts()
    const u = new SpeechSynthesisUtterance(phonicsSpeakCue(grapheme))
    u.lang = 'en-US'
    u.rate = 0.82
    speakSystemTts(u)
  }
}

function resetQuestionState() {
  wrongChoiceWord.value = ''
  revealedCorrect.value = false
  lastOutcome.value = null
  hadMissOnCurrent.value = false
  filledSlots.value = []
  usedTileIds.value = []
  shakingTileId.value = ''
  tileMissCount.value = 0
}

function scheduleSpeakCurrent() {
  if (autoPlayTimer) window.clearTimeout(autoPlayTimer)
  const q = currentQuestion.value
  if (!q) return
  autoPlayTimer = window.setTimeout(() => {
    speakWord(q.entry.word)
  }, 220)
}

function startSession() {
  completed.value = false
  qIndex.value = 0
  firstTryCorrect.value = 0
  newlyUnlockedGold.value = []
  promotedCards.value = []
  wateredCards.value = []
  resetQuestionState()

  const list = buildMemoryQuizSession(catalog.value, {
    count: ROUND_SIZE,
    storyId: props.storyId,
    focusWord: props.focusWord,
  })
  questions.value = list
  totalPrimary.value = list.length
  scheduleSpeakCurrent()
}

function recordSuccess(q: MemoryQuizQuestion) {
  // Retry questions reinforce memory warmly without skipping SRS intervals twice
  if (q.isRetry) {
    playSparklePop()
    speakWord(q.entry.word)
    revealedCorrect.value = true
    const snap = getWordSrs(q.entry.key)
    lastOutcome.value = {
      word: q.entry.key,
      correct: true,
      prevStage: snap.stage,
      nextStage: snap.stage,
      prevTier: snap.tier,
      nextTier: snap.tier,
      promoted: false,
      justUnlockedGold: false,
      watered: false,
      warmupOnly: true,
      nextReviewAt: snap.nextReviewAt,
    }
    return
  }

  if (!hadMissOnCurrent.value) {
    firstTryCorrect.value += 1
  }

  const outcome = recordSrsQuizResult(q.entry.key, true)
  lastOutcome.value = outcome
  revealedCorrect.value = true

  if (outcome.justUnlockedGold) {
    playBellDing()
    window.setTimeout(() => playSparklePop(), 160)
    if (!newlyUnlockedGold.value.some((e) => e.key === q.entry.key)) {
      newlyUnlockedGold.value.push(q.entry)
    }
  } else if (outcome.watered) {
    playBellDing()
    if (!wateredCards.value.some((e) => e.key === q.entry.key)) {
      wateredCards.value.push(q.entry)
    }
  } else if (outcome.promoted) {
    playBellDing()
    if (!promotedCards.value.some((p) => p.entry.key === q.entry.key)) {
      promotedCards.value.push({ entry: q.entry, nextStage: outcome.nextStage })
    }
  } else {
    playSparklePop()
  }

  speakWord(q.entry.word)
}

function recordFailure(q: MemoryQuizQuestion) {
  if (!hadMissOnCurrent.value && !q.isRetry) {
    hadMissOnCurrent.value = true
    recordSrsQuizResult(q.entry.key, false)
    // Queue one gentle retry at the end of this round so the child finishes on a win
    const retry = createMemoryQuizQuestion(q.entry, catalog.value, Date.now(), Math.random, '-retry')
    retry.isRetry = true
    questions.value = [...questions.value, retry]
  }
}

function onPickChoice(choice: MemoryQuizChoice) {
  const q = currentQuestion.value
  if (!q || revealedCorrect.value) return
  if (choice.word.toLowerCase() === q.entry.key) {
    recordSuccess(q)
    return
  }
  wrongChoiceWord.value = choice.word
  recordFailure(q)
  speakWord(q.entry.word)
  if (wrongClearTimer) window.clearTimeout(wrongClearTimer)
  wrongClearTimer = window.setTimeout(() => {
    wrongChoiceWord.value = ''
  }, 550)
}

function onTapTile(tileId: string, grapheme: string) {
  const q = currentQuestion.value
  if (!q || !q.puzzle || revealedCorrect.value) return
  if (usedTileIds.value.includes(tileId)) return

  const slotIdx = filledSlots.value.length
  const expected = q.puzzle.slots[slotIdx]
  if (expected && grapheme.toLowerCase() === expected.toLowerCase()) {
    filledSlots.value = [...filledSlots.value, grapheme]
    usedTileIds.value = [...usedTileIds.value, tileId]
    playSparklePop()
    if (filledSlots.value.length >= q.puzzle.slots.length) {
      recordSuccess(q)
    } else {
      speakCue(grapheme)
    }
    return
  }

  shakingTileId.value = tileId
  tileMissCount.value += 1
  if (tileMissCount.value === 1) {
    recordFailure(q)
  }
  if (wrongClearTimer) window.clearTimeout(wrongClearTimer)
  wrongClearTimer = window.setTimeout(() => {
    shakingTileId.value = ''
  }, 450)
}

function onHintTile() {
  const q = currentQuestion.value
  if (!q || !q.puzzle || revealedCorrect.value) return
  const slotIdx = filledSlots.value.length
  const expected = q.puzzle.slots[slotIdx]
  if (!expected) return
  const match = q.puzzle.tiles.find(
    (t) => !usedTileIds.value.includes(t.id) && t.grapheme.toLowerCase() === expected.toLowerCase(),
  )
  if (match) {
    onTapTile(match.id, match.grapheme)
  }
}

function nextQuestion() {
  if (qIndex.value + 1 >= questions.value.length) {
    completed.value = true
    playBellDing()
    return
  }
  qIndex.value += 1
  resetQuestionState()
  scheduleSpeakCurrent()
}

const outcomeMessage = computed(() => {
  const o = lastOutcome.value
  const q = currentQuestion.value
  if (!o || !q) return { title: '', detail: '', tone: 'good' as const }
  if (o.justUnlockedGold) {
    return {
      title: '🎉 稳定记忆通过！解锁典藏金卡！',
      detail: `“${q.entry.word}” 已收录到单词卡图鉴金卡区 ⭐`,
      tone: 'gold' as const,
    }
  }
  if (o.watered) {
    return {
      title: '💧 复习浇水成功！金卡星光恢复 ✨',
      detail: `下次保鲜复习：${formatNextReviewLabel(getWordSrs(q.entry.key))}`,
      tone: 'water' as const,
    }
  }
  if (o.promoted) {
    const nextLbl = formatNextReviewLabel(getWordSrs(q.entry.key))
    if (o.nextStage === 1) {
      return {
        title: '🌱 点亮初识成长卡 (1/3)！',
        detail: `按记忆曲线，${nextLbl}再来巩固一次 → 冲刺金卡！`,
        tone: 'grow' as const,
      }
    }
    if (o.nextStage === 2) {
      return {
        title: '🌿 巩固成功 (2/3)！离金卡只差一步！',
        detail: `${nextLbl}通过拼读终测即可解锁典藏金卡 ⭐`,
        tone: 'grow' as const,
      }
    }
    return {
      title: '👑 记忆稳如泰山！升级星钻卡！',
      detail: `下次长时保鲜复习：${nextLbl}`,
      tone: 'gold' as const,
    }
  }
  if (q.isRetry) {
    return {
      title: '✨ 记住啦！很棒的坚持！',
      detail: '这个词已记入记忆曲线，稍后会自动提醒复习。',
      tone: 'good' as const,
    }
  }
  const nextLbl = formatNextReviewLabel(getWordSrs(q.entry.key))
  return {
    title: '✨ 热身答对！记忆很棒！',
    detail: `还没到跨天升阶时间，${nextLbl}再来答对就能升级哦！`,
    tone: 'good' as const,
  }
})

onMounted(async () => {
  try {
    catalog.value = await loadAtlasCatalog()
    startSession()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load Memory Quiz'
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  if (autoPlayTimer) window.clearTimeout(autoPlayTimer)
  if (wrongClearTimer) window.clearTimeout(wrongClearTimer)
  wordAudio?.pause()
})
</script>

<template>
  <section class="quiz-page" aria-label="Memory Curve Quiz">
    <header class="quiz-bar">
      <button type="button" class="back-btn tap" @click="emit('back')">
        ← {{ returnLabel || '图鉴' }}
      </button>

      <div class="bar-mid">
        <h1>Memory Curve Check <span class="zh-sub">· 记忆曲线挑战</span></h1>
        <div class="bar-progress" aria-hidden="true">
          <div class="bar-fill" :style="{ width: `${progressPct}%` }" />
        </div>
      </div>

      <span v-if="questions.length" class="step-pill">
        {{ Math.min(qIndex + 1, questions.length) }} / {{ questions.length }}
      </span>
    </header>

    <p v-if="loading" class="status-box">正在按艾宾浩斯曲线为你挑题…</p>
    <p v-else-if="error" class="status-box err">{{ error }}</p>

    <!-- Round Complete Celebration -->
    <div v-else-if="completed" class="summary-card">
      <div class="stars-row" aria-label="Earned stars">
        <span v-for="s in 3" :key="s" class="big-star" :class="{ lit: s <= roundStars }">★</span>
      </div>
      <h2>记忆挑战完成！</h2>
      <p class="summary-sub">
        首答正确 {{ firstTryCorrect }} / {{ totalPrimary }} 题 · 记忆曲线已自动排程下次复习
      </p>

      <div v-if="newlyUnlockedGold.length > 0" class="unlock-shelf gold-shelf">
        <p class="shelf-label">⭐ 本轮新解锁典藏金卡 ({{ newlyUnlockedGold.length }})</p>
        <div class="mini-card-row">
          <div v-for="item in newlyUnlockedGold" :key="item.key" class="mini-card gold">
            <img v-if="item.image" :src="mediaUrl(item.image)" :alt="item.word" />
            <span>{{ item.word }}</span>
          </div>
        </div>
      </div>

      <div v-if="promotedCards.length > 0" class="unlock-shelf grow-shelf">
        <p class="shelf-label">🌱 记忆成长晋级 ({{ promotedCards.length }})</p>
        <div class="mini-card-row">
          <div v-for="row in promotedCards" :key="row.entry.key" class="mini-card grow">
            <img v-if="row.entry.image" :src="mediaUrl(row.entry.image)" :alt="row.entry.word" />
            <span>{{ row.entry.word }} · {{ row.nextStage }}/3</span>
          </div>
        </div>
      </div>

      <div v-if="wateredCards.length > 0" class="unlock-shelf water-shelf">
        <p class="shelf-label">💧 金卡浇水焕新 ({{ wateredCards.length }})</p>
        <div class="mini-card-row">
          <div v-for="item in wateredCards" :key="item.key" class="mini-card water">
            <img v-if="item.image" :src="mediaUrl(item.image)" :alt="item.word" />
            <span>{{ item.word }}</span>
          </div>
        </div>
      </div>

      <div class="summary-actions">
        <button type="button" class="btn-secondary tap" @click="startSession">
          🔄 再来一组
        </button>
        <button type="button" class="btn-primary tap" @click="emit('openAtlas')">
          📖 查看单词图鉴
        </button>
      </div>
    </div>

    <!-- Active Question Stage -->
    <div v-else-if="currentQuestion" class="stage-card">
      <div class="stage-head">
        <span class="mode-tag" :class="{ gold: currentQuestion.stageBefore === 2 && currentQuestion.isDue }">
          {{ modeBadge.icon }} {{ modeBadge.text }}
        </span>
        <span class="origin-tag">
          第 {{ currentQuestion.entry.storyIndex }} 章 · {{ currentQuestion.entry.storyTitle }}
        </span>
      </div>

      <!-- Prompt Audio Bar -->
      <div class="prompt-area">
        <button
          type="button"
          class="speak-hero tap"
          aria-label="Play target word audio"
          @click="speakWord(currentQuestion.entry.word)"
        >
          <span class="spk-ico" aria-hidden="true">🔊</span>
          <span>听发音 · Listen</span>
        </button>
        <p class="prompt-instruction">
          <template v-if="currentQuestion.mode === 'listen-pic'">
            听一听，点出对应的手绘单词卡！
          </template>
          <template v-else-if="currentQuestion.mode === 'listen-word'">
            脱图挑战：听发音，找出正确的英文单词！
          </template>
          <template v-else>
            金卡拼读终测：听发音并结合中文，拼出完整单词！
          </template>
        </p>
        <p v-if="currentQuestion.mode === 'phonics-fill'" class="gloss-clue">
          中文提示：<strong>{{ currentQuestion.entry.gloss }}</strong>
        </p>
      </div>

      <!-- REVEAL OVERLAY AFTER SOLVING -->
      <div v-if="revealedCorrect && lastOutcome" class="reveal-panel" :class="`tone-${outcomeMessage.tone}`">
        <div class="reveal-card-frame" :class="{ 'gold-burst': lastOutcome.justUnlockedGold }">
          <img
            v-if="currentQuestion.entry.image"
            :src="mediaUrl(currentQuestion.entry.image)"
            :alt="currentQuestion.entry.word"
            class="reveal-img"
          />
        </div>
        <h2 class="reveal-word">{{ currentQuestion.entry.word }}</h2>
        <p class="reveal-gloss">{{ currentQuestion.entry.gloss }}</p>
        <p class="reveal-title">{{ outcomeMessage.title }}</p>
        <p class="reveal-detail">{{ outcomeMessage.detail }}</p>
        <button type="button" class="btn-primary next-btn tap" @click="nextQuestion">
          {{ qIndex + 1 >= questions.length ? '查看本轮收获 ✨' : '下一题 →' }}
        </button>
      </div>

      <!-- MODE A: LISTEN -> PICK PICTURE -->
      <div v-else-if="currentQuestion.mode === 'listen-pic'" class="pic-grid">
        <button
          v-for="ch in currentQuestion.choices"
          :key="ch.word"
          type="button"
          class="pic-choice tap"
          :class="{ shake: wrongChoiceWord === ch.word }"
          @click="onPickChoice(ch)"
        >
          <img v-if="ch.image" :src="mediaUrl(ch.image)" :alt="ch.gloss || ch.word" />
          <span class="choice-gloss">{{ ch.gloss }}</span>
        </button>
      </div>

      <!-- MODE B: LISTEN -> PICK ENGLISH WORD (NO PICTURE) -->
      <div v-else-if="currentQuestion.mode === 'listen-word'" class="word-grid">
        <button
          v-for="ch in currentQuestion.choices"
          :key="ch.word"
          type="button"
          class="word-choice tap"
          :class="{ shake: wrongChoiceWord === ch.word }"
          @click="onPickChoice(ch)"
        >
          <span class="wc-en">{{ ch.word }}</span>
        </button>
      </div>

      <!-- MODE C: PHONICS SPELLING (GOLD UNLOCK EXAM) -->
      <div v-else-if="currentQuestion.mode === 'phonics-fill' && currentQuestion.puzzle" class="spell-box">
        <div class="slot-row" aria-label="Spelling slots">
          <div
            v-for="(_slot, idx) in currentQuestion.puzzle.slots"
            :key="`s-${idx}`"
            class="spell-slot"
            :class="{ filled: idx < filledSlots.length }"
          >
            {{ filledSlots[idx] || '' }}
          </div>
        </div>

        <div class="tile-bank" aria-label="Phonics tiles">
          <button
            v-for="tile in currentQuestion.puzzle.tiles"
            :key="tile.id"
            type="button"
            class="spell-tile tap"
            :class="{
              used: usedTileIds.includes(tile.id),
              shake: shakingTileId === tile.id,
            }"
            :disabled="usedTileIds.includes(tile.id)"
            @click="onTapTile(tile.id, tile.grapheme)"
          >
            {{ tile.grapheme }}
          </button>
        </div>

        <button
          v-if="tileMissCount >= 1"
          type="button"
          class="hint-btn tap"
          @click="onHintTile"
        >
          💡 提示下一个音节
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.quiz-page {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.quiz-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 22px;
  border: 3px solid var(--outline);
  background: var(--paper);
  box-shadow: 0 5px 0 var(--outline);
}

.back-btn {
  padding: 8px 14px;
  border-radius: 14px;
  border: 2.5px solid var(--outline);
  background: #fff8eb;
  color: var(--ink);
  font-weight: 800;
  box-shadow: 0 3px 0 var(--outline);
}

.bar-mid {
  flex: 1;
  min-width: 0;
}

.bar-mid h1 {
  margin: 0 0 6px;
  font-size: 1.15rem;
  color: var(--ink);
}

.zh-sub {
  color: var(--muted);
  font-size: 0.92em;
}

.bar-progress {
  height: 10px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #ede4d5;
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  background: linear-gradient(90deg, #5dc79e 0%, #f5b93b 100%);
  transition: width 0.3s ease;
}

.step-pill {
  padding: 6px 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #fff3c7;
  font-weight: 800;
  font-size: 0.88rem;
}

.status-box {
  text-align: center;
  padding: 36px 20px;
  border-radius: 22px;
  border: 2.5px solid var(--outline);
  background: #fffaf0;
  font-weight: 700;
}

.status-box.err {
  color: #c83e32;
}

.stage-card,
.summary-card {
  padding: 20px;
  border-radius: 26px;
  border: 3px solid var(--outline);
  background: #fbf5e6;
  box-shadow: 0 6px 0 rgba(74, 53, 37, 0.22);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.stage-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.mode-tag {
  padding: 5px 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #dff5ea;
  color: #195642;
  font-size: 0.84rem;
  font-weight: 800;
}

.mode-tag.gold {
  background: linear-gradient(180deg, #fff0a8 0%, #f8c648 100%);
  color: #5c3700;
}

.origin-tag {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--muted);
}

.prompt-area {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.speak-hero {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  border-radius: 999px;
  border: 3px solid var(--outline);
  background: linear-gradient(180deg, #fff8dc 0%, #ffe08a 100%);
  color: var(--ink);
  font-size: 1.08rem;
  font-weight: 800;
  box-shadow: 0 4px 0 var(--outline);
}

.prompt-instruction {
  margin: 0;
  font-size: 0.96rem;
  font-weight: 700;
  color: var(--ink);
}

.gloss-clue {
  margin: 0;
  padding: 5px 14px;
  border-radius: 12px;
  background: #fff;
  border: 2px dashed rgba(74, 53, 37, 0.28);
  font-size: 0.96rem;
  color: var(--muted);
}

.pic-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  max-width: 520px;
  margin: 0 auto;
  width: 100%;
}

.pic-choice {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px;
  border-radius: 20px;
  border: 3px solid var(--outline);
  background: #fffdf7;
  box-shadow: 0 4px 0 var(--outline);
}

.pic-choice img {
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  border-radius: 14px;
}

.choice-gloss {
  font-size: 0.86rem;
  font-weight: 800;
  color: var(--muted);
}

.word-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  max-width: 540px;
  margin: 0 auto;
  width: 100%;
}

.word-choice {
  padding: 22px 14px;
  border-radius: 20px;
  border: 3px solid var(--outline);
  background: #fffdf7;
  color: var(--ink);
  font-size: 1.48rem;
  font-weight: 800;
  box-shadow: 0 4px 0 var(--outline);
}

.spell-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  padding: 8px 0;
}

.slot-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.spell-slot {
  min-width: 54px;
  height: 58px;
  padding: 0 12px;
  border-radius: 14px;
  border: 3px dashed rgba(74, 53, 37, 0.45);
  background: #fffaf0;
  display: grid;
  place-items: center;
  font-size: 1.45rem;
  font-weight: 800;
  color: var(--ink);
}

.spell-slot.filled {
  border-style: solid;
  border-color: #2f8f83;
  background: #dff7ee;
}

.tile-bank {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.spell-tile {
  min-width: 56px;
  height: 54px;
  padding: 0 14px;
  border-radius: 14px;
  border: 3px solid var(--outline);
  background: linear-gradient(180deg, #fff6cf 0%, #ffd978 100%);
  color: var(--ink);
  font-size: 1.35rem;
  font-weight: 800;
  box-shadow: 0 4px 0 var(--outline);
}

.spell-tile.used {
  opacity: 0.25;
  transform: scale(0.92);
  box-shadow: none;
}

.hint-btn {
  padding: 7px 14px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: #eef7ff;
  color: #1f4f78;
  font-size: 0.85rem;
  font-weight: 800;
}

/* Reveal & Gold Unlock Panel */
.reveal-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 18px;
  border-radius: 22px;
  border: 3px solid var(--outline);
  background: #fffdf7;
  animation: pop-in 0.28s ease-out;
}

.reveal-panel.tone-gold {
  border-color: #9c6200;
  background: linear-gradient(180deg, #fffdf0 0%, #ffea9c 100%);
  box-shadow: 0 0 28px rgba(247, 194, 62, 0.55);
}

.reveal-panel.tone-grow {
  border-color: #2f8572;
  background: linear-gradient(180deg, #f8fffc 0%, #def6eb 100%);
}

.reveal-panel.tone-water {
  border-color: #2a78a8;
  background: linear-gradient(180deg, #f7fcff 0%, #d8f0ff 100%);
}

.reveal-card-frame {
  width: 170px;
  height: 170px;
  border-radius: 20px;
  border: 3px solid var(--outline);
  overflow: hidden;
  background: #fbf5e6;
  box-shadow: 0 5px 0 rgba(74, 53, 37, 0.22);
}

.reveal-card-frame.gold-burst {
  border: 4px solid #b57300;
  box-shadow: 0 0 0 5px rgba(255, 224, 102, 0.75), 0 8px 22px rgba(181, 115, 0, 0.45);
  animation: gold-flip 0.55s cubic-bezier(0.22, 1, 0.36, 1);
}

.reveal-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.reveal-word {
  margin: 4px 0 0;
  font-size: 1.75rem;
  color: var(--ink);
}

.reveal-gloss {
  margin: -4px 0 0;
  font-size: 0.98rem;
  font-weight: 700;
  color: var(--muted);
}

.reveal-title {
  margin: 4px 0 0;
  font-size: 1.08rem;
  font-weight: 800;
  color: var(--ink);
}

.reveal-detail {
  margin: 0;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--muted);
}

.next-btn {
  margin-top: 8px;
  min-width: 180px;
}

/* Summary */
.summary-card {
  align-items: center;
  text-align: center;
}

.stars-row {
  display: flex;
  gap: 8px;
  font-size: 2.3rem;
}

.big-star {
  color: #dcd2c2;
}

.big-star.lit {
  color: #f4b223;
  text-shadow: 0 3px 0 rgba(120, 74, 0, 0.35);
}

.summary-card h2 {
  margin: 0;
  font-size: 1.55rem;
}

.summary-sub {
  margin: -6px 0 0;
  color: var(--muted);
  font-weight: 700;
}

.unlock-shelf {
  width: 100%;
  padding: 12px;
  border-radius: 18px;
  border: 2.5px solid var(--outline);
  background: #fffaf0;
}

.unlock-shelf.gold-shelf {
  border-color: #9c6200;
  background: #fff6d1;
}

.unlock-shelf.grow-shelf {
  border-color: #2f8572;
  background: #e7f8f0;
}

.unlock-shelf.water-shelf {
  border-color: #2a78a8;
  background: #e4f4ff;
}

.shelf-label {
  margin: 0 0 10px;
  font-size: 0.9rem;
  font-weight: 800;
}

.mini-card-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.mini-card {
  width: 96px;
  padding: 6px;
  border-radius: 14px;
  border: 2px solid var(--outline);
  background: #fbf5e6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 0.78rem;
  font-weight: 800;
}

.mini-card img {
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 10px;
  object-fit: cover;
}

.summary-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  margin-top: 6px;
}

.btn-secondary,
.btn-primary {
  padding: 11px 20px;
  border-radius: 16px;
  border: 2.5px solid var(--outline);
  font-weight: 800;
  font-size: 0.96rem;
  box-shadow: 0 4px 0 var(--outline);
}

.btn-secondary {
  background: #fff8eb;
  color: var(--ink);
}

.btn-primary {
  background: linear-gradient(180deg, #ffe27a 0%, #f5b93b 100%);
  color: var(--ink);
}

.shake {
  animation: wiggle 0.42s ease;
  border-color: #d94c3a !important;
}

@keyframes wiggle {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-6px);
  }
  50% {
    transform: translateX(6px);
  }
  75% {
    transform: translateX(-4px);
  }
}

@keyframes pop-in {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes gold-flip {
  0% {
    transform: rotateY(-90deg) scale(0.8);
  }
  65% {
    transform: rotateY(10deg) scale(1.06);
  }
  100% {
    transform: rotateY(0deg) scale(1);
  }
}
</style>
