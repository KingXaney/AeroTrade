'use server';

// The market-data reads client components call: the ⌘K search and the order ticket. Thin
// wrappers — server code imports lib/prices/finnhub.ts and lib/prices/quote-store.ts directly.
// They take no user id, so they read nothing of anyone's.

import {getCurrentUserId} from "@/lib/auth/session";
import {searchQuery, withinSearchLimit} from "@/lib/prices/action-limits";
import {findStocks as fetchStocks} from "@/lib/prices/finnhub";
import {getSheetQuote} from "@/lib/prices/quote-store";
import {takeRateLimit} from "@/lib/rate-limit";
import {isVisiting} from "@/lib/visitor/cookie";
import {searchVisitorStocks, visitorMayOpenStock} from "@/lib/visitor/redact";
import type {QuoteData} from '@/lib/prices/types';
import type {Stock} from '@/lib/stocks/types';

// The stock search behind ⌘K, /watchlist's add dialog and the ticket's symbol field — every one
// of them inside the signed-in shell. Each new query is a Finnhub call on the plan's one shared
// minute, so it is the signed-in reader's alone, for a query short enough to be a name
// (lib/prices/action-limits.ts searchQuery, read before anything is spent), and counted per
// reader, by the minute and by the hour. Nothing typed is the popular list, which asks Finnhub
// nothing and is not counted.
//
// It answers the stocks found — none is [] — or null when the search did not answer: no session,
// the reader's count spent, or Finnhub gave nothing back. The boxes tell the two apart
// (lib/shell/palette.ts): "no stocks found" is said only of a search that looked.
export const searchStocks = async (query?: string): Promise<Stock[] | null> => {
    const asked = searchQuery(query);
    if (asked === null) return [];
    const userId = await getCurrentUserId();
    // A visitor (lib/visitor/visitor.ts) searches the popular list: no account, no call to count.
    if (!userId) return await isVisiting() ? searchVisitorStocks(asked) : null;
    if (asked && !(await withinSearchLimit(userId, takeRateLimit))) return null;
    return fetchStocks(asked);
};

// The ticket's "Last Price": the quote sheet's price for this window — the one the page's
// positions are valued at — as Finnhub's `c` and `dp`. No price is exactly {} (the order then
// fills, or refuses, at the quote executeOrder asks for itself). A read of the sheet may ask
// Finnhub and store a row, so it is the signed-in reader's alone, and only for something shaped
// like a ticker (lib/prices/quotes.normalizeSymbols): every export here is a public endpoint.
export const getQuote = async (symbol: string): Promise<QuoteData> => {
    if (typeof symbol !== 'string') return {};
    // A visitor has the price of the stocks the app already follows, off the sheet everyone shares.
    if (!(await getCurrentUserId()) && !(visitorMayOpenStock(symbol) && await isVisiting())) return {};
    const quote = await getSheetQuote(symbol, {wait: 'current'});
    if (!quote) return {};
    return typeof quote.changePercent === 'number' ? {c: quote.price, dp: quote.changePercent} : {c: quote.price};
};
