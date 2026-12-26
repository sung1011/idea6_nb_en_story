<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { hardReload, useAppVersions } from '@/composables/useAppVersions'
import { useAutoReadSetting, useReadChineseSetting } from '@/composables/useAutoRead'
import { useInteractiveMode } from '@/composables/useInteractiveMode'
import { VOICE_SPEED_MAX, VOICE_SPEED_MIN, VOICE_SPEED_STEP, useVoiceSpeed } from '@/composables/useVoiceSpeed'
import { clearAppStorage } from '@/utils/appStorage'
import { useSfxSetting } from '@/utils/correctChime'
import { useSrsPace } from '@/utils/mastery'
import {
  ADD_TO_HOME_COPY,
  addToHomeKind,
  promptInstall,
  shouldHideAddToHome,
  type AddToHomeKind,
} from '@/utils/addToHome'
import VersionRow from './versionRow.vue'
import LearningReport from './learningReport.vue'

type SettingsTab = 'general' | 'progress' | 'version' | 'gm'

const FLASH_MS = 2000

const open = ref(false)
const tab = ref<SettingsTab>('general')
const gmConfirming = ref(false)
const flash = ref('')
const { installed, history, pending, refresh, applyUpdate, clearCaches } = useAppVersions()
const { percent: voicePercent, setPercent: setVoicePercent, slower, faster, canSlower, canFaster } = useVoiceSpeed()
const { enabled: autoRead, toggle: toggleAutoRead, label: autoReadLabel } = useAutoReadSetting()
const { enabled: readChinese, toggle: toggleReadChinese, label: readChineseLabel } = useReadChineseSetting()
const { enabled: sfxEnabled, toggle: toggleSfx, label: sfxLabel } = useSfxSetting()
const { interactiveEnabled, toggleInteractive, interactiveLabel } = useInteractiveMode()
const { pace: srsPace, shortLabel: srsPaceShort, toggle: toggleSrsPace } = useSrsPace()
const hideAddHome = ref(false)
const addHomeKind = ref<AddToHomeKind>('inApp')
const addHomeHint = ref<'ios' | 'inApp' | null>(null)
const addHomeCopy = ADD_TO_HOME_COPY

defineProps<{
  cacheLabel?: string
  cacheFade?: boolean
}>()

const emit = defineEmits<{
  reviewWeak: []
  openQuiz: []
}>()

function onPracticeWeak() {
  close()
  emit('reviewWeak')
}

function onOpenQuiz() {
  close()
  emit('openQuiz')
}

function onVoiceInput(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  setVoicePercent(value)
}

let flashTimer = 0

function showFlash(message: string) {
  flash.value = message
  if (flashTimer) window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => {
    flash.value = ''
    flashTimer = 0
  }, FLASH_MS)
}

function toggle() {
  open.value = !open.value
  if (open.value) gmConfirming.value = false
}

function close() {
  open.value = false
  gmConfirming.value = false
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    close()
  }
}

async function checkUpdate() {
  await refresh()
  if (pending.value.length) {
    showFlash('Update available')
    return
  }
  showFlash("You're up to date.")
}

async function onClearCache() {
  showFlash('Cache cleared.')
  await clearCaches(FLASH_MS)
}

function resetLocalState() {
  clearAppStorage()
  hardReload()
}

function refreshAddHome() {
  hideAddHome.value = shouldHideAddToHome()
}

async function onAddHome() {
  if (addHomeKind.value === 'prompt') {
    addHomeHint.value = null
    const result = await promptInstall()
    if (result === 'missing') showFlash(addHomeCopy.almostReady)
    return
  }
  addHomeHint.value = addHomeKind.value === 'ios' ? 'ios' : 'inApp'
}

let addHomeMedia: MediaQueryList | null = null

onMounted(() => {
  window.addEventListener('keydown', onKey)
  addHomeKind.value = addToHomeKind(navigator.userAgent, {
    maxTouchPoints: navigator.maxTouchPoints,
  })
  refreshAddHome()
  window.addEventListener('appinstalled', refreshAddHome)
  addHomeMedia = window.matchMedia('(display-mode: standalone)')
  addHomeMedia.addEventListener('change', refreshAddHome)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('appinstalled', refreshAddHome)
  addHomeMedia?.removeEventListener('change', refreshAddHome)
  if (flashTimer) window.clearTimeout(flashTimer)
})
</script>

<template>
  <div class="settings">
    <p
      v-if="cacheLabel"
      class="cache-hint"
      :class="{ fade: cacheFade }"
      aria-hidden="true"
    >{{ cacheLabel }}</p>
    <button
      type="button"
      class="gear"
      :aria-expanded="open"
      aria-haspopup="dialog"
      aria-controls="settings-panel"
      aria-label="Settings"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path
          fill="currentColor"
          d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.07 7.07 0 0 0-1.63-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.59.22-1.14.53-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64L4.86 11.06c-.04.31-.06.63-.06.94s.02.63.06.94L2.83 14.52a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.4.31.64.22l2.39-.96c.49.4 1.04.72 1.63.94l.36 2.54c.05.24.26.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.59-.22 1.14-.53 1.63-.94l2.39.96c.24.1.51 0 .64-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"
        />
      </svg>
    </button>

    <div
      v-if="open"
      class="backdrop"
      aria-hidden="true"
      @click="close"
    />

    <section
      v-if="open"
      id="settings-panel"
      class="panel"
      role="dialog"
      aria-label="Settings"
    >
      <div class="tabs" role="tablist" aria-label="Settings sections">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'general'"
          :class="{ active: tab === 'general' }"
          @click="tab = 'general'"
        >
          General
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'progress'"
          :class="{ active: tab === 'progress' }"
          @click="tab = 'progress'"
        >
          Report
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'version'"
          :class="{ active: tab === 'version' }"
          @click="tab = 'version'"
        >
          Version
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'gm'"
          :class="{ active: tab === 'gm' }"
          @click="tab = 'gm'"
        >
          GM
        </button>
      </div>

      <div v-if="tab === 'general'" class="pane" role="tabpanel">
        <div v-if="!hideAddHome" class="add-home">
          <div class="add-home-row">
            <div class="add-home-text">
              <p class="setting-label">{{ addHomeCopy.title }}</p>
              <p class="add-home-copy">{{ addHomeCopy.body }}</p>
            </div>
            <button
              type="button"
              class="add-home-btn"
              :aria-expanded="addHomeHint ? true : undefined"
              :aria-label="addHomeCopy.add"
              @click="onAddHome"
            >{{ addHomeCopy.add }}</button>
          </div>
          <p v-if="addHomeHint === 'ios'" class="add-home-steps">{{ addHomeCopy.iosSteps }}</p>
          <p v-if="addHomeHint === 'inApp'" class="add-home-steps">{{ addHomeCopy.inAppSteps }}</p>
        </div>
        <div class="auto-read">
          <p class="setting-label">Auto read</p>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="autoRead"
            aria-label="Auto read"
            @click="toggleAutoRead"
          >
            {{ autoReadLabel }}
          </button>
        </div>
        <div class="auto-read">
          <p class="setting-label">Read Chinese</p>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="readChinese"
            aria-label="Read Chinese"
            @click="toggleReadChinese"
          >
            {{ readChineseLabel }}
          </button>
        </div>
        <div class="auto-read">
          <p class="setting-label">Sound effects</p>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="sfxEnabled"
            aria-label="Sound effects"
            @click="toggleSfx"
          >
            {{ sfxLabel }}
          </button>
        </div>
        <div class="auto-read">
          <p class="setting-label">✨ Interactive stories</p>
          <button
            type="button"
            class="switch"
            role="switch"
            :aria-checked="interactiveEnabled"
            aria-label="Interactive stories"
            @click="toggleInteractive"
          >
            {{ interactiveLabel }}
          </button>
        </div>
        <div class="auto-read">
          <div class="pace-text">
            <p class="setting-label">🧠 Memory curve pace</p>
            <p class="pace-sub">
              {{ srsPace === 'intensive' ? '4h · 1d · 3d · 7d' : '1d · 3d · 7d · 21d' }}
            </p>
          </div>
          <button
            type="button"
            class="switch pace-switch"
            role="switch"
            :aria-checked="srsPace === 'intensive'"
            aria-label="Memory curve pace"
            @click="toggleSrsPace"
          >
            {{ srsPaceShort }}
          </button>
        </div>
        <div class="voice-speed">
          <div class="voice-head">
            <p class="setting-label">Voice speed</p>
            <p class="voice-value" aria-live="polite">{{ voicePercent }}%</p>
          </div>
          <div class="voice-controls">
            <button
              type="button"
              class="ghost step"
              aria-label="Decrease voice speed"
              :disabled="!canSlower"
              @click="slower"
            >−</button>
            <input
              type="range"
              class="voice-slider"
              :min="VOICE_SPEED_MIN"
              :max="VOICE_SPEED_MAX"
              :step="VOICE_SPEED_STEP"
              :value="voicePercent"
              aria-label="Voice speed"
              @input="onVoiceInput"
            />
            <button
              type="button"
              class="ghost step"
              aria-label="Increase voice speed"
              :disabled="!canFaster"
              @click="faster"
            >+</button>
          </div>
        </div>
      </div>

      <div v-else-if="tab === 'progress'" class="pane" role="tabpanel">
        <LearningReport @practice-weak="onPracticeWeak" @open-quiz="onOpenQuiz" />
      </div>

      <div v-else-if="tab === 'version'" class="pane" role="tabpanel">
        <div class="pane-head">
          <p class="current">
            Current version
            <strong>{{ installed?.version || '—' }}</strong>
          </p>
          <div class="version-actions">
            <button type="button" class="action" @click="checkUpdate">
              Check for updates
            </button>
            <button type="button" class="ghost" @click="onClearCache">
              Clear cache
            </button>
          </div>
        </div>
        <div class="history" aria-label="Last 10 versions">
          <VersionRow
            v-for="group in history"
            :key="group.version"
            :version="group.version"
            :date="group.date"
            :summaries="group.summaries"
          />
        </div>
      </div>

      <div v-else-if="tab === 'gm'" class="pane" role="tabpanel">
        <p class="gm-copy">Clear reading progress and acknowledged versions on this device, then reload.</p>
        <template v-if="!gmConfirming">
          <button type="button" class="danger" @click="gmConfirming = true">
            Reset all data
          </button>
        </template>
        <div v-else class="confirm">
          <p>This will erase local data on this device. This cannot be undone.</p>
          <div class="confirm-actions">
            <button type="button" class="ghost" @click="gmConfirming = false">
              Cancel
            </button>
            <button type="button" class="danger" @click="resetLocalState">
              Reset all data
            </button>
          </div>
        </div>
      </div>
    </section>

    <aside
      v-if="flash"
      class="toast notice"
      aria-live="polite"
    >
      {{ flash }}
    </aside>
    <aside
      v-else-if="!open && pending.length"
      class="toast popover"
      aria-live="polite"
      aria-label="Available updates"
    >
      <button type="button" class="action sticky" @click="applyUpdate">
        Update
      </button>
      <VersionRow
        v-for="group in pending"
        :key="group.version"
        :version="group.version"
        :date="group.date"
        :summaries="group.summaries"
      />
    </aside>
  </div>
</template>

<style scoped>
.settings {
  position: relative;
  z-index: 50;
  flex-shrink: 0;
}

.cache-hint {
  position: absolute;
  right: 0;
  bottom: calc(100% + 2px);
  margin: 0;
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: 0.01em;
  white-space: nowrap;
  opacity: 0.4;
  pointer-events: none;
  transition: opacity 0.8s ease;
}

.cache-hint.fade {
  opacity: 0;
}

.gear {
  position: relative;
  z-index: 46;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 50%;
  border: 2.5px solid var(--outline);
  background: linear-gradient(180deg, #fffdf8 0%, #f1e5ca 100%);
  color: var(--ink);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.9),
    0 3px 0 var(--outline);
  transition: transform 90ms ease, box-shadow 90ms ease;
}

.gear:active {
  transform: translateY(2px);
  box-shadow: 0 1px 0 var(--outline);
}

.backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: rgba(35, 51, 47, 0.22);
  backdrop-filter: blur(2px);
}

.panel,
.toast {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  z-index: 45;
  width: min(360px, calc(100vw - 36px));
  max-height: min(72vh, 560px);
  overflow: auto;
  padding: 14px;
  border-radius: 24px;
  border: 3px solid var(--outline);
  background: var(--paper);
  box-shadow: var(--book-stack);
}

.add-home {
  margin-bottom: 10px;
  padding: 12px 14px;
  border-radius: 18px;
  border: 1.5px solid rgba(43, 60, 56, 0.15);
  background: var(--teal-light);
}

.add-home-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.add-home-text {
  min-width: 0;
}

.add-home-copy,
.add-home-steps {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 0.9rem;
  font-weight: 500;
  line-height: 1.35;
}

.add-home-steps {
  color: var(--ink);
  font-weight: 600;
}

.add-home-btn {
  flex-shrink: 0;
  min-height: 40px;
  min-width: 68px;
  margin: 0;
  padding: 6px 14px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: var(--teal);
  color: white;
  font-size: 0.96rem;
  font-weight: 800;
  box-shadow: 0 2px 0 var(--outline);
}

.auto-read {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  padding: 10px 14px;
  border-radius: 18px;
  border: 1.5px solid rgba(43, 60, 56, 0.14);
  background: var(--cream);
}

.auto-read .setting-label {
  margin: 0;
}

.pace-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pace-sub {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--muted);
}

.pace-switch {
  white-space: nowrap;
  font-size: 0.86rem;
  padding: 6px 12px;
}

.switch {
  min-height: 40px;
  min-width: 68px;
  margin: 0;
  padding: 6px 14px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: var(--paper);
  color: var(--ink);
  font-size: 0.96rem;
  font-weight: 800;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.25);
}

.switch[aria-checked='true'] {
  background: var(--teal);
  color: white;
  box-shadow: 0 2px 0 var(--outline);
}

.voice-speed {
  margin: 0;
  padding: 12px 14px;
  border-radius: 18px;
  border: 1.5px solid rgba(43, 60, 56, 0.14);
  background: var(--cream);
}

.voice-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.setting-label,
.voice-value {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 700;
}

.voice-value {
  color: var(--teal-dark);
}

.voice-controls {
  display: grid;
  grid-template-columns: 42px 1fr 42px;
  align-items: center;
  gap: 10px;
}

.voice-slider {
  width: 100%;
  min-height: 32px;
  accent-color: var(--teal);
}

.ghost.step {
  min-height: 42px;
  width: 42px;
  margin: 0;
  padding: 0;
  border-radius: 50%;
  border-width: 2px;
  font-size: 1.28rem;
  line-height: 1;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.22);
}

.ghost.step:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  box-shadow: none;
}

.tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 12px;
  padding: 4px;
  border-radius: 999px;
  background: var(--cream);
  border: 2px solid rgba(43, 60, 56, 0.22);
}

.tabs button {
  flex: 1;
  min-height: 40px;
  padding: 6px 4px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--muted);
}

.tabs button.active {
  background: var(--paper);
  color: var(--teal-dark);
  box-shadow: 0 2px 4px rgba(43, 60, 56, 0.12);
}

.pane-head {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: -4px -4px 12px;
  padding: 4px 4px 8px;
  background: var(--paper);
}

.current {
  margin: 0 0 12px;
  font-size: 1.05rem;
  font-weight: 600;
}

.current strong {
  margin-left: 6px;
  color: var(--teal-dark);
}

.history,
.toast {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.history {
  margin-top: 12px;
}

.toast.notice {
  z-index: 47;
  width: max-content;
  max-width: min(360px, calc(100vw - 48px));
  font-weight: 700;
  font-size: 1.05rem;
}

.toast.popover {
  max-height: min(70vh, 560px);
}

.gm-copy,
.confirm p {
  margin: 0;
  color: var(--muted);
  font-weight: 500;
  line-height: 1.45;
}

.version-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.action,
.danger,
.ghost {
  min-height: 52px;
  width: 100%;
  margin-top: 14px;
  padding: 12px 16px;
  border-radius: 16px;
  border: 3px solid #2f3f3b;
  font-size: 1.05rem;
  font-weight: 700;
}

.version-actions .action,
.version-actions .ghost,
.toast .action {
  margin-top: 0;
}

.toast .action.sticky {
  position: sticky;
  top: 0;
  z-index: 1;
}

.action {
  background: var(--teal);
  color: white;
}

.danger {
  background: var(--coral);
  color: white;
}

.ghost {
  background: var(--paper);
  color: var(--ink);
}

.confirm-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.confirm-actions .danger,
.confirm-actions .ghost {
  margin-top: 12px;
}
</style>
