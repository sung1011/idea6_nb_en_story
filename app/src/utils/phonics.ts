/**
 * Split an English picture-book word into child-friendly phonics graphemes
 * (digraphs, vowel teams, r-controlled vowels, and doubled consonant endings).
 */
const MULTI_GRAPHEMES = [
  'tch',
  'dge',
  'igh',
  'ore',
  'sh',
  'ch',
  'th',
  'wh',
  'ph',
  'ck',
  'ng',
  'qu',
  'kn',
  'wr',
  'mb',
  'ee',
  'ea',
  'oo',
  'oa',
  'ai',
  'ay',
  'ie',
  'ui',
  'ue',
  'ew',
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
    // Keep final "ce" / "ge" / "se" / "ve" / "le" together when preceded by a consonant or vowel
    const rem = clean.slice(i)
    if (rem === 'nge' && i > 0) {
      parts.push('n', 'ge')
      break
    }
    if (rem.length === 2 && /^(ce|ge|se|ve|le)$/.test(rem) && i > 0) {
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

const PHONICS_CUES: Record<string, string> = {
  a: 'ah',
  e: 'eh',
  i: 'ih',
  o: 'aw',
  u: 'uh',
  b: 'buh',
  c: 'kuh',
  d: 'duh',
  f: 'fff',
  g: 'guh',
  h: 'huh',
  j: 'juh',
  k: 'kuh',
  l: 'lll',
  m: 'mmm',
  n: 'nnn',
  p: 'puh',
  q: 'kwuh',
  r: 'rrr',
  s: 'sss',
  t: 'tuh',
  v: 'vvv',
  w: 'wuh',
  x: 'ks',
  y: 'yuh',
  z: 'zzz',
  sh: 'shhh',
  ch: 'chuh',
  th: 'thh',
  ck: 'kuh',
  ng: 'ng',
  ll: 'lll',
  ss: 'sss',
  tt: 'tuh',
  ff: 'fff',
  gg: 'guh',
  ee: 'eee',
  oo: 'ooo',
  ar: 'ar',
  er: 'er',
  ir: 'er',
  ur: 'er',
  or: 'or',
  ore: 'or',
  tch: 'chuh',
  dge: 'juh',
  igh: 'eye',
  kn: 'nnn',
  wr: 'rrr',
  mb: 'mmm',
  ai: 'ay',
  ay: 'ay',
  oa: 'oh',
  ea: 'eee',
  ie: 'eye',
  ue: 'ooo',
  ui: 'ooo',
  oi: 'oy',
  oy: 'oy',
  ou: 'ow',
  ow: 'ow',
  aw: 'aw',
  au: 'aw',
}

export function phonicsSpeakCue(grapheme: string): string {
  const key = grapheme.trim().toLowerCase()
  return PHONICS_CUES[key] ?? key
}
