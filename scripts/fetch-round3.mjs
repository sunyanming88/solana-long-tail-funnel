// fetch-round3.mjs — one extra sampling round (page 1 is the reliable free page;
// page 2 is retried a few times because the free tier flaps 401 on it).
import { writeFileSync, mkdirSync } from "node:fs";
const OUT = new URL("../data/raw/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchJSON(path, tries = 3, gapMs = 30000) {
  const url = "https://api.coingecko.com/api/v3" + path;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "coingecko-longtail-study/1.0" }, signal: AbortSignal.timeout(30000) });
      if (res.ok) return JSON.parse(await res.text());
      console.log(`  ${path} -> HTTP ${res.status} (try ${i + 1})`);
    } catch (e) { console.log(`  ${path} -> ${e.name} (try ${i + 1})`); }
    if (i < tries - 1) await sleep(gapMs);
  }
  return null;
}
const fresh = [];
for (const page of [1, 2]) {
  const d = await fetchJSON(`/onchain/networks/solana/new_pools?page=${page}`, 3, 45000);
  console.log(`  new_pools p${page}: ${d?.data?.length ?? "null"}`);
  if (d?.data) fresh.push(...d.data);
  await sleep(8000);
}
writeFileSync(OUT + "fresh-round-3.json", JSON.stringify({ fetched_at: new Date().toISOString(), pools: fresh }, null, 2));
const trend = await fetchJSON("/onchain/networks/solana/trending_pools", 3, 45000);
console.log(`  trending: ${trend?.data?.length ?? "null"}`);
writeFileSync(OUT + "trending-round-3.json", JSON.stringify({ fetched_at: new Date().toISOString(), pools: trend?.data ?? [] }, null, 2));
console.log("round 3 done");
