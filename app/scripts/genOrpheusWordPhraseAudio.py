#!/usr/bin/env python3
"""Orpheus-3B studio voice batch generator for Star Word Island words (442) & phrases (718).

Unifies the voice of vocabulary flashcards/games (`app/public/games/wormhole-orchard/audio/<word>.mp3`)
and reader key-phrase chips (`app/public/audio/phrases/<slug>.mp3`) with the Orpheus-3B (`tara`)
story narration voice.

Features:
  - Reuses `OrpheusEngine` & CUDA/Whisper fallback logic from `genOrpheusAudio.py`
  - Short-clip optimized GPU batching (`--clip-batch 8`, capped `max_new_tokens` for fast decoding)
  - Best-of-N (default N=3) sampling with Whisper anti-hallucination QA & homophone-safe matching
  - Snappy flashcard ffmpeg mastering (-16 LUFS, 75Hz-7.5kHz warm vocal bandpass, 32k 24kHz mono MP3)
  - Live `@@PROGRESS` JSON stream for Google Colab HTML progress card
  - Crash-proof `--resume`: restores completed clips from an existing `--package` Drive tarball
    and periodically checkpoints the tarball every N clips

Usage examples (Google Colab L4 / A100 GPU):
  # Dry run (verify exact 442 words + 718 phrases = 1,160 clips without loading GPU models):
  python3 app/scripts/genOrpheusWordPhraseAudio.py --dry-run

  # Full unified synthesis (words + phrases) with Drive checkpointing:
  python3 app/scripts/genOrpheusWordPhraseAudio.py --scope all --voice tara --candidates 3 \
      --clip-batch 8 --temperature 0.60 --bitrate 32k --whisper-model large-v3-turbo \
      --resume --progress-json --package /content/drive/MyDrive/orpheus_words_phrases_bundle.tar.gz
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# Ensure sibling import of genOrpheusAudio works regardless of CWD
SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import genOrpheusAudio as goa  # noqa: E402

APP_ROOT = goa.APP_ROOT
REPO_ROOT = APP_ROOT.parent
PUBLIC_DIR = goa.PUBLIC_DIR
STORIES_DIR = goa.STORIES_DIR
WORDS_DIR = PUBLIC_DIR / "games" / "wormhole-orchard" / "audio"
PHRASES_DIR = PUBLIC_DIR / "audio" / "phrases"
INTERACTIONS_DIR = STORIES_DIR / "interactions"

# Curated English homophone equivalence groups so Whisper ASR does not falsely reject
# accurate single-word Orpheus pronunciations (e.g., "sun" transcribed as "son").
HOMOPHONE_GROUPS: tuple[tuple[str, ...], ...] = (
    ("ant", "aunt"),
    ("ate", "eight"),
    ("bare", "bear"),
    ("be", "bee"),
    ("bean", "been"),
    ("blew", "blue"),
    ("brake", "break"),
    ("buy", "by", "bye"),
    ("cell", "sell"),
    ("cent", "scent", "sent"),
    ("dear", "deer"),
    ("dew", "do", "due"),
    ("eye", "i"),
    ("fair", "fare"),
    ("fir", "fur"),
    ("flour", "flower"),
    ("for", "four", "fore"),
    ("hair", "hare"),
    ("heal", "heel"),
    ("hear", "here"),
    ("hi", "high"),
    ("hole", "whole"),
    ("hour", "our"),
    ("in", "inn"),
    ("knew", "new"),
    ("knight", "night"),
    ("knot", "not"),
    ("know", "no"),
    ("made", "maid"),
    ("mail", "male"),
    ("main", "mane"),
    ("meat", "meet"),
    ("one", "won"),
    ("oar", "or", "ore"),
    ("pail", "pale"),
    ("pair", "pear", "pare"),
    ("paw", "pour", "poor"),
    ("peace", "piece"),
    ("peak", "peek"),
    ("plain", "plane"),
    ("rain", "reign", "rein"),
    ("read", "red", "reed"),
    ("right", "write"),
    ("road", "rode", "rowed"),
    ("roe", "row"),
    ("sail", "sale"),
    ("sea", "see"),
    ("seam", "seem"),
    ("sew", "so", "sow"),
    ("son", "sun"),
    ("stair", "stare"),
    ("steal", "steel"),
    ("tail", "tale"),
    ("tea", "tee"),
    ("their", "there", "theyre"),
    ("threw", "through"),
    ("to", "too", "two"),
    ("toe", "tow"),
    ("wait", "weight"),
    ("way", "weigh"),
    ("weak", "week"),
    ("wear", "where"),
    ("wood", "would"),
    ("wrap", "rap"),
)

HOMOPHONE_CANON: dict[str, str] = {}
for _group in HOMOPHONE_GROUPS:
    _canon = _group[0]
    for _tok in _group:
        HOMOPHONE_CANON[_tok] = _canon


@dataclass(frozen=True)
class ClipJob:
    kind: str  # "word" | "phrase"
    key: str  # word lowercase or phrase slug
    text: str  # clean target text
    prompt: str  # text sent to Orpheus (with clean terminal punctuation)
    dest: Path
    rel_path: str  # repo-relative path for tarball packaging


def plain_phrase_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))).strip()


def phrase_slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:56]


def ensure_terminal_punctuation(text: str) -> str:
    cleaned = goa.plain_en(text)
    if not cleaned:
        return ""
    if cleaned[-1] not in ".!?":
        return f"{cleaned}."
    return cleaned


def canon_token(token: str) -> str:
    n = goa.norm_word(token)
    return HOMOPHONE_CANON.get(n, n)


def collect_word_jobs() -> list[ClipJob]:
    index = json.loads((STORIES_DIR / "index.json").read_text(encoding="utf-8"))
    seen: set[str] = set()
    jobs: list[ClipJob] = []
    for entry in index:
        slug = entry["id"]
        story_path = STORIES_DIR / f"{slug}.json"
        if not story_path.exists():
            continue
        story = json.loads(story_path.read_text(encoding="utf-8"))
        for page in story.get("pages") or []:
            for item in page.get("learnItems") or []:
                raw_word = str(item.get("word") or "").strip()
                key = raw_word.lower()
                if not key or key in seen:
                    continue
                seen.add(key)
                dest = WORDS_DIR / f"{key}.mp3"
                jobs.append(
                    ClipJob(
                        kind="word",
                        key=key,
                        text=raw_word,
                        prompt=ensure_terminal_punctuation(raw_word),
                        dest=dest,
                        rel_path=str(dest.relative_to(REPO_ROOT)),
                    )
                )
    return jobs


def collect_interaction_phrases() -> dict[str, str]:
    found: dict[str, str] = {}
    if not INTERACTIONS_DIR.exists():
        return found
    for path in sorted(INTERACTIONS_DIR.glob("*.json")):
        manifest = json.loads(path.read_text(encoding="utf-8"))
        for cfg in (manifest.get("pages") or {}).values():
            for spot in cfg.get("hotspots") or []:
                for k in ("say", "label", "en"):
                    txt = plain_phrase_text(spot.get(k, ""))
                    if txt:
                        s = phrase_slug(txt)
                        if s:
                            found.setdefault(s, txt)
            beat = cfg.get("beat")
            if beat:
                for k in ("prompt", "promptEn", "say"):
                    txt = plain_phrase_text(beat.get(k, ""))
                    if txt:
                        s = phrase_slug(txt)
                        if s:
                            found.setdefault(s, txt)
                for item in (beat.get("options") or []) + (beat.get("props") or []):
                    for k in ("say", "label", "en"):
                        txt = plain_phrase_text(item.get(k, ""))
                        if txt:
                            s = phrase_slug(txt)
                            if s:
                                found.setdefault(s, txt)
    return found


def collect_phrase_jobs(include_all_interactions: bool = False) -> list[ClipJob]:
    index = json.loads((STORIES_DIR / "index.json").read_text(encoding="utf-8"))
    phrases: dict[str, str] = {}
    for entry in index:
        slug = entry["id"]
        story_path = STORIES_DIR / f"{slug}.json"
        if not story_path.exists():
            continue
        story = json.loads(story_path.read_text(encoding="utf-8"))
        for page in story.get("pages") or []:
            ph = plain_phrase_text(page.get("phrase", ""))
            if not ph:
                continue
            s = phrase_slug(ph)
            if s:
                phrases.setdefault(s, ph)

    inter_map = collect_interaction_phrases()
    if include_all_interactions:
        for s, txt in sorted(inter_map.items()):
            phrases.setdefault(s, txt)
    elif PHRASES_DIR.exists():
        # Include any interaction phrases already shipped in app/public/audio/phrases (e.g. yes-it-is-mom)
        for mp3 in sorted(PHRASES_DIR.glob("*.mp3")):
            stem = mp3.stem
            if stem not in phrases and stem in inter_map:
                phrases[stem] = inter_map[stem]

    jobs: list[ClipJob] = []
    for s, txt in phrases.items():
        dest = PHRASES_DIR / f"{s}.mp3"
        jobs.append(
            ClipJob(
                kind="phrase",
                key=s,
                text=txt,
                prompt=ensure_terminal_punctuation(txt),
                dest=dest,
                rel_path=str(dest.relative_to(REPO_ROOT)),
            )
        )
    return jobs


def compute_short_clip_f1(target_text: str, asr_words: list[dict[str, Any]]) -> float:
    ref = [canon_token(t) for t in goa.tokenize_story_en(target_text) if canon_token(t)]
    hyp = [canon_token(str(w.get("word", ""))) for w in asr_words if canon_token(str(w.get("word", "")))]
    if not ref:
        return 1.0
    if not hyp:
        return 0.0
    sm = difflib.SequenceMatcher(None, ref, hyp)
    matched = sum(block.size for block in sm.get_matching_blocks())
    precision = matched / max(1, len(hyp))
    recall = matched / max(1, len(ref))
    if precision + recall == 0:
        return 0.0
    return (2 * precision * recall) / (precision + recall)


def score_short_clip(
    job: ClipJob,
    asr_words: list[dict[str, Any]],
    dur_ms: int,
) -> tuple[float, float, float]:
    """Return (composite_score, f1, clarity) tuned specifically for 1-word flashcards & short phrases."""
    target_tokens = goa.tokenize_story_en(job.text)
    n_words = max(1, len(target_tokens))
    f1 = compute_short_clip_f1(job.text, asr_words)

    if not asr_words or dur_ms < 180:
        return (0.0, f1, 0.0)

    # Reject runaway babbling or clipped bursts
    if job.kind == "word":
        min_ms = 210
        max_ms = max(1650, 480 + len(job.key) * 115)
        ideal_ms = max(480, 320 + len(job.key) * 65)
        max_asr_words = n_words
    else:
        min_ms = max(320, n_words * 135)
        max_ms = max(2500, n_words * 750)
        ideal_ms = max(800, n_words * 390)
        max_asr_words = n_words + 1

    hyp_tokens = [goa.norm_word(str(w.get("word", ""))) for w in asr_words if goa.norm_word(str(w.get("word", "")))]
    if len(hyp_tokens) > max_asr_words:
        # Extra hallucinated words on a flashcard are jarring — heavily penalize
        f1 *= 0.65

    if dur_ms < min_ms or dur_ms > max_ms:
        dur_score = 0.05
    else:
        spread = max(350.0, ideal_ms * 0.75)
        pen = min(1.0, abs(dur_ms - ideal_ms) / spread)
        dur_score = max(0.0, 1.0 - pen * pen)

    probs = [float(w.get("prob", 0.85)) for w in asr_words]
    clarity = sum(probs) / max(1, len(probs))

    composite = 0.62 * f1 + 0.25 * clarity + 0.13 * dur_score
    return (composite, f1, clarity)


def master_short_clip_to_mp3(
    wav_in: Path,
    mp3_out: Path,
    *,
    kind: str,
    tempo: float = 1.0,
    bitrate: str = "32k",
) -> int:
    """Master a short word/phrase clip with snappy start trim + -16 LUFS loudness matching story narration."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required (run `apt-get install -y ffmpeg` in Colab).")

    mp3_out.parent.mkdir(parents=True, exist_ok=True)
    if kind == "word":
        start_sil, start_thr = "0.04", "-48dB"
        end_sil, end_thr = "0.08", "-52dB"
        pad_dur = "0.06"
        fade_in = "0.008"
    else:
        start_sil, start_thr = "0.06", "-50dB"
        end_sil, end_thr = "0.10", "-53dB"
        pad_dur = "0.08"
        fade_in = "0.010"

    filters = [
        "highpass=f=75",
        "lowpass=f=7500",
        f"silenceremove=start_periods=1:start_silence={start_sil}:start_threshold={start_thr}",
        "areverse",
        f"silenceremove=start_periods=1:start_silence={end_sil}:start_threshold={end_thr}",
        "areverse",
        f"apad=pad_dur={pad_dur}",
    ]
    if abs(tempo - 1.0) > 0.005:
        clamped = max(0.80, min(1.20, tempo))
        filters.append(f"atempo={clamped:.3f}")
    filters.append("loudnorm=I=-16:TP=-1.5:LRA=11")
    filters.append(f"afade=t=in:st=0:d={fade_in}")

    codec_args = ["-codec:a", "libmp3lame"]
    if bitrate.lower().startswith("vbr"):
        q_val = bitrate[3:] if bitrate[3:].isdigit() else "7"
        codec_args += ["-q:a", q_val]
    else:
        codec_args += ["-b:a", bitrate]

    tmp_mp3 = mp3_out.with_suffix(".tmp.mp3")
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(wav_in),
        "-af",
        ",".join(filters),
        "-ac",
        "1",
        "-ar",
        str(goa.SAMPLE_RATE),
        *codec_args,
        str(tmp_mp3),
    ]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0 or not tmp_mp3.exists():
        tmp_mp3.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg failed on {wav_in}: {res.stderr[-300:]}")
    tmp_mp3.replace(mp3_out)

    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        probe = subprocess.run(
            [
                ffprobe,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(mp3_out),
            ],
            capture_output=True,
            text=True,
        )
        try:
            return max(150, int(round(float(probe.stdout.strip()) * 1000)))
        except ValueError:
            pass
    return 800


def manifest_path_for(kind: str) -> Path:
    return (WORDS_DIR if kind == "word" else PHRASES_DIR) / f".orpheus-{kind}s-manifest.json"


def load_manifest(kind: str) -> dict[str, Any]:
    path = manifest_path_for(kind)
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_manifest(kind: str, data: dict[str, Any]) -> None:
    path = manifest_path_for(kind)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.json")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def restore_from_existing_bundle(bundle_path: Path) -> int:
    """If resuming on a fresh Colab VM, unpack previously checkpointed MP3s & manifests from Drive."""
    if not bundle_path.exists() or bundle_path.stat().st_size < 128:
        return 0
    restored = 0
    try:
        with tarfile.open(bundle_path, "r:gz") as tar:
            for member in tar.getmembers():
                if not member.isfile():
                    continue
                name = member.name.lstrip("./")
                if not (
                    name.startswith("app/public/games/wormhole-orchard/audio/")
                    or name.startswith("app/public/audio/phrases/")
                ):
                    continue
                if ".." in Path(name).parts:
                    continue
                dest = REPO_ROOT / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                src = tar.extractfile(member)
                if src is None:
                    continue
                dest.write_bytes(src.read())
                if name.endswith(".mp3"):
                    restored += 1
    except Exception as exc:
        print(f"[WARN] Could not restore existing bundle {bundle_path}: {exc}", flush=True)
    return restored


def package_bundle(
    bundle_path: Path,
    jobs: list[ClipJob],
    manifests: dict[str, dict[str, Any]],
    summary: dict[str, Any],
) -> None:
    bundle_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = bundle_path.with_suffix(".tmp.tar.gz")
    with tarfile.open(tmp_path, "w:gz") as tar:
        for job in jobs:
            if job.dest.exists() and job.dest.stat().st_size > 200:
                tar.add(job.dest, arcname=job.rel_path)
        for kind in ("word", "phrase"):
            m_path = manifest_path_for(kind)
            if m_path.exists() and manifests.get(kind):
                tar.add(m_path, arcname=str(m_path.relative_to(REPO_ROOT)))
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as fp:
            json.dump(summary, fp, ensure_ascii=False, indent=2)
            report_tmp = Path(fp.name)
        try:
            tar.add(report_tmp, arcname="orpheus_words_phrases_report.json")
        finally:
            report_tmp.unlink(missing_ok=True)
    tmp_path.replace(bundle_path)


class ClipProgressTracker:
    def __init__(self, total_clips: int, total_words: int, total_phrases: int, emit_json: bool = False) -> None:
        self.total = max(1, total_clips)
        self.total_words = total_words
        self.total_phrases = total_phrases
        self.emit_json = emit_json
        self.t_boot = time.monotonic()
        self.t_gen_start: float | None = None
        self.done = 0
        self.words_done = 0
        self.phrases_done = 0
        self.generated = 0
        self.skipped = 0
        self.low_qa = 0
        self.gen_seconds_sum = 0.0
        self.current_kind = "word"
        self.current_key = ""

    def sec_per_clip(self) -> float:
        if self.generated <= 0:
            return 0.0
        return self.gen_seconds_sum / self.generated

    def eta_seconds(self) -> float | None:
        remaining = max(0, self.total - self.done)
        if remaining == 0:
            return 0.0
        spc = self.sec_per_clip()
        if spc <= 0.0:
            return None
        return remaining * spc

    def emit(self, stage: str, detail: str = "") -> None:
        if not self.emit_json:
            return
        pct = min(100.0, (self.done / self.total) * 100.0)
        elapsed_s = time.monotonic() - (self.t_gen_start or self.t_boot)
        eta_s = self.eta_seconds()
        payload = {
            "stage": stage,
            "done": self.done,
            "total": self.total,
            "pct": round(pct, 1),
            "wordsDone": self.words_done,
            "totalWords": self.total_words,
            "phrasesDone": self.phrases_done,
            "totalPhrases": self.total_phrases,
            "kind": self.current_kind,
            "key": self.current_key,
            "detail": detail,
            "generated": self.generated,
            "skipped": self.skipped,
            "lowQa": self.low_qa,
            "elapsedS": round(elapsed_s, 1),
            "secPerClip": round(self.sec_per_clip(), 2),
            "etaS": None if eta_s is None else round(eta_s, 1),
        }
        print("@@PROGRESS " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")), flush=True)


def run_clip_group(
    engine: goa.OrpheusEngine,
    jobs: list[ClipJob],
    *,
    kind: str,
    voice: str,
    tempo: float,
    bitrate: str,
    min_qa: float,
    candidates: int,
    max_attempts: int,
    clip_batch: int,
    max_gpu_batch: int,
    resume: bool,
    manifests: dict[str, dict[str, Any]],
    tracker: ClipProgressTracker,
    package_path: Path | None,
    all_jobs: list[ClipJob],
    checkpoint_every: int,
    low_qa_list: list[dict[str, Any]],
) -> None:
    import soundfile as sf

    manifest = manifests[kind]
    pending: list[ClipJob] = []

    for job in jobs:
        prev = manifest.get(job.key)
        already_done = (
            resume
            and job.dest.exists()
            and job.dest.stat().st_size > 250
            and isinstance(prev, dict)
            and prev.get("voice") == voice
            and prev.get("text") == job.text
            and prev.get("bitrate") == bitrate
            and float(prev.get("f1", 0.0)) >= min_qa
        )
        if already_done:
            tracker.done += 1
            tracker.skipped += 1
            if kind == "word":
                tracker.words_done += 1
            else:
                tracker.phrases_done += 1
        else:
            pending.append(job)

    if tracker.skipped > 0:
        tracker.emit("generating", f"已断点跳过 {tracker.skipped} 条已完成的 {kind} 音频")

    if not pending:
        return

    # Cap Orpheus token length dynamically for short clips to avoid wasting GPU on runaway decodes
    engine.cfg.max_new_tokens = 260 if kind == "word" else 420
    temp_schedule = [0.0, -0.05, 0.04, -0.10, 0.07, -0.14]
    since_checkpoint = 0

    for chunk_start in range(0, len(pending), max(1, clip_batch)):
        chunk = pending[chunk_start : chunk_start + max(1, clip_batch)]
        chunk_t0 = time.monotonic()

        # Per-clip state for multi-round Best-of-N selection
        states: list[dict[str, Any]] = [
            {
                "job": job,
                "attempts": 0,
                "qualified": [],  # list of (composite, f1, clarity, dur_ms, mp3_bytes)
                "best_fallback": None,
            }
            for job in chunk
        ]

        with tempfile.TemporaryDirectory(prefix=f"orpheus_{kind}_") as tmp_dir_str:
            tmp_dir = Path(tmp_dir_str)
            round_idx = 0

            while True:
                need_indices: list[int] = []
                flat_prompts: list[tuple[str, str]] = []
                prompt_slices: list[tuple[int, int, int]] = []  # (state_idx, start, count)

                for s_idx, st in enumerate(states):
                    if len(st["qualified"]) >= candidates or st["attempts"] >= max_attempts:
                        continue
                    remaining_budget = max_attempts - st["attempts"]
                    still_needed = candidates - len(st["qualified"])
                    take_n = min(remaining_budget, still_needed if round_idx > 0 else max(candidates, still_needed))
                    if take_n <= 0:
                        continue
                    need_indices.append(s_idx)
                    start_p = len(flat_prompts)
                    for _ in range(take_n):
                        flat_prompts.append((voice, st["job"].prompt))
                    prompt_slices.append((s_idx, start_p, take_n))

                if not flat_prompts:
                    break

                label_range = (
                    f"{chunk[0].key}..{chunk[-1].key}" if len(chunk) > 1 else chunk[0].key
                )
                tracker.current_kind = kind
                tracker.current_key = label_range
                tracker.emit(
                    "generating",
                    f"GPU 并行 {len(need_indices)} 条 {kind} × {len(flat_prompts)} 候选 (第 {round_idx + 1} 轮)...",
                )

                temp_delta = temp_schedule[min(round_idx, len(temp_schedule) - 1)]
                wavs = engine.synthesize_prompts_batch(
                    flat_prompts,
                    temp_delta=temp_delta,
                    max_batch=max_gpu_batch,
                )

                # Master all generated takes in parallel with ffmpeg thread pool
                master_tasks: list[tuple[int, int, Path, Path, ClipJob]] = []
                for s_idx, start_p, take_n in prompt_slices:
                    st = states[s_idx]
                    job = st["job"]
                    for offset in range(take_n):
                        attempt_no = st["attempts"]
                        st["attempts"] += 1
                        wav = wavs[start_p + offset]
                        if wav is None or len(wav) < int(goa.SAMPLE_RATE * 0.14):
                            continue
                        wav_p = tmp_dir / f"s{s_idx}_a{attempt_no}.wav"
                        mp3_p = tmp_dir / f"s{s_idx}_a{attempt_no}.mp3"
                        sf.write(str(wav_p), wav, goa.SAMPLE_RATE)
                        master_tasks.append((s_idx, attempt_no, wav_p, mp3_p, job))

                def _master_one(task: tuple[int, int, Path, Path, ClipJob]) -> tuple[int, Path, int, ClipJob] | None:
                    s_idx, _att, wav_p, mp3_p, job = task
                    try:
                        dur_ms = master_short_clip_to_mp3(
                            wav_p,
                            mp3_p,
                            kind=job.kind,
                            tempo=tempo,
                            bitrate=bitrate,
                        )
                        return (s_idx, mp3_p, dur_ms, job)
                    except Exception:
                        return None

                with ThreadPoolExecutor(max_workers=min(8, max(1, len(master_tasks)))) as pool:
                    mastered = [r for r in pool.map(_master_one, master_tasks) if r is not None]

                # Run Whisper QA on every mastered candidate
                for s_idx, mp3_p, dur_ms, job in mastered:
                    st = states[s_idx]
                    asr_words = engine.transcribe_words(mp3_p)
                    composite, f1, clarity = score_short_clip(job, asr_words, dur_ms)
                    cand = (composite, f1, clarity, dur_ms, mp3_p.read_bytes())

                    if st["best_fallback"] is None or composite > st["best_fallback"][0]:
                        st["best_fallback"] = cand
                    if f1 >= min_qa and composite >= 0.68:
                        st["qualified"].append(cand)

                round_idx += 1

        chunk_elapsed = time.monotonic() - chunk_t0
        per_clip_s = chunk_elapsed / max(1, len(chunk))

        for st in states:
            job = st["job"]
            pool_cands = st["qualified"] if st["qualified"] else ([st["best_fallback"]] if st["best_fallback"] else [])
            if not pool_cands:
                low_qa_list.append({"kind": kind, "key": job.key, "text": job.text, "f1": 0.0, "reason": "empty"})
                tracker.low_qa += 1
                tracker.done += 1
                if kind == "word":
                    tracker.words_done += 1
                else:
                    tracker.phrases_done += 1
                continue

            pool_cands.sort(key=lambda c: c[0], reverse=True)
            best_comp, best_f1, best_clarity, best_dur_ms, best_bytes = pool_cands[0]

            job.dest.parent.mkdir(parents=True, exist_ok=True)
            tmp_out = job.dest.with_suffix(".tmp.mp3")
            tmp_out.write_bytes(best_bytes)
            tmp_out.replace(job.dest)

            is_low = best_f1 < min_qa
            if is_low:
                tracker.low_qa += 1
                low_qa_list.append(
                    {
                        "kind": kind,
                        "key": job.key,
                        "text": job.text,
                        "f1": round(best_f1, 3),
                        "score": round(best_comp, 3),
                        "durMs": best_dur_ms,
                    }
                )

            manifest[job.key] = {
                "voice": voice,
                "text": job.text,
                "bitrate": bitrate,
                "f1": round(best_f1, 3),
                "clarity": round(best_clarity, 3),
                "score": round(best_comp, 3),
                "durMs": best_dur_ms,
                "takes": len(st["qualified"]),
                "attempts": st["attempts"],
            }

            tracker.done += 1
            tracker.generated += 1
            tracker.gen_seconds_sum += per_clip_s
            since_checkpoint += 1
            if kind == "word":
                tracker.words_done += 1
            else:
                tracker.phrases_done += 1

            kb = len(best_bytes) / 1024.0
            status = "LOW" if is_low else "OK"
            eta_txt = goa.format_duration(tracker.eta_seconds() or 0.0)
            pct = (tracker.done / tracker.total) * 100.0
            print(
                f"  [{tracker.done}/{tracker.total} {pct:5.1f}% | ETA {eta_txt}] "
                f"[{kind}:{job.key}] {status} nat={best_comp:.2f} f1={best_f1:.2f} "
                f"dur={best_dur_ms / 1000:.2f}s ({kb:.1f}KB, {len(st['qualified'])}/{candidates} takes, ~{per_clip_s:.1f}s)",
                flush=True,
            )

        save_manifest(kind, manifest)
        tracker.current_kind = kind
        tracker.current_key = chunk[-1].key
        tracker.emit("generating", f"已完成 {kind}:{chunk[-1].key} (本批 {per_clip_s:.1f}s/条)")

        if package_path is not None and checkpoint_every > 0 and since_checkpoint >= checkpoint_every:
            since_checkpoint = 0
            tracker.emit("packaging", f"定期备份断点包到 {package_path.name}...")
            package_bundle(
                package_path,
                all_jobs,
                manifests,
                {
                    "voice": voice,
                    "bitrate": bitrate,
                    "done": tracker.done,
                    "total": tracker.total,
                    "lowQa": low_qa_list,
                },
            )


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Orpheus-3B Word (442) + Phrase (718) Studio Audio Generator")
    p.add_argument("--scope", choices=("all", "words", "phrases"), default="all", help="Which clips to synthesize")
    p.add_argument("--voice", choices=goa.BUILTIN_VOICES, default="tara", help="Orpheus built-in speaker voice")
    p.add_argument("--model-id", default=goa.DEFAULT_MODEL_ID, help="HuggingFace Orpheus model ID")
    p.add_argument("--whisper-model", default="large-v3-turbo", help="Whisper QA model (large-v3-turbo / large-v3)")
    p.add_argument("--candidates", type=int, default=3, help="Best-of-N qualified takes per clip")
    p.add_argument("--max-attempts", type=int, default=6, help="Max total generation attempts per clip")
    p.add_argument("--clip-batch", type=int, default=8, help="Number of distinct clips batched per GPU pass")
    p.add_argument("--max-gpu-batch", type=int, default=24, help="Max total prompts per model.generate() call")
    p.add_argument("--temperature", type=float, default=0.60, help="Orpheus sampling temperature (0.55-0.65 ideal)")
    p.add_argument("--top-p", type=float, default=0.95, help="Top-p nucleus sampling")
    p.add_argument("--repetition-penalty", type=float, default=1.10, help="Repetition penalty")
    p.add_argument("--tempo", type=float, default=1.0, help="Optional tempo multiplier (1.0 = natural)")
    p.add_argument("--bitrate", default="32k", help="Output MP3 bitrate (32k / vbr7 / 40k / 48k)")
    p.add_argument("--min-qa", type=float, default=0.90, help="Minimum Whisper F1 score to qualify a take")
    p.add_argument("--limit", type=int, default=0, help="Optional limit per group (for quick audition/testing)")
    p.add_argument("--include-all-interactions", action="store_true", help="Also include unused interaction slugs")
    p.add_argument("--resume", action="store_true", help="Skip already-qualified clips & restore existing Drive bundle")
    p.add_argument("--progress-json", action="store_true", help="Emit @@PROGRESS JSON lines for Colab UI card")
    p.add_argument("--package", default="", help="Output .tar.gz bundle path (e.g. Drive backup)")
    p.add_argument("--checkpoint-every", type=int, default=120, help="Checkpoint tarball every N generated clips")
    p.add_argument("--dry-run", action="store_true", help="List counts and sample jobs without loading GPU models")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    word_jobs = collect_word_jobs() if args.scope in ("all", "words") else []
    phrase_jobs = (
        collect_phrase_jobs(include_all_interactions=args.include_all_interactions)
        if args.scope in ("all", "phrases")
        else []
    )
    if args.limit > 0:
        word_jobs = word_jobs[: args.limit]
        phrase_jobs = phrase_jobs[: args.limit]

    all_jobs = word_jobs + phrase_jobs
    print(
        f"Orpheus-3B Word+Phrase Pipeline | scope={args.scope} words={len(word_jobs)} "
        f"phrases={len(phrase_jobs)} total={len(all_jobs)} voice={args.voice} "
        f"best_of={args.candidates} clip_batch={args.clip_batch} temp={args.temperature} "
        f"bitrate={args.bitrate} whisper={args.whisper_model}",
        flush=True,
    )

    if args.dry_run:
        print(f"[DRY-RUN] Sample words ({len(word_jobs)} total):", [(j.key, j.prompt, j.rel_path) for j in word_jobs[:5]])
        print(
            f"[DRY-RUN] Sample phrases ({len(phrase_jobs)} total):",
            [(j.key, j.prompt, j.rel_path) for j in phrase_jobs[:5]],
        )
        return 0

    package_path = Path(args.package) if args.package.strip() else None
    if args.resume and package_path is not None and package_path.exists():
        restored = restore_from_existing_bundle(package_path)
        if restored > 0:
            print(f"[RESUME] Restored {restored} MP3s from existing bundle {package_path}", flush=True)

    tracker = ClipProgressTracker(
        total_clips=len(all_jobs),
        total_words=len(word_jobs),
        total_phrases=len(phrase_jobs),
        emit_json=args.progress_json,
    )
    tracker.emit("loading", f"正在加载 Orpheus-3B + SNAC + Whisper ({args.whisper_model})...")

    engine = goa.OrpheusEngine(
        goa.EngineConfig(
            model_id=args.model_id,
            whisper_model=args.whisper_model,
            temperature=args.temperature,
            top_p=args.top_p,
            repetition_penalty=args.repetition_penalty,
            max_new_tokens=420,
        )
    )
    tracker.t_gen_start = time.monotonic()

    manifests = {
        "word": load_manifest("word"),
        "phrase": load_manifest("phrase"),
    }
    low_qa_list: list[dict[str, Any]] = []

    if word_jobs:
        print(f"\n=== [1/2] Words ({len(word_jobs)} flashcards) ===", flush=True)
        run_clip_group(
            engine,
            word_jobs,
            kind="word",
            voice=args.voice,
            tempo=args.tempo,
            bitrate=args.bitrate,
            min_qa=args.min_qa,
            candidates=args.candidates,
            max_attempts=args.max_attempts,
            clip_batch=args.clip_batch,
            max_gpu_batch=args.max_gpu_batch,
            resume=args.resume,
            manifests=manifests,
            tracker=tracker,
            package_path=package_path,
            all_jobs=all_jobs,
            checkpoint_every=args.checkpoint_every,
            low_qa_list=low_qa_list,
        )

    if phrase_jobs:
        print(f"\n=== [2/2] Phrases ({len(phrase_jobs)} reader key phrases) ===", flush=True)
        run_clip_group(
            engine,
            phrase_jobs,
            kind="phrase",
            voice=args.voice,
            tempo=args.tempo,
            bitrate=args.bitrate,
            min_qa=args.min_qa,
            candidates=args.candidates,
            max_attempts=args.max_attempts,
            clip_batch=args.clip_batch,
            max_gpu_batch=args.max_gpu_batch,
            resume=args.resume,
            manifests=manifests,
            tracker=tracker,
            package_path=package_path,
            all_jobs=all_jobs,
            checkpoint_every=args.checkpoint_every,
            low_qa_list=low_qa_list,
        )

    summary = {
        "voice": args.voice,
        "bitrate": args.bitrate,
        "temperature": args.temperature,
        "whisperModel": args.whisper_model,
        "totalWords": len(word_jobs),
        "totalPhrases": len(phrase_jobs),
        "totalClips": len(all_jobs),
        "generated": tracker.generated,
        "skipped": tracker.skipped,
        "lowQaCount": len(low_qa_list),
        "lowQa": low_qa_list,
        "elapsedS": round(time.monotonic() - (tracker.t_gen_start or tracker.t_boot), 1),
    }

    if package_path is not None:
        tracker.emit("packaging", f"正在打包最终压缩包 {package_path.name}...")
        package_bundle(package_path, all_jobs, manifests, summary)
        mb = package_path.stat().st_size / (1024 * 1024)
        print(f"\n📦 Packaged {len(all_jobs)} clips -> {package_path} ({mb:.2f} MB)", flush=True)

    tracker.emit("done", f"全部完成！共生成 {tracker.generated} 条 · 跳过 {tracker.skipped} 条 · 低分复查 {len(low_qa_list)} 条")
    print(
        f"\n✅ DONE! generated={tracker.generated} skipped={tracker.skipped} "
        f"low_qa={len(low_qa_list)} elapsed={goa.format_duration(summary['elapsedS'])}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
