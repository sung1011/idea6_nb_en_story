import { describe, expect, it } from 'vitest'
import storiesIndex from '../../../public/stories/index.json'
import {
  buildMagicSpellTiles,
  isPointInTarget,
  parseInteractionManifest,
} from '@/types/storyInteraction'

const rawManifests = import.meta.glob<unknown>('../../../public/stories/interactions/*.json', {
  eager: true,
  import: 'default',
})

describe('storyInteraction helpers & manifests', () => {
  it('validates interaction manifest structure and rejects malformed payloads', () => {
    expect(parseInteractionManifest(null)).toBeNull()
    expect(parseInteractionManifest({ storyId: '' })).toBeNull()
    const valid = parseInteractionManifest({
      storyId: 'flag-in-the-fog',
      version: 1,
      pages: { P01: { hotspots: [] } },
    })
    expect(valid?.storyId).toBe('flag-in-the-fog')
    expect(valid?.version).toBe(1)
  })

  it('performs aspect-corrected 16:9 circular hit-testing accurately', () => {
    expect(isPointInTarget(42, 58, 42, 58, 12, 4)).toBe(true)
    expect(isPointInTarget(57, 58, 42, 58, 12, 4)).toBe(true)
    expect(isPointInTarget(61, 58, 42, 58, 12, 4)).toBe(false)
    expect(isPointInTarget(42, 82, 42, 58, 12, 4)).toBe(true)
    expect(isPointInTarget(42, 92, 42, 58, 12, 4)).toBe(false)
  })

  it('builds scrambled phonics tiles that reconstruct the target word', () => {
    const box = buildMagicSpellTiles('box')
    expect(box.slots).toEqual(['b', 'o', 'x'])
    expect(box.tiles.map((t) => t.grapheme).sort()).toEqual(['b', 'o', 'x'])
    expect(box.tiles.map((t) => t.grapheme)).not.toEqual(['b', 'o', 'x'])

    const drum = buildMagicSpellTiles('drum')
    expect(drum.slots).toEqual(['d', 'r', 'u', 'm'])
    expect(drum.tiles).toHaveLength(4)
    expect(drum.tiles.map((t) => t.grapheme)).not.toEqual(['d', 'r', 'u', 'm'])
  })

  it('ships valid interactive manifests for every story in index.json with balanced story beats', () => {
    const entries = Object.entries(rawManifests)
    expect(storiesIndex.length).toBeGreaterThanOrEqual(20)
    expect(entries).toHaveLength(storiesIndex.length)

    for (const [path, raw] of entries) {
      const slug = path.split('/').pop()!.replace(/\.json$/, '')
      const parsed = parseInteractionManifest(raw)
      expect(parsed, `manifest ${slug} should parse`).not.toBeNull()
      expect(parsed!.storyId).toBe(slug)

      const pages = Object.values(parsed!.pages)
      const totalHotspots = pages.reduce((acc, p) => acc + (p.hotspots?.length ?? 0), 0)
      const beats = pages.flatMap((p) => (p.beat ? [p.beat] : []))

      expect(totalHotspots, `${slug} hotspots`).toBeGreaterThanOrEqual(7)
      expect(beats, `${slug} beats`).toHaveLength(4)

      for (const beat of beats) {
        if (beat.type === 'magic-spell') {
          const spell = buildMagicSpellTiles(beat.word)
          expect(spell.slots.length, `${slug} magic-spell ${beat.word}`).toBeGreaterThanOrEqual(2)
          expect(spell.tiles.length).toBe(spell.slots.length)
        }
      }
    }
  })
})
