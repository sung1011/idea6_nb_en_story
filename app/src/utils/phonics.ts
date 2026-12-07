/**
 * Split an English picture-book word into child-friendly phonics graphemes
 * (digraphs, vowel teams, r-controlled vowels, and doubled consonant endings).
 */
const MULTI_GRAPHEMES = [
  'tch',
  'dge',
  'igh',
  'sh',
  'ch',
  'th',
  'wh',
  'ph',
  'ck',
  'ng',
  'qu',
  'ee',
  'ea',
  'oo',
  'oa',
  'ai',
  'ay',
  'oi',
  'oy',
  'ou',
  'ow',
  'aw',
  'au',
  'ar',
  'or',
  'er',
  'ir',
  'ur',
  'll',
  'ff',
  'ss',
  'zz',
  'tt',
  'dd',
  'gg',
  'bb',
  'pp',
  'nn',
  'mm',
]

export function segmentPhonics(raw: string): string[] {
  const clean = raw.trim().toLowerCase().replace(/[^a-z]/g, '')
  if (!clean) return []
  if (clean.length <= 1) return [clean]

  const parts: string[] = []
  let i = 0
  while (i < clean.length) {
    // Keep final "ce" / "ge" / "se" / "ve" together when preceded by a consonant or vowel
    const rem = clean.slice(i)
    if (rem.length === 2 && /^(ce|ge|ve|le)$/.test(rem) && i > 0) {
      parts.push(rem)
      break
    }
    let matched = ''
    for (const g of MULTI_GRAPHEMES) {
      if (clean.startsWith(g, i)) {
        matched = g
        break
      }
    }
    if (matched) {
      parts.push(matched)
      i += matched.length
    } else {
      parts.push(clean[i]!)
      i += 1
    }
  }

  // Merge trailing silent 'e' onto final consonant in classic CVCe words (e.g. cake -> c · a · ke)
  if (
    parts.length >= 3 &&
    parts[parts.length - 1] === 'e' &&
    /^[bcdfghjklmnpqrstvwxyz]$/.test(parts[parts.length - 2] ?? '') &&
    /^[aeiou]$/.test(parts[parts.length - 3] ?? '')
  ) {
    const tail = parts.pop()!
    parts[parts.length - 1] = `${parts[parts.length - 1]}${tail}`
  }

  return parts
}
