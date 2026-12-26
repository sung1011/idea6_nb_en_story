import type { EnSegment } from '@/types/story'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function splitPlainByLearnWords(text: string, learnWords: string[]): EnSegment[] {
  const unique = [...new Set(learnWords.map((word) => word.trim()).filter(Boolean))]
  if (!text) return []
  if (!unique.length) return [{ text, highlight: false }]
  const pattern = new RegExp(`\\b(${unique.map(escapeRegExp).join('|')})\\b`, 'gi')
  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => {
      const learnWord = unique.find((word) => word.toLowerCase() === part.toLowerCase())
      return learnWord
        ? { text: part, highlight: false, learnWord }
        : { text: part, highlight: false }
    })
}

const SPEAK_WORD = /[A-Za-z0-9']+/g

export function speakWords(text: string): string[] {
  return String(text ?? '').match(SPEAK_WORD) ?? []
}

function splitForFollow(
  chunk: EnSegment,
  startIndex: number,
  continuingWord: boolean,
): { parts: EnSegment[]; next: number; endsWithWord: boolean } {
  const parts: EnSegment[] = []
  let index = startIndex
  const text = chunk.text
  let last = 0
  let endsWithWord = continuingWord
  const re = new RegExp(SPEAK_WORD.source, 'g')
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if (match.index > last) {
      parts.push({ text: text.slice(last, match.index), highlight: chunk.highlight })
      endsWithWord = false
    }
    const wordIdx = endsWithWord ? index - 1 : index
    if (!endsWithWord) index += 1
    parts.push({
      text: match[0],
      highlight: chunk.highlight,
      learnWord: chunk.learnWord,
      wordIndex: wordIdx,
    })
    endsWithWord = true
    last = match.index + match[0].length
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last), highlight: chunk.highlight })
    endsWithWord = false
  }
  return { parts, next: index, endsWithWord }
}

export function parseEnSegments(en: string, learnWords: string[] = []): EnSegment[] {
  const chunks = en
    .split(/(\*\*[^*]+\*\*)/g)
    .filter((part) => part.length > 0)
    .flatMap((part) => {
      const wrapped = part.match(/^\*\*([^*]+)\*\*$/)
      if (wrapped) {
        const text = wrapped[1]
        const learnWord =
          learnWords.find((word) => word.toLowerCase() === text.toLowerCase()) ?? text
        return [{ text, highlight: true, learnWord }]
      }
      return splitPlainByLearnWords(part, learnWords)
    })
  let wordIndex = 0
  let continuingWord = false
  const out: EnSegment[] = []
  for (const chunk of chunks) {
    const split = splitForFollow(chunk, wordIndex, continuingWord)
    out.push(...split.parts)
    wordIndex = split.next
    continuingWord = split.endsWithWord
  }
  return out
}

export function findPhraseSegmentRange(
  segments: EnSegment[],
  phrase?: string | null,
): [number, number] | null {
  const target = speakWords(String(phrase ?? '')).map((w) => w.toLowerCase())
  if (!target.length) return null

  const wordSegs: Array<{ startSeg: number; endSeg: number; wordIndex: number; word: string }> = []
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]
    if (seg.wordIndex == null) continue
    const prev = wordSegs[wordSegs.length - 1]
    if (prev && prev.wordIndex === seg.wordIndex) {
      prev.endSeg = i
      prev.word += seg.text.toLowerCase()
    } else {
      wordSegs.push({
        startSeg: i,
        endSeg: i,
        wordIndex: seg.wordIndex,
        word: seg.text.toLowerCase(),
      })
    }
  }
  if (wordSegs.length < target.length) return null

  const phraseHasSentenceEnd = /[.?!]/.test(String(phrase ?? ''))
  let fallback: [number, number] | null = null

  for (let i = 0; i <= wordSegs.length - target.length; i += 1) {
    let matched = true
    for (let j = 0; j < target.length; j += 1) {
      if (wordSegs[i + j].word !== target[j]) {
        matched = false
        break
      }
    }
    if (!matched) continue
    const startSeg = wordSegs[i].startSeg
    const endSeg = wordSegs[i + target.length - 1].endSeg
    if (!fallback) fallback = [startSeg, endSeg]
    if (phraseHasSentenceEnd) return [startSeg, endSeg]
    const spanText = segments
      .slice(startSeg, endSeg + 1)
      .map((s) => s.text)
      .join('')
    if (!/[.?!]/.test(spanText)) return [startSeg, endSeg]
  }
  return fallback
}

