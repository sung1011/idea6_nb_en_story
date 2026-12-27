import { onUnmounted, ref, watch } from 'vue'

/**
 * Shared interactive stage sizing, ResizeObserver, and pointer-coordinate helpers
 * used across pointer-driven games (Slingshot, Rain Basket, Submarine, Spotlight).
 */
export function useCanvasStage(onResize?: (width: number, height: number) => void) {
  const stageRef = ref<HTMLElement | null>(null)
  const stageW = ref(0)
  const stageH = ref(0)

  let resizeObserver: ResizeObserver | null = null

  function syncSize() {
    const el = stageRef.value
    if (!el) return
    const w = el.clientWidth || 0
    const h = el.clientHeight || 0
    stageW.value = w
    stageH.value = h
    onResize?.(w, h)
  }

  function localPoint(event: PointerEvent): { x: number; y: number } {
    const el = stageRef.value
    if (!el) return { x: 0, y: 0 }
    const box = el.getBoundingClientRect()
    return {
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    }
  }

  function capturePointer(pointerId: number) {
    try {
      stageRef.value?.setPointerCapture(pointerId)
    } catch {
      /* already captured */
    }
  }

  function releasePointer(pointerId: number) {
    try {
      stageRef.value?.releasePointerCapture(pointerId)
    } catch {
      /* already released */
    }
  }

  watch(stageRef, (el) => {
    resizeObserver?.disconnect()
    resizeObserver = null
    if (!el || typeof ResizeObserver === 'undefined') return
    resizeObserver = new ResizeObserver(() => syncSize())
    resizeObserver.observe(el)
    syncSize()
  })

  onUnmounted(() => {
    resizeObserver?.disconnect()
    resizeObserver = null
  })

  return {
    stageRef,
    stageW,
    stageH,
    syncSize,
    localPoint,
    capturePointer,
    releasePointer,
  }
}
