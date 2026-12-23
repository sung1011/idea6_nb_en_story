import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import hashes from 'virtual:media-manifest'
import type { StoryPage } from '@/types/story'
import { asWordCues, followWordAt, type WordCue } from '@/utils/followCue'
import { mediaUrl } from '@/utils/mediaUrl'
import { pickBestZhVoice, resetSystemTts, speakSystemTts, zhClipHash } from '@/utils/systemTts'
import { useVoiceSpeed } from '@/composables/useVoiceSpeed'

export type SpeechLang = 'en' | 'zh'

export type PlayOptions = {
  onEnded?: () => void
  silent?: boolean
  deferAutoplay?: boolean
  onBlocked?: () => void
  onSilentFail?: () => void
  onPlaying?: () => void
}

/** One silent wav so the first tap can unlock audio on iOS. */
const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='

let sharedAudio: HTMLAudioElement | null = null
let unlocked = false
let seq = 0
let followRaf = 0
let phraseGapTimer = 0
const PHRASE_GAP_MS = 300
const timingsByUrl = new Map<string, Promise<Record<string, WordCue[]> | null>>()

function cancelFollowLoop() {
  if (!followRaf) return
  cancelAnimationFrame(followRaf)
  followRaf = 0
}

function element(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio()
    sharedAudio.preload = 'auto'
  }
  return sharedAudio
}

export function plainSpeakText(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim()
}

function unlockAudio(): void {
  if (unlocked) return
  const el = element()
  if (el.src && !el.src.startsWith('data:')) {
    unlocked = true
    return
  }
  el.volume = 0
  el.src = SILENT_WAV
  const pending = el.play()
  el.volume = 1
  void pending
    .then(() => {
      unlocked = true
      if (el.src.startsWith('data:')) el.pause()
    })
    .catch(() => {
      unlocked = false
    })
}

const NORMAL_EN_SPEECH_RATE = 0.86
const MIN_SPEECH_RATE = 0.3
const PAGE_NARRATE_LOCK_MS = 20_000

function applyPlaybackRate(el: HTMLAudioElement, rate: number) {
  el.playbackRate = rate
  el.preservesPitch = true
  const pitched = el as HTMLAudioElement & {
    webkitPreservesPitch?: boolean
    mozPreservesPitch?: boolean
  }
  pitched.webkitPreservesPitch = true
  pitched.mozPreservesPitch = true
}

function cancelPhraseGap() {
  if (!phraseGapTimer) return
  window.clearTimeout(phraseGapTimer)
  phraseGapTimer = 0
}

function stopShared(): void {
  seq += 1
  cancelFollowLoop()
  cancelPhraseGap()
  resetSystemTts()
  if (sharedAudio) {
    sharedAudio.onended = null
    sharedAudio.onerror = null
    sharedAudio.onloadedmetadata = null
    sharedAudio.pause()
    applyPlaybackRate(sharedAudio, 1)
  }
}

function timingsPathFromAudio(audioEn: string): string {
  const clean = audioEn.replace(/^\//, '')
  const slash = clean.lastIndexOf('/')
  if (slash <= 0) return ''
  return `${clean.slice(0, slash)}/timings.json`
}

function loadTimings(path: string): Promise<Record<string, WordCue[]> | null> {
  if (!path) return Promise.resolve(null)
  const url = mediaUrl(path)
  let pending = timingsByUrl.get(url)
  if (!pending) {
    pending = fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data || typeof data !== 'object') return null
        const mapped: Record<string, WordCue[]> = {}
        for (const [pageId, raw] of Object.entries(data as Record<string, unknown>)) {
          const cues = asWordCues(raw)
          if (cues.length) mapped[pageId] = cues
        }
        return mapped
      })
      .catch(() => null)
    timingsByUrl.set(url, pending)
  }
  return pending
}

function systemSpeak(
  text: string,
  lang: SpeechLang,
  token: number,
  onDone: () => void,
  rate = 1,
  device = false,
): void {
  if (!window.speechSynthesis || seq !== token) {
    onDone()
    return
  }
  const utter = new SpeechSynthesisUtterance(text)
  if (lang === 'zh') {
    utter.lang = 'zh-CN'
    utter.rate = 0.96
    utter.pitch = 1
    const zhVoice = pickBestZhVoice()
    if (zhVoice) utter.voice = zhVoice
  } else if (device) {
    utter.lang = 'en-US'
    utter.rate = Math.max(MIN_SPEECH_RATE, rate)
    utter.pitch = 1
  } else {
    utter.lang = 'en-US'
    utter.rate = Math.max(MIN_SPEECH_RATE, NORMAL_EN_SPEECH_RATE * rate)
    utter.pitch = 1.12
  }
  const finish = () => {
    if (seq !== token) return
    onDone()
  }
  utter.onend = finish
  utter.onerror = finish
  speakSystemTts(utter, () => seq === token)
}

function isAutoplayBlocked(error: unknown): boolean {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return name === 'NotAllowedError' || /interact|autoplay/i.test(message)
}

function playFile(
  src: string,
  text: string,
  lang: SpeechLang,
  token: number,
  onDone: () => void,
  rate = 1,
  options: PlayOptions = {},
): void {
  const el = element()
  let handed = false
  const fail = (error?: unknown) => {
    if (seq !== token || handed) return
    if (options.deferAutoplay && isAutoplayBlocked(error)) {
      handed = true
      el.onended = null
      el.onerror = null
      el.onloadedmetadata = null
      options.onBlocked?.()
      return
    }
    handed = true
    el.onended = null
    el.onerror = null
    el.onloadedmetadata = null
    if (options.silent) {
      options.onSilentFail?.()
      return
    }
    systemSpeak(text, lang, token, onDone, rate)
  }
  el.onended = null
  el.onerror = null
  el.onloadedmetadata = null
  el.pause()
  el.src = src
  applyPlaybackRate(el, rate)
  el.onloadedmetadata = () => {
    if (seq !== token) return
    applyPlaybackRate(el, rate)
  }
  el.onended = () => {
    if (seq !== token || handed) return
    handed = true
    applyPlaybackRate(el, 1)
    onDone()
  }
  el.onerror = () => fail()
  void el.play().then(() => {
    if (seq !== token) return
    applyPlaybackRate(el, rate)
    options.onPlaying?.()
  }).catch((error) => fail(error))
}

export function usePageSpeech(page: Ref<StoryPage | undefined>) {
  const { rate: voiceRate } = useVoiceSpeed()
  const playingLang = ref<SpeechLang | null>(null)
  const playingWord = ref<string | null>(null)
  const followIndex = ref<number | null>(null)
  const playingPhrase = ref<string | null>(null)
  const pageNarrating = ref(false)
  let narrateLockTimer = 0

  function clearNarrateLock() {
    if (narrateLockTimer) {
      window.clearTimeout(narrateLockTimer)
      narrateLockTimer = 0
    }
    pageNarrating.value = false
  }

  function startNarrateLock() {
    if (narrateLockTimer) {
      window.clearTimeout(narrateLockTimer)
      narrateLockTimer = 0
    }
    pageNarrating.value = true
    narrateLockTimer = window.setTimeout(() => {
      narrateLockTimer = 0
      pageNarrating.value = false
    }, PAGE_NARRATE_LOCK_MS)
  }

  function clearFollow() {
    cancelFollowLoop()
    followIndex.value = null
  }

  function startFollow(token: number, cues: WordCue[]) {
    cancelFollowLoop()
    const el = element()
    const tick = () => {
      if (seq !== token || el.ended || el.paused) {
        followIndex.value = null
        followRaf = 0
        return
      }
      followIndex.value = followWordAt(cues, el.currentTime * 1000)
      followRaf = requestAnimationFrame(tick)
    }
    tick()
  }

  function clearPlaying(token: number) {
    if (seq !== token) return
    clearFollow()
    clearNarrateLock()
    playingLang.value = null
    playingWord.value = null
    playingPhrase.value = null
  }

  function stop() {
    stopShared()
    clearFollow()
    clearNarrateLock()
    playingLang.value = null
    playingWord.value = null
    playingPhrase.value = null
  }

  function zhClipAudioSrc(text: string): string {
    const clean = plainSpeakText(text)
    if (!clean) return ''
    const rel = `audio/zh-clips/${zhClipHash(clean)}.mp3`
    return hashes[rel] ? mediaUrl(rel) : ''
  }

  function speakZhText(
    spokenZh: string,
    token: number,
    onDone: () => void,
    options: PlayOptions = {},
  ) {
    const src = zhClipAudioSrc(spokenZh)
    if (src) {
      playFile(src, spokenZh, 'zh', token, onDone, 1, options)
      return
    }
    systemSpeak(spokenZh, 'zh', token, onDone, 1, true)
  }

  function playLine(lang: SpeechLang, options: PlayOptions = {}) {
    const current = page.value
    if (!current) return
    const text = plainSpeakText(lang === 'zh' ? current.zh : current.en)
    if (!text) return
    const speed = lang === 'en' ? voiceRate.value : 1
    stopShared()
    clearNarrateLock()
    const token = seq
    playingLang.value = lang
    playingWord.value = null
    followIndex.value = null
    playingPhrase.value = null
    const done = () => {
      clearPlaying(token)
      options.onEnded?.()
    }
    const blocked = () => {
      clearPlaying(token)
      options.onBlocked?.()
    }
    const skip = () => {
      clearPlaying(token)
    }
    if (lang === 'zh') {
      const zhFile = String(current.audioZh || '').trim()
      if (zhFile) {
        playFile(mediaUrl(zhFile), text, 'zh', token, done, 1, {
          ...options,
          onBlocked: blocked,
          onSilentFail: skip,
        })
        return
      }
      if (options.silent) {
        skip()
        return
      }
      systemSpeak(text, 'zh', token, done, 1, true)
      return
    }
    const file = String(current.audioEn || '').trim()
    const wantFollow = Boolean(file)
    if (file) {
      startNarrateLock()
      playFile(mediaUrl(file), text, lang, token, done, speed, {
        ...options,
        onBlocked: blocked,
        onSilentFail: skip,
        onPlaying: wantFollow
          ? () => {
              void loadTimings(timingsPathFromAudio(file)).then((data) => {
                const el = element()
                if (seq !== token || !data || el.paused || el.ended) return
                const cues = data[current.id]
                if (!cues?.length) return
                startFollow(token, cues)
              })
            }
          : undefined,
      })
      return
    }
    if (options.silent) {
      skip()
      return
    }
    startNarrateLock()
    systemSpeak(text, lang, token, done, speed)
  }

  function wordAudioSrc(word: string): string {
    const key = word.trim().toLowerCase()
    if (!key) return ''
    const rel = `games/wormhole-orchard/audio/${key}.mp3`
    return hashes[rel] ? mediaUrl(rel) : ''
  }

  function playWord(word: string) {
    const spokenEn = plainSpeakText(word)
    if (!spokenEn) return
    const src = wordAudioSrc(spokenEn)
    if (!src) {
      playDevice(spokenEn, 'en')
      return
    }
    stopShared()
    clearNarrateLock()
    const token = seq
    playingLang.value = null
    playingWord.value = spokenEn
    followIndex.value = null
    playingPhrase.value = null
    playFile(src, spokenEn, 'en', token, () => clearPlaying(token), voiceRate.value)
  }

  function playWordThenZh(word: string, zh?: string | null) {
    const spokenEn = plainSpeakText(word)
    if (!spokenEn) return
    stopShared()
    clearNarrateLock()
    const token = seq
    playingLang.value = null
    playingWord.value = spokenEn
    followIndex.value = null
    playingPhrase.value = null
    const done = () => clearPlaying(token)
    const spokenZh = plainSpeakText(zh || '')
    const afterEn = () => {
      if (seq !== token) return
      if (!spokenZh) {
        done()
        return
      }
      phraseGapTimer = window.setTimeout(() => {
        phraseGapTimer = 0
        if (seq !== token) return
        playingLang.value = 'zh'
        speakZhText(spokenZh, token, done)
      }, PHRASE_GAP_MS)
    }
    const src = wordAudioSrc(spokenEn)
    if (src) {
      playFile(src, spokenEn, 'en', token, afterEn, voiceRate.value)
      return
    }
    systemSpeak(spokenEn, 'en', token, afterEn, 1, true)
  }

  function playDevice(text: string, lang: SpeechLang) {
    const spoken = plainSpeakText(text)
    if (!spoken) return
    stopShared()
    clearNarrateLock()
    const token = seq
    playingLang.value = lang === 'zh' ? 'zh' : null
    playingWord.value = lang === 'en' ? spoken : null
    followIndex.value = null
    playingPhrase.value = null
    const done = () => clearPlaying(token)
    if (lang === 'zh') {
      speakZhText(spoken, token, done)
      return
    }
    systemSpeak(spoken, lang, token, done, 1, true)
  }

  function phraseSlug(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56)
  }

  function phraseAudioSrc(spokenEn: string): string {
    const slug = phraseSlug(spokenEn)
    if (slug) {
      const rel = `audio/phrases/${slug}.mp3`
      if (hashes[rel]) return mediaUrl(rel)
    }
    const current = page.value
    if (current?.audioEn && plainSpeakText(current.en).toLowerCase() === spokenEn.toLowerCase()) {
      return mediaUrl(current.audioEn)
    }
    return wordAudioSrc(spokenEn)
  }

  function playPhrase(en: string, zh?: string | null) {
    const spokenEn = plainSpeakText(en)
    if (!spokenEn) return
    stopShared()
    clearNarrateLock()
    const token = seq
    playingLang.value = null
    playingWord.value = null
    followIndex.value = null
    playingPhrase.value = spokenEn
    const done = () => clearPlaying(token)
    const spokenZh = plainSpeakText(zh || '')
    const afterEn = () => {
      if (seq !== token) return
      if (!spokenZh) {
        done()
        return
      }
      phraseGapTimer = window.setTimeout(() => {
        phraseGapTimer = 0
        if (seq !== token) return
        speakZhText(spokenZh, token, done)
      }, PHRASE_GAP_MS)
    }
    const src = phraseAudioSrc(spokenEn)
    if (src) {
      playFile(src, spokenEn, 'en', token, afterEn, 1)
      return
    }
    systemSpeak(spokenEn, 'en', token, afterEn, 1, true)
  }

  onMounted(() => {
    if (typeof window === 'undefined') return
    window.addEventListener('pointerdown', unlockAudio, { capture: true })
  })

  watch(
    () => page.value?.id,
    () => stop(),
  )

  onUnmounted(() => {
    stop()
    window.removeEventListener('pointerdown', unlockAudio, { capture: true })
  })

  return {
    playingLang,
    playingWord,
    followIndex,
    playingPhrase,
    pageNarrating,
    playLine,
    playWord,
    playWordThenZh,
    playDevice,
    playPhrase,
    stop,
  }
}
