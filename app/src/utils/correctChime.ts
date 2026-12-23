import { computed, ref } from 'vue'
import { SFX_ENABLED_KEY } from '@/utils/appStorage'

let ctx: AudioContext | null = null

type AudioContextCtor = typeof AudioContext

const sfxEnabled = ref(readStoredSfx())

function readStoredSfx(): boolean {
  if (typeof localStorage === 'undefined') return true
  const raw = localStorage.getItem(SFX_ENABLED_KEY)
  if (raw === '0' || raw === 'false') return false
  return true
}

function persistSfx(value: boolean) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(SFX_ENABLED_KEY, value ? '1' : '0')
  } catch {
    /* ignore quota */
  }
}

export function useSfxSetting() {
  function setEnabled(next: boolean) {
    sfxEnabled.value = next
    persistSfx(next)
  }
  return {
    enabled: sfxEnabled,
    setEnabled,
    toggle: () => setEnabled(!sfxEnabled.value),
    label: computed(() => (sfxEnabled.value ? 'On' : 'Off')),
  }
}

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

function strike(
  audio: AudioContext,
  freq: number,
  when: number,
  dur: number,
  wave: OscillatorType = 'triangle',
  peak = 0.12,
) {
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = wave
  osc.frequency.setValueAtTime(freq, when)
  gain.gain.setValueAtTime(0.0001, when)
  gain.gain.exponentialRampToValueAtTime(peak, when + 0.012)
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

function withRunningAudio(run: (audio: AudioContext) => void) {
  if (!sfxEnabled.value) return
  try {
    const audio = sharedContext()
    if (!audio) return
    const fire = () => {
      try {
        run(audio)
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

/** Resume the shared context during a pointer gesture so a later chime is allowed to play. */
export function warmCorrectChime(): void {
  if (!sfxEnabled.value) return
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
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.01
    strike(audio, 1046.5, now, 0.09, 'triangle', 0.12)
    strike(audio, 1318.51, now + 0.09, 0.1, 'triangle', 0.12)
  })
}

/** Gentle marimba low double-tap (E4 → C4) for wrong picks without harsh buzzer stress. */
export function playWrongWood(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.01
    strike(audio, 329.63, now, 0.075, 'sine', 0.09)
    strike(audio, 261.63, now + 0.07, 0.095, 'sine', 0.08)
  })
}

/** Celebratory warm 4-note pentatonic arpeggio (C5 → E5 → G5 → C6) on round victory. */
export function playWinFanfare(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.015
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((freq, idx) => {
      strike(audio, freq, now + idx * 0.085, idx === 3 ? 0.24 : 0.11, 'triangle', 0.11)
    })
  })
}

/** Whisper-soft paper tick when turning story pages via swipe or button. */
export function playPageFlip(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.005
    strike(audio, 587.33, now, 0.04, 'sine', 0.04)
  })
}

/** Crisp playful pentatonic clay-block pop when placing letter tiles or pattern words. */
export function playTileTap(step = 0): void {
  withRunningAudio((audio) => {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5]
    const freq = scale[Math.abs(step) % scale.length] ?? 587.33
    const now = audio.currentTime + 0.004
    strike(audio, freq, now, 0.065, 'triangle', 0.09)
  })
}

/** Playful bubbly sparkle pop when tapping an island landmark or trophy card. */
export function playSparklePop(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.005
    strike(audio, 880, now, 0.06, 'sine', 0.085)
    strike(audio, 1318.51, now + 0.045, 0.09, 'triangle', 0.09)
  })
}

/** Warm ascending harp-like magic sweep when twirling an unlocked 3D trophy. */
export function playMagicSweep(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.01
    const notes = [659.25, 783.99, 987.77, 1318.51, 1567.98]
    notes.forEach((freq, idx) => {
      strike(audio, freq, now + idx * 0.055, idx === 4 ? 0.22 : 0.09, 'sine', 0.08)
    })
  })
}

/** Gentle ceramic/bell ding for trophy showcase interactions. */
export function playBellDing(): void {
  withRunningAudio((audio) => {
    const now = audio.currentTime + 0.008
    strike(audio, 1174.66, now, 0.16, 'sine', 0.075)
    strike(audio, 2349.32, now + 0.01, 0.12, 'sine', 0.035)
  })
}

