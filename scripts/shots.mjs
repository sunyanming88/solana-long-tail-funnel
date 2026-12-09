// shots.mjs — 3 screenshots (1440x900) of index.html via patchright + Chrome for Testing
import { chromium } from "patchright";
import { fileURLToPath } from "node:url";

const exe = process.env.CHROME_PATH || "/home/hatch/turnstile-route/browsers/chrome-linux64/chrome";
const root = fileURLToPath(new URL("../", import.meta.url));
const browser = await chromium.launch({ executablePath: exe, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("file://" + root + "index.html", { waitUntil: "load" });
await page.waitForTimeout(1500);
await page.screenshot({ path: root + "screenshots/01-overview.png" });
await page.evaluate(() => window.scrollTo(0, document.querySelectorAll("section")[1].offsetTop - 10));
await page.waitForTimeout(600);
await page.screenshot({ path: root + "screenshots/02-funnel.png" });
await page.evaluate(() => window.scrollTo(0, document.querySelectorAll("section")[3].offsetTop - 10));
await page.waitForTimeout(600);
await page.screenshot({ path: root + "screenshots/03-narratives.png" });
await browser.close();
console.log("screenshots done");
