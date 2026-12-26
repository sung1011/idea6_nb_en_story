<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import type { LearnItem } from '@/types/story'
import type { StoryIndexEntry } from '@/types/storyIndex'
import { parseStoryIndex } from '@/types/storyIndex'
import { parseGamesIndex } from '@/types/games'
import {
  exportProgressCode,
  getAtlasSummaryCounts,
  getMasteredWordCount,
  getStoryProgress,
  getStoryTotalStars,
  getStudyStreak,
  getWeakWords,
  getWordStat,
  importProgressCode,
} from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { loadAllStoryWords } from '@/utils/storyWordPool'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

const emit = defineEmits<{
  practiceWeak: []
  openQuiz: []
}>()

const stories = ref<StoryIndexEntry[]>([])
const gameIds = ref<string[]>([])
const allWords = ref<LearnItem[]>([])
const loading = ref(true)
const backupMessage = ref('')
const backupError = ref(false)
const pasteCode = ref('')
const showImport = ref(false)
let wordAudio: HTMLAudioElement | null = null

const completedCount = computed(
  () => stories.value.filter((s) => getStoryProgress(s.id, s.pageCount).completed).length,
)

const totalStarsSummary = computed(() => {
  let earned = 0
  let max = 0
  for (const s of stories.value) {
    const t = getStoryTotalStars(s.id, gameIds.value)
    earned += t.earned
    max += t.max
  }
  return { earned, max }
})

const masteredCount = computed(() => getMasteredWordCount())
const atlasSummary = computed(() => getAtlasSummaryCounts())
const streakDays = computed(() => getStudyStreak())
const weakWords = computed(() => getWeakWords(allWords.value, 10))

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

async function onCopyBackup() {
  const code = exportProgressCode()
  backupError.value = false
  try {
    await navigator.clipboard.writeText(code)
    backupMessage.value = 'Backup code copied! Save it in Notes to restore on another device.'
  } catch {
    pasteCode.value = code
    showImport.value = true
    backupMessage.value = 'Backup code shown below — select all and copy.'
  }
}

function onRestoreBackup() {
  const res = importProgressCode(pasteCode.value)
  backupError.value = !res.ok
  backupMessage.value = res.message
  if (res.ok) {
    pasteCode.value = ''
    showImport.value = false
  }
}

onMounted(async () => {
  try {
    const [storyRes, gamesRes, words] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}stories/index.json`).then((r) => r.json()),
      fetch(`${import.meta.env.BASE_URL}games/index.json`).then((r) => r.json()),
      loadAllStoryWords(),
    ])
    stories.value = parseStoryIndex(storyRes)
    gameIds.value = parseGamesIndex(gamesRes).map((g) => g.id)
    allWords.value = words
  } catch {
    /* ignore offline init glitches */
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="report">
    <p v-if="loading" class="hint">Loading learning report…</p>
    <template v-else>
      <div class="kpi-grid">
        <div class="kpi">
          <span class="kpi-val">{{ completedCount }}/{{ stories.length }}</span>
          <span class="kpi-lbl">Stories Done</span>
        </div>
        <div class="kpi gold">
          <span class="kpi-val">★ {{ totalStarsSummary.earned }}</span>
          <span class="kpi-lbl">of {{ totalStarsSummary.max }} Stars</span>
        </div>
        <div class="kpi teal">
          <span class="kpi-val">{{ masteredCount }}/{{ allWords.length }}</span>
          <span class="kpi-lbl">Words Mastered</span>
        </div>
        <div class="kpi coral">
          <span class="kpi-val">{{ streakDays }}d</span>
          <span class="kpi-lbl">Study Streak</span>
        </div>
      </div>

      <div class="section srs-box">
        <div class="sec-row">
          <p class="sec-title">🧠 Memory Curve Atlas · 记忆图鉴</p>
          <button
            type="button"
            class="mini-cta quiz-cta tap"
            @click="emit('openQuiz')"
          >
            Memory Quiz →
          </button>
        </div>
        <div class="srs-pills">
          <span class="srs-pill gold">⭐ Gold {{ atlasSummary.gold }}/{{ allWords.length }}</span>
          <span class="srs-pill grow">🌱 Growing {{ atlasSummary.growing }}</span>
          <span class="srs-pill due" :class="{ hot: atlasSummary.due > 0 }">
            🔔 Due {{ atlasSummary.due }}
          </span>
        </div>
      </div>

      <div class="section">
        <p class="sec-title">Story Progress · 绘本进度</p>
        <ul class="story-rows">
          <li v-for="(s, idx) in stories" :key="s.id" class="story-row">
            <span class="row-name">{{ idx + 1 }}. {{ s.title }}</span>
            <span class="row-bar" aria-hidden="true">
              <span
                class="row-fill"
                :style="{ width: `${getStoryProgress(s.id, s.pageCount).percent}%` }"
              />
            </span>
            <span class="row-stars">
              ★ {{ getStoryTotalStars(s.id, gameIds).earned }}/{{ gameIds.length * 3 }}
            </span>
          </li>
        </ul>
      </div>

      <div class="section">
        <div class="sec-row">
          <p class="sec-title">Needs Practice · 薄弱词本</p>
          <button
            v-if="weakWords.length > 0"
            type="button"
            class="mini-cta tap"
            @click="emit('practiceWeak')"
          >
            Review Now →
          </button>
        </div>
        <p v-if="weakWords.length === 0" class="empty-note">
          Great job! No tricky words yet — play games or tap new words while reading to track mastery.
        </p>
        <div v-else class="weak-list">
          <button
            v-for="item in weakWords"
            :key="item.word"
            type="button"
            class="weak-chip tap"
            @click="speakWord(item.word)"
          >
            <img v-if="item.image" :src="mediaUrl(item.image)" :alt="item.word" class="weak-img" />
            <span class="weak-word">{{ item.word }}</span>
            <span v-if="getWordStat(item.word).misses > 0" class="weak-badge">
              ×{{ getWordStat(item.word).misses }}
            </span>
          </button>
        </div>
      </div>

      <div class="section backup">
        <p class="sec-title">Progress Backup · 跨设备同步码</p>
        <div class="backup-actions">
          <button type="button" class="btn-soft tap" @click="onCopyBackup">Copy Backup Code</button>
          <button type="button" class="btn-soft tap" @click="showImport = !showImport">
            {{ showImport ? 'Cancel' : 'Restore Code' }}
          </button>
        </div>
        <div v-if="showImport" class="import-box">
          <textarea
            v-model="pasteCode"
            rows="2"
            placeholder="Paste SWI1:... code here"
            aria-label="Backup code"
          />
          <button type="button" class="btn-restore tap" @click="onRestoreBackup">
            Restore Progress
          </button>
        </div>
        <p v-if="backupMessage" class="backup-msg" :class="{ err: backupError }">
          {{ backupMessage }}
        </p>
      </div>
    </template>
  </div>
</template>

<style scoped>
.report {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hint,
.empty-note {
  margin: 0;
  font-size: 0.84rem;
  color: var(--muted);
  line-height: 1.45;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.kpi {
  padding: 10px 12px;
  border-radius: 16px;
  border: 2px solid rgba(43, 60, 56, 0.2);
  background: #fffdf7;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kpi.gold {
  background: linear-gradient(180deg, #fffdf2 0%, #faebc3 100%);
}
.kpi.teal {
  background: linear-gradient(180deg, #f1fcf9 0%, #d5f2eb 100%);
}
.kpi.coral {
  background: linear-gradient(180deg, #fff5f1 0%, #fde0d5 100%);
}

.kpi-val {
  font-size: 1.18rem;
  font-weight: 900;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.kpi-lbl {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--muted);
}

.section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sec-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sec-title {
  margin: 0;
  font-size: 0.84rem;
  font-weight: 800;
  color: var(--teal-dark);
}

.story-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.story-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 64px auto;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
  font-weight: 700;
}

.row-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-bar {
  height: 8px;
  border-radius: 999px;
  background: rgba(43, 60, 56, 0.12);
  overflow: hidden;
}

.row-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--teal);
}

.row-stars {
  font-size: 0.76rem;
  color: #8a560e;
  font-variant-numeric: tabular-nums;
}

.mini-cta {
  padding: 4px 10px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: var(--coral);
  color: #fff;
  font: inherit;
  font-size: 0.74rem;
  font-weight: 800;
}

.mini-cta.quiz-cta {
  background: linear-gradient(180deg, #43b5a0 0%, #2b8e7b 100%);
}

.srs-box {
  padding: 10px 12px;
  border-radius: 16px;
  border: 2px solid rgba(43, 60, 56, 0.18);
  background: linear-gradient(180deg, #fffdf6 0%, #f6edd8 100%);
}

.srs-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.srs-pill {
  font-size: 0.75rem;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1.5px solid rgba(43, 60, 56, 0.2);
  background: #fffdf7;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.srs-pill.gold {
  background: #fff2c2;
  color: #7c4a06;
  border-color: #d69c31;
}

.srs-pill.grow {
  background: #e2f5ef;
  color: #1e6c5c;
  border-color: #54a894;
}

.srs-pill.due.hot {
  background: #fde2d8;
  color: #a93b1d;
  border-color: #e26d4b;
}

.weak-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weak-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 4px 4px;
  border-radius: 999px;
  border: 2px solid rgba(43, 60, 56, 0.24);
  background: #fffefb;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 800;
  color: var(--ink);
}

.weak-img {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  object-fit: cover;
}

.weak-badge {
  font-size: 0.7rem;
  padding: 1px 6px;
  border-radius: 999px;
  background: #fde2d8;
  color: var(--coral-dark);
}

.backup-actions {
  display: flex;
  gap: 8px;
}

.btn-soft,
.btn-restore {
  flex: 1;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 12px;
  border: 2px solid var(--outline);
  background: #fff8e8;
  color: var(--ink);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 800;
}

.btn-restore {
  background: var(--teal);
  color: #fff;
}

.import-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.import-box textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 10px;
  border: 2px solid rgba(43, 60, 56, 0.25);
  padding: 6px 8px;
  font-family: ui-monospace, monospace;
  font-size: 0.74rem;
  resize: vertical;
}

.backup-msg {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--teal-dark);
}

.backup-msg.err {
  color: var(--coral-dark);
}
</style>
