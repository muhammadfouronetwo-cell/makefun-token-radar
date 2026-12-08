// Token launch radar model.
//
// Reads the sealed DefiLlama snapshot and ranks pre-token protocols by an
// implied launch value derived only from the snapshot's own figures:
//   implied = TVL x category multiple x momentum x maturity x breadth
// The category multiple is the median market-cap/TVL ratio of the protocols
// in the same category whose token already trades (129 of them in this
// snapshot), so the board prices a launch the way the market prices the
// launches that already happened. Momentum reads the 7-day TVL change,
// maturity rewards a long run with no token, and breadth counts chains.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  multiple: number;
  momentum: number;
  maturity: number;
  confidence: string;
  farm_capital_usd: number;
  farm_weeks: string;
  on_watchlist: boolean;
}

export interface TradingRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: BoardRow[];
  trading: TradingRow[];
  multiples: Record<string, number>;
  global_multiple: number;
  counts: { protocols: number; tokenless: number; watchlist: number; board: number };
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX', 'Staking Pool', 'Anchor BTC', 'Decentralized BTC',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

function isTokenless(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** A protocol whose launch is still its own: no token, and not a wrapped,
 *  staked or bridged product of a token that already trades. */
function isPreToken(p: Protocol): boolean {
  if (!isTokenless(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function ageDays(p: Protocol, asOf: string): number {
  if (p.listed_at === null) return 365;
  const ms = Date.parse(asOf) - Date.parse(p.listed_at);
  return Math.max(0, Math.floor(ms / 86_400_000));
}

/** Category multiples from protocols whose token already trades. */
function categoryMultiples(snap: Snapshot): { byCategory: Map<string, number>; global: number } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snap.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(r) || r <= 0) continue;
    all.push(r);
    const key = p.category ?? 'Other';
    const list = ratios.get(key) ?? [];
    list.push(r);
    ratios.set(key, list);
  }
  const global = clamp(median(all), 0.05, 3);
  const byCategory = new Map<string, number>();
  for (const [key, list] of ratios) {
    // A category with fewer than three traded comps borrows the global median.
    byCategory.set(key, list.length >= 3 ? clamp(median(list), 0.05, 3) : global);
  }
  return { byCategory, global };
}

function confidence(p: Protocol, age: number): string {
  if (p.tvl_usd >= 50_000_000 && age >= 180) return 'High';
  if (p.tvl_usd >= 10_000_000) return 'Medium';
  return 'Speculative';
}

interface FarmPlan { steps: string[]; capital: number; weeks: string }

function farmPlan(p: Protocol, age: number): FarmPlan {
  const cat = p.category ?? 'Other';
  const chain = p.chains[0] ?? 'its main chain';
  const gas = chain === 'Ethereum' ? '$3-15 per transaction in gas' : 'under $1 per transaction in gas';
  const base: Record<string, FarmPlan> = {
    'Dexs': { capital: 1000, weeks: '6-10 weeks', steps: [
      `Open a fresh wallet and fund it with about $1,000 on ${chain}; keep the same wallet for every step so the activity reads as one real user.`,
      `Provide liquidity on ${p.name} in a major pair (ETH/USDC or the chain's native pair) with $500-1,000 and leave it in for at least 6 weeks; budget ${gas}.`,
      `Swap $50-200 through ${p.name} two or three times a week for 6-10 weeks, varying pairs and sizes; total swap fees run roughly $15-40.`,
      `Use the protocol's own extras if they exist: limit orders, points dashboard, or a testnet, 10 minutes a week, so the account looks complete rather than one-dimensional.`,
      `Withdraw half the liquidity after week 8 and re-add it a week later; a wallet that only ever deposits once reads as a snapshot farmer.`,
      `Total cost: about $1,000 of working capital (recoverable) plus $30-80 in fees and gas over 6-10 weeks. Risk: impermanent loss on the LP position, so keep pairs stable-heavy.`,
    ]},
    'Lending': { capital: 1500, weeks: '8-12 weeks', steps: [
      `Fund one wallet with about $1,500 on ${chain} and supply $1,000-1,500 of a major asset (ETH or USDC) to ${p.name}; supplying is the activity lending airdrops weight most.`,
      `Borrow a small amount ($100-300) against the supply and repay it after 1-2 weeks, so the account shows both sides of the market.`,
      `Keep the supply in place for 8-12 weeks and top it up once or twice; interest earned offsets part of the ${gas}.`,
      `Vote or delegate if ${p.name} has governance or a points program, and join its Discord with the same identity, 5 minutes a month.`,
      `Total cost: $1,500 of working capital (recoverable, earning supply interest) plus $10-40 in gas over 8-12 weeks. Risk: keep the borrow health factor above 1.5 so a price dip cannot liquidate the position.`,
    ]},
    'Derivatives': { capital: 1000, weeks: '6-10 weeks', steps: [
      `Deposit about $1,000 into ${p.name} on ${chain} and trade small perpetual positions ($100-300 notional) two or three times a week.`,
      `Build $5,000-10,000 of cumulative volume over 6-10 weeks; fees at typical 0.03-0.05% cost $2-5 in total, so volume is cheap here.`,
      `Use several markets and both directions, and place at least a few limit orders; one repeated market reads as wash volume.`,
      `Hold one position overnight each week and close it the next day, so open interest, not just volume, is on the record.`,
      `Total cost: $1,000 of margin capital (recoverable) plus $5-25 in fees and gas over 6-10 weeks. Risk: use 2-3x leverage at most; the goal is activity, not trading profit.`,
    ]},
    'Yield': { capital: 1000, weeks: '8-12 weeks', steps: [
      `Deposit $500-1,000 into a mainstream vault or pool on ${p.name} (${chain}) and leave it compounding for 8-12 weeks.`,
      `Add a second, smaller deposit ($100-300) in a different pool after week 3, so the account is not a single-transaction wallet.`,
      `Claim or restake rewards once a month rather than daily; steady monthly activity costs ${gas} and looks organic.`,
      `If ${p.name} runs quests or a points page, finish the on-chain ones (deposit, hold, refer one real friend) in the first two weeks.`,
      `Total cost: $1,000 of working capital (recoverable, earning yield) plus $10-30 in gas over 8-12 weeks. Risk: read the vault's strategy; avoid pools whose yield comes from an unaudited farm.`,
    ]},
    'Yield Aggregator': { capital: 1000, weeks: '8-12 weeks', steps: [
      `Deposit $500-1,000 into ${p.name}'s flagship vault on ${chain} and keep it there for 8-12 weeks; aggregators weight time-weighted balance.`,
      `Split a second deposit ($200-400) across one more vault so the account uses the product the way its own docs describe.`,
      `Compound or claim once a month and screenshot nothing; the on-chain trail is the record, and it costs ${gas}.`,
      `Complete any official quest or loyalty page in week 1-2, then let the position sit; churn after that adds cost, not credit.`,
      `Total cost: $1,000 of working capital (recoverable, earning yield) plus $10-30 in gas over 8-12 weeks. Risk: aggregator strategies can rotate into riskier farms; check the vault monthly.`,
    ]},
    'CDP': { capital: 1200, weeks: '8-12 weeks', steps: [
      `Lock about $1,200 of collateral (ETH or staked ETH) in ${p.name} on ${chain} and mint a modest amount of its stablecoin against it.`,
      `Keep the collateral ratio comfortably above the minimum (target 200%+) for 8-12 weeks; minting and holding is the core activity.`,
      `Use the minted stablecoin once or twice: swap it, lend it, or provide liquidity with it for a few weeks.`,
      `Repay part of the debt around week 6 and mint again a week later, so the position shows management, not abandonment.`,
      `Total cost: $1,200 of collateral (recoverable) plus $15-50 in gas and stability fees over 8-12 weeks. Risk: liquidation if collateral falls; the 200% buffer is the insurance.`,
    ]},
    'RWA': { capital: 500, weeks: '6-10 weeks', steps: [
      `Complete ${p.name}'s onboarding (KYC if it asks) and buy $250-500 of its tokenized asset on ${chain}; RWA points usually require a real holder.`,
      `Hold for 6-10 weeks and add one small top-up ($50-100) midway, so the holding period and balance both register.`,
      `Claim yield or dividends on the protocol's own schedule and keep the proceeds in the same wallet.`,
      `Join the protocol's community channels with the same identity; RWA launches often reward verified early holders.`,
      `Total cost: $500 of working capital (recoverable at redemption) plus $5-20 in fees over 6-10 weeks. Risk: redemption windows can be monthly; only use money that can wait.`,
    ]},
    'Risk Curators': { capital: 1000, weeks: '8-12 weeks', steps: [
      `Deposit $500-1,000 into a vault curated through ${p.name} on ${chain}; curator programs track depositors of their vaults.`,
      `Pick a second curated vault with a different risk profile and place $200-400 there after week 3.`,
      `Hold both positions 8-12 weeks, claiming rewards monthly; budget ${gas} for each claim.`,
      `Follow the curator's published risk reports and vote in any depositor polls; curators notice engaged depositors.`,
      `Total cost: $1,000 of working capital (recoverable, earning vault yield) plus $10-30 in gas over 8-12 weeks. Risk: curated vaults still carry the underlying market risk; prefer blue-chip collateral vaults.`,
    ]},
    'Onchain Capital Allocator': { capital: 1000, weeks: '8-12 weeks', steps: [
      `Allocate $500-1,000 through ${p.name} on ${chain} into one of its managed strategies and leave it working for 8-12 weeks.`,
      `Add a second allocation ($200-400) to a different strategy so the account reads as a real allocator, not a single deposit.`,
      `Rebalance once around week 5-6 (move 10-20% between strategies); allocators reward accounts that use the allocation tools.`,
      `Claim any rewards monthly and keep them in the same wallet; cost is ${gas} per claim.`,
      `Total cost: $1,000 of working capital (recoverable) plus $10-30 in gas over 8-12 weeks. Risk: strategy performance varies; choose the allocator's most conservative strategy for the bulk.`,
    ]},
    'Basis Trading': { capital: 1000, weeks: '6-10 weeks', steps: [
      `Deposit about $1,000 into ${p.name} on ${chain} and open its delta-neutral or basis position; holding the position is the activity.`,
      `Keep the position open 6-10 weeks, collecting the funding or basis yield; check it weekly, which costs nothing on-chain.`,
      `Adjust the position size once or twice ($100-200 in or out) so the account shows active management.`,
      `Close and reopen a smaller position near week 8 if the protocol rewards round trips; budget ${gas}.`,
      `Total cost: $1,000 of working capital (recoverable, earning basis yield) plus $10-30 in gas over 6-10 weeks. Risk: funding can flip negative; size so a bad month costs little.`,
    ]},
    'Restaking': { capital: 1000, weeks: '10-14 weeks', steps: [
      `Restake $500-1,000 of ETH or liquid staking tokens through ${p.name} on ${chain} and delegate to an operator with a clean record.`,
      `Hold the restaked position 10-14 weeks; restaking points are time-weighted, so early and steady beats large and late.`,
      `Add a second, smaller restake ($200-300) to a different operator or service after week 4.`,
      `Claim points or rewards on the protocol's schedule and keep one wallet throughout; cost is ${gas} per claim.`,
      `Total cost: $1,000 of working capital (recoverable after unbonding) plus $15-40 in gas over 10-14 weeks. Risk: slashing is rare but real; choose operators with transparent, low-risk services.`,
    ]},
    'Chain': { capital: 300, weeks: '6-10 weeks', steps: [
      `Bridge $200-300 to ${p.name} and use its main applications weekly: one swap, one liquidity deposit, one borrow or stake.`,
      `Spread activity over 6-10 weeks and at least 15-20 transactions; chains reward breadth of use, not one big transfer.`,
      `Hold a small balance of the chain's gas token and its top two or three application tokens.`,
      `Join the chain's official quest or testnet program if one is running; 15 minutes a week covers it.`,
      `Total cost: $300 of working capital (mostly recoverable) plus $5-25 in bridge and gas fees over 6-10 weeks. Risk: bridge only through the chain's official bridge.`,
    ]},
  };
  const fallback: FarmPlan = { capital: 750, weeks: '6-10 weeks', steps: [
    `Fund one wallet with about $750 on ${chain} and use ${p.name}'s core product the way its documentation describes, starting with a $300-500 position.`,
    `Repeat the core action (deposit, trade, stake or provide liquidity) weekly for 6-10 weeks, varying amounts between $50 and $300.`,
    `Keep the main position in place for the whole period and make one top-up around week 4; time in the protocol is what points programs measure.`,
    `Complete the protocol's official quests or points page in the first two weeks, then let the position sit.`,
    `Total cost: $750 of working capital (recoverable) plus $10-40 in fees and gas over 6-10 weeks. Risk: read the protocol's audit and docs pages before depositing; size positions so a failure would sting, not ruin.`,
  ]};
  const plan = base[cat] ?? fallback;
  if (age >= 720) {
    plan.steps = [...plan.steps.slice(0, -1),
      `${p.name} has run ${Math.floor(age / 30)} months with no token, so weight this farm earlier than younger protocols on the board; a long tokenless run is the strongest launch signal the snapshot carries.`,
      plan.steps[plan.steps.length - 1]!];
  }
  return plan;
}

export function buildRadar(snap: Snapshot): Radar {
  const { byCategory, global } = categoryMultiples(snap);
  const watch = new Set(snap.watchlist);
  // Every watchlist protocol is scored and boarded, even one the radar's own
  // pre-token filter would set aside: the watchlist is the floor.
  const preToken = snap.protocols.filter((p) => isPreToken(p) || watch.has(p.slug));
  const scored = preToken.map((p) => {
    const age = ageDays(p, snap.as_of);
    const multiple = byCategory.get(p.category ?? 'Other') ?? global;
    const momentum = 1 + clamp(p.change_7d ?? 0, -40, 60) / 200;
    const maturity = 0.85 + 0.3 * Math.min(1, Math.log10(1 + age / 365));
    const breadth = 1 + Math.min(0.15, 0.02 * Math.max(0, p.chains.length - 1));
    const implied = p.tvl_usd * multiple * momentum * maturity * breadth;
    return { p, age, multiple, momentum, maturity, implied };
  });
  scored.sort((a, b) => b.implied - a.implied);
  // The board: every watchlist protocol, filled to 200 rows with the
  // highest-implied pre-token protocols below the floor.
  const picked = new Map<string, (typeof scored)[number]>();
  for (const s of scored) if (watch.has(s.p.slug)) picked.set(s.p.slug, s);
  for (const s of scored) {
    if (picked.size >= 200) break;
    picked.set(s.p.slug, s);
  }
  const board = [...picked.values()].sort((a, b) => b.implied - a.implied);
  let ceiling = Number.POSITIVE_INFINITY;
  const rows: BoardRow[] = board.map((s, i) => {
    let value = Math.max(1, Math.round(s.implied));
    if (value > ceiling) value = ceiling; // implied value never rises with rank
    ceiling = value;
    const plan = farmPlan(s.p, s.age);
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: value,
      farm_steps: plan.steps,
      category: s.p.category ?? 'Other',
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: s.age,
      multiple: Number(s.multiple.toFixed(3)),
      momentum: Number(s.momentum.toFixed(3)),
      maturity: Number(s.maturity.toFixed(3)),
      confidence: confidence(s.p, s.age),
      farm_capital_usd: plan.capital,
      farm_weeks: plan.weeks,
      on_watchlist: watch.has(s.p.slug),
    };
  });
  const trading: TradingRow[] = snap.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => ({
      slug: p.slug, name: p.name, category: p.category ?? 'Other',
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!,
      ratio: Number((p.mcap_usd! / p.tvl_usd).toFixed(3)),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd)
    .slice(0, 12);
  const multiples: Record<string, number> = {};
  for (const [k, v] of byCategory) multiples[k] = Number(v.toFixed(3));
  return {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    rows,
    trading,
    multiples,
    global_multiple: Number(global.toFixed(3)),
    counts: {
      protocols: snap.protocols.length,
      tokenless: preToken.length,
      watchlist: snap.watchlist.length,
      board: rows.length,
    },
  };
}

/** The gate's board rules, checked before anything is written. */
export function boardIssue(rows: BoardRow[], snap: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `board holds ${rows.length} rows, outside 100-4000`;
  const slugs = new Set(snap.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  for (const r of rows) {
    if (!slugs.has(r.slug)) return `slug ${r.slug} is not in the snapshot`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.implied_value_usd > prev) return `implied value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: farm_steps count`;
    for (const step of r.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug}: farm step length ${t.length}`;
    }
  }
  for (const slug of snap.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  if (rows.every((r) => r.implied_value_usd === rows[0]!.implied_value_usd)) return 'all implied values are the same';
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
