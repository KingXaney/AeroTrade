// Writes the sample account a visitor is shown (lib/visitor/sample.ts builds it), under VISITOR_ID,
// the first time somebody opens /look and never again: from then on the nightly jobs value it and
// pay its income like any account. Server-only, and NOT 'use server': app/look/route.ts is its one
// caller.
//
// The account's own write comes last and is guarded on it still being empty, so it alone says
// whether the sample is written: a run that died half-way is finished by the next visit, and two
// first visitors write the same rows (the books are a function of the stored closes, the trades are
// keyed and the days upserted).

import {connectToDatabase} from "@/database/mongoose";
import AccountSnapshot from "@/database/models/account-snapshot.model";
import PaperAccount from "@/database/models/paper-account.model";
import PaperTrade from "@/database/models/paper-trade.model";
import StockSplit from "@/database/models/stock-split.model";
import Watchlist from "@/database/models/watchlist.model";
import {addCalendarDays, getEasternDateString} from "@/lib/dates";
import {SAMPLE_INDEX_ACCOUNT} from "@/lib/learn/copy/look";
import {sessionCloseOf} from "@/lib/prices/market-hours";
import {getBarsForSymbols} from "@/lib/prices/store";
import {upsertPreferences} from "@/lib/settings/preferences-store";
import {seedDefaultTopics} from "@/lib/topics/seed";
import {DEFAULT_ACCOUNT_NAME} from "@/lib/trading/accounts";
import {PAPER_STARTING_BALANCE} from "@/lib/trading/starting-balance";
import {SAMPLE_INDEX_PLAN, SAMPLE_PLAN, SAMPLE_SYMBOLS, SAMPLE_WATCHLIST, buildSample, type SampleBooks} from "@/lib/visitor/sample";
import {VISITOR_ID} from "@/lib/visitor/visitor";

// Enough calendar days to hold the plan's sessions, holidays included.
const WINDOW_DAYS = 220;
// Two of the app's own strategies, pinned for the dashboard's widget.
const FOLLOWED = ['dual-momentum', 'sixty-forty'];

type Plan = {name: string; steps: typeof SAMPLE_PLAN};
const PLANS: readonly Plan[] = [
    {name: DEFAULT_ACCOUNT_NAME, steps: SAMPLE_PLAN},
    {name: SAMPLE_INDEX_ACCOUNT, steps: SAMPLE_INDEX_PLAN},
];

const accountId = async (name: string): Promise<string> => {
    const find = () => PaperAccount.findOne({userId: VISITOR_ID, name}).select('_id').lean<{_id: unknown} | null>();
    const existing = await find();
    if (existing) return String(existing._id);
    try {
        const created = await PaperAccount.create({
            userId: VISITOR_ID, name, cash: PAPER_STARTING_BALANCE, startingBalance: PAPER_STARTING_BALANCE, inceptionAt: new Date(), positions: [],
        });
        return String(created._id);
    } catch (error) {
        // Another first visitor created it a moment ago ({userId, name} is unique).
        const raced = (error as {code?: number}).code === 11000 ? await find() : null;
        if (!raced) throw error;
        return String(raced._id);
    }
};

const writeBooks = async (id: string, books: SampleBooks): Promise<void> => {
    await AccountSnapshot.bulkWrite(books.days.map((day) => ({
        updateOne: {
            filter: {accountId: id, date: day.date},
            update: {$set: {
                userId: VISITOR_ID, totalValue: day.totalValue, cash: day.cash, holdingsValue: day.holdingsValue,
                startingBalance: PAPER_STARTING_BALANCE, closedAt: new Date(sessionCloseOf(day.date)),
            }},
            upsert: true,
        },
    })), {ordered: false});
    await PaperTrade.bulkWrite(books.trades.map((trade, i) => {
        const {date, ...fill} = trade;
        return {
            updateOne: {
                filter: {accountId: id, idempotencyKey: `sample:${i}`},
                update: {$set: {...fill, userId: VISITOR_ID, source: 'user' as const, createdAt: new Date(sessionCloseOf(date))}},
                upsert: true,
            },
        };
    }), {ordered: false});
    await PaperAccount.updateOne(
        {_id: id, userId: VISITOR_ID, positions: {$size: 0}},
        // Opened an hour before its first fill, so the epoch holds every one of them.
        {$set: {cash: books.cash, positions: books.positions, inceptionAt: new Date(sessionCloseOf(books.inception) - 3_600_000)}},
    );
};

// A deployment with no price history can never finish: it looks again at most this often, so opening
// /look in a loop costs one count a time.
const RETRY_MS = 5 * 60_000;
let triedAt = 0;

export const ensureSample = async (): Promise<void> => {
    await connectToDatabase();
    const written = new Set<string>(await PaperAccount.distinct('name', {userId: VISITOR_ID, 'positions.0': {$exists: true}}));
    if (PLANS.every((plan) => written.has(plan.name))) return;
    if (Date.now() - triedAt < RETRY_MS) return;
    triedAt = Date.now();

    const today = getEasternDateString();
    const from = addCalendarDays(today, -WINDOW_DAYS);
    const [closes, splits] = await Promise.all([
        getBarsForSymbols([...SAMPLE_SYMBOLS], {from, to: today}),
        // The stored closes are already in today's shares, and the splits job would restate these
        // fills a second time: a symbol that split inside the window is left out.
        StockSplit.distinct('symbol', {symbol: {$in: [...SAMPLE_SYMBOLS]}, exDate: {$gte: from}}) as Promise<string[]>,
    ]);
    const skip = new Set(splits);
    for (const plan of PLANS) {
        // One already written keeps its rows: built again on a later close, its fills would move under it.
        if (written.has(plan.name)) continue;
        const books = buildSample(plan.steps, closes, {startingBalance: PAPER_STARTING_BALANCE, skip});
        // No history to draw on (a new deployment): the visitor has an ordinary empty account.
        if (books) await writeBooks(await accountId(plan.name), books);
    }

    await Watchlist.bulkWrite(SAMPLE_WATCHLIST.map(({symbol, company}) => ({
        updateOne: {filter: {userId: VISITOR_ID, symbol}, update: {$setOnInsert: {company, addedAt: new Date()}}, upsert: true},
    })), {ordered: false});
    // The first-week checklist is for someone with an account of their own.
    await upsertPreferences(VISITOR_ID, {$set: {followedStrategies: FOLLOWED, emailNotifications: false, 'learn.missionsDismissedAt': new Date(), updatedAt: new Date()}});
    await seedDefaultTopics(VISITOR_ID);
};
