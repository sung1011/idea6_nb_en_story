<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { playTileTap } from '@/utils/correctChime'

const props = defineProps<{
  pageKey: string
}>()

const emit = defineEmits<{
  startRecord: []
}>()

type EchoState = 'idle' | 'recording' | 'ready' | 'playing'

const supported = ref(false)
const state = ref<EchoState>('idle')
const errorMsg = ref('')

let recorder: MediaRecorder | null = null
let stream: MediaStream | null = null
let chunks: Blob[] = []
let blobUrl = ''
let playback: HTMLAudioElement | null = null
let maxTimer = 0

function cleanupAudio() {
  if (maxTimer) {
    window.clearTimeout(maxTimer)
    maxTimer = 0
  }
  if (playback) {
    playback.pause()
    playback.onended = null
    playback.onerror = null
    playback = null
  }
  if (recorder && recorder.state !== 'inactive') {
    try {
      recorder.stop()
    } catch {
      /* ignore */
    }
  }
  recorder = null
  if (stream) {
    for (const track of stream.getTracks()) track.stop()
    stream = null
  }
}

function revokeBlob() {
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl)
    blobUrl = ''
  }
}

function resetAll() {
  cleanupAudio()
  revokeBlob()
  state.value = 'idle'
  errorMsg.value = ''
}

async function startRecording() {
  errorMsg.value = ''
  emit('startRecord')
  cleanupAudio()
  revokeBlob()
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    chunks = []
    recorder = new MediaRecorder(stream)
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data)
    }
    recorder.onstop = () => {
      if (stream) {
        for (const track of stream.getTracks()) track.stop()
        stream = null
      }
      if (chunks.length > 0) {
        const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' })
        blobUrl = URL.createObjectURL(blob)
        state.value = 'ready'
        playBack()
      } else {
        state.value = 'idle'
      }
    }
    recorder.start()
    state.value = 'recording'
    playTileTap(2)
    maxTimer = window.setTimeout(() => {
      stopRecording()
    }, 6500)
  } catch {
    cleanupAudio()
    state.value = 'idle'
    errorMsg.value = 'Mic unavailable'
  }
}

function stopRecording() {
  if (maxTimer) {
    window.clearTimeout(maxTimer)
    maxTimer = 0
  }
  if (recorder && recorder.state === 'recording') {
    recorder.stop()
  }
}

function playBack() {
  if (!blobUrl) return
  if (playback) {
    playback.pause()
    playback = null
  }
  const el = new Audio(blobUrl)
  playback = el
  state.value = 'playing'
  el.onended = () => {
    if (state.value === 'playing') state.value = 'ready'
  }
  el.onerror = () => {
    if (state.value === 'playing') state.value = 'ready'
  }
  void el.play().catch(() => {
    state.value = 'ready'
  })
}

function onPrimaryTap() {
  if (state.value === 'recording') {
    stopRecording()
  } else {
    void startRecording()
  }
}

watch(
  () => props.pageKey,
  () => resetAll(),
)

onMounted(() => {
  supported.value =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
})

onUnmounted(() => {
  resetAll()
})
</script>

<template>
  <span v-if="supported" class="echo-wrap">
    <button
      type="button"
      class="echo-btn tap"
      :class="{ rec: state === 'recording' }"
      :aria-pressed="state === 'recording'"
      :aria-label="state === 'recording' ? 'Stop recording' : 'Record yourself reading aloud'"
      @click="onPrimaryTap"
    >
      <span class="dot" aria-hidden="true">{{ state === 'recording' ? '■' : '🎙' }}</span>
      <span>{{ state === 'recording' ? 'Stop' : 'Read aloud' }}</span>
    </button>
    <button
      v-if="state === 'ready' || state === 'playing'"
      type="button"
      class="echo-play tap"
      :class="{ playing: state === 'playing' }"
      aria-label="Hear your recording"
      @click="playBack"
    >
      {{ state === 'playing' ? '▶ Playing…' : '▶ My voice' }}
    </button>
    <span v-if="errorMsg" class="echo-err">{{ errorMsg }}</span>
  </span>
</template>

<style scoped>
.echo-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.echo-btn,
.echo-play {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 800;
  transition: transform 90ms ease, background 120ms ease;
}

.echo-btn {
  background: linear-gradient(180deg, #fffdf8 0%, #f8ebd2 100%);
  color: var(--ink);
  box-shadow: 0 2.5px 0 rgba(43, 60, 56, 0.25);
}

.echo-btn.rec {
  border-color: var(--coral-dark);
  background: linear-gradient(180deg, #ff7e60 0%, var(--coral) 100%);
  color: #fff;
  animation: pulseRec 1.1s ease-in-out infinite;
}

.echo-play {
  background: linear-gradient(180deg, #e9faf6 0%, #c6eee5 100%);
  color: var(--teal-dark);
  box-shadow: 0 2.5px 0 rgba(19, 102, 94, 0.26);
}

.echo-play.playing {
  background: #b5e7dc;
}

.echo-btn:active,
.echo-play:active {
  transform: translateY(1.5px);
}

.echo-err {
  font-size: 0.74rem;
  font-weight: 700;
  color: var(--coral-dark);
}

@keyframes pulseRec {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(226, 104, 75, 0.45);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(226, 104, 75, 0);
  }
}
</style>
