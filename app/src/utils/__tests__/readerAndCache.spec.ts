import { describe, expect, it } from 'vitest'
import { classifySwipe } from '@/composables/useReaderNav'
import { parseEnSegments } from '@/utils/parseEn'
import { phonicsSpeakCue, segmentPhonics } from '@/utils/phonics'
import { zhClipHash } from '@/utils/systemTts'
import {
  MAX_CACHED_STORIES,
  shouldPreserveOnEvict,
  storyIdFromMediaUrl,
  touchStoryLru,
} from '@/utils/storyCacheLru'

describe('storyCacheLru', () => {
  it('keeps the 3 most recent stories and evicts oldest ones cleanly', () => {
    expect(MAX_CACHED_STORIES).toBe(3)
    let kept: string[] = []

    let res = touchStoryLru(kept, 'flag-in-the-fog')
    expect(res).toEqual({ kept: ['flag-in-the-fog'], evicted: [] })
    kept = res.kept

    res = touchStoryLru(kept, 'spot-the-cub')
    kept = res.kept
    res = touchStoryLru(kept, 'a-lot-of-dots')
    expect(res).toEqual({
      kept: ['a-lot-of-dots', 'spot-the-cub', 'flag-in-the-fog'],
      evicted: [],
    })
    kept = res.kept

    // Re-opening an already cached story moves it to front with zero evictions
    res = touchStoryLru(kept, 'flag-in-the-fog')
    expect(res).toEqual({
      kept: ['flag-in-the-fog', 'a-lot-of-dots', 'spot-the-cub'],
      evicted: [],
    })
    kept = res.kept

    // Opening a 4th story evicts the least recently used story ('spot-the-cub')
    res = touchStoryLru(kept, 'star-island-parade')
    expect(res).toEqual({
      kept: ['star-island-parade', 'flag-in-the-fog', 'a-lot-of-dots'],
      evicted: ['spot-the-cub'],
    })
  })

  it('extracts story IDs from story image/audio URLs while ignoring shared media', () => {
    expect(
      storyIdFromMediaUrl('https://sung1011.github.io/idea6_nb_en_story/images/mia-can-cook/p01.webp?v=abc123'),
    ).toBe('mia-can-cook')
    expect(
      storyIdFromMediaUrl('/idea6_nb_en_story/audio/star-island-parade/p24-en.mp3?v=999'),
    ).toBe('star-island-parade')
    expect(
      storyIdFromMediaUrl('https://sung1011.github.io/idea6_nb_en_story/audio/phrases/a-red-flag.mp3?v=123'),
    ).toBeNull()
    expect(
      storyIdFromMediaUrl('https://sung1011.github.io/idea6_nb_en_story/audio/zh-clips/1a2b3c4d.mp3?v=123'),
    ).toBeNull()
    expect(
      storyIdFromMediaUrl('https://sung1011.github.io/idea6_nb_en_story/games/wormhole-orchard/audio/flag.mp3'),
    ).toBeNull()
  })

  it('preserves chapter Page 1 assets and cover thumbs on LRU eviction while pruning later pages', () => {
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/images/mia-can-cook/p01.webp?v=123')).toBe(true)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/images/mia-can-cook/cover-sm.webp?v=123')).toBe(true)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/audio/mia-can-cook/p01-en.mp3?v=123')).toBe(true)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/audio/mia-can-cook/p01-zh.mp3?v=123')).toBe(true)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/audio/mia-can-cook/timings.json?v=123')).toBe(true)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/images/mia-can-cook/p02.webp?v=123')).toBe(false)
    expect(shouldPreserveOnEvict('/idea6_nb_en_story/audio/mia-can-cook/p14-en.mp3?v=123')).toBe(false)
  })

  it('computes deterministic 8-hex zhClipHash for Chinese glosses and phrases', () => {
    const h = zhClipHash('大雾里的小红旗')
    expect(h).toMatch(/^[0-9a-f]{8}$/)
    expect(zhClipHash('大雾里的小红旗')).toBe(h)
    expect(zhClipHash('大雾里的小红旗')).not.toBe(zhClipHash('池塘边露营'))
  })
})

describe('classifySwipe', () => {
  it('detects clean horizontal left/right swipes and rejects vertical scrolls or slow drags', () => {
    expect(classifySwipe(-90, 10, 220)).toBe('next')
    expect(classifySwipe(95, -12, 300)).toBe('prev')
    // Too short
    expect(classifySwipe(-30, 0, 150)).toBeNull()
    // Too slow
    expect(classifySwipe(-120, 0, 900)).toBeNull()
    // Mostly vertical scroll
    expect(classifySwipe(-60, 60, 200)).toBeNull()
  })
})

describe('parseEnSegments & Season 2 phonics cues', () => {
  it('handles punctuation, bolded plurals, and multiple highlighted words accurately', () => {
    const segs = parseEnSegments('Look! The **stars** shine over the **bridge**!', ['star', 'bridge'])
    const highlighted = segs.filter((s) => s.highlight).map((s) => s.text)
    expect(highlighted).toEqual(['stars', 'bridge'])
    const words = segs.filter((s) => s.wordIndex != null).map((s) => s.text)
    expect(words).toEqual(['Look', 'The', 'stars', 'shine', 'over', 'the', 'bridge'])
  })

  it('provides spoken phonics cues for Season 2 digraphs, vowel teams, and silent letters', () => {
    expect(segmentPhonics('beach')).toEqual(['b', 'ea', 'ch'])
    expect(phonicsSpeakCue('ea')).toBe('eee')
    expect(phonicsSpeakCue('tch')).toBe('chuh')
    expect(phonicsSpeakCue('dge')).toBe('juh')
    expect(phonicsSpeakCue('kn')).toBe('nnn')
    expect(phonicsSpeakCue('wr')).toBe('rrr')
    expect(phonicsSpeakCue('oi')).toBe('oy')
  })
})
