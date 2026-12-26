#!/usr/bin/env python3
"""Generate warm neural English (en-US-AvaMultilingualNeural) MP3s for all curated story key phrases."""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

import edge_tts

APP_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = APP_ROOT / "public"
STORIES_DIR = PUBLIC_DIR / "stories"
PHRASES_DIR = PUBLIC_DIR / "audio" / "phrases"

EN_VOICE = "en-US-AvaMultilingualNeural"
EN_RATE = "-6%"


def plain_speak_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))).strip()


def phrase_slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:56]


def collect_interaction_slugs() -> set[str]:
    slugs: set[str] = set()
    inter_dir = STORIES_DIR / "interactions"
    if not inter_dir.exists():
        return slugs
    for path in sorted(inter_dir.glob("*.json")):
        manifest = json.loads(path.read_text(encoding="utf-8"))
        for cfg in (manifest.get("pages") or {}).values():
            for spot in cfg.get("hotspots") or []:
                for k in ("say", "label", "en"):
                    if spot.get(k):
                        slugs.add(phrase_slug(plain_speak_text(spot[k])))
            beat = cfg.get("beat")
            if beat:
                for k in ("prompt", "promptEn", "say"):
                    if beat.get(k):
                        slugs.add(phrase_slug(plain_speak_text(beat[k])))
                for item in (beat.get("options") or []) + (beat.get("props") or []):
                    for k in ("say", "label", "en"):
                        if item.get(k):
                            slugs.add(phrase_slug(plain_speak_text(item[k])))
    slugs.discard("")
    return slugs


def collect_phrases() -> dict[str, str]:
    phrases: dict[str, str] = {}
    for path in sorted(STORIES_DIR.glob("*.json")):
        if path.name == "index.json":
            continue
        story = json.loads(path.read_text(encoding="utf-8"))
        for page in story.get("pages") or []:
            ph = plain_speak_text(page.get("phrase", ""))
            if not ph:
                continue
            slug = phrase_slug(ph)
            if slug:
                phrases.setdefault(slug, ph)
    return phrases


async def main() -> int:
    force = "--force" in sys.argv[1:]
    prune = "--prune" in sys.argv[1:]
    PHRASES_DIR.mkdir(parents=True, exist_ok=True)

    phrases = collect_phrases()
    inter_slugs = collect_interaction_slugs()
    print(f"English neural phrase TTS ({EN_VOICE} {EN_RATE}): {len(phrases)} phrases, force={force}, prune={prune}", flush=True)

    sem = asyncio.Semaphore(12)
    made = 0
    skipped = 0
    done = 0
    failed: list[str] = []

    async def synth_one(slug: str, text: str) -> None:
        nonlocal made, skipped, done
        dest = PHRASES_DIR / f"{slug}.mp3"
        if not force and dest.exists() and dest.stat().st_size > 800:
            skipped += 1
            done += 1
            return
        async with sem:
            last_err: Exception | None = None
            for attempt in range(4):
                try:
                    tmp = dest.with_suffix(".tmp.mp3")
                    comm = edge_tts.Communicate(text, EN_VOICE, rate=EN_RATE)
                    await comm.save(str(tmp))
                    if tmp.exists() and tmp.stat().st_size > 500:
                        tmp.replace(dest)
                        made += 1
                        break
                    tmp.unlink(missing_ok=True)
                    raise RuntimeError("empty audio output")
                except Exception as exc:
                    last_err = exc
                    await asyncio.sleep(0.8 * (attempt + 1))
            else:
                failed.append(f"{slug} ({text!r}): {last_err}")
            done += 1
            if done % 100 == 0 or done == len(phrases):
                print(f"  progress: {done}/{len(phrases)} (made={made}, skipped={skipped}, failed={len(failed)})", flush=True)

    await asyncio.gather(*(synth_one(slug, text) for slug, text in phrases.items()))

    pruned = 0
    if prune:
        keep = set(phrases.keys()) | inter_slugs
        for mp3 in sorted(PHRASES_DIR.glob("*.mp3")):
            if mp3.stem not in keep:
                mp3.unlink()
                pruned += 1

    print(f"DONE phrase TTS: made={made} skipped={skipped} pruned={pruned} failed={len(failed)}", flush=True)
    for err in failed[:10]:
        print("  FAIL:", err, flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
