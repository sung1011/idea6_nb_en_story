#!/usr/bin/env python3
"""Fast single-story neural English page TTS, karaoke timings, and word MP3 generator.

Usage:
  python3 app/scripts/genOneStoryAudio.py <story-slug>
Generates:
  - app/public/audio/<slug>/p01-en.mp3 .. pNN-en.mp3 (Aria -15%)
  - app/public/audio/<slug>/timings.json (exact WordBoundary cues)
  - app/public/games/wormhole-orchard/audio/<word>.mp3 (Aria -10%, skipped if exists)
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

import edge_tts

APP_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = APP_ROOT / "public"
VOICE = "en-US-AriaNeural"
PAGE_RATE = "-15%"
WORD_RATE = "-10%"
WORD_RE = re.compile(r"[A-Za-z0-9']+")


def plain_en(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))).strip()


def norm_word(w: str) -> str:
    return re.sub(r"[^a-z0-9']", "", w.lower())


async def synth_page_with_timings(text: str, dest: Path) -> list[list[int]]:
    comm = edge_tts.Communicate(text, VOICE, rate=PAGE_RATE, boundary="WordBoundary")
    audio_chunks: list[bytes] = []
    raw_boundaries: list[tuple[int, int, str]] = []

    async for chunk in comm.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_chunks.append(chunk["data"])
        elif ctype == "WordBoundary":
            start_ms = int(round(chunk["offset"] / 10000))
            dur_ms = int(round(chunk["duration"] / 10000))
            end_ms = max(start_ms + 40, start_ms + dur_ms)
            raw_boundaries.append((start_ms, end_ms, str(chunk.get("text", ""))))

    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(b"".join(audio_chunks))

    tokens = WORD_RE.findall(text)
    cues: list[list[int]] = []
    cursor = 0
    for start_ms, end_ms, btext in raw_boundaries:
        btoks = WORD_RE.findall(btext)
        if not btoks:
            continue
        for bt in btoks:
            bn = norm_word(bt)
            matched = -1
            for j in range(cursor, min(len(tokens), cursor + 4)):
                if norm_word(tokens[j]) == bn:
                    matched = j
                    break
            if matched < 0 and cursor < len(tokens):
                matched = cursor
            if matched >= 0:
                cues.append([start_ms, end_ms, matched])
                cursor = matched + 1
    return cues


async def synth_word(word: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    comm = edge_tts.Communicate(word, VOICE, rate=WORD_RATE)
    await comm.save(str(dest))


async def run(slug: str) -> int:
    story_path = PUBLIC_DIR / "stories" / f"{slug}.json"
    story = json.loads(story_path.read_text(encoding="utf-8"))
    pages = story.get("pages", [])
    sem = asyncio.Semaphore(5)

    timings: dict[str, list[list[int]]] = {}
    words: set[str] = set()

    async def do_page(page: dict) -> None:
        pid = page["id"]
        text = plain_en(page.get("en", ""))
        dest = PUBLIC_DIR / "audio" / slug / f"{pid.lower()}-en.mp3"
        for item in page.get("learnItems", []):
            w = str(item.get("word") or "").strip().lower()
            if w:
                words.add(w)
        async with sem:
            for attempt in range(3):
                try:
                    cues = await synth_page_with_timings(text, dest)
                    if dest.stat().st_size > 0 and cues:
                        timings[pid] = cues
                        return
                except Exception as exc:
                    if attempt == 2:
                        raise RuntimeError(f"{slug} {pid}: {exc}") from exc
                    await asyncio.sleep(0.8 * (attempt + 1))

    await asyncio.gather(*(do_page(p) for p in pages))

    ordered_timings = {p["id"]: timings[p["id"]] for p in pages if p["id"] in timings}
    timings_path = PUBLIC_DIR / "audio" / slug / "timings.json"
    timings_path.write_text(json.dumps(ordered_timings, separators=(",", ":")) + "\n", encoding="utf-8")

    word_dir = PUBLIC_DIR / "games" / "wormhole-orchard" / "audio"

    async def do_word(w: str) -> None:
        async with sem:
            for attempt in range(3):
                try:
                    await synth_word(w, word_dir / f"{w}.mp3")
                    return
                except Exception as exc:
                    if attempt == 2:
                        raise RuntimeError(f"word {w}: {exc}") from exc
                    await asyncio.sleep(0.6 * (attempt + 1))

    await asyncio.gather(*(do_word(w) for w in sorted(words)))
    print(f"genOneStoryAudio ✓ {slug}: {len(ordered_timings)} pages + timings.json + {len(words)} words")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: genOneStoryAudio.py <story-slug>", file=sys.stderr)
        raise SystemExit(2)
    raise SystemExit(asyncio.run(run(sys.argv[1])))
