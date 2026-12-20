import { computed, ref } from 'vue'
import { INTERACTIVE_MODE_KEY } from '@/utils/appStorage'

const INTERACTIVE_DEFAULT = true

function readStored(): boolean {
  if (typeof localStorage === 'undefined') return INTERACTIVE_DEFAULT
  const raw = localStorage.getItem(INTERACTIVE_MODE_KEY)
  if (raw == null || raw === '') return INTERACTIVE_DEFAULT
  if (raw === '0' || raw === 'false') return false
  if (raw === '1' || raw === 'true') return true
  return INTERACTIVE_DEFAULT
}

const interactiveEnabled = ref<boolean>(readStored())

function persist(next: boolean) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(INTERACTIVE_MODE_KEY, next ? '1' : '0')
  } catch {
    /* ignore private mode / quota */
  }
}

export function isAuthorMode(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return new URLSearchParams(window.location.search).get('author') === '1'
  } catch {
    return false
  }
}

export function useInteractiveMode() {
  function setInteractive(next: boolean) {
    interactiveEnabled.value = next
    persist(next)
  }

  function toggleInteractive() {
    setInteractive(!interactiveEnabled.value)
  }

  return {
    interactiveEnabled,
    setInteractive,
    toggleInteractive,
    interactiveLabel: computed(() => (interactiveEnabled.value ? 'On' : 'Off')),
  }
}
