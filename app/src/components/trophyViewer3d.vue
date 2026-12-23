<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mediaUrl } from '@/utils/mediaUrl'
import { playBellDing, playMagicSweep } from '@/utils/correctChime'

const props = defineProps<{
  trophyId: string
  name: string
  nameZh: string
  unlocked: boolean
  thumbPath: string
  modelPath: string
}>()

const containerEl = ref<HTMLElement | null>(null)
const loading = ref(true)
const webglFallback = ref(false)
const autoSpin = ref(true)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let activeModel: THREE.Object3D | null = null
let rafId = 0
let resizeObserver: ResizeObserver | null = null
let spinBoostUntil = 0
let loadSeq = 0

function disposeObject(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) m.dispose()
    }
  })
}

function applyClayLook(root: THREE.Object3D, unlocked: boolean) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (!unlocked) {
          // Soft frosted alabaster mystery clay for not-yet-earned trophies
          mat.color.lerp(new THREE.Color('#ded5c3'), 0.78)
          mat.roughness = 0.78
          mat.metalness = 0.04
          mat.emissive.set('#000000')
          mat.emissiveIntensity = 0
        } else {
          mat.roughness = Math.min(0.82, Math.max(0.28, mat.roughness))
        }
        mat.needsUpdate = true
      }
    }
  })
}

function loadTrophyModel(modelRelPath: string, unlocked: boolean) {
  if (!scene) return
  const seq = ++loadSeq
  loading.value = true

  if (activeModel) {
    scene.remove(activeModel)
    disposeObject(activeModel)
    activeModel = null
  }

  const url = mediaUrl(modelRelPath)
  if (!url) {
    loading.value = false
    webglFallback.value = true
    return
  }

  const loader = new GLTFLoader()
  loader.load(
    url,
    (gltf) => {
      if (seq !== loadSeq || !scene) {
        disposeObject(gltf.scene)
        return
      }
      const root = gltf.scene
      // Center and normalize sculpture scale onto pedestal base
      const box = new THREE.Box3().setFromObject(root)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const maxDim = Math.max(size.x, size.y, size.z, 0.001)
      const targetScale = 2.05 / maxDim
      root.scale.setScalar(targetScale)
      root.position.set(
        -center.x * targetScale,
        -box.min.y * targetScale - 0.85,
        -center.z * targetScale,
      )
      applyClayLook(root, unlocked)
      scene.add(root)
      activeModel = root
      loading.value = false
    },
    undefined,
    () => {
      if (seq !== loadSeq) return
      loading.value = false
      webglFallback.value = true
    },
  )
}

function initThree() {
  const el = containerEl.value
  if (!el) return
  const width = Math.max(el.clientWidth, 260)
  const height = Math.max(el.clientHeight, 260)

  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  } catch {
    webglFallback.value = true
    loading.value = false
    return
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40)
  camera.position.set(0, 1.45, 4.45)

  // Warm storybook 3-point polymer-clay studio lighting
  const hemi = new THREE.HemisphereLight('#fff9eb', '#cfe7e3', 1.15)
  scene.add(hemi)

  const key = new THREE.DirectionalLight('#fff2d6', 2.0)
  key.position.set(-3.2, 5.2, 4.2)
  key.castShadow = true
  key.shadow.mapSize.set(512, 512)
  key.shadow.radius = 4
  scene.add(key)

  const fill = new THREE.DirectionalLight('#bcebe6', 0.95)
  fill.position.set(4.0, 2.2, 2.8)
  scene.add(fill)

  const rim = new THREE.DirectionalLight('#ffdcb3', 1.1)
  rim.position.set(0.4, 3.8, -4.4)
  scene.add(rim)

  // Subtle clay turntable shadow floor disc
  const shadowFloor = new THREE.Mesh(
    new THREE.CircleGeometry(1.55, 40),
    new THREE.ShadowMaterial({ opacity: 0.16 }),
  )
  shadowFloor.rotation.x = -Math.PI / 2
  shadowFloor.position.y = -0.86
  shadowFloor.receiveShadow = true
  scene.add(shadowFloor)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.minDistance = 2.6
  controls.maxDistance = 6.2
  controls.minPolarAngle = 0.35
  controls.maxPolarAngle = Math.PI * 0.54
  controls.target.set(0, 0.08, 0)
  controls.autoRotate = autoSpin.value
  controls.autoRotateSpeed = 1.65
  controls.update()

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    autoSpin.value = false
    controls.autoRotate = false
  }

  const animate = () => {
    rafId = requestAnimationFrame(animate)
    if (!controls || !renderer || !scene || !camera) return
    const now = performance.now()
    if (now < spinBoostUntil && activeModel) {
      activeModel.rotation.y += 0.085
    }
    controls.autoRotate = autoSpin.value
    controls.update()
    renderer.render(scene, camera)
  }
  animate()

  resizeObserver = new ResizeObserver(() => {
    if (!containerEl.value || !renderer || !camera) return
    const w = Math.max(containerEl.value.clientWidth, 240)
    const h = Math.max(containerEl.value.clientHeight, 240)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  })
  resizeObserver.observe(el)

  loadTrophyModel(props.modelPath, props.unlocked)
}

function resetCamera() {
  playBellDing()
  if (camera && controls) {
    camera.position.set(0, 1.45, 4.45)
    controls.target.set(0, 0.08, 0)
    controls.update()
  }
  if (activeModel) {
    activeModel.rotation.y = 0
  }
}

function toggleSpin() {
  autoSpin.value = !autoSpin.value
  playBellDing()
}

function celebrateSpin() {
  if (props.unlocked) playMagicSweep()
  else playBellDing()
  spinBoostUntil = performance.now() + 850
}

watch(
  () => [props.modelPath, props.unlocked] as const,
  ([nextPath, nextUnlocked]) => {
    if (webglFallback.value) return
    loadTrophyModel(nextPath, nextUnlocked)
  },
)

onMounted(() => {
  initThree()
})

onUnmounted(() => {
  if (rafId) cancelAnimationFrame(rafId)
  if (resizeObserver) resizeObserver.disconnect()
  if (activeModel && scene) {
    scene.remove(activeModel)
    disposeObject(activeModel)
    activeModel = null
  }
  if (controls) controls.dispose()
  if (renderer) {
    renderer.dispose()
    renderer.domElement.remove()
  }
  renderer = null
  scene = null
  camera = null
  controls = null
})
</script>

<template>
  <div class="viewer-shell" :class="{ locked: !unlocked }">
    <div v-if="webglFallback" class="fallback-stage">
      <img
        :src="mediaUrl(thumbPath) ?? ''"
        :alt="name"
        class="fallback-img"
        :class="{ 'is-locked': !unlocked }"
      />
    </div>
    <div v-else ref="containerEl" class="canvas-stage" aria-label="Interactive 3D trophy turntable" />

    <div v-if="loading && !webglFallback" class="viewer-loading" role="status">
      <span class="spin-star" aria-hidden="true">★</span>
      <span>Loading 3D clay trophy…</span>
    </div>

    <div class="viewer-controls">
      <button type="button" class="ctrl-btn" @click="celebrateSpin" aria-label="Celebrate spin">
        <span>✨ Twirl</span>
      </button>
      <button type="button" class="ctrl-btn" @click="toggleSpin" :aria-pressed="autoSpin">
        <span>{{ autoSpin ? '⏸ Pause' : '▶ Auto-Spin' }}</span>
      </button>
      <button type="button" class="ctrl-btn" @click="resetCamera" aria-label="Reset camera view">
        <span>↺ Reset</span>
      </button>
    </div>

    <p class="drag-hint">Drag to spin 360° · 拖动 360° 旋转观赏</p>
  </div>
</template>

<style scoped>
.viewer-shell {
  position: relative;
  width: 100%;
  height: 320px;
  border-radius: 24px;
  border: 2.5px solid var(--outline);
  background: radial-gradient(circle at 50% 42%, #fffdf6 0%, #f7edd6 68%, #ebd9b4 100%);
  overflow: hidden;
  box-shadow:
    inset 0 2px 0 rgba(255, 255, 255, 0.88),
    0 5px 0 rgba(43, 60, 56, 0.2);
}

.viewer-shell.locked {
  background: radial-gradient(circle at 50% 42%, #f8f5ec 0%, #e9e2d2 72%, #dcd3bf 100%);
}

.canvas-stage,
.fallback-stage {
  width: 100%;
  height: 100%;
  cursor: grab;
}

.canvas-stage:active {
  cursor: grabbing;
}

.fallback-stage {
  display: grid;
  place-items: center;
  cursor: default;
}

.fallback-img {
  width: 240px;
  height: 240px;
  object-fit: contain;
  border-radius: 20px;
}

.fallback-img.is-locked {
  filter: saturate(0.22) brightness(0.96);
}

.viewer-loading {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(250, 244, 230, 0.72);
  color: var(--teal-dark);
  font-size: 0.9rem;
  font-weight: 800;
  pointer-events: none;
}

.spin-star {
  font-size: 1.5rem;
  color: #df9822;
  animation: gentle-spin 1.4s linear infinite;
}

.viewer-controls {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  gap: 6px;
  z-index: 4;
}

.ctrl-btn {
  min-height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 2px solid var(--outline);
  background: rgba(255, 252, 243, 0.92);
  color: var(--ink);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 2px 0 rgba(43, 60, 56, 0.35);
  transition: transform 100ms ease;
}

.ctrl-btn:hover {
  transform: translateY(-1px);
  background: #fff8de;
}

.ctrl-btn:active {
  transform: translateY(1px);
}

.drag-hint {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  margin: 0;
  padding: 4px 12px;
  border-radius: 999px;
  background: rgba(255, 252, 243, 0.84);
  border: 1.5px solid rgba(43, 60, 56, 0.16);
  color: var(--muted);
  font-size: 0.75rem;
  font-weight: 700;
  white-space: nowrap;
  pointer-events: none;
}

@keyframes gentle-spin {
  to { transform: rotate(360deg); }
}

@media (min-width: 768px) {
  .viewer-shell {
    height: 370px;
  }
}
</style>
