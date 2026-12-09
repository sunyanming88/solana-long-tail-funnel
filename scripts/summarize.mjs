// summarize.mjs — turn data/raw/*.json into data/dataset.json + data/summary.json
// All numbers are computed from the real CoinGecko responses. No invented data.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

const RAW = new URL("../data/raw/", import.meta.url).pathname;
const OUT = new URL("../data/", import.meta.url).pathname;
const load = (n) => JSON.parse(readFileSync(RAW + n, "utf8"));
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const median = (xs) => {
  const a = xs.filter((x) => x !== null && !Number.isNaN(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
const fmtUsd = (v) => (v === null ? "n/a" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${Math.round(v)}`);

// ---- fresh pools (dedupe by pool id across rounds) ----
const freshFiles = readdirSync(RAW).filter((f) => f.startsWith("fresh-round-"));
const poolById = new Map();
for (const f of freshFiles) {
  const { fetched_at, pools } = load(f);
  for (const p of pools) {
    if (!poolById.has(p.id)) poolById.set(p.id, { ...p, _fetched_at: fetched_at });
  }
}
const pools = [...poolById.values()].map((p) => {
  const a = p.attributes;
  const created = new Date(a.pool_created_at).getTime();
  const fetched = new Date(p._fetched_at).getTime();
  const ageMin = Math.max(0, Math.round((fetched - created) / 60000));
  const chg = num(a.price_change_percentage?.h24);
  const vol = num(a.volume_usd?.h24);
  const reserve = num(a.reserve_in_usd);
  const fdv = num(a.fdv_usd);
  const tx = a.transactions?.h24 ?? {};
  const traders = (tx.buyers ?? 0) + (tx.sellers ?? 0);
  return {
    id: p.id,
    name: a.name,
    address: a.address,
    dex: p.relationships?.dex?.data?.id ?? "unknown",
    created_at: a.pool_created_at,
    age_min: ageMin,
    fdv_usd: fdv,
    market_cap_usd: num(a.market_cap_usd),
    reserve_usd: reserve,
    volume_h24_usd: vol,
    change_h24_pct: chg,
    buys_h24: tx.buys ?? 0,
    sells_h24: tx.sells ?? 0,
    traders_h24: traders,
    base_symbol: a.name?.split(" / ")[0] ?? "",
  };
});

const alive = (p) => p.reserve_usd !== null && p.reserve_usd >= 1000 && p.traders_h24 > 0;
const dead = (p) =>
  (p.reserve_usd !== null && p.reserve_usd < 100) ||
  (p.change_h24_pct !== null && p.change_h24_pct <= -99 && (p.volume_h24_usd ?? 0) === 0);

const aliveCount = pools.filter(alive).length;
const deadCount = pools.filter(dead).length;
const dexGroups = {};
for (const p of pools) {
  (dexGroups[p.dex] ??= []).push(p);
}
const dexStats = Object.entries(dexGroups)
  .map(([dex, ps]) => ({
    dex,
    count: ps.length,
    share_pct: pct(ps.length, pools.length),
    alive_pct: pct(ps.filter(alive).length, ps.length),
    median_reserve_usd: median(ps.map((p) => p.reserve_usd)),
    median_change_pct: median(ps.map((p) => p.change_h24_pct)),
    median_fdv_usd: median(ps.map((p) => p.fdv_usd)),
  }))
  .sort((a, b) => b.count - a.count);

const ageBuckets = [
  { label: "0–15 min", test: (p) => p.age_min <= 15 },
  { label: "15–60 min", test: (p) => p.age_min > 15 && p.age_min <= 60 },
  { label: "1–6 h", test: (p) => p.age_min > 60 && p.age_min <= 360 },
  { label: "6 h+", test: (p) => p.age_min > 360 },
].map((b) => {
  const ps = pools.filter(b.test);
  return {
    label: b.label,
    count: ps.length,
    alive_pct: pct(ps.filter(alive).length, ps.length),
    median_change_pct: median(ps.map((p) => p.change_h24_pct)),
    median_reserve_usd: median(ps.map((p) => p.reserve_usd)),
  };
});

const survivors = [...pools]
  .filter(alive)
  .sort((a, b) => (b.volume_h24_usd ?? 0) - (a.volume_h24_usd ?? 0))
  .slice(0, 10);
const graveyard = [...pools]
  .sort((a, b) => (a.change_h24_pct ?? 0) - (b.change_h24_pct ?? 0))
  .slice(0, 10);

// ---- trending pools ----
const trendFiles = readdirSync(RAW).filter((f) => f.startsWith("trending-round-"));
const trendById = new Map();
for (const f of trendFiles) {
  const { pools: ps } = load(f);
  for (const p of ps) if (!trendById.has(p.id)) trendById.set(p.id, p);
}
const trending = [...trendById.values()].map((p) => {
  const a = p.attributes;
  return {
    name: a.name,
    dex: p.relationships?.dex?.data?.id ?? "unknown",
    fdv_usd: num(a.fdv_usd),
    reserve_usd: num(a.reserve_in_usd),
    volume_h24_usd: num(a.volume_usd?.h24),
    change_h24_pct: num(a.price_change_percentage?.h24),
    traders_h24: (a.transactions?.h24?.buyers ?? 0) + (a.transactions?.h24?.sellers ?? 0),
  };
});

// ---- categories ----
const cats = load("categories.json").categories;
// top-3 coin symbols per Solana category, from the per-category markets files
// (the categories endpoint's own top_3_coins field holds image URLs, not names)
const catTopSymbols = {};
for (const f of readdirSync(RAW).filter((x) => x.startsWith("markets-cat-"))) {
  const { category, coins } = load(f);
  catTopSymbols[category] = (coins ?? []).slice(0, 3).map((c) => c.symbol.toUpperCase());
}
const solCats = cats
  .filter((c) => /solana|pump/i.test(c.id) || /solana|pump\.fun/i.test(c.name || ""))
  .filter((c) => c.market_cap !== null && c.market_cap !== undefined)
  .sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0))
  .slice(0, 8)
  .map((c) => ({
    id: c.id,
    name: c.name,
    market_cap_usd: c.market_cap,
    change_24h_pct: c.market_cap_change_24h,
    volume_24h_usd: c.volume_24h,
    top_3: catTopSymbols[c.id] ?? [],
  }));
const narrativeIds = [
  "artificial-intelligence",
  "depin",
  "real-world-assets-rwa",
  "decentralized-finance-defi",
  "gaming",
  "meme-token",
];
const narratives = narrativeIds
  .map((id) => cats.find((c) => c.id === id))
  .filter(Boolean)
  .map((c) => ({
    id: c.id,
    name: c.name,
    market_cap_usd: c.market_cap,
    change_24h_pct: c.market_cap_change_24h,
    volume_24h_usd: c.volume_24h,
  }));

// ---- per-category markets (7d momentum) ----
const catFiles = readdirSync(RAW).filter((f) => f.startsWith("markets-cat-"));
const catMarkets = {};
for (const f of catFiles) {
  const { category, coins } = load(f);
  const cs = coins.filter((c) => c.market_cap);
  catMarkets[category] = {
    count: cs.length,
    median_change_7d_pct: median(cs.map((c) => c.price_change_percentage_7d_in_currency)),
    median_change_24h_pct: median(cs.map((c) => c.price_change_percentage_24h_in_currency)),
    top: cs.slice(0, 5).map((c) => ({ symbol: c.symbol, change_7d_pct: c.price_change_percentage_7d_in_currency })),
  };
}

// ---- solana ecosystem universe ----
const STABLE = new Set(["usdt", "usdc", "usds", "dai", "usde", "fdusd", "tusd", "usdp", "wbtc", "cbbtc", "pyusd", "usdd"]);
const eco = load("markets-solana-ecosystem.json").coins.filter((c) => !STABLE.has(c.symbol.toLowerCase()));
const eco7 = eco.map((c) => c.price_change_percentage_7d_in_currency).filter((x) => x !== null);
const eco24 = eco.map((c) => c.price_change_percentage_24h_in_currency).filter((x) => x !== null);
const ecoMcap = eco.reduce((s, c) => s + (c.market_cap ?? 0), 0);
const top10Mcap = eco.slice(0, 10).reduce((s, c) => s + (c.market_cap ?? 0), 0);
const universe = {
  coins_tracked: eco.length,
  total_mcap_usd: ecoMcap,
  top10_share_pct: pct(top10Mcap, ecoMcap),
  median_change_7d_pct: median(eco7),
  median_change_24h_pct: median(eco24),
  pct_up_7d: pct(eco7.filter((x) => x > 0).length, eco7.length),
  pct_down20_7d: pct(eco7.filter((x) => x <= -20).length, eco7.length),
  winners_7d: [...eco].sort((a, b) => (b.price_change_percentage_7d_in_currency ?? -1e9) - (a.price_change_percentage_7d_in_currency ?? -1e9)).slice(0, 5).map((c) => ({ symbol: c.symbol, name: c.name, change_7d_pct: c.price_change_percentage_7d_in_currency, change_24h_pct: c.price_change_percentage_24h_in_currency, market_cap_usd: c.market_cap })),
  losers_7d: [...eco].sort((a, b) => (a.price_change_percentage_7d_in_currency ?? 1e9) - (b.price_change_percentage_7d_in_currency ?? 1e9)).slice(0, 5).map((c) => ({ symbol: c.symbol, name: c.name, change_7d_pct: c.price_change_percentage_7d_in_currency, change_24h_pct: c.price_change_percentage_24h_in_currency, market_cap_usd: c.market_cap })),
};

// ---- SOL 30d chart ----
const solChart = load("sol-chart-30d.json");
const prices = (solChart.prices ?? []).map(([t, v]) => ({ t, v }));
const downsampled = prices.filter((_, i) => i % Math.max(1, Math.floor(prices.length / 90)) === 0);
const solFirst = prices[0]?.v, solLast = prices[prices.length - 1]?.v;
const solPeak = Math.max(...prices.map((p) => p.v));
const solChange30 = solFirst ? ((solLast - solFirst) / solFirst) * 100 : null;
const solDrawdown = solPeak ? ((solLast - solPeak) / solPeak) * 100 : null;

// ---- summary ----
const medChange = median(pools.map((p) => p.change_h24_pct));
const medReserve = median(pools.map((p) => p.reserve_usd));
const medFdv = median(pools.map((p) => p.fdv_usd));
const down50 = pools.filter((p) => p.change_h24_pct !== null && p.change_h24_pct <= -50).length;
const down90 = pools.filter((p) => p.change_h24_pct !== null && p.change_h24_pct <= -90).length;
const noVol = pools.filter((p) => (p.volume_h24_usd ?? 0) === 0).length;
const lowLiq = pools.filter((p) => p.reserve_usd !== null && p.reserve_usd < 1000).length;
const KEYED = Boolean(process.env.COINGECKO_API_KEY);
const summary = {
  generated_at: new Date().toISOString(),
  source: KEYED
    ? "CoinGecko API v3 (Analyst plan, pro key) — /onchain new_pools & trending_pools (Solana), /coins/categories, /coins/markets, /coins/solana/market_chart"
    : "CoinGecko API v3 (public, no key) — /onchain new_pools & trending_pools (Solana), /coins/categories, /coins/markets, /coins/solana/market_chart",
  data_notes: KEYED
    ? "Analyst key: new_pools pages 1–4 per round (20 pools each), trending pools, /global and market data all via the pro endpoint. Fresh pools were sampled in rounds ~20 min apart, so ages are minutes-to-hours. 'Change since launch' = price_change_percentage.h24 for a minutes-old pool."
    : "Free tier: new_pools page 1 reliably (20 newest pools per fetch); page 2 flaps with 401s and only worked after retries. Single-pool and OHLCV endpoints require a key. Fresh pools were sampled in 3 rounds ~20 min apart, so ages are minutes-to-hours. 'Change since launch' = price_change_percentage.h24 for a minutes-old pool.",
  fresh: {
    pools_tracked: pools.length,
    median_age_min: median(pools.map((p) => p.age_min)),
    median_change_since_launch_pct: medChange,
    median_reserve_usd: medReserve,
    median_fdv_usd: medFdv,
    alive_pct: pct(aliveCount, pools.length),
    dead_pct: pct(deadCount, pools.length),
    down50_pct: pct(down50, pools.length),
    down90_pct: pct(down90, pools.length),
    zero_volume_pct: pct(noVol, pools.length),
    under_1k_liquidity_pct: pct(lowLiq, pools.length),
    age_buckets: ageBuckets,
    dex: dexStats,
  },
  trending: {
    pools_tracked: trending.length,
    median_fdv_usd: median(trending.map((p) => p.fdv_usd)),
    median_reserve_usd: median(trending.map((p) => p.reserve_usd)),
    median_volume_h24_usd: median(trending.map((p) => p.volume_h24_usd)),
    median_change_h24_pct: median(trending.map((p) => p.change_h24_pct)),
  },
  solana_categories: solCats,
  narratives,
  category_markets: catMarkets,
  universe,
  sol: {
    change_30d_pct: solChange30,
    drawdown_from_30d_peak_pct: solDrawdown,
    price_now_usd: solLast,
    chart: downsampled,
  },
};

const dataset = { summary, pools, survivors, graveyard, trending };
writeFileSync(OUT + "dataset.json", JSON.stringify(dataset, null, 2));
writeFileSync(OUT + "summary.json", JSON.stringify(summary, null, 2));

console.log(JSON.stringify({
  pools: pools.length, alive_pct: summary.fresh.alive_pct, dead_pct: summary.fresh.dead_pct,
  median_change: medChange, median_reserve: medReserve, trending: trending.length,
  universe_coins: universe.coins_tracked, sol_30d: solChange30,
}, null, 2));
console.log("wrote data/dataset.json + data/summary.json");
