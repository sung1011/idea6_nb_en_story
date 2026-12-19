import type { LearnItem } from '@/types/story'
import { segmentPhonics } from '@/utils/phonics'
import { pickWeightedWords } from '@/utils/mastery'
import { shuffleList } from '@/utils/wordMatchGarden'

export const TILE_BUILDER_ROUNDS = 6

export interface TileChoice {
  id: string
  grapheme: string
  isDistractor: boolean
}

export interface TilePuzzle {
  word: string
  gloss: string
  image: string
  slots: string[]
  tiles: TileChoice[]
}

const DISTRACTOR_POOL = ['a', 'e', 'i', 'o', 'u', 'm', 's', 't', 'p', 'b', 'c', 'g', 'r', 'n', 'd', 'f', 'h', 'l', 'w']

export function pickTileBuilderWords(items: readonly LearnItem[], count = TILE_BUILDER_ROUNDS): LearnItem[] {
  const eligible = items.filter((item) => {
    const clean = item.word.trim().toLowerCase().replace(/[^a-z]/g, '')
    return clean.length >= 2 && clean.length <= 7
  })
  return shuffleList(pickWeightedWords(eligible, Math.min(count, eligible.length)))
}

export function buildTilePuzzle(item: LearnItem, includeDistractors = false): TilePuzzle {
  const slots = segmentPhonics(item.word)
  const tiles: TileChoice[] = slots.map((g, idx) => ({
    id: `slot-${idx}-${g}`,
    grapheme: g,
    isDistractor: false,
  }))

  if (includeDistractors && slots.length <= 5) {
    const used = new Set(slots.map((s) => s.toLowerCase()))
    const candidates = shuffleList(DISTRACTOR_POOL.filter((c) => !used.has(c)))
    const extraCount = slots.length <= 3 ? 2 : 1
    for (let i = 0; i < extraCount && i < candidates.length; i += 1) {
      const ch = candidates[i]!
      tiles.push({
        id: `extra-${i}-${ch}`,
        grapheme: ch,
        isDistractor: true,
      })
    }
  }

  let shuffled = shuffleList(tiles)
  // Avoid giving the exact solved order right out of the box when length >= 2
  if (slots.length >= 2 && shuffled.slice(0, slots.length).every((t, i) => t.grapheme === slots[i])) {
    const first = shuffled[0]!
    const last = shuffled[shuffled.length - 1]!
    if (first.grapheme !== last.grapheme) {
      shuffled = [last, ...shuffled.slice(1, -1), first]
    } else if (shuffled.length >= 3) {
      shuffled = [...shuffled.slice(1), first]
    }
  }

  return {
    word: item.word,
    gloss: item.gloss || '',
    image: item.image || '',
    slots,
    tiles: shuffled,
  }
}
