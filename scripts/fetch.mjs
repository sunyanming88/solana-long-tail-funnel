// fetch.mjs — collect the dataset for "Solana Long Tail: The Launch Funnel"
// Sources: CoinGecko API v3. Without a key it uses the free/demo tier.
// With the hackathon Analyst key (CG-… pro key) it uses the pro endpoint
// with x-cg-pro-api-key, which unlocks deeper new_pools pages and the
// single-pool / OHLCV / /global endpoints. Never commit a key.
// Free-tier facts verified 2026-12-09 by probing:
//   - /onchain/networks/solana/new_pools : pages 1-2 only, 20/page, 401 beyond.
//   - /onchain/networks/solana/trending_pools : free.
//   - /coins/categories, /coins/markets, /coins/{id}/market_chart : free.
//   - /onchain/.../pools (list), single pool, ohlcv, /global : 401/429 without a key.
//   - Rate limit is tight: generous delays between calls, retries with backoff.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";

const OUT = new URL("../data/", import.meta.url).pathname;
mkdirSync(OUT + "raw", { recursive: true });

const API_KEY = process.env.COINGECKO_API_KEY || "";
const IS_PRO_KEY = API_KEY.startsWith("CG-");
const BASE = IS_PRO_KEY
  ? "https://pro-api.coingecko.com/api/v3"
  : "https://api.coingecko.com/api/v3";

// Pro keys (CG-…) go to the pro endpoint with x-cg-pro-api-key;
// demo keys use x-cg-demo-api-key on the public endpoint.
const PAGES = API_KEY ? [1, 2, 3, 4] : [1, 2]; // Analyst key unlocks deeper new_pools pages

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJSON(path, tries = 4) {
  const url = BASE + path;
  const headers = { "User-Agent": "coingecko-longtail-study/1.0" };
  if (API_KEY) headers[IS_PRO_KEY ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = API_KEY;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (res.status === 429 || res.status >= 500) {
        console.log(`  ${path} -> ${res.status}, retry ${i + 1} in ${(i + 1) * 15}s`);
        await sleep((i + 1) * 15000);
        continue;
      }
      if (!res.ok) {
        console.log(`  ${path} -> HTTP ${res.status} (no retry)`);
        return null;
      }
      return JSON.parse(text);
    } catch (e) {
      console.log(`  ${path} -> ${e.name}, retry ${i + 1}`);
      await sleep((i + 1) * 10000);
    }
  }
  return null;
}

const save = (name, obj) => {
  writeFileSync(OUT + "raw/" + name, JSON.stringify(obj, null, 2));
  console.log("  saved raw/" + name);
};

const ROUNDS = 2; // 2 rounds x 40 fresh pools = up to ~80 distinct launches
const ROUND_GAP_MS = 20 * 60 * 1000;

for (let round = 1; round <= ROUNDS; round++) {
  console.log(`\n=== round ${round}/${ROUNDS} (${new Date().toISOString()}) ===`);
  const fresh = [];
  for (const page of PAGES) {
    const d = await fetchJSON(`/onchain/networks/solana/new_pools?page=${page}`);
    if (d?.data) fresh.push(...d.data);
    console.log(`  new_pools p${page}: ${d?.data?.length ?? "null"}`);
    await sleep(8000);
  }
  save(`fresh-round-${round}.json`, { fetched_at: new Date().toISOString(), pools: fresh });

  const trend = await fetchJSON("/onchain/networks/solana/trending_pools");
  console.log(`  trending_pools: ${trend?.data?.length ?? "null"}`);
  save(`trending-round-${round}.json`, { fetched_at: new Date().toISOString(), pools: trend?.data ?? [] });
  await sleep(8000);

  if (round === 1) {
    const cats = await fetchJSON("/coins/categories?order=market_cap_desc");
    console.log(`  categories: ${cats?.length ?? "null"}`);
    save("categories.json", { fetched_at: new Date().toISOString(), categories: cats ?? [] });
    await sleep(8000);

    const mk = await fetchJSON(
      "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&price_change_percentage=24h,7d"
    );
    console.log(`  markets solana-ecosystem: ${mk?.length ?? "null"}`);
    save("markets-solana-ecosystem.json", { fetched_at: new Date().toISOString(), coins: mk ?? [] });
    await sleep(8000);

    const sol = await fetchJSON("/coins/solana/market_chart?vs_currency=usd&days=30");
    console.log(`  SOL market_chart 30d: ${sol?.prices?.length ?? "null"} points`);
    save("sol-chart-30d.json", { fetched_at: new Date().toISOString(), ...sol });
    await sleep(8000);

    const g = await fetchJSON("/global");
    console.log(`  global: ${g ? "ok" : "null"}`);
    if (g) save("global.json", { fetched_at: new Date().toISOString(), ...g });
    await sleep(8000);

    // Narrative slices: only Solana-specific categories that actually exist.
    const solCats = (cats ?? [])
      .filter((c) => /solana|pump.fun|pump-fun/i.test(c.id + " " + (c.name || "")))
      .map((c) => c.id)
      .slice(0, 4);
    console.log("  solana categories found:", solCats);
    for (const cat of solCats) {
      const m = await fetchJSON(
        `/coins/markets?vs_currency=usd&category=${encodeURIComponent(cat)}&order=market_cap_desc&per_page=10&page=1&price_change_percentage=24h,7d`
      );
      console.log(`  markets ${cat}: ${m?.length ?? "null"}`);
      save(`markets-cat-${cat.replace(/[^a-z0-9]+/gi, "-")}.json`, {
        fetched_at: new Date().toISOString(),
        category: cat,
        coins: m ?? [],
      });
      await sleep(8000);
    }
  }

  if (round < ROUNDS) {
    console.log(`  waiting ${ROUND_GAP_MS / 60000} min for round ${round + 1}...`);
    await sleep(ROUND_GAP_MS);
  }
}

console.log("\nFetch complete. Raw files in data/raw/. Run: node scripts/summarize.mjs");
