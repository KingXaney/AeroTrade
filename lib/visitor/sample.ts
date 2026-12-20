// The sample account's books (docs/specs/2026-12-20-take-a-look.md), built from the app's own stored
// daily closes: each fill at that day's real close through the one fill arithmetic
// (lib/trading/fill.applyFill), each day valued at the real closes of what was held. Pure: the
// reads and the writes are lib/visitor/sample-store.ts. Every choice here is which trades to make,
// never what the market did.

import {SAMPLE_NOTES, type SampleNote} from "@/lib/learn/copy/look";
import {applyFill, type SimAccount} from "@/lib/trading/fill";

// One planned fill: `ago` sessions before the newest one, so the books always end near today.
export type SampleStep = {
    ago: number;
    symbol: string;
    company: string;
    note: SampleNote;
} & ({side: 'buy'; dollars: number} | {side: 'sell'; share: number});

// Half a year of sessions: past the first month's checklist, and enough for every panel that asks
// for a history.
export const SAMPLE_SESSIONS = 126;
// Under this many sessions there is no account worth showing.
export const SAMPLE_MIN_SESSIONS = 40;

const SPY = {symbol: 'SPY', company: 'SPDR S&P 500 ETF Trust'};

export const SAMPLE_PLAN: readonly SampleStep[] = [
    {ago: 126, ...SPY, side: 'buy', dollars: 26_000, note: 'index'},
    {ago: 122, symbol: 'MSFT', company: 'Microsoft Corp', side: 'buy', dollars: 11_000, note: 'software'},
    {ago: 117, symbol: 'AAPL', company: 'Apple Inc', side: 'buy', dollars: 9_000, note: 'devices'},
    {ago: 110, symbol: 'NVDA', company: 'NVIDIA Corp', side: 'buy', dollars: 9_000, note: 'chips'},
    {ago: 101, symbol: 'COST', company: 'Costco Wholesale Corp', side: 'buy', dollars: 8_000, note: 'retail'},
    {ago: 92, symbol: 'TLT', company: 'iShares 20+ Year Treasury Bond ETF', side: 'buy', dollars: 9_000, note: 'bonds'},
    {ago: 83, symbol: 'KO', company: 'Coca-Cola Co', side: 'buy', dollars: 6_000, note: 'staples'},
    {ago: 66, symbol: 'NVDA', company: 'NVIDIA Corp', side: 'sell', share: 0.5, note: 'trimChips'},
    {ago: 52, symbol: 'AMZN', company: 'Amazon.com Inc', side: 'buy', dollars: 8_000, note: 'commerce'},
    {ago: 37, symbol: 'JPM', company: 'JPMorgan Chase & Co', side: 'buy', dollars: 7_000, note: 'bank'},
    {ago: 23, symbol: 'TLT', company: 'iShares 20+ Year Treasury Bond ETF', side: 'sell', share: 1, note: 'sellBonds'},
    {ago: 11, symbol: 'GLD', company: 'SPDR Gold Shares', side: 'buy', dollars: 5_000, note: 'gold'},
];

export const SAMPLE_INDEX_PLAN: readonly SampleStep[] = [
    {ago: 126, ...SPY, side: 'buy', dollars: 95_000, note: 'allIndex'},
];

export const SAMPLE_WATCHLIST: readonly {symbol: string; company: string}[] = [
    {symbol: 'NVDA', company: 'NVIDIA Corp'},
    {symbol: 'AMZN', company: 'Amazon.com Inc'},
    {symbol: 'GOOGL', company: 'Alphabet Inc'},
    {symbol: 'LLY', company: 'Eli Lilly and Co'},
    {symbol: 'XOM', company: 'Exxon Mobil Corp'},
];

export const SAMPLE_SYMBOLS: readonly string[] = [...new Set([...SAMPLE_PLAN, ...SAMPLE_INDEX_PLAN].map((step) => step.symbol))];

export type SampleTrade = {
    date: string;
    symbol: string;
    company: string;
    side: 'buy' | 'sell';
    quantity: number;
    price: number;
    total: number;
    realizedPnl?: number;
    reason: string;
};
export type SampleDay = {date: string; totalValue: number; cash: number; holdingsValue: number};
export type SampleBooks = {
    inception: string;
    cash: number;
    positions: {symbol: string; company: string; quantity: number; avgCost: number}[];
    trades: SampleTrade[];
    days: SampleDay[];
};

type Close = {date: string; close: number};
const usable = (bars: readonly Close[] | undefined): Close[] => (bars ?? []).filter((bar) => Number.isFinite(bar.close) && bar.close > 0);

// The books of one plan, or null when the index itself has too little history. `closes` are
// ascending; the sessions are the index's own dates. A step whose symbol has no close on its day
// is left out, and a sale of something never bought with it, so a missing symbol costs its own
// fills and nothing else. `skip` names symbols to leave out whole (a split inside the window).
export const buildSample = (
    plan: readonly SampleStep[],
    closes: ReadonlyMap<string, readonly Close[]>,
    {startingBalance, skip = new Set()}: {startingBalance: number; skip?: ReadonlySet<string>},
): SampleBooks | null => {
    const sessions = usable(closes.get(SPY.symbol)).map((bar) => bar.date).slice(-(SAMPLE_SESSIONS + 1));
    if (sessions.length < SAMPLE_MIN_SESSIONS) return null;

    const priceOn = new Map<string, Map<string, number>>();
    for (const [symbol, bars] of closes) priceOn.set(symbol, new Map(usable(bars).map((bar) => [bar.date, bar.close])));

    const steps = new Map<string, SampleStep[]>();
    for (const step of plan) {
        if (skip.has(step.symbol)) continue;
        // A history shorter than the plan starts every older step on its first session.
        const date = sessions[Math.max(0, sessions.length - 1 - step.ago)];
        steps.set(date, [...(steps.get(date) ?? []), step]);
    }

    let account: SimAccount = {cash: startingBalance, positions: []};
    const last = new Map<string, number>();
    const trades: SampleTrade[] = [];
    const days: SampleDay[] = [];
    for (const date of sessions) {
        for (const position of account.positions) {
            const close = priceOn.get(position.symbol)?.get(date);
            if (close !== undefined) last.set(position.symbol, close);
        }
        for (const step of steps.get(date) ?? []) {
            const price = priceOn.get(step.symbol)?.get(date);
            if (price === undefined) continue;
            const held = account.positions.find((position) => position.symbol === step.symbol)?.quantity ?? 0;
            const quantity = step.side === 'buy' ? Math.floor(step.dollars / price) : Math.floor(held * step.share);
            const filled = applyFill(account, {symbol: step.symbol, side: step.side, quantity, company: step.company}, price);
            if (!filled.ok) continue;
            account = filled.account;
            last.set(step.symbol, price);
            trades.push({
                date, symbol: step.symbol, company: step.company, side: step.side,
                quantity: filled.quantity, price, total: filled.total,
                ...(filled.realizedPnl !== undefined ? {realizedPnl: filled.realizedPnl} : {}),
                reason: SAMPLE_NOTES[step.note],
            });
        }
        const holdingsValue = account.positions.reduce((sum, position) => sum + position.quantity * (last.get(position.symbol) ?? position.avgCost), 0);
        days.push({date, totalValue: account.cash + holdingsValue, cash: account.cash, holdingsValue});
    }
    if (trades.length === 0) return null;
    return {
        inception: sessions[0],
        cash: account.cash,
        positions: account.positions.map((position) => ({symbol: position.symbol, company: position.company ?? position.symbol, quantity: position.quantity, avgCost: position.avgCost})),
        trades,
        days,
    };
};
