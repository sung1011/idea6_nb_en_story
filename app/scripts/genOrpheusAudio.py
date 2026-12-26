#!/usr/bin/env python3
"""High-naturalness Orpheus-3B-TTS batch generator for Star Word Island (Google Colab GPU).

Zero reference audio required — uses Orpheus-3B built-in studio voices:
  Female: tara (warmest storyteller), leah (gentle), jess (bright/lively), mia, zoe
  Male:   leo (warm), dan, zac

Features:
  - Pure HuggingFace `transformers` (bf16 + SDPA) + `snac` 24kHz decoder (avoids vLLM CUDA bugs & word-skipping)
  - Optional multi-character dialogue casting (`--multi-voice`: narrator + character voices)
  - Automatic Whisper (`faster-whisper` large-v3-turbo) anti-hallucination QA with auto-retry (up to N attempts)
  - Exact token-index word alignment writing 100%-compatible `timings.json` for karaoke follow-along
  - Broadcast ffmpeg mastering (EBU R128 loudness norm, gentle fade, clean 64kbps 24kHz mono MP3)
  - Safe `--resume` checkpointing & optional tarball packaging (`--package`)

Usage examples (in Google Colab GPU):
  # 1. Audition Story 1 only (~45s on A100/L4):
  python3 app/scripts/genOrpheusAudio.py --stories flag-in-the-fog --voice tara

  # 2. Full 30 stories (718 pages) with multi-character voices + resume + bundle export:
  python3 app/scripts/genOrpheusAudio.py --all --voice tara --multi-voice --resume \\
      --package /content/orpheus_audio_bundle.tar.gz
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
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# --- Paths & Constants ---
APP_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_DIR = APP_ROOT / "public"
STORIES_DIR = PUBLIC_DIR / "stories"
AUDIO_DIR = PUBLIC_DIR / "audio"

DEFAULT_MODEL_ID = "unsloth/orpheus-3b-0.1-ft"  # Public Apache-2.0 mirror of canopylabs/orpheus-3b-0.1-ft
SNAC_MODEL_ID = "hubertsiuzdak/snac_24khz"
SAMPLE_RATE = 24000

# Official Orpheus-3B special token IDs
START_OF_SPEECH = 128257
END_OF_SPEECH = 128258
START_OF_HUMAN = 128259
END_OF_HUMAN = 128260
PAD_TOKEN = 128263
END_OF_TEXT = 128009
AUDIO_TOKENS_START = 128266
SNAC_CODEBOOK_SIZE = 4096

BUILTIN_VOICES = ("tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe")
WORD_RE = re.compile(r"[A-Za-z0-9']+")
QUOTE_SPLIT_RE = re.compile(r'(["“][^"”]+["”])')

# Character speaker routing for --multi-voice mode (all zero-reference built-in voices)
FEMALE_SPEAKERS = ("mia", "mom", "nan", "lily", "nurse", "olive", "chef", "figgy", "leopard", "hen", "chick")
MALE_SPEAKERS = ("ben", "dad", "pip", "captain", "milo", "otto", "jay", "coach", "crab", "frog", "fox", "cap", "rat", "momo", "sammy", "bramble")


def plain_en(text: str) -> str:
    """Strip markdown bold markers and normalize smart punctuation for clean TTS synthesis."""
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))
    s = s.replace("\u201c", '"').replace("\u201d", '"').replace("\u2018", "'").replace("\u2019", "'")
    s = s.replace("\u2014", ", ").replace("--", ", ")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def norm_word(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", w.lower())


def tokenize_story_en(text: str) -> list[str]:
    """Match exact token extraction used by the Vue StoryReader word highlighter."""
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", str(text or ""))
    return WORD_RE.findall(cleaned)


def split_dialogue_segments(
    text: str,
    narrator_voice: str = "tara",
    girl_voice: str = "jess",
    boy_voice: str = "leo",
) -> list[tuple[str, str]]:
    """Split a story page into (voice, segment_text) turns for optional multi-character playback.

    If a page has no quoted dialogue or very short turns (<2 words), keeps it as one fluent narrator clip
    to preserve natural rhythm.
    """
    clean = plain_en(text)
    if '"' not in clean:
        return [(narrator_voice, clean)]

    parts = [p.strip() for p in QUOTE_SPLIT_RE.split(clean) if p and p.strip()]
    if len(parts) <= 1:
        return [(narrator_voice, clean)]

    def infer_speaker_voice(ctx: str) -> str:
        low = ctx.lower()
        for name in MALE_SPEAKERS:
            if re.search(rf"\b{name}\b", low):
                return boy_voice
        for name in FEMALE_SPEAKERS:
            if re.search(rf"\b{name}\b", low):
                return girl_voice
        return girl_voice

    segments: list[tuple[str, str]] = []
    for idx, part in enumerate(parts):
        if part.startswith('"') and part.endswith('"'):
            inner = part.strip('"').strip()
            if not inner:
                continue
            # Look at immediate following or preceding narration for speaker attribution ("says Ben", "Mia asks")
            context = ""
            if idx + 1 < len(parts):
                context += " " + parts[idx + 1]
            if idx - 1 >= 0:
                context += " " + parts[idx - 1]
            voice = infer_speaker_voice(context)
            segments.append((voice, inner))
        else:
            segments.append((narrator_voice, part))

    # Merge adjacent segments that share the same voice
    merged: list[tuple[str, str]] = []
    for v, seg in segments:
        if merged and merged[-1][0] == v:
            merged[-1] = (v, f"{merged[-1][1]} {seg}")
        else:
            merged.append((v, seg))
    return merged or [(narrator_voice, clean)]


def compute_word_match_score(target_tokens: list[str], asr_words: list[dict[str, Any]]) -> float:
    """Compute normalized word-level recall/similarity between expected story words and Whisper ASR."""
    ref = [norm_word(t) for t in target_tokens if norm_word(t)]
    hyp = [norm_word(w["word"]) for w in asr_words if norm_word(w["word"])]
    if not ref:
        return 1.0
    if not hyp:
        return 0.0
    sm = difflib.SequenceMatcher(None, ref, hyp)
    matched = sum(block.size for block in sm.get_matching_blocks())
    # Penalize severe hallucinated extra words as well as skipped words
    precision = matched / max(1, len(hyp))
    recall = matched / max(1, len(ref))
    if precision + recall == 0:
        return 0.0
    return (2 * precision * recall) / (precision + recall)


def align_whisper_words_to_cues(
    target_tokens: list[str],
    asr_words: list[dict[str, Any]],
    duration_ms: int,
) -> list[list[int]]:
    """Map Whisper word-level timestamps onto exact StoryReader token indices [[startMs, endMs, idx], ...]."""
    n = len(target_tokens)
    if n == 0:
        return []

    ref = [norm_word(t) for t in target_tokens]
    hyp_clean: list[tuple[str, int, int]] = []
    for w in asr_words:
        nw = norm_word(w.get("word", ""))
        if not nw:
            continue
        s_ms = max(0, int(round(float(w.get("start", 0.0)) * 1000)))
        e_ms = max(s_ms + 40, int(round(float(w.get("end", 0.0)) * 1000)))
        hyp_clean.append((nw, s_ms, e_ms))

    if not hyp_clean:
        # Uniform fallback if ASR returned empty
        step = max(80, duration_ms // max(1, n))
        return [[i * step, min(duration_ms, (i + 1) * step), i] for i in range(n)]

    hyp_words = [h[0] for h in hyp_clean]
    sm = difflib.SequenceMatcher(None, ref, hyp_words)

    matched_times: dict[int, tuple[int, int]] = {}
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                _, s_ms, e_ms = hyp_clean[j1 + k]
                matched_times[i1 + k] = (s_ms, e_ms)
        elif tag == "replace":
            span_start = hyp_clean[j1][1]
            span_end = hyp_clean[j2 - 1][2]
            count = i2 - i1
            piece = max(40, (span_end - span_start) // max(1, count))
            for k in range(count):
                s_ms = span_start + k * piece
                e_ms = span_end if k == count - 1 else min(span_end, s_ms + piece)
                matched_times[i1 + k] = (s_ms, max(s_ms + 40, e_ms))

    # Interpolate any unmatched tokens smoothly between neighboring anchors
    cues: list[list[int]] = []
    for i in range(n):
        if i in matched_times:
            s_ms, e_ms = matched_times[i]
            cues.append([s_ms, e_ms, i])
            continue
        # Find nearest previous and next matched anchors
        prev_end = 0
        for p in range(i - 1, -1, -1):
            if p in matched_times:
                prev_end = matched_times[p][1]
                break
        next_start = duration_ms
        next_idx = n
        for q in range(i + 1, n):
            if q in matched_times:
                next_start = matched_times[q][0]
                next_idx = q
                break
        gap_count = max(1, next_idx - i)
        s_ms = prev_end
        e_ms = max(s_ms + 40, s_ms + max(40, (next_start - prev_end) // gap_count))
        matched_times[i] = (s_ms, min(duration_ms, e_ms))
        cues.append([s_ms, min(duration_ms, e_ms), i])

    # Guarantee strictly monotonic start timestamps
    last_start = 0
    for c in cues:
        if c[0] < last_start:
            c[0] = last_start
        if c[1] <= c[0]:
            c[1] = c[0] + 40
        last_start = c[0]
    return cues


def decode_snac_frames(code_list: list[int], snac_model: Any, device: str) -> Any:
    """Decode flat Orpheus 7-token-per-frame audio codes into a 24kHz mono float32 tensor."""
    import torch

    n_frames = len(code_list) // 7
    if n_frames <= 0:
        return None

    layer_1: list[int] = []
    layer_2: list[int] = []
    layer_3: list[int] = []

    def clamp_code(val: int) -> int:
        if val < 0:
            return 0
        if val >= SNAC_CODEBOOK_SIZE:
            return SNAC_CODEBOOK_SIZE - 1
        return val

    for i in range(n_frames):
        base = 7 * i
        layer_1.append(clamp_code(code_list[base]))
        layer_2.append(clamp_code(code_list[base + 1] - SNAC_CODEBOOK_SIZE))
        layer_3.append(clamp_code(code_list[base + 2] - 2 * SNAC_CODEBOOK_SIZE))
        layer_3.append(clamp_code(code_list[base + 3] - 3 * SNAC_CODEBOOK_SIZE))
        layer_2.append(clamp_code(code_list[base + 4] - 4 * SNAC_CODEBOOK_SIZE))
        layer_3.append(clamp_code(code_list[base + 5] - 5 * SNAC_CODEBOOK_SIZE))
        layer_3.append(clamp_code(code_list[base + 6] - 6 * SNAC_CODEBOOK_SIZE))

    codes = [
        torch.tensor(layer_1, dtype=torch.long, device=device).unsqueeze(0),
        torch.tensor(layer_2, dtype=torch.long, device=device).unsqueeze(0),
        torch.tensor(layer_3, dtype=torch.long, device=device).unsqueeze(0),
    ]
    with torch.inference_mode():
        audio_hat = snac_model.decode(codes)
    return audio_hat.detach().squeeze().float().cpu().numpy()


def load_audio_16k_mono(audio_path: Path) -> Any:
    """Decode any audio file (MP3/WAV) into a 16kHz mono float32 NumPy array via ffmpeg.

    Bypasses PyAV (`av.open`), avoiding the faster-whisper 1.2.1 + PyAV 19 `metadata_errors` crash.
    """
    import numpy as np

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required to decode audio for Whisper QA/alignment.")
    cmd = [
        ffmpeg,
        "-nostdin",
        "-threads",
        "0",
        "-i",
        str(audio_path),
        "-f",
        "f32le",
        "-ac",
        "1",
        "-acodec",
        "pcm_f32le",
        "-ar",
        "16000",
        "pipe:1",
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0 or not res.stdout:
        err = res.stderr.decode("utf-8", errors="replace")[-300:]
        raise RuntimeError(f"ffmpeg 16kHz decode failed for {audio_path}: {err}")
    return np.frombuffer(res.stdout, dtype=np.float32).copy()


@dataclass
class EngineConfig:
    model_id: str
    whisper_model: str
    temperature: float
    top_p: float
    repetition_penalty: float
    max_new_tokens: int


class OrpheusEngine:
    """Wraps Orpheus-3B (transformers bf16/fp16) + SNAC 24kHz + GPU Whisper QA/alignment."""

    def __init__(self, cfg: EngineConfig, on_status: Any = None) -> None:
        import torch
        import transformers
        from snac import SNAC
        from transformers import AutoModelForCausalLM, AutoTokenizer

        def _notify(msg: str) -> None:
            print(msg, flush=True)
            if on_status is not None:
                on_status(msg)

        self.cfg = cfg
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        if self.device != "cuda":
            print("[WARN] CUDA GPU not detected! Running on CPU will be very slow.", flush=True)

        use_bf16 = self.device == "cuda" and torch.cuda.is_bf16_supported()
        dtype = torch.bfloat16 if use_bf16 else (torch.float16 if self.device == "cuda" else torch.float32)

        # transformers >= 4.56 / v5 prefers `dtype=` over deprecated `torch_dtype=`
        tf_ver = tuple(int(x) for x in re.findall(r"\d+", transformers.__version__)[:2])
        dtype_kw = {"dtype": dtype} if tf_ver >= (4, 56) else {"torch_dtype": dtype}

        _notify(f"Loading Orpheus-3B `{cfg.model_id}` ({dtype}, transformers {transformers.__version__}) on {self.device}...")
        self.tokenizer = AutoTokenizer.from_pretrained(cfg.model_id)
        self.model = AutoModelForCausalLM.from_pretrained(
            cfg.model_id,
            attn_implementation="sdpa" if self.device == "cuda" else "eager",
            **dtype_kw,
        ).to(self.device)
        self.model.eval()
        # Silence transformers v5 warning: "Both max_new_tokens and max_length seem to have been set"
        if getattr(self.model, "generation_config", None) is not None:
            self.model.generation_config.max_length = None

        _notify(f"Loading SNAC 24kHz decoder `{SNAC_MODEL_ID}`...")
        self.snac = SNAC.from_pretrained(SNAC_MODEL_ID).to(self.device)
        self.snac.eval()

        _notify(f"Loading Whisper QA/Alignment `{cfg.whisper_model}` on {self.device}...")
        self._whisper_backend = "faster"
        self._whisper_device = self.device
        self.whisper: Any = None
        self.whisper_pt: Any = None
        self._init_whisper()
        _notify(f"All models ready! (Whisper backend={self._whisper_backend}/{self._whisper_device})")

    def _init_whisper(self) -> None:
        import ctypes

        if self.device == "cuda":
            has_cublas12 = False
            try:
                ctypes.CDLL("libcublas.so.12")
                has_cublas12 = True
            except OSError:
                has_cublas12 = False
            if not has_cublas12:
                print("[INFO] libcublas.so.12 not present (CUDA 13 runtime); using native PyTorch CUDA Whisper directly.", flush=True)
                self._switch_whisper_fallback()
                return

        from faster_whisper import WhisperModel

        compute_type = "float16" if self.device == "cuda" else "int8"
        try:
            self.whisper = WhisperModel(self.cfg.whisper_model, device=self.device, compute_type=compute_type)
            self._whisper_backend = "faster"
            self._whisper_device = self.device
        except Exception as exc:
            if self.device == "cuda":
                print(f"[WARN] faster-whisper CUDA init failed ({exc}); trying PyTorch CUDA Whisper...", flush=True)
                self._switch_whisper_fallback()
            else:
                raise

    def _switch_whisper_fallback(self) -> None:
        import gc
        import torch

        self.whisper = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        # Prefer PyTorch-native openai-whisper on CUDA GPU (~40x faster than CPU, immune to libcublas.so.12 mismatch)
        if self.device == "cuda":
            try:
                import whisper as pt_whisper

                pt_name = "turbo" if self.cfg.whisper_model == "large-v3-turbo" else self.cfg.whisper_model
                print(f"[INFO] Loading PyTorch CUDA Whisper `{pt_name}` (uses native PyTorch CUDA GPU)...", flush=True)
                self.whisper_pt = pt_whisper.load_model(pt_name, device="cuda")
                self._whisper_backend = "openai"
                self._whisper_device = "cuda"
                return
            except Exception as pt_exc:
                print(f"[WARN] PyTorch CUDA Whisper unavailable ({pt_exc}); falling back to CPU int8...", flush=True)

        from faster_whisper import WhisperModel

        self._whisper_backend = "faster"
        self._whisper_device = "cpu"
        self.whisper = WhisperModel(self.cfg.whisper_model, device="cpu", compute_type="int8")

    def synthesize_prompts_batch(
        self,
        prompts: list[tuple[str, str]],
        temp_delta: float = 0.0,
        max_batch: int = 16,
    ) -> list[Any]:
        """Generate audio for a heterogeneous batch of (voice, text) prompts in parallel using left-padding.

        Automatically splits into smaller sub-batches if `len(prompts) > max_batch` or if GPU OOM occurs.
        """
        import numpy as np
        import torch

        if not prompts:
            return []

        if len(prompts) > max_batch:
            out: list[Any] = []
            for start in range(0, len(prompts), max_batch):
                out.extend(self.synthesize_prompts_batch(prompts[start : start + max_batch], temp_delta=temp_delta, max_batch=max_batch))
            return out

        encoded: list[list[int]] = []
        max_words = 1
        for voice, text in prompts:
            p_str = f"{voice}: {text}"
            toks = self.tokenizer(p_str, return_tensors=None)["input_ids"]
            encoded.append([START_OF_HUMAN, *toks, END_OF_TEXT, END_OF_HUMAN])
            max_words = max(max_words, len(WORD_RE.findall(text)))

        max_len = max(len(seq) for seq in encoded)
        padded_ids: list[list[int]] = []
        attn_masks: list[list[int]] = []
        for seq in encoded:
            pad_n = max_len - len(seq)
            padded_ids.append([PAD_TOKEN] * pad_n + seq)
            attn_masks.append([0] * pad_n + [1] * len(seq))

        input_ids = torch.tensor(padded_ids, dtype=torch.int64, device=self.device)
        attn_mask = torch.tensor(attn_masks, dtype=torch.int64, device=self.device)

        # Dynamic upper bound (~2x headroom for longest prompt in batch, caps runaway gibberish)
        max_tokens = min(self.cfg.max_new_tokens, max(490, max_words * 68))
        temp = max(0.25, min(0.85, self.cfg.temperature + temp_delta))

        try:
            with torch.inference_mode():
                generated = self.model.generate(
                    input_ids=input_ids,
                    attention_mask=attn_mask,
                    max_new_tokens=max_tokens,
                    do_sample=True,
                    temperature=temp,
                    top_p=self.cfg.top_p,
                    repetition_penalty=self.cfg.repetition_penalty,
                    eos_token_id=END_OF_SPEECH,
                    pad_token_id=PAD_TOKEN,
                    use_cache=True,
                )
        except torch.cuda.OutOfMemoryError:
            torch.cuda.empty_cache()
            if len(prompts) > 1:
                half = max(1, len(prompts) // 2)
                print(f"[WARN] GPU OOM at batch={len(prompts)}; retrying with sub-batch={half}...", flush=True)
                return self.synthesize_prompts_batch(prompts, temp_delta=temp_delta, max_batch=half)
            raise

        wavs: list[Any] = []
        for row_idx in range(generated.shape[0]):
            new_tokens = generated[row_idx, max_len:]
            sos_pos = (new_tokens == START_OF_SPEECH).nonzero(as_tuple=True)[0]
            if len(sos_pos) > 0:
                new_tokens = new_tokens[sos_pos[-1].item() + 1 :]
            eos_pos = (new_tokens == END_OF_SPEECH).nonzero(as_tuple=True)[0]
            if len(eos_pos) > 0:
                new_tokens = new_tokens[: eos_pos[0].item()]

            audio_tokens = [int(t) - AUDIO_TOKENS_START for t in new_tokens.tolist() if int(t) >= AUDIO_TOKENS_START]
            usable = (len(audio_tokens) // 7) * 7
            if usable < 7:
                wavs.append(np.zeros(0, dtype=np.float32))
                continue
            wav = decode_snac_frames(audio_tokens[:usable], self.snac, self.device)
            wavs.append(np.zeros(0, dtype=np.float32) if wav is None else wav.astype(np.float32))
        return wavs

    def synthesize_segment_batch(
        self,
        text: str,
        voice: str,
        count: int = 1,
        temp_delta: float = 0.0,
    ) -> list[Any]:
        """Generate `count` parallel audio takes for a single segment."""
        return self.synthesize_prompts_batch([(voice, text)] * max(1, int(count)), temp_delta=temp_delta)

    def synthesize_segment(self, text: str, voice: str, temp_delta: float = 0.0) -> Any:
        return self.synthesize_segment_batch(text, voice, count=1, temp_delta=temp_delta)[0]

    def synthesize_multi_pages_batch(
        self,
        page_requests: list[tuple[str, int]],
        *,
        narrator_voice: str,
        multi_voice: bool,
        girl_voice: str,
        boy_voice: str,
        temp_delta: float = 0.0,
        max_batch: int = 16,
    ) -> list[list[Any]]:
        """Synthesize multiple pages × multiple takes together in ONE GPU batch.

        `page_requests`: list of `(raw_en, take_count)` for each page in the chunk.
        Returns a parallel list where entry `i` is a list of `take_count` waveforms for page `i`.
        """
        import numpy as np

        flat_prompts: list[tuple[str, str]] = []
        # Map each (page_idx, take_idx) -> list of indices into flat_prompts
        mapping: list[list[list[int]]] = []
        for raw_en, take_count in page_requests:
            if multi_voice:
                turns = split_dialogue_segments(raw_en, narrator_voice, girl_voice, boy_voice)
            else:
                turns = [(narrator_voice, plain_en(raw_en))]
            clean_turns: list[tuple[str, str]] = []
            for v, seg_text in turns:
                if seg_text and seg_text[-1] not in ".!?":
                    seg_text = f"{seg_text}."
                clean_turns.append((v, seg_text))

            page_takes_map: list[list[int]] = []
            for _ in range(max(0, int(take_count))):
                turn_indices: list[int] = []
                for v, seg_text in clean_turns:
                    turn_indices.append(len(flat_prompts))
                    flat_prompts.append((v, seg_text))
                page_takes_map.append(turn_indices)
            mapping.append(page_takes_map)

        flat_wavs = self.synthesize_prompts_batch(flat_prompts, temp_delta=temp_delta, max_batch=max_batch)

        pause_samples = int(SAMPLE_RATE * 0.12)
        results: list[list[Any]] = []
        for page_takes_map in mapping:
            page_wavs: list[Any] = []
            for turn_indices in page_takes_map:
                chunks: list[Any] = []
                ok = True
                for t_idx, flat_idx in enumerate(turn_indices):
                    w = flat_wavs[flat_idx]
                    if len(w) == 0:
                        ok = False
                        break
                    chunks.append(w)
                    if t_idx < len(turn_indices) - 1:
                        chunks.append(np.zeros(pause_samples, dtype=np.float32))
                if not ok or not chunks:
                    page_wavs.append(np.zeros(0, dtype=np.float32))
                else:
                    page_wavs.append(np.concatenate(chunks) if len(chunks) > 1 else chunks[0])
            results.append(page_wavs)
        return results

    def synthesize_page_batch(
        self,
        raw_en: str,
        narrator_voice: str,
        multi_voice: bool,
        girl_voice: str,
        boy_voice: str,
        count: int = 1,
        temp_delta: float = 0.0,
    ) -> list[Any]:
        return self.synthesize_multi_pages_batch(
            [(raw_en, max(1, int(count)))],
            narrator_voice=narrator_voice,
            multi_voice=multi_voice,
            girl_voice=girl_voice,
            boy_voice=boy_voice,
            temp_delta=temp_delta,
        )[0]

    def synthesize_page(
        self,
        raw_en: str,
        narrator_voice: str,
        multi_voice: bool,
        girl_voice: str,
        boy_voice: str,
        temp_delta: float = 0.0,
    ) -> Any:
        return self.synthesize_page_batch(
            raw_en,
            narrator_voice=narrator_voice,
            multi_voice=multi_voice,
            girl_voice=girl_voice,
            boy_voice=boy_voice,
            count=1,
            temp_delta=temp_delta,
        )[0]

    def transcribe_words(self, audio_path: Path) -> list[dict[str, Any]]:
        audio_16k = load_audio_16k_mono(audio_path)

        def _run_faster() -> list[dict[str, Any]]:
            segments, _info = self.whisper.transcribe(
                audio_16k,
                language="en",
                word_timestamps=True,
                vad_filter=False,
                beam_size=5,
            )
            words: list[dict[str, Any]] = []
            for seg in segments:
                if not seg.words:
                    continue
                for w in seg.words:
                    words.append(
                        {
                            "word": w.word,
                            "start": w.start,
                            "end": w.end,
                            "prob": float(getattr(w, "probability", 0.9) or 0.9),
                        }
                    )
            return words

        def _run_openai() -> list[dict[str, Any]]:
            # verbose=None disables BOTH text logging and tqdm frame progress bars in openai-whisper
            res = self.whisper_pt.transcribe(
                audio_16k,
                language="en",
                word_timestamps=True,
                fp16=(self._whisper_device == "cuda"),
                beam_size=5,
                verbose=None,
            )
            words: list[dict[str, Any]] = []
            for seg in res.get("segments") or []:
                for w in seg.get("words") or []:
                    words.append(
                        {
                            "word": str(w.get("word", "")),
                            "start": float(w.get("start", 0.0)),
                            "end": float(w.get("end", 0.0)),
                            "prob": float(w.get("probability", 0.9) or 0.9),
                        }
                    )
            return words

        if self._whisper_backend == "openai":
            return _run_openai()

        try:
            return _run_faster()
        except Exception as exc:
            err_low = str(exc).lower()
            if self._whisper_device == "cuda" and any(k in err_low for k in ("cudnn", "cublas", "cuda", "libcudnn", "libcublas")):
                print(f"[WARN] faster-whisper CUDA error ({exc}); switching to PyTorch CUDA Whisper...", flush=True)
                self._switch_whisper_fallback()
                return _run_openai() if self._whisper_backend == "openai" else _run_faster()
            raise


def score_candidate_naturalness(
    target_tokens: list[str],
    asr_words: list[dict[str, Any]],
    dur_ms: int,
) -> tuple[float, float, float]:
    """Return (composite_score, word_f1, wpm) to pick the most human-like take in Best-of-N sampling.

    - word_f1 (60%): exact textual accuracy (no skipped/hallucinated words)
    - clarity (25%): mean Whisper word probability (penalizes slurred/buzzy/glitchy takes)
    - pace_score (15%): natural children's storytelling cadence around ~140 WPM
    """
    f1 = compute_word_match_score(target_tokens, asr_words)
    if not asr_words or dur_ms <= 200:
        return (0.0, f1, 0.0)

    probs = [float(w.get("prob", 0.85)) for w in asr_words]
    clarity = sum(probs) / max(1, len(probs))

    # Measure effective speaking WPM across active speech span
    speech_start = float(asr_words[0].get("start", 0.0))
    speech_end = float(asr_words[-1].get("end", dur_ms / 1000.0))
    active_s = max(0.45, speech_end - speech_start)
    wpm = (len(target_tokens) / active_s) * 60.0

    # Ideal kid-friendly natural storytelling cadence: ~140 WPM (comfortable 105..180 WPM)
    ideal_wpm = 140.0
    pace_penalty = min(1.0, abs(wpm - ideal_wpm) / 95.0)
    pace_score = max(0.0, 1.0 - pace_penalty * pace_penalty)

    composite = 0.60 * f1 + 0.25 * clarity + 0.15 * pace_score
    return (composite, f1, wpm)


def master_to_mp3(
    wav_in: Path,
    mp3_out: Path,
    tempo: float = 1.0,
    bitrate: str = "32k",
) -> int:
    """Apply natural-voice, low-bandwidth mastering -> mono 24kHz MP3.

    Uses gentle -55dB silence trim (keeps natural breath), vocal bandpass (75Hz-7.5kHz) so 32k MP3
    allocates all bits to warm human voice without metallic sibilance, plus EBU R128 loudness norm.
    Supports CBR bitrates ('32k', '40k', '48k', '64k') or LAME VBR ('vbr7' ~32-40k, 'vbr6' ~45k).
    """
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required (run `apt-get install -y ffmpeg` in Colab).")

    mp3_out.parent.mkdir(parents=True, exist_ok=True)
    filters = [
        # Vocal core band-pass: eliminates sub-bass rumble & wasted >7.5kHz hiss at low bitrates
        "highpass=f=75",
        "lowpass=f=7500",
        # Very gentle silence trim (-55dB) so natural human breath & trailing warmth stay intact
        "silenceremove=start_periods=1:start_silence=0.12:start_threshold=-55dB",
        "areverse",
        "silenceremove=start_periods=1:start_silence=0.16:start_threshold=-55dB",
        "areverse",
        "apad=pad_dur=0.12",
    ]
    if abs(tempo - 1.0) > 0.005:
        clamped = max(0.75, min(1.25, tempo))
        filters.append(f"atempo={clamped:.3f}")
    filters.append("loudnorm=I=-16:TP=-1.5:LRA=11")
    filters.append("afade=t=in:st=0:d=0.012")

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
        str(SAMPLE_RATE),
        *codec_args,
        str(tmp_mp3),
    ]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0 or not tmp_mp3.exists():
        tmp_mp3.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg failed on {wav_in}: {res.stderr[-300:]}")
    tmp_mp3.replace(mp3_out)

    # Probe exact duration in ms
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
            return max(200, int(round(float(probe.stdout.strip()) * 1000)))
        except ValueError:
            pass
    return 3000


def load_story_list(stories_arg: str | None, all_stories: bool) -> list[str]:
    index = json.loads((STORIES_DIR / "index.json").read_text(encoding="utf-8"))
    all_ids = [item["id"] for item in index]
    if all_stories:
        return all_ids
    if not stories_arg:
        return [all_ids[0]]
    wanted = [s.strip() for s in stories_arg.split(",") if s.strip()]
    unknown = [s for s in wanted if s not in all_ids]
    if unknown:
        raise ValueError(f"Unknown story slug(s): {unknown}. Valid examples: {all_ids[:5]}")
    return wanted


def count_total_pages(slugs: list[str]) -> int:
    total = 0
    for slug in slugs:
        story = json.loads((STORIES_DIR / f"{slug}.json").read_text(encoding="utf-8"))
        total += len(story.get("pages") or [])
    return total


def format_duration(seconds: float) -> str:
    sec = max(0, int(round(seconds)))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


class ProgressTracker:
    """Tracks global page progress, rolling speed, and ETA; optionally emits @@PROGRESS JSON lines."""

    def __init__(self, total_stories: int, total_pages: int, emit_json: bool = False) -> None:
        self.total_stories = max(1, total_stories)
        self.total_pages = max(1, total_pages)
        self.emit_json = emit_json
        self.t_boot = time.monotonic()
        self.t_gen_start: float | None = None
        self.done_pages = 0
        self.generated_pages = 0
        self.skipped_pages = 0
        self.low_qa_count = 0
        self.gen_seconds_sum = 0.0
        self.story_idx = 0
        self.story_slug = ""
        self.page_id = ""

    def sec_per_page(self) -> float:
        if self.generated_pages <= 0:
            return 0.0
        return self.gen_seconds_sum / self.generated_pages

    def eta_seconds(self) -> float | None:
        remaining = max(0, self.total_pages - self.done_pages)
        if remaining == 0:
            return 0.0
        spp = self.sec_per_page()
        if spp <= 0.0:
            return None
        return remaining * spp

    def emit(self, stage: str, detail: str = "") -> None:
        if not self.emit_json:
            return
        pct = min(100.0, (self.done_pages / self.total_pages) * 100.0)
        elapsed_s = time.monotonic() - (self.t_gen_start or self.t_boot)
        eta_s = self.eta_seconds()
        payload = {
            "stage": stage,
            "done": self.done_pages,
            "total": self.total_pages,
            "pct": round(pct, 1),
            "storyIdx": self.story_idx,
            "totalStories": self.total_stories,
            "slug": self.story_slug,
            "page": self.page_id,
            "detail": detail,
            "generated": self.generated_pages,
            "skipped": self.skipped_pages,
            "lowQa": self.low_qa_count,
            "elapsedS": round(elapsed_s, 1),
            "secPerPage": round(self.sec_per_page(), 1),
            "etaS": None if eta_s is None else round(eta_s, 1),
        }
        print("@@PROGRESS " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")), flush=True)


def generate_story(
    engine: OrpheusEngine,
    slug: str,
    *,
    voice: str,
    multi_voice: bool,
    girl_voice: str,
    boy_voice: str,
    tempo: float,
    bitrate: str,
    min_qa: float,
    candidates: int,
    max_attempts: int,
    resume: bool,
    page_batch: int = 4,
    tracker: ProgressTracker | None = None,
    story_idx: int = 1,
) -> dict[str, Any]:
    from concurrent.futures import ThreadPoolExecutor
    import soundfile as sf

    story_path = STORIES_DIR / f"{slug}.json"
    story = json.loads(story_path.read_text(encoding="utf-8"))
    out_dir = AUDIO_DIR / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    timings_path = out_dir / "timings.json"
    manifest_path = out_dir / ".orpheus-manifest.json"

    timings: dict[str, list[list[int]]] = (
        json.loads(timings_path.read_text(encoding="utf-8")) if timings_path.exists() else {}
    )
    manifest: dict[str, Any] = (
        json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    )

    pages = story.get("pages") or []
    stats = {"slug": slug, "pages": len(pages), "generated": 0, "skipped": 0, "low_qa": []}

    if tracker is not None:
        tracker.story_idx = story_idx
        tracker.story_slug = slug

    pending: list[dict[str, Any]] = []
    for page in pages:
        pid = str(page["id"])  # e.g. "P01"
        mp3_path = out_dir / f"{pid.lower()}-en.mp3"
        raw_en = str(page.get("en") or "")
        sig = f"{voice}|mv={int(multi_voice)}|t={tempo}|br={bitrate}|n={candidates}|{plain_en(raw_en)}"
        if (
            resume
            and mp3_path.exists()
            and mp3_path.stat().st_size > 1000
            and manifest.get(pid, {}).get("sig") == sig
            and manifest.get(pid, {}).get("qa", 0.0) >= min_qa
            and pid in timings
        ):
            stats["skipped"] += 1
            if tracker is not None:
                tracker.page_id = pid
                tracker.skipped_pages += 1
                tracker.done_pages += 1
                tracker.emit("generating", f"已跳过（断点命中） {slug} {pid}")
            continue
        pending.append(
            {
                "pid": pid,
                "mp3_path": mp3_path,
                "raw_en": raw_en,
                "target_tokens": tokenize_story_en(raw_en),
                "sig": sig,
                "best_comp": -1.0,
                "best_f1": -1.0,
                "best_wpm": 0.0,
                "best_mp3": None,
                "best_words": [],
                "best_dur": 2000,
                "valid_takes": 0,
                "attempts_used": 0,
            }
        )

    total_budget = max(max_attempts, candidates)
    chunk_size = max(1, int(page_batch))
    gpu_max_batch = max(16, chunk_size * (candidates + 1))

    with tempfile.TemporaryDirectory(prefix="orpheus_") as tmp, ThreadPoolExecutor(max_workers=4) as pool:
        tmp_dir = Path(tmp)
        for chunk_start in range(0, len(pending), chunk_size):
            chunk = pending[chunk_start : chunk_start + chunk_size]
            t_chunk = time.monotonic()
            round_idx = 0
            deltas = (0.0, -0.04, 0.04, -0.08)

            while True:
                active = [st for st in chunk if st["valid_takes"] < candidates and st["attempts_used"] < total_budget]
                if not active:
                    break

                # Round 0 over-provisions +1 spare take per page so >92% of pages finish in 1 GPU pass with 0 retries
                reqs: list[tuple[dict[str, Any], int]] = []
                for st in active:
                    rem = total_budget - st["attempts_used"]
                    if round_idx == 0 and candidates >= 2:
                        want = min(rem, candidates + 1)
                    else:
                        want = min(rem, candidates - st["valid_takes"])
                    reqs.append((st, max(1, want)))

                total_seqs = sum(n for _, n in reqs)
                span_label = active[0]["pid"] if len(active) == 1 else f"{active[0]['pid']}..{active[-1]['pid']}"
                if tracker is not None:
                    tracker.page_id = span_label
                    tracker.emit(
                        "generating",
                        f"GPU 并行 {len(active)} 页 × {total_seqs} 条候选 (第 {round_idx + 1} 轮)...",
                    )

                delta = deltas[round_idx % len(deltas)]
                round_idx += 1
                wav_groups = engine.synthesize_multi_pages_batch(
                    [(st["raw_en"], n) for st, n in reqs],
                    narrator_voice=voice,
                    multi_voice=multi_voice,
                    girl_voice=girl_voice,
                    boy_voice=boy_voice,
                    temp_delta=delta,
                    max_batch=gpu_max_batch,
                )

                # Master all non-empty candidate WAVs in parallel via ffmpeg worker pool
                master_jobs: list[tuple[int, int, Any, Path, Path]] = []
                for g_idx, ((st, _n), wavs) in enumerate(zip(reqs, wav_groups)):
                    for wav in wavs:
                        attempt = st["attempts_used"]
                        st["attempts_used"] += 1
                        if len(wav) < SAMPLE_RATE * 0.25:
                            continue
                        raw_wav = tmp_dir / f"{st['pid']}_a{attempt}.wav"
                        cand_mp3 = tmp_dir / f"{st['pid']}_a{attempt}.mp3"
                        master_jobs.append((g_idx, attempt, wav, raw_wav, cand_mp3))

                def _do_master(job: tuple[int, int, Any, Path, Path]) -> tuple[int, Path, int]:
                    g_i, _att, w_arr, w_path, m_path = job
                    sf.write(str(w_path), w_arr, SAMPLE_RATE)
                    d_ms = master_to_mp3(w_path, m_path, tempo=tempo, bitrate=bitrate)
                    return (g_i, m_path, d_ms)

                mastered_by_group: dict[int, list[tuple[Path, int]]] = {i: [] for i in range(len(reqs))}
                for g_i, m_path, d_ms in pool.map(_do_master, master_jobs):
                    mastered_by_group[g_i].append((m_path, d_ms))

                # Whisper QA on GPU with early-stop per page once `candidates` valid takes are collected
                for g_idx, (st, _n) in enumerate(reqs):
                    if tracker is not None:
                        tracker.page_id = st["pid"]
                    word_cnt = max(1, len(st["target_tokens"]))
                    for cand_mp3, dur_ms in mastered_by_group[g_idx]:
                        if st["valid_takes"] >= candidates:
                            break
                        if dur_ms > max(9000, word_cnt * 1350):
                            comp, f1, wpm = (0.10, 0.15, 0.0)
                            asr_words: list[dict[str, Any]] = []
                        else:
                            asr_words = engine.transcribe_words(cand_mp3)
                            comp, f1, wpm = score_candidate_naturalness(st["target_tokens"], asr_words, dur_ms)

                        if comp > st["best_comp"]:
                            st["best_comp"] = comp
                            st["best_f1"] = f1
                            st["best_wpm"] = wpm
                            st["best_mp3"] = cand_mp3
                            st["best_words"] = asr_words
                            st["best_dur"] = dur_ms

                        if f1 >= min_qa:
                            st["valid_takes"] += 1
                        if tracker is not None:
                            tracker.emit(
                                "generating",
                                f"GPU 质检 {st['pid']} (f1={f1:.2f}, nat={comp:.2f} · 合格 {st['valid_takes']}/{candidates})",
                            )

            chunk_elapsed = time.monotonic() - t_chunk
            per_page_elapsed = chunk_elapsed / max(1, len(chunk))
            for st in chunk:
                pid = st["pid"]
                best_mp3 = st["best_mp3"]
                if best_mp3 is None or not best_mp3.exists():
                    raise RuntimeError(f"Failed to synthesize {slug} {pid} after {total_budget} attempts")

                shutil.copy2(best_mp3, st["mp3_path"])
                timings[pid] = align_whisper_words_to_cues(st["target_tokens"], st["best_words"], st["best_dur"])
                manifest[pid] = {
                    "sig": st["sig"],
                    "qa": round(st["best_f1"], 4),
                    "naturalScore": round(st["best_comp"], 4),
                    "wpm": round(st["best_wpm"], 1),
                    "durationMs": st["best_dur"],
                    "sizeBytes": st["mp3_path"].stat().st_size,
                    "voice": voice,
                    "multiVoice": multi_voice,
                }

                flag = "OK" if st["best_f1"] >= min_qa else "LOW_QA"
                if st["best_f1"] < min_qa:
                    stats["low_qa"].append({"page": pid, "qa": round(st["best_f1"], 3), "text": plain_en(st["raw_en"])})
                stats["generated"] += 1
                kb = st["mp3_path"].stat().st_size / 1024.0

                prefix = ""
                if tracker is not None:
                    tracker.page_id = pid
                    tracker.generated_pages += 1
                    tracker.done_pages += 1
                    tracker.gen_seconds_sum += per_page_elapsed
                    if st["best_f1"] < min_qa:
                        tracker.low_qa_count += 1
                    eta_s = tracker.eta_seconds()
                    eta_str = f"ETA {format_duration(eta_s)}" if eta_s is not None else "ETA --:--"
                    pct = (tracker.done_pages / tracker.total_pages) * 100.0
                    prefix = f"[{tracker.done_pages}/{tracker.total_pages} {pct:4.1f}% | {eta_str}] "
                    tracker.emit(
                        "generating",
                        f"完成 {slug} {pid} ({flag} nat={st['best_comp']:.2f} f1={st['best_f1']:.2f} ~{per_page_elapsed:.1f}s/页)",
                    )

                print(
                    f"  {prefix}[{slug} {pid}] {flag} nat={st['best_comp']:.2f} f1={st['best_f1']:.2f} wpm={st['best_wpm']:.0f} "
                    f"dur={st['best_dur']/1000:.1f}s ({kb:.1f}KB, {st['valid_takes']}/{candidates} takes, ~{per_page_elapsed:.1f}s/页)",
                    flush=True,
                )

            # Persist incrementally after each chunk so Colab disconnects never lose work
            timings_path.write_text(json.dumps(timings, separators=(",", ":")), encoding="utf-8")
            manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return stats


def package_audio_bundle(slugs: list[str], bundle_path: Path, quiet: bool = False) -> None:
    """Create a clean tar.gz atomically containing only pNN-en.mp3 + timings.json for the generated stories."""
    bundle_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = bundle_path.with_name(bundle_path.name + ".tmp")
    count = 0
    with tarfile.open(tmp_path, "w:gz") as tar:
        for slug in slugs:
            story_audio = AUDIO_DIR / slug
            if not story_audio.exists():
                continue
            for f in sorted(story_audio.iterdir()):
                if f.name == "timings.json" or f.name.endswith("-en.mp3"):
                    arcname = f"app/public/audio/{slug}/{f.name}"
                    tar.add(f, arcname=arcname)
                    count += 1
    tmp_path.replace(bundle_path)
    size_mb = bundle_path.stat().st_size / (1024 * 1024)
    if not quiet:
        print(f"\nPackaged {count} files -> {bundle_path} ({size_mb:.1f} MB)", flush=True)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Generate ultra-natural Orpheus-3B English storybook audio + timings.json")
    p.add_argument("--all", action="store_true", help="Process all 30 stories (718 pages)")
    p.add_argument("--stories", type=str, default="", help="Comma-separated story slugs (e.g. flag-in-the-fog,mia-can-cook)")
    p.add_argument("--voice", type=str, default="tara", choices=BUILTIN_VOICES, help="Primary narrator built-in voice")
    p.add_argument("--multi-voice", action="store_true", help="Assign character voices to quoted dialogue")
    p.add_argument("--girl-voice", type=str, default="jess", choices=BUILTIN_VOICES, help="Female character dialogue voice")
    p.add_argument("--boy-voice", type=str, default="leo", choices=BUILTIN_VOICES, help="Male character dialogue voice")
    p.add_argument("--model", type=str, default=DEFAULT_MODEL_ID, help="HuggingFace Orpheus-3B model ID")
    p.add_argument("--whisper-model", type=str, default="large-v3-turbo", help="Whisper model for QA & alignment (default large-v3-turbo)")
    p.add_argument("--temperature", type=float, default=0.64, help="Orpheus sampling temperature (0.62-0.66 most expressive)")
    p.add_argument("--top-p", type=float, default=0.95, help="Orpheus top-p")
    p.add_argument("--repetition-penalty", type=float, default=1.10, help="Orpheus repetition penalty")
    p.add_argument("--tempo", type=float, default=1.0, help="Playback tempo (1.0 = zero time-stretching, most natural)")
    p.add_argument("--bitrate", type=str, default="32k", help="Output MP3 bitrate ('32k', '40k', '48k', '64k', or 'vbr7')")
    p.add_argument("--min-qa", type=float, default=0.90, help="Minimum Whisper F1 word-match score for a valid take")
    p.add_argument("--candidates", type=int, default=3, help="Best-of-N valid takes to compare per page (default 3)")
    p.add_argument("--max-attempts", type=int, default=6, help="Max total Orpheus draws per page")
    p.add_argument("--page-batch", type=int, default=4, help="Pages synthesized in parallel per GPU batch (default 4 -> 16 seqs)")
    p.add_argument("--resume", action="store_true", help="Skip pages already generated with matching config & QA")
    p.add_argument("--package", type=str, default="", help="Optional tar.gz output path for generated MP3s + timings")
    p.add_argument("--progress-json", action="store_true", help="Emit @@PROGRESS JSON lines for live Colab progress bar")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    slugs = load_story_list(args.stories, args.all)
    total_pages = count_total_pages(slugs)
    tracker = ProgressTracker(len(slugs), total_pages, emit_json=args.progress_json)
    print(
        f"Orpheus-3B Ultra Pipeline | stories={len(slugs)} pages={total_pages} page_batch={args.page_batch} "
        f"voice={args.voice} multi_voice={args.multi_voice} best_of={args.candidates} temp={args.temperature} "
        f"tempo={args.tempo} bitrate={args.bitrate} whisper={args.whisper_model}",
        flush=True,
    )
    tracker.emit("loading", "正在初始化模型...")

    engine = OrpheusEngine(
        EngineConfig(
            model_id=args.model,
            whisper_model=args.whisper_model,
            temperature=args.temperature,
            top_p=args.top_p,
            repetition_penalty=args.repetition_penalty,
            max_new_tokens=1400,
        ),
        on_status=lambda msg: tracker.emit("loading", msg),
    )

    all_stats = []
    t_start = time.monotonic()
    tracker.t_gen_start = t_start
    for idx, slug in enumerate(slugs, 1):
        print(f"\n=== [{idx}/{len(slugs)}] {slug} ({tracker.done_pages}/{total_pages}) ===", flush=True)
        st = generate_story(
            engine,
            slug,
            voice=args.voice,
            multi_voice=args.multi_voice,
            girl_voice=args.girl_voice,
            boy_voice=args.boy_voice,
            tempo=args.tempo,
            bitrate=args.bitrate,
            min_qa=args.min_qa,
            candidates=args.candidates,
            max_attempts=args.max_attempts,
            resume=args.resume,
            page_batch=args.page_batch,
            tracker=tracker,
            story_idx=idx,
        )
        all_stats.append(st)
        eta_s = tracker.eta_seconds()
        eta_txt = f" | 预计剩余 {format_duration(eta_s)}" if eta_s is not None else ""
        print(
            f"✓ [{idx}/{len(slugs)}] {slug} 完成 (生成 {st['generated']} / 跳过 {st['skipped']} / 总进度 {tracker.done_pages}/{total_pages}{eta_txt})",
            flush=True,
        )
        if args.package and idx % 5 == 0 and idx < len(slugs):
            package_audio_bundle(slugs[:idx], Path(args.package), quiet=True)
            print(f"  💾 已自动阶段备份前 {idx} 册 -> {args.package}", flush=True)

    total_gen = sum(s["generated"] for s in all_stats)
    total_skip = sum(s["skipped"] for s in all_stats)
    low_qa = [item for s in all_stats for item in s["low_qa"]]
    elapsed_min = (time.monotonic() - t_start) / 60.0
    print(
        f"\nDONE in {elapsed_min:.1f} min | generated={total_gen} skipped={total_skip} low_qa={len(low_qa)}",
        flush=True,
    )
    if low_qa:
        print("Pages with QA below threshold (review/re-run with --stories if desired):")
        for item in low_qa[:20]:
            print(f"  - {item['page']} (qa={item['qa']}): {item['text']}")

    if args.package:
        tracker.emit("packaging", f"正在打包全部音频 -> {args.package} ...")
        package_audio_bundle(slugs, Path(args.package))

    tracker.emit("done", f"全部完成！共 {total_pages} 页（用时 {elapsed_min:.1f} 分钟）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
