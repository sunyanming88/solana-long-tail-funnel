// build.mjs — embed data/dataset.json into template.html -> index.html (self-contained)
// and fill the Results snapshot in README.md from data/summary.json
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname;
const data = readFileSync(root + "data/dataset.json", "utf8");
const summary = JSON.parse(readFileSync(root + "data/summary.json", "utf8"));
const tpl = readFileSync(root + "template.html", "utf8");
if (!tpl.includes("/*DATA_JSON*/")) throw new Error("template placeholder missing");
const out = tpl.replace("/*DATA_JSON*/", () => data.replace(/<\//g, "<\\/"));
writeFileSync(root + "index.html", out);
console.log("wrote index.html (" + (out.length / 1024).toFixed(1) + " KB)");

const F = summary.fresh, U = summary.universe;
const results = [
  `- **${F.pools_tracked} fresh Solana launches tracked** (captured ${summary.generated_at.slice(0, 10)}). Median age ${F.median_age_min} minute(s); median liquidity ${fmtUsd(F.median_reserve_usd)}; median fully-diluted value ${fmtUsd(F.median_fdv_usd)}.`,
  `- **${F.under_1k_liquidity_pct}% already below $1,000 liquidity** within minutes of launch; **${F.down50_pct}% down 50%+**, **${F.down90_pct}% down 90%+**; only **${F.alive_pct}%** still hold real liquidity with traders.`,
  `- **pump.fun is the launch factory**: ${F.dex[0]?.share_pct ?? "—"}% of new pools are born there.`,
  `- **Trending pools are a different species**: median FDV ${fmtUsd(summary.trending.median_fdv_usd)} vs ${fmtUsd(F.median_fdv_usd)} for fresh launches.`,
  `- **Solana market is weak**: median top-100 Solana coin ${fmtPct(U.median_change_7d_pct)} over 7 days; only ${U.pct_up_7d}% up on the week. SOL ${fmtPct(summary.sol.change_30d_pct)} over 30 days.`,
  ``,
  `Full numbers: \`data/summary.json\`. Captured live from the CoinGecko API (public tier, no key).`,
].join("\n");
function fmtUsd(v) { return v == null ? "n/a" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${Math.round(v)}`; }
function fmtPct(v, d = 1) { return v == null ? "n/a" : (v > 0 ? "+" : "") + v.toFixed(d) + "%"; }
const readmePath = root + "README.md";
if (existsSync(readmePath)) {
  const readme = readFileSync(readmePath, "utf8");
  const marker = "<!--RESULTS: filled by scripts/build.mjs from data/summary.json-->";
  const next = readme.replace(
    new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\\s\\S]*?(?=\\n## )"),
    () => marker + "\n\n" + results + "\n"
  );
  writeFileSync(readmePath, next);
  console.log("filled README results snapshot");
}
