import {describe, expect, it} from 'vitest';
import {LARGE_CAPS, CORE_ETFS} from '@/lib/strategies/universe';
import {applyFill, type SimAccount} from '@/lib/trading/fill';
import {SAMPLE_INDEX_PLAN, SAMPLE_PLAN, SAMPLE_SESSIONS, SAMPLE_SYMBOLS, SAMPLE_WATCHLIST, buildSample} from '@/lib/visitor/sample';

const START = 100_000;
// Weekday dates and a different, moving price for each symbol.
const dates = (n: number): string[] => {
    const out: string[] = [];
    for (let t = Date.UTC(2026, 0, 5); out.length < n; t += 86_400_000) {
        const day = new Date(t);
        if (day.getUTCDay() % 6 !== 0) out.push(day.toISOString().slice(0, 10));
    }
    return out;
};
const closesOf = (n: number, symbols: readonly string[] = SAMPLE_SYMBOLS) => new Map(symbols.map((symbol, s) => [
    symbol,
    dates(n).map((date, i) => ({date, close: 80 + s * 37 + 9 * Math.sin(i / (6 + s)) + i * 0.05 * (s + 1)})),
]));

describe('buildSample', () => {
    const closes = closesOf(200);
    const books = buildSample(SAMPLE_PLAN, closes, {startingBalance: START})!;

    it('fills every step at that day\'s stored close', () => {
        expect(books.trades).toHaveLength(SAMPLE_PLAN.length);
        for (const trade of books.trades) {
            const bar = closes.get(trade.symbol)!.find((b) => b.date === trade.date)!;
            expect(trade.price).toBe(bar.close);
            expect(Number.isInteger(trade.quantity) && trade.quantity > 0).toBe(true);
            expect(trade.total).toBeCloseTo(trade.quantity * trade.price, 8);
            expect(trade.reason.length).toBeGreaterThan(10);
        }
    });

    it('ends where a replay of its own trades ends', () => {
        let account: SimAccount = {cash: START, positions: []};
        for (const trade of books.trades) {
            const filled = applyFill(account, trade, trade.price, undefined, {exact: true});
            if (!filled.ok) throw new Error(filled.reason);
            account = filled.account;
            expect(trade.realizedPnl).toBe(filled.realizedPnl);
        }
        expect(books.cash).toBeCloseTo(account.cash, 6);
        expect(books.positions.map((p) => [p.symbol, p.quantity])).toEqual(account.positions.map((p) => [p.symbol, p.quantity]));
        // Half the chip maker and all of the bonds were sold.
        expect(books.positions.some((p) => p.symbol === 'TLT')).toBe(false);
        expect(books.positions.some((p) => p.symbol === 'NVDA')).toBe(true);
    });

    it('values each session at that session\'s closes, ending on the newest', () => {
        expect(books.days).toHaveLength(SAMPLE_SESSIONS + 1);
        expect(books.days[0].date).toBe(books.inception);
        expect(books.days.at(-1)!.date).toBe(closes.get('SPY')!.at(-1)!.date);
        for (const day of books.days) expect(day.totalValue).toBeCloseTo(day.cash + day.holdingsValue, 8);
        const end = books.positions.reduce((sum, p) => sum + p.quantity * closes.get(p.symbol)!.at(-1)!.close, books.cash);
        expect(books.days.at(-1)!.totalValue).toBeCloseTo(end, 6);
    });

    it('never spends what it does not have', () => {
        for (const plan of [SAMPLE_PLAN, SAMPLE_INDEX_PLAN]) {
            const built = buildSample(plan, closes, {startingBalance: START})!;
            expect(Math.min(...built.days.map((day) => day.cash))).toBeGreaterThan(0);
        }
    });

    it('is the same books for the same closes, so two first visitors write the same rows', () => {
        expect(buildSample(SAMPLE_PLAN, closesOf(200), {startingBalance: START})).toEqual(books);
    });

    it('leaves out a symbol with no closes, or named in skip, with its sales', () => {
        const without = buildSample(SAMPLE_PLAN, closesOf(200, SAMPLE_SYMBOLS.filter((s) => s !== 'NVDA')), {startingBalance: START})!;
        expect(without.trades.some((t) => t.symbol === 'NVDA')).toBe(false);
        expect(without.trades).toHaveLength(SAMPLE_PLAN.length - 2);
        const skipped = buildSample(SAMPLE_PLAN, closes, {startingBalance: START, skip: new Set(['TLT'])})!;
        expect(skipped.trades.some((t) => t.symbol === 'TLT')).toBe(false);
    });

    it('is null without enough of the index, and starts late on a short history', () => {
        expect(buildSample(SAMPLE_PLAN, new Map(), {startingBalance: START})).toBeNull();
        expect(buildSample(SAMPLE_PLAN, closesOf(20), {startingBalance: START})).toBeNull();
        const short = buildSample(SAMPLE_PLAN, closesOf(60), {startingBalance: START})!;
        expect(short.days).toHaveLength(60);
        expect(Math.min(...short.days.map((day) => day.cash))).toBeGreaterThanOrEqual(0);
    });

    it('ignores a close that is no price', () => {
        const broken = closesOf(200);
        broken.set('KO', broken.get('KO')!.map((bar) => ({...bar, close: Number.NaN})));
        const built = buildSample(SAMPLE_PLAN, broken, {startingBalance: START})!;
        expect(built.trades.some((t) => t.symbol === 'KO')).toBe(false);
        for (const day of built.days) expect(Number.isFinite(day.totalValue)).toBe(true);
    });
});

describe('the plan', () => {
    it('names only symbols whose closes the app already stores for the strategies', () => {
        const stored = new Set([...LARGE_CAPS, ...CORE_ETFS]);
        for (const symbol of [...SAMPLE_SYMBOLS, ...SAMPLE_WATCHLIST.map((w) => w.symbol)]) expect(stored.has(symbol), symbol).toBe(true);
    });
});
