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

function main() {
  parseAndWriteStories()
  const indexFile = path.join(PUBLIC_DIR, 'stories', 'index.json')
  const storiesIndex = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  const issues = []
  let totalPages = 0
  const uniqueWords = new Set()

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
      for (const item of page.learnItems ?? []) {
        const word = String(item.word || '').trim().toLowerCase()
        if (!word) continue
        uniqueWords.add(word)
        if (!String(item.gloss || '').trim()) {
          issues.push(`${slug} ${page.id}: empty gloss for "${word}"`)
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
    `story-doctor ✓ verified ${storiesIndex.length} stories (${interactiveCount} interactive), ${totalPages} pages, ${uniqueWords.size} neural word MP3s, and ${(gamesIndex.games ?? []).length} game covers`,
  )
}

main()
