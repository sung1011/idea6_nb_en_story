import { createApp } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/fredoka/400.css'
import '@fontsource/fredoka/500.css'
import '@fontsource/fredoka/600.css'
import '@fontsource/fredoka/700.css'
import './style.css'
import { clearStaleDisplayModeKeys } from './utils/appStorage'
import { captureInstallPrompt } from './utils/addToHome'
import { loadMediaManifest } from './utils/mediaUrl'
import App from './app.vue'

async function bootstrap() {
  captureInstallPrompt()
  clearStaleDisplayModeKeys()
  registerSW({ immediate: true })
  await loadMediaManifest()
  createApp(App).mount('#app')
}

void bootstrap()
