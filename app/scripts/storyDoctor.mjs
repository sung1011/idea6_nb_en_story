/**
 * Story & Media Doctor CLI (`npm run doctor`)
 * Verifies integrity across all story JSONs, page images, page audio,
 * karaoke timings, shelf thumbnails, word images, neural word MP3s, and games index.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAndWriteStories } from './parseStory.mjs'

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC_DIR = path.join(APP_ROOT, 'public')

function existsNonEmpty(rel) {
  if (!rel) return false
  const clean = String(rel).replace(/^\//, '')
  const abs = path.join(PUBLIC_DIR, clean)
  return fs.existsSync(abs) && fs.statSync(abs).size > 0
}

function plainSpeakText(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function speakWordTokens(text) {
  return plainSpeakText(text).toLowerCase().match(/[a-z0-9']+/g) ?? []
}

function isContiguousSubsequence(needle, haystack) {
  if (!needle.length || needle.length > haystack.length) return false
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let ok = true
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        ok = false
        break
      }
    }
    if (ok) return true
  }
  return false
}

function phraseSlug(text) {
  return plainSpeakText(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
}

function zhClipHash(text) {
  let h = 2166136261
  for (const ch of plainSpeakText(text)) {
    const cp = ch.codePointAt(0) ?? 0
    h ^= cp & 0xff
    h = Math.imul(h, 16777619)
    if (cp > 0xff) {
      h ^= (cp >>> 8) & 0xff
      h = Math.imul(h, 16777619)
      if (cp > 0xffff) {
        h ^= (cp >>> 16) & 0xff
        h = Math.imul(h, 16777619)
      }
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

function main() {
  parseAndWriteStories()
  const indexFile = path.join(PUBLIC_DIR, 'stories', 'index.json')
  const storiesIndex = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  const issues = []
  let totalPages = 0
  const uniqueWords = new Set()
  const uniquePhrases = new Set()

  for (const entry of storiesIndex) {
    const slug = entry.id
    const storyFile = path.join(PUBLIC_DIR, 'stories', `${slug}.json`)
    if (!fs.existsSync(storyFile)) {
      issues.push(`Missing story JSON: stories/${slug}.json`)
      continue
    }
    if (!existsNonEmpty(`images/${slug}/cover-sm.webp`)) {
      issues.push(`Missing shelf thumbnail: images/${slug}/cover-sm.webp`)
    }
    const timingsFile = `audio/${slug}/timings.json`
    const hasTimings = existsNonEmpty(timingsFile)
    if (!hasTimings) {
      issues.push(`Missing karaoke timings: ${timingsFile}`)
    }
    const timings = hasTimings
      ? JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, timingsFile), 'utf8'))
      : {}

    const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'))
    const storyPhraseKeys = new Set()
    for (const page of story.pages ?? []) {
      totalPages += 1
      if (!existsNonEmpty(page.image)) {
        issues.push(`${slug} ${page.id}: missing page image (${page.image})`)
      }
      if (!existsNonEmpty(page.audioEn)) {
        issues.push(`${slug} ${page.id}: missing English audio (${page.audioEn})`)
      }
      if (String(page.zh || '').trim() && !existsNonEmpty(page.audioZh)) {
        issues.push(`${slug} ${page.id}: missing Chinese audio (${page.audioZh})`)
      }
      if (hasTimings && (!Array.isArray(timings[page.id]) || timings[page.id].length === 0)) {
        issues.push(`${slug} ${page.id}: missing word cues in ${timingsFile}`)
      }

      const phrase = plainSpeakText(page.phrase)
      const phraseZh = plainSpeakText(page.phraseZh)
      const enPlain = plainSpeakText(page.en)
      const phraseWords = speakWordTokens(phrase)
      const enWords = speakWordTokens(enPlain)
      if (!phrase || !phraseZh) {
        issues.push(`${slug} ${page.id}: missing key phrase or phraseZh`)
      } else {
        uniquePhrases.add(phrase.toLowerCase())
        if (phraseWords.length < 2 || phraseWords.length > 6) {
          issues.push(`${slug} ${page.id}: key phrase word count ${phraseWords.length} out of [2..6] ("${phrase}")`)
        }
        if (/[.?!]\s+\S/.test(phrase)) {
          issues.push(`${slug} ${page.id}: key phrase spans multiple sentences ("${phrase}")`)
        }
        if (enWords.length >= 6 && phraseWords.length >= enWords.length) {
          issues.push(`${slug} ${page.id}: key phrase copies entire page sentence ("${phrase}")`)
        }
        if (!isContiguousSubsequence(phraseWords, enWords)) {
          issues.push(`${slug} ${page.id}: key phrase is not a verbatim contiguous span of page.en ("${phrase}")`)
        }
        const phraseKey = phrase.toLowerCase()
        if (storyPhraseKeys.has(phraseKey)) {
          issues.push(`${slug} ${page.id}: duplicate key phrase within story ("${phrase}")`)
        }
        storyPhraseKeys.add(phraseKey)
        const enPhraseMp3 = `audio/phrases/${phraseSlug(phrase)}.mp3`
        if (!existsNonEmpty(enPhraseMp3)) {
          issues.push(`${slug} ${page.id}: missing neural English phrase audio (${enPhraseMp3})`)
        }
        const zhPhraseMp3 = `audio/zh-clips/${zhClipHash(phraseZh)}.mp3`
        if (!existsNonEmpty(zhPhraseMp3)) {
          issues.push(`${slug} ${page.id}: missing neural Chinese phrase audio (${zhPhraseMp3})`)
        }
      }

      for (const item of page.learnItems ?? []) {
        const word = String(item.word || '').trim().toLowerCase()
        if (!word) continue
        uniqueWords.add(word)
        const gloss = plainSpeakText(item.gloss)
        if (!gloss) {
          issues.push(`${slug} ${page.id}: empty gloss for "${word}"`)
        } else {
          const zhGlossMp3 = `audio/zh-clips/${zhClipHash(gloss)}.mp3`
          if (!existsNonEmpty(zhGlossMp3)) {
            issues.push(`${slug} ${page.id}: missing neural Chinese gloss audio (${zhGlossMp3})`)
          }
        }
        if (!existsNonEmpty(item.image)) {
          issues.push(`${slug} ${page.id}: missing word image for "${word}" (${item.image})`)
        }
        const wordMp3 = `games/wormhole-orchard/audio/${word}.mp3`
        if (!existsNonEmpty(wordMp3)) {
          issues.push(`Missing neural word audio: ${wordMp3}`)
        }
      }
    }
  }

  const gamesIndex = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIR, 'games', 'index.json'), 'utf8'),
  )
  for (const game of gamesIndex.games ?? []) {
    if (!existsNonEmpty(game.cover)) {
      issues.push(`Game "${game.id}": missing cover (${game.cover})`)
    }
  }

  const interactionsDir = path.join(PUBLIC_DIR, 'stories', 'interactions')
  let interactiveCount = 0
  if (fs.existsSync(interactionsDir)) {
    const files = fs.readdirSync(interactionsDir).filter((f) => f.endsWith('.json'))
    for (const file of files) {
      const slug = file.replace(/\.json$/, '')
      const storyFile = path.join(PUBLIC_DIR, 'stories', `${slug}.json`)
      if (!fs.existsSync(storyFile)) {
        issues.push(`Interaction manifest "${file}" has no matching story JSON`)
        continue
      }
      const story = JSON.parse(fs.readFileSync(storyFile, 'utf8'))
      const validPages = new Set((story.pages ?? []).map((p) => p.id))
      const manifest = JSON.parse(fs.readFileSync(path.join(interactionsDir, file), 'utf8'))
      if (manifest.storyId !== slug) {
        issues.push(`Interaction manifest "${file}": storyId "${manifest.storyId}" !== "${slug}"`)
      }
      interactiveCount += 1
      for (const [pageId, cfg] of Object.entries(manifest.pages ?? {})) {
        if (!validPages.has(pageId)) {
          issues.push(`Interaction "${slug}" references unknown page "${pageId}"`)
        }
        for (const spot of cfg.hotspots ?? []) {
          if (typeof spot.x !== 'number' || spot.x < 1 || spot.x > 99 || typeof spot.y !== 'number' || spot.y < 1 || spot.y > 99) {
            issues.push(`Interaction "${slug}" ${pageId} hotspot "${spot.id}" has out-of-range (x, y)`)
          }
        }
        const beat = cfg.beat
        if (beat) {
          if (beat.type === 'choice') {
            for (const opt of beat.options ?? []) {
              if (opt.image && !existsNonEmpty(opt.image)) {
                issues.push(`Interaction "${slug}" ${pageId} choice "${opt.id}" missing image (${opt.image})`)
              }
            }
          } else if (beat.type === 'prop-drag') {
            for (const prop of beat.props ?? []) {
              if (!existsNonEmpty(prop.image)) {
                issues.push(`Interaction "${slug}" ${pageId} prop "${prop.id}" missing image (${prop.image})`)
              }
            }
          }
        }
      }
    }
  }

  if (issues.length > 0) {
    console.error(`story-doctor found ${issues.length} issue(s):`)
    for (const msg of issues) console.error(`  - ${msg}`)
    process.exit(1)
  }

  console.log(
    `story-doctor ✓ verified ${storiesIndex.length} stories (${interactiveCount} interactive), ${totalPages} pages, ${uniquePhrases.size} key phrases (+EN/ZH audio), ${uniqueWords.size} neural word MP3s, and ${(gamesIndex.games ?? []).length} game covers`,
  )
}

main()
