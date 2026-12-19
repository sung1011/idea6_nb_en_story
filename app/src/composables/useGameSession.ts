import { onUnmounted, ref } from 'vue'
import hashes from 'virtual:media-manifest'
import { playCorrectChime, playWrongWood } from '@/utils/correctChime'
import { recordGameWin, recordWordHit, recordWordMiss, useWordOnlyMode } from '@/utils/mastery'
import { mediaUrl } from '@/utils/mediaUrl'
import { pickPraiseLine } from '@/utils/praiseLine'
import { resetSystemTts, speakSystemTts } from '@/utils/systemTts'

export interface GameStarThresholds {
  threeStarMax?: number
  twoStarMax?: number
}

/** Convert total mistakes in a game round to a 1–3 star score. */
export function starsForMistakes(
  mistakes: number,
  threeStarMax = 1,
  twoStarMax = 3,
): 1 | 2 | 3 {
  if (mistakes <= threeStarMax) return 3
  if (mistakes <= twoStarMax) return 2
  return 1
}

/**
 * Shared practice-game session state: neural word audio + system TTS fallback,
 * praise burst & chimes, mistake/star tracking, Word-Only mode, and unmount cleanup.
 */
export function useGameSession(gameId: string, thresholds: GameStarThresholds = {}) {
  const threeStarMax = thresholds.threeStarMax ?? 1
  const twoStarMax = thresholds.twoStarMax ?? 3

  const burstTick = ref(0)
  const praise = ref('')
  const mistakes = ref(0)
  const earnedStars = ref<1 | 2 | 3>(3)
  const { wordOnly } = useWordOnlyMode()

  let audio: HTMLAudioElement | null = null
  let uttering: SpeechSynthesisUtterance | null = null
  let alive = true

  function stopAudio() {
    if (audio) {
      audio.pause()
      audio = null
    }
    resetSystemTts()
    uttering = null
  }

  function speakFallback(word: string, rate = 1) {
    if (!alive || typeof window === 'undefined' || !window.speechSynthesis) return
    const utter = new SpeechSynthesisUtterance(word)
    utter.lang = 'en-US'
    utter.rate = rate
    utter.pitch = 1
    uttering = utter
    speakSystemTts(utter, () => uttering === utter)
  }

  function playWordAudio(word: string, fallbackRate = 1) {
    stopAudio()
    const key = word.trim().toLowerCase()
    if (!key) return
    const file = `games/wormhole-orchard/audio/${key}.mp3`
    if (!hashes[file]) {
      speakFallback(key, fallbackRate)
      return
    }
    const src = mediaUrl(file)
    if (!src) {
      speakFallback(key, fallbackRate)
      return
    }
    const el = new Audio(src)
    audio = el
    void el.play().catch(() => {
      if (audio === el) speakFallback(key, fallbackRate)
    })
  }

  function celebrateHit(word?: string) {
    if (word) recordWordHit(word)
    praise.value = pickPraiseLine()
    burstTick.value += 1
    playCorrectChime()
  }

  function recordMiss(word?: string, playWrongSfx = true) {
    mistakes.value += 1
    if (word) recordWordMiss(word)
    if (playWrongSfx) playWrongWood()
  }

  function completeGame(storyId: string): 1 | 2 | 3 {
    const stars = starsForMistakes(mistakes.value, threeStarMax, twoStarMax)
    earnedStars.value = stars
    recordGameWin(storyId, gameId, stars)
    return stars
  }

  function resetSession() {
    stopAudio()
    burstTick.value = 0
    praise.value = ''
    mistakes.value = 0
    earnedStars.value = 3
  }

  onUnmounted(() => {
    alive = false
    stopAudio()
  })

  return {
    burstTick,
    praise,
    mistakes,
    earnedStars,
    wordOnly,
    playWordAudio,
    stopAudio,
    celebrateHit,
    recordMiss,
    completeGame,
    resetSession,
  }
}
