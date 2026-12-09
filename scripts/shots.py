"""shots.py — 3 screenshots (1440x900) of index.html via patchright + Chrome for Testing."""
import time
from pathlib import Path
from patchright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/home/hatch/turnstile-route/browsers/chrome-linux64/chrome"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.goto("file://" + str(ROOT / "index.html"))
    page.wait_for_timeout(1500)
    page.screenshot(path=str(ROOT / "screenshots" / "01-overview.png"))
    page.evaluate("window.scrollTo(0, document.querySelectorAll('section')[1].offsetTop - 10)")
    page.wait_for_timeout(600)
    page.screenshot(path=str(ROOT / "screenshots" / "02-funnel.png"))
    page.evaluate("window.scrollTo(0, document.querySelectorAll('section')[3].offsetTop - 10)")
    page.wait_for_timeout(600)
    page.screenshot(path=str(ROOT / "screenshots" / "03-narratives.png"))
    browser.close()
print("screenshots done")
