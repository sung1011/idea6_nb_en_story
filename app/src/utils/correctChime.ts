let ctx: AudioContext | null = null

type AudioContextCtor = typeof AudioContext

function sharedContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (ctx && ctx.state !== 'closed') return ctx
  const w = window as Window & { webkitAudioContext?: AudioContextCtor }
  const Ctor = window.AudioContext ?? w.webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
  } catch {
    ctx = null
  }
  return ctx
}

function strike(audio: AudioContext, freq: number, when: number, dur: number) {
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(freq, when)
  gain.gain.setValueAtTime(0.0001, when)
  gain.gain.exponentialRampToValueAtTime(0.12, when + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur)
  osc.connect(gain)
  gain.connect(audio.destination)
  osc.start(when)
  osc.stop(when + dur + 0.02)
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
  }
}

/** Resume the shared context during a pointer gesture so a later chime is allowed to play. */
export function warmCorrectChime(): void {
  try {
    const audio = sharedContext()
    if (!audio || audio.state === 'running') return
    void audio.resume().catch(() => {})
  } catch {
    /* autoplay or unsupported */
  }
}

/** Soft two-note chime (C6 → E6). Swallows autoplay and unsupported errors. */
export function playCorrectChime(): void {
  try {
    const audio = sharedContext()
    if (!audio) return
    const fire = () => {
      try {
        const now = audio.currentTime + 0.01
        strike(audio, 1046.5, now, 0.09)
        strike(audio, 1318.51, now + 0.09, 0.09)
      } catch {
        /* ignore */
      }
    }
    if (audio.state === 'running') {
      fire()
      return
    }
    void audio.resume().then(fire).catch(() => {})
  } catch {
    /* autoplay or unsupported */
  }
}
