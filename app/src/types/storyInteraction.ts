import { segmentPhonics } from '@/utils/phonics'

export interface SceneHotspot {
  id: string
  /** Horizontal center percentage (0..100) on 16:9 illustration */
  x: number
  /** Vertical center percentage (0..100) on 16:9 illustration */
  y: number
  /** Radius as percentage of 16:9 container width (default 10) */
  r?: number
  label: string
  /** Optional canonical vocabulary word for neural audio + mastery tracking */
  word?: string
  /** Optional playful character or discovery bubble line */
  line?: string
  lineZh?: string
}

export interface ChoiceOption {
  id: string
  label: string
  word?: string
  image?: string
  correct?: boolean
  reaction?: string
}

export interface ChoiceBeat {
  type: 'choice'
  id: string
  prompt: string
  promptZh?: string
  /** When true, every option is valid (convergent micro-branch choice) */
  anyValid?: boolean
  options: ChoiceOption[]
}

export interface DragPropItem {
  id: string
  label: string
  word: string
  image: string
  correct?: boolean
}

export interface PropDragBeat {
  type: 'prop-drag'
  id: string
  prompt: string
  promptZh?: string
  targetX: number
  targetY: number
  targetR?: number
  targetLabel?: string
  successLine?: string
  props: DragPropItem[]
}

export interface MagicTapsBeat {
  type: 'magic-taps'
  id: string
  prompt: string
  promptZh?: string
  targetX: number
  targetY: number
  targetR?: number
  taps: number
  actionLabel?: string
  word?: string
  successLine?: string
}

export interface MagicSpellBeat {
  type: 'magic-spell'
  id: string
  prompt: string
  promptZh?: string
  word: string
  image?: string
  successLine?: string
}

export type StoryBeat = ChoiceBeat | PropDragBeat | MagicTapsBeat | MagicSpellBeat

export interface PageInteraction {
  hotspots?: SceneHotspot[]
  beat?: StoryBeat
}

export interface StoryInteractionManifest {
  storyId: string
  version: number
  pages: Record<string, PageInteraction>
}

export interface MagicSpellTile {
  id: string
  grapheme: string
}

/**
 * Validate and normalize a raw JSON interaction manifest.
 */
export function parseInteractionManifest(raw: unknown): StoryInteractionManifest | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.storyId !== 'string' || !obj.storyId.trim()) return null
  if (!obj.pages || typeof obj.pages !== 'object') return null
  return {
    storyId: obj.storyId.trim(),
    version: typeof obj.version === 'number' ? obj.version : 1,
    pages: obj.pages as Record<string, PageInteraction>,
  }
}

/**
 * Aspect-corrected hit test on a 16:9 illustration container.
 * `targetR` and `extraSlopPct` are percentages of the container's width.
 */
export function isPointInTarget(
  pxPct: number,
  pyPct: number,
  targetX: number,
  targetY: number,
  targetR = 12,
  extraSlopPct = 4,
): boolean {
  if (!Number.isFinite(pxPct) || !Number.isFinite(pyPct)) return false
  const dx = pxPct - targetX
  const dy = (pyPct - targetY) * (9 / 16)
  return Math.hypot(dx, dy) <= Math.max(4, targetR) + Math.max(0, extraSlopPct)
}

/**
 * Build deterministic-safe scrambled phonics tiles for an inline Magic Spell beat.
 */
export function buildMagicSpellTiles(word: string): {
  slots: string[]
  tiles: MagicSpellTile[]
} {
  const slots = segmentPhonics(word)
  const base: MagicSpellTile[] = slots.map((g, idx) => ({
    id: `ms-${idx}-${g}`,
    grapheme: g,
  }))
  if (base.length <= 1) {
    return { slots, tiles: base }
  }
  // Rotate/swap deterministically then add light shuffle so tiles never start already solved
  const rotated = [...base.slice(1), base[0]!]
  if (rotated.length >= 3) {
    const last = rotated.length - 1
    const tmp = rotated[0]!
    rotated[0] = rotated[last]!
    rotated[last] = tmp
  }
  if (rotated.every((t, i) => t.grapheme === slots[i])) {
    rotated.reverse()
  }
  return { slots, tiles: rotated }
}
