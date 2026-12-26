"""Generate warm neural Chinese (zh-CN-XiaoxiaoNeural) MP3s for all story pages, word glosses, and phrases."""

from __future__ import annotations

import asyncio
import glob
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import edge_tts

APP_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = APP_ROOT / "public"
STORIES_DIR = PUBLIC_DIR / "stories"

ZH_VOICE = "zh-CN-XiaoxiaoNeural"
ZH_RATE = "-8%"


def plain_speak_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))).strip()


def zh_clip_hash(text: str) -> str:
    h = 2166136261
    for ch in text:
        cp = ord(ch)
        h = ((h ^ (cp & 0xFF)) * 16777619) & 0xFFFFFFFF
        if cp > 0xFF:
            h = ((h ^ ((cp >> 8) & 0xFF)) * 16777619) & 0xFFFFFFFF
            if cp > 0xFFFF:
                h = ((h ^ ((cp >> 16) & 0xFF)) * 16777619) & 0xFFFFFFFF
    return f"{h:08x}"


def shrink(src: Path, ffmpeg: str | None) -> None:
    if not ffmpeg:
        return
    tmp = src.with_suffix(".tmp.mp3")
    result = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-ac",
            "1",
            "-ar",
            "24000",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "32k",
            str(tmp),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if result.returncode != 0 or not tmp.exists():
        tmp.unlink(missing_ok=True)
        return
    if tmp.stat().st_size < src.stat().st_size:
        tmp.replace(src)
    else:
        tmp.unlink()


def collect_clips() -> list[tuple[str, str]]:
    clips: list[tuple[str, str]] = []
    seen_files: dict[str, str] = {}
    story_files = sorted(glob.glob(str(STORIES_DIR / "*.json")))
    for path_str in story_files:
        if path_str.endswith("index.json"):
            continue
        story = json.loads(Path(path_str).read_text(encoding="utf-8"))
        slug = story["id"]
        for page in story.get("pages", []):
            pid = str(page["id"]).lower()
            zh = plain_speak_text(page.get("zh", ""))
            if zh:
                rel = f"audio/{slug}/{pid}-zh.mp3"
                clips.append((rel, zh))
                seen_files[rel] = zh
            for raw in [page.get("phraseZh", "")] + [
                it.get("gloss", "") for it in page.get("learnItems", [])
            ]:
                short_zh = plain_speak_text(raw)
                if not short_zh:
                    continue
                rel = f"audio/zh-clips/{zh_clip_hash(short_zh)}.mp3"
                prev = seen_files.get(rel)
                if prev is not None:
                    if prev != short_zh:
                        raise RuntimeError(f"Hash collision {rel}: {prev!r} vs {short_zh!r}")
                    continue
                seen_files[rel] = short_zh
                clips.append((rel, short_zh))
    return clips


def collect_interaction_zh_hashes() -> set[str]:
    keep: set[str] = set()
    inter_dir = STORIES_DIR / "interactions"
    if not inter_dir.exists():
        return keep

    def walk(obj: object) -> None:
        if isinstance(obj, str):
            text = plain_speak_text(obj)
            if text and re.search(r"[\u4e00-\u9fff]", text):
                keep.add(zh_clip_hash(text))
        elif isinstance(obj, list):
            for item in obj:
                walk(item)
        elif isinstance(obj, dict):
            for val in obj.values():
                walk(val)

    for path in sorted(inter_dir.glob("*.json")):
        walk(json.loads(path.read_text(encoding="utf-8")))
    return keep


async def main() -> int:
    force = "--force" in sys.argv[1:]
    prune = "--prune" in sys.argv[1:]
    ffmpeg = shutil.which("ffmpeg")
    clips = collect_clips()
    print(f"Chinese neural TTS ({ZH_VOICE} {ZH_RATE}): {len(clips)} total clips, force={force}, prune={prune}", flush=True)

    sem = asyncio.Semaphore(10)
    made = 0
    skipped = 0
    done = 0
    failed: list[str] = []

    async def synth_one(rel: str, text: str) -> None:
        nonlocal made, skipped, done
        dest = PUBLIC_DIR / rel
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not force and dest.exists() and dest.stat().st_size > 0:
                skipped += 1
                return
            async with sem:
                last_err = ""
                for attempt in range(4):
                    try:
                        comm = edge_tts.Communicate(text, ZH_VOICE, rate=ZH_RATE)
                        await comm.save(str(dest))
                        if dest.stat().st_size <= 0:
                            raise RuntimeError("empty mp3")
                        await asyncio.to_thread(shrink, dest, ffmpeg)
                        made += 1
                        return
                    except Exception as err:  # noqa: BLE001
                        last_err = str(err)
                        dest.unlink(missing_ok=True)
                        await asyncio.sleep(0.8 * (attempt + 1))
                failed.append(f"{rel}: {last_err}")
        finally:
            done += 1
            if done % 50 == 0 or done == len(clips):
                print(f"progress {done}/{len(clips)} made={made} skipped={skipped} failed={len(failed)}", flush=True)

    await asyncio.gather(*(synth_one(rel, text) for rel, text in clips))
    pruned = 0
    if prune and not failed:
        keep_zh = {
            Path(rel).stem
            for rel, _ in clips
            if rel.startswith("audio/zh-clips/")
        } | collect_interaction_zh_hashes()
        zh_clips_dir = PUBLIC_DIR / "audio" / "zh-clips"
        if zh_clips_dir.exists():
            for mp3 in zh_clips_dir.glob("*.mp3"):
                if mp3.stem not in keep_zh:
                    mp3.unlink()
                    pruned += 1
    total_bytes = sum((PUBLIC_DIR / rel).stat().st_size for rel, _ in clips if (PUBLIC_DIR / rel).exists())
    print(
        f"DONE: {len(clips)} clips, {made} new, {skipped} skipped, {pruned} pruned, {len(failed)} failed, {total_bytes / (1024 * 1024):.2f} MB",
        flush=True,
    )
    if failed:
        for line in failed[:20]:
            print("FAIL:", line, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
