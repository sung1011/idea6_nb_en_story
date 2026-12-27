#!/usr/bin/env python3
"""End-to-end Playwright smoke test for Star Word Island (dist preview).

Verifies zero console errors, zero page errors, zero 4xx/5xx network responses,
and zero broken visible images across:
  1. Reader + Story Switcher (all 30 Season 1–3 stories + Starlight Horizon S3 island)
  2. Latest story rendering + zero broken images
  3. Reader EchoRecorder + GlossPanel clickable phonics tiles + neural phrase chip
  4. Story Summary uniform word cards + interactive multi-blank pattern builder
  5. Games Hub (7 games; 6 word-pool games unlocked for Season 2/3 stories)
  6. Parent Learning Report drawer + weak words
  7. Phonics Tile Builder live tile placement
  8. Word Match Garden in Word-Only + All-Island Review (__review__) mode
  9. Interactive story mode (hotspots, choice, prop-drag, Story 30 finale, settings toggle)
  10. Memory Curve Quiz + Word Card Atlas + pace toggle
"""

import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

APP_DIR = Path(__file__).resolve().parent.parent
PORT = 4179
BASE = f"http://127.0.0.1:{PORT}/idea6_nb_en_story/"
STORIES_INDEX = json.loads((APP_DIR / "public" / "stories" / "index.json").read_text())
APP_VERSION = json.loads((APP_DIR / "package.json").read_text())["version"]


def wait_for_server(url: str, timeout_s: float = 12.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Preview server did not become ready at {url}")


def assert_images_loaded(page, label: str, timeout_s: float = 3.0) -> None:
    deadline = time.time() + timeout_s
    bad: list[str] = []
    while True:
        state = page.evaluate(
            """() => {
              const broken = []
              const pending = []
              for (const img of document.querySelectorAll('img')) {
                if (img.offsetParent === null) continue
                if (img.loading === 'lazy') {
                  const rect = img.getBoundingClientRect()
                  if (rect.top > window.innerHeight + 100 || rect.bottom < -100) continue
                }
                if (!img.complete) pending.push(img.src)
                else if (img.naturalWidth === 0) broken.push(img.src)
              }
              return { broken, pending }
            }"""
        )
        if state["broken"]:
            bad = state["broken"]
            break
        if not state["pending"]:
            return
        if time.time() >= deadline:
            bad = state["pending"]
            break
        page.wait_for_timeout(100)
    assert not bad, f"[{label}] Broken visible images: {bad}"


def main() -> int:
    proc = subprocess.Popen(
        ["npx", "vite", "preview", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(APP_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_reqs: list[str] = []

    try:
        wait_for_server(BASE)
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1280, "height": 840})
            page = ctx.new_page()

            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on(
                "response",
                lambda r: failed_reqs.append(f"{r.status} {r.url}")
                if r.status >= 400 and "favicon" not in r.url
                else None,
            )

            # 1. Initial load + seed realistic mastery state
            page.goto(BASE, wait_until="networkidle")
            page.evaluate(
                """(ver) => {
                localStorage.setItem('idea6_nb_en_story:ackedVersion', ver);
                localStorage.setItem('idea6_nb_en_story:gameWordOnly', '0');
                localStorage.setItem('idea6_nb_en_story:mastery', JSON.stringify({
                  maxPage: { 'flag-in-the-fog': 22, 'one-hundred-steps': 24, 'star-island-parade': 10 },
                  completed: { 'flag-in-the-fog': true, 'one-hundred-steps': true },
                  gameStars: {
                    'flag-in-the-fog:word-match-garden': 3,
                    'one-hundred-steps:phonics-tile-builder': 3,
                    'star-island-parade:phonics-tile-builder': 2
                  },
                  words: {
                    flag: { hits: 3, misses: 0, gloss: 0 },
                    trap: { hits: 0, misses: 3, gloss: 1 },
                    knight: { hits: 0, misses: 2, gloss: 1 }
                  },
                  days: ['2026-12-18', '2026-12-19']
                }));
            }""",
                APP_VERSION,
            )

            # 2. Star Word Island default Home shows all 30 stories + Starlight Horizon S3 island + latest story renders
            expected_count = len(STORIES_INDEX)
            latest_slug = STORIES_INDEX[-1]["id"]
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_selector(".story-shelf-grid .story-card", timeout=5000)
            story_count = page.locator(".story-shelf-grid .story-card").count()
            assert story_count == expected_count, f"Expected {expected_count} stories on Island Home, got {story_count}"
            assert_images_loaded(page, "island_home_main")
            page.locator(".island-tab.s3-tab").click()
            page.wait_for_selector(".diorama-frame.is-s3 .landmark-pin.s3", timeout=4000)
            s3_pins = page.locator(".diorama-frame.is-s3 .landmark-pin.s3").count()
            assert s3_pins == 10, f"Expected 10 Season 3 landmark pins on Starlight Horizon, got {s3_pins}"
            assert_images_loaded(page, "island_home_s3")
            page.goto(f"{BASE}?story={latest_slug}", wait_until="networkidle")
            page.wait_for_selector("button.next", timeout=5000)
            assert_images_loaded(page, f"latest_{latest_slug}")
            print(f"✓ Star Word Island Home verified ({story_count} stories, {s3_pins} S3 pins) + {latest_slug} rendered")

            # 3. Reader EchoRecorder + Clickable Phonics Tiles + Neural Phrase Chip
            page.evaluate("() => localStorage.setItem('idea6_nb_en_story:progress:mia-can-cook', '3')")
            page.goto(f"{BASE}?story=mia-can-cook", wait_until="networkidle")
            page.wait_for_selector(".echo-wrap .echo-btn", timeout=5000)
            page.locator(".chip.word").first.click()
            page.wait_for_selector("[data-gloss-panel] .phoneme", timeout=3000)
            phonemes = page.locator("[data-gloss-panel] .phoneme")
            assert phonemes.count() >= 2
            phonemes.first.click()
            page.locator("[data-gloss-panel] .close").click()
            assert page.locator(".chip.phrase").count() == 1, "Expected 1 key phrase chip on reader page"
            page.locator(".chip.phrase").first.click()
            page.wait_for_selector(".line.en .phrase-hl", timeout=3000)
            page.wait_for_timeout(250)
            assert_images_loaded(page, "reader_echo_phonics")
            print("✓ Reader EchoRecorder + clickable phonics tiles + neural phrase span highlight verified")

            # 4. Story Summary + Interactive multi-blank Pattern Builder
            page.evaluate("() => localStorage.setItem('idea6_nb_en_story:progress:one-hundred-steps', '24')")
            page.goto(f"{BASE}?story=one-hundred-steps", wait_until="networkidle")
            page.wait_for_selector("button.next", timeout=5000)
            page.locator("button.next").click()
            page.wait_for_selector(".summary .pattern-pill", timeout=4000)
            page.locator(".summary .pattern-pill").first.click()
            page.wait_for_selector(".pattern-builder .blank-slot", timeout=3000)
            slots = page.locator(".pattern-builder .blank-slot").count()
            for idx in range(slots):
                page.locator(".pattern-builder .fill-chip").nth(idx).click()
            assert page.locator(".pattern-builder .say-btn").count() == 1
            assert_images_loaded(page, "summary_builder")
            print(f"✓ Story Summary multi-blank pattern builder ({slots} blanks) verified")

            # 5. Games Hub on Season 2 story: 7 cards rendered, 6 open
            page.goto(f"{BASE}?view=games&story=camp-by-the-pond", wait_until="networkidle")
            page.wait_for_selector(".list .card", timeout=5000)
            total_cards = page.locator(".list .card").count()
            open_cards = page.locator(".list .card:not(.locked)").count()
            assert total_cards == 7, f"Expected 7 games, got {total_cards}"
            assert open_cards == 6, f"Expected 6 open games for Season 2, got {open_cards}"
            assert_images_loaded(page, "games_hub_s2")
            print(f"✓ Games Hub verified ({total_cards} games, {open_cards} open on Season 2)")

            # 6. Parent Learning Report + weak words visible
            page.locator("button:has-text('Report')").first.click()
            page.wait_for_selector(".report-drawer .kpi", timeout=3000)
            assert page.locator(".report-drawer .weak-chip").count() >= 1
            print("✓ Parent Learning Report drawer + weak words verified")

            # 7. Phonics Tile Builder live tile placement on Season 2 story
            page.goto(f"{BASE}?view=games&game=phonics-tile-builder&story=camp-by-the-pond", wait_until="networkidle")
            page.wait_for_selector(".bank .clay-tile", timeout=5000)
            tiles = page.locator(".bank .clay-tile")
            for i in range(tiles.count()):
                if page.locator(".slot.filled").count() >= 1:
                    break
                tiles.nth(i).click()
                page.wait_for_timeout(120)
            assert page.locator(".slot.filled").count() >= 1
            assert_images_loaded(page, "phonics_tile_builder")
            print("✓ Phonics Tile Builder live gameplay verified")

            # 8. Word Match Garden in Word-Only + All-Island Review (__review__) mode
            page.evaluate("() => localStorage.setItem('idea6_nb_en_story:gameWordOnly', '1')")
            page.goto(f"{BASE}?view=games&game=word-match-garden&story=__review__", wait_until="networkidle")
            page.wait_for_selector(".word-only-face", timeout=5000)
            wo = page.locator(".word-only-face").count()
            assert wo >= 4, f"Expected >=4 word-only faces, got {wo}"
            assert_images_loaded(page, "word_only_review")
            print(f"✓ Word-Only + All-Island Review verified ({wo} text faces)")

            # 9. Living Clay Storybook Interactive Mode (Hotspots + Choice + Prop Drag + Story 30 Finale + Settings Toggle)
            page.evaluate("""(ver) => {
                localStorage.setItem('idea6_nb_en_story:ackedVersion', ver);
                localStorage.setItem('idea6_nb_en_story:interactiveMode', '1');
                localStorage.setItem('idea6_nb_en_story:progress:camp-by-the-pond', '2');
            }""", APP_VERSION)
            page.goto(f"{BASE}?story=camp-by-the-pond", wait_until="networkidle")
            page.wait_for_selector(".art-overlay .hotspot", timeout=5000)
            page.locator(".art-overlay .hotspot").first.click()
            page.wait_for_selector(".art-overlay .spot-bubble", timeout=3000)
            page.wait_for_selector(".beat-card .choice-btn", timeout=3000)
            page.locator(".beat-card .choice-btn").first.click()
            page.wait_for_selector(".beat-card.solved", timeout=3000)

            # Test Prop-to-Scene placement on Camp by the Pond P16 (Crab rescues Lamp)
            page.evaluate("() => localStorage.setItem('idea6_nb_en_story:progress:camp-by-the-pond', '16')")
            page.goto(f"{BASE}?story=camp-by-the-pond", wait_until="networkidle")
            page.wait_for_selector(".beat-card .prop-coin", timeout=5000)
            page.locator(".beat-card .prop-coin:has-text('crab')").click()
            page.wait_for_selector(".art-overlay .target-ring.armed", timeout=3000)
            page.locator(".art-overlay .target-ring").click()
            page.wait_for_selector(".beat-card.solved", timeout=3000)
            assert_images_loaded(page, "interactive_prop_drag")

            # Test Story 30 Season 3 Grand Finale (Sky Map Over Star Island P23 magic-spell + hotspots)
            page.evaluate("() => localStorage.setItem('idea6_nb_en_story:progress:sky-map-over-star-island', '23')")
            page.goto(f"{BASE}?story=sky-map-over-star-island", wait_until="networkidle")
            page.wait_for_selector(".art-overlay .hotspot", timeout=5000)
            page.wait_for_selector(".beat-card .spell-tile", timeout=3000)
            assert_images_loaded(page, "interactive_story30_finale")

            # Toggle Interactive OFF -> Read only via Settings hides beat card
            page.locator("button[aria-label='Settings']").click()
            page.wait_for_selector("button[aria-label='Interactive stories']", timeout=3000)
            page.locator("button[aria-label='Interactive stories']").click()
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert page.locator(".beat-card").count() == 0, "Beat card should hide in Read only mode"
            page.locator("button[aria-label='Settings']").click()
            page.locator("button[aria-label='Interactive stories']").click()
            page.keyboard.press("Escape")
            page.wait_for_selector(".beat-card", timeout=3000)
            print("✓ Living Clay Storybook interactive hotspots, choice beat, prop-drag, Story 30 finale, and Settings toggle verified")

            # 10. Spaced-Repetition Memory Curve Quiz + 3-State Progressive Word Card Atlas + Pace Toggle
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_selector("button[aria-label='Memory Curve Quiz']", timeout=5000)
            page.wait_for_selector("button[aria-label='Word Card Atlas']", timeout=5000)
            assert page.locator(".continue-banner").count() == 0, "Continue banner should be removed"
            assert page.locator(".memory-banner").count() == 0, "Memory banner should be removed"
            # Toggle Memory curve pace in Settings
            page.locator("button[aria-label='Settings']").click()
            page.wait_for_selector("button[aria-label='Memory curve pace']", timeout=3000)
            pace_btn = page.locator("button[aria-label='Memory curve pace']")
            before_pace = pace_btn.get_attribute("aria-checked")
            pace_btn.click()
            assert pace_btn.get_attribute("aria-checked") != before_pace, "Memory curve pace switch should toggle"
            pace_btn.click()  # restore Standard
            page.keyboard.press("Escape")

            # Open Word Card Atlas and verify 442 cards + 3D flip detail modal
            page.goto(f"{BASE}?view=atlas", wait_until="networkidle")
            page.wait_for_selector(".atlas-card", timeout=8000)
            atlas_count = page.locator(".atlas-card").count()
            assert atlas_count >= 400, f"Expected >=400 atlas cards, got {atlas_count}"
            assert_images_loaded(page, "word_atlas_grid")
            page.locator(".atlas-card").first.click()
            page.wait_for_selector(".detail-dialog .flip-scene", timeout=3000)
            page.locator(".detail-dialog button:has-text('翻转')").click()
            page.wait_for_selector(".detail-dialog .flip-scene.flipped", timeout=3000)
            page.locator(".detail-dialog .close-btn").click()

            # Launch Memory Curve Quiz focused on a seeded due word ("flag" Stage 1 -> listen-word) & solve it
            page.goto(f"{BASE}?view=quiz&word=flag", wait_until="networkidle")
            page.wait_for_selector(".quiz-page .stage-card", timeout=8000)
            if page.locator(".word-choice").count() > 0:
                page.locator(".word-choice:has-text('flag')").first.click()
            elif page.locator(".pic-choice").count() > 0:
                # Click choices until correct reveal appears
                for i in range(page.locator(".pic-choice").count()):
                    if page.locator(".reveal-panel").count() > 0:
                        break
                    page.locator(".pic-choice").nth(i).click()
                    page.wait_for_timeout(150)
            else:
                # Phonics fill fallback
                for _ in range(12):
                    if page.locator(".reveal-panel").count() > 0:
                        break
                    tiles = page.locator(".spell-tile:not([disabled])")
                    if tiles.count() == 0:
                        break
                    for i in range(tiles.count()):
                        if page.locator(".reveal-panel").count() > 0:
                            break
                        tiles.nth(i).click()
                        page.wait_for_timeout(80)
            page.wait_for_selector(".reveal-panel", timeout=4000)
            assert_images_loaded(page, "memory_quiz_reveal")
            print(f"✓ Word Card Atlas ({atlas_count} cards + 3D flip), Settings pace toggle, and Memory Curve Quiz verified")

            browser.close()

        assert not console_errors, f"Console errors: {console_errors}"
        assert not page_errors, f"Page errors: {page_errors}"
        assert not failed_reqs, f"Failed network requests: {failed_reqs}"
        print("\nALL SMOKE TESTS PASSED (0 console errors, 0 page errors, 0 failed requests)!")
        return 0
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    sys.exit(main())
