// The Navigator's signal check, read (research log R1, docs/research/log.md): the recorded weeks
// of the last year (database/models/navigator-signal-week), the bars of every name any of them
// could buy from the first of those weeks, measured by the pure lib/navigator/signal-check.
// Read by /brain?view=navigator alone, which a visitor can open too: a year of bars for every name is
// kept for the ET day, keyed on the newest recorded week and the newest bar (lib/day-memo.ts).

import {cache} from "react";
import {connectToDatabase} from "@/database/mongoose";
import NavigatorSignalWeek from "@/database/models/navigator-signal-week.model";
import {getEasternDateString} from "@/lib/dates";
import {createDayMemo, remember} from "@/lib/day-memo";
import {BENCHMARK_SYMBOL} from "@/lib/prices/config";
import {getBarsForSymbols, getLatestBarDate} from "@/lib/prices/store";
import {measureNavigatorSignals, navigatorSignalTable, type SignalWeek} from "@/lib/navigator/signal-check";
import type {IcTable} from "@/lib/research/ic";

// A year of weeks: enough for the 13-week column and a read that stays small on a page.
export const SIGNAL_CHECK_WEEKS = 52;

export type NavigatorSignalView = {since: string | null; weeks: number; table: IcTable | null};

const memo = createDayMemo<NavigatorSignalView>(2);

export const getNavigatorSignalCheck = cache(async (): Promise<NavigatorSignalView> => {
    try {
        await connectToDatabase();
        const docs = (await NavigatorSignalWeek.find({}, {_id: 0, weekKey: 1, date: 1, symbols: 1})
            .sort({date: -1}).limit(SIGNAL_CHECK_WEEKS).lean<SignalWeek[]>()).reverse();
        if (docs.length === 0) return {since: null, weeks: 0, table: null};
        const symbols = [...new Set(docs.flatMap((doc) => doc.symbols.filter((s) => s.eligible).map((s) => s.symbol)))];
        const key = `${docs.at(-1)?.weekKey}:${docs.length}:${await getLatestBarDate(BENCHMARK_SYMBOL)}`;
        return await remember(memo, key, getEasternDateString(), async () => {
            const bars = docs.length > 1 ? await getBarsForSymbols(symbols, {from: docs[0].date}) : new Map();
            return {since: docs[0].date, weeks: docs.length, table: navigatorSignalTable(measureNavigatorSignals({weeks: docs, bars}))};
        });
    } catch (error) {
        console.error('Error reading the Navigator signal check:', error);
        return {since: null, weeks: 0, table: null};
    }
});
