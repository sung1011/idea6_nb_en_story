/** Chrome / iOS Safari drop speak() in the same turn as cancel(), or stay paused. */
const SPEAK_AFTER_CANCEL_MS = 50

let speakTimer = 0

function synthesis(): SpeechSynthesis | null {
  if (typeof window === 'undefined') return null
  return window.speechSynthesis ?? null
}

function clearSpeakTimer(): void {
  if (!speakTimer) return
  window.clearTimeout(speakTimer)
  speakTimer = 0
}

/** Deterministic 8-hex FNV-1a codepoint hash matching scripts/genZhTts.py for neural zh-clips lookup. */
export function zhClipHash(text: string): string {
  let h = 2166136261
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    h ^= cp & 0xff
    h = Math.imul(h, 16777619)
    if (cp > 0xff) {
      h ^= (cp >>> 8) & 0xff
      h = Math.imul(h, 16777619)
      if (cp > 0xffff) {
        h ^= (cp >>> 16) & 0xff
        h = Math.imul(h, 16777619)
      }
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Pick the warmest, most natural Chinese voice available on the device as an offline fallback. */
export function pickBestZhVoice(): SpeechSynthesisVoice | null {
  const synth = synthesis()
  if (!synth || typeof synth.getVoices !== 'function') return null
  const voices = synth.getVoices().filter((v) => /^zh(?:[-_]|$)/i.test(v.lang))
  if (!voices.length) return null

  function score(v: SpeechSynthesisVoice): number {
    const name = `${v.name} ${v.voiceURI}`.toLowerCase()
    const lang = v.lang.toLowerCase()
    let s = 0
    if (lang.includes('cn') || lang.includes('hans')) s += 30
    else if (lang.includes('tw') || lang.includes('sg')) s += 14
    if (name.includes('xiaoxiao')) s += 120
    if (name.includes('xiaoyi')) s += 112
    if (name.includes('yunxi')) s += 100
    if (name.includes('natural') || name.includes('neural') || name.includes('online')) s += 65
    if (name.includes('premium')) s += 55
    if (name.includes('enhanced')) s += 45
    if (name.includes('google') && name.includes('普通话')) s += 42
    if (name.includes('meijia') || name.includes('sinji') || name.includes('tingting') || name.includes('ting-ting')) s += 32
    if (name.includes('yating') || name.includes('yaoyao') || name.includes('shanshan')) s += 26
    if (name.includes('huihui')) s -= 12
    if (name.includes('compact') || name.includes('espeak') || name.includes('eloquence') || name.includes('novelty')) s -= 60
    return s
  }

  let best = voices[0]!
  let bestScore = score(best)
  for (let i = 1; i < voices.length; i += 1) {
    const candidate = voices[i]!
    const candidateScore = score(candidate)
    if (candidateScore > bestScore) {
      best = candidate
      bestScore = candidateScore
    }
  }
  return best
}

export function resetSystemTts(): void {
  clearSpeakTimer()
  const synth = synthesis()
  if (!synth) return
  synth.cancel()
  if (synth.paused) synth.resume()
}

export function speakSystemTts(
  utter: SpeechSynthesisUtterance,
  shouldSpeak?: () => boolean,
): void {
  const synth = synthesis()
  if (!synth) return
  resetSystemTts()
  const kick = () => {
    if (shouldSpeak && !shouldSpeak()) return
    if (synth.paused) synth.resume()
    synth.speak(utter)
    if (synth.paused) synth.resume()
  }
  speakTimer = window.setTimeout(() => {
    speakTimer = 0
    kick()
  }, SPEAK_AFTER_CANCEL_MS)
}
