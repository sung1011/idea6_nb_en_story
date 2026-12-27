import { onMounted, onUnmounted, ref } from 'vue'

export interface UseGameLoopOptions {
  /** Maximum per-frame delta in seconds (default 0.034s ~ 30fps cap) */
  maxDt?: number
  /** Fallback delta for first frame in seconds (default 0.016s) */
  initialDt?: number
}

/**
 * Shared requestAnimationFrame simulation loop with clamped delta-time
 * and reactive `prefers-reduced-motion: reduce` tracking.
 */
export function useGameLoop(
  onTick: (dt: number, reduceMotion: boolean, nowSec: number) => void,
  options: UseGameLoopOptions = {},
) {
  const maxDt = options.maxDt ?? 0.034
  const initialDt = options.initialDt ?? 0.016

  const reduceMotion = ref(false)
  const running = ref(false)
  const isMounted = ref(true)

  let raf = 0
  let lastStamp = 0
  let stopMotionWatch = () => {}

  function frame(now: number) {
    if (!running.value || !isMounted.value) return
    raf = requestAnimationFrame(frame)
    const dt = lastStamp ? Math.min(maxDt, Math.max(0, (now - lastStamp) / 1000)) : initialDt
    lastStamp = now
    onTick(dt, reduceMotion.value, now / 1000)
  }

  function start() {
    if (running.value || !isMounted.value) return
    running.value = true
    lastStamp = 0
    raf = requestAnimationFrame(frame)
  }

  function stop() {
    running.value = false
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
    lastStamp = 0
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reduceMotion.value = mq.matches
    const onChange = () => {
      reduceMotion.value = mq.matches
    }
    mq.addEventListener('change', onChange)
    stopMotionWatch = () => mq.removeEventListener('change', onChange)
  })

  onUnmounted(() => {
    isMounted.value = false
    stop()
    stopMotionWatch()
  })

  return {
    reduceMotion,
    running,
    isMounted,
    start,
    stop,
  }
}
