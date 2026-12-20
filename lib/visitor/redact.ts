// What a visitor (lib/visitor/visitor.ts) is not sent. Anyone on the internet is a visitor, so the
// pages that tell the owner how the machinery is doing — the jobs' own messages, the providers'
// refusals, the private services behind the trading desk — are left out of what they are drawn, on
// the server, before anything reaches their browser. Pure, so each rule is tested; hiding a thing
// in a component would still have sent it.

import type {LiveAnswer, LiveView} from "@/lib/agent-world/types";
import type {StrategiesSystemStatus} from "@/lib/strategies/page-store";
import {ALL_STRATEGY_SYMBOLS} from "@/lib/strategies/universe";
import {POPULAR_STOCK_SYMBOLS} from "@/lib/stocks/popular";
import type {Stock} from "@/lib/stocks/types";
import {popularStocks} from "@/lib/stocks/watchlist-add";
import {isVisitor} from "@/lib/visitor/visitor";

// Views about the machinery, not the feature: job messages and limits (the brains' System, the desk's
// Data) and the owner's Paperclip company, read live from it with the owner's key.
const OPERATOR_VIEWS: ReadonlySet<string> = new Set(['system', 'company', 'data']);

export const viewsFor = <T extends string>(views: readonly T[], userId: string): T[] =>
    isVisitor(userId) ? views.filter((view) => !OPERATOR_VIEWS.has(view)) : [...views];

// A desk's session without its private services' words: the company issue it is mirrored to, what a
// provider refused with, what the service said of itself. What the agents wrote stays.
export const visitorLive = <T extends LiveAnswer | LiveView>(live: T): T => {
    if (!('session' in live) || live.session === null) return live;
    return {
        ...live,
        session: {
            ...live.session,
            limits: [],
            note: null,
            service: live.session.service && {...live.session.service, message: ''},
            paperclip: {issueId: null, identifier: null, url: null, mirrored: null, note: null},
        },
        runs: live.runs.map((run) => ({
            ...run,
            failure: run.failure && {...run.failure, message: ''},
            toolResults: run.toolResults.map((result) => ({...result, attempts: result.attempts.map((attempt) => ({...attempt, error: null}))})),
        })),
    };
};

// The strategies' strip: the dates stay, the job's stamp and the rules' errors go.
export const visitorStrategies = (status: StrategiesSystemStatus): StrategiesSystemStatus => ({...status, job: null, errors: []});

// The stocks a visitor may open: those the app already follows. A stock's page asks a data provider
// about its symbol on an allowance every account shares, so a stranger's own symbol is not asked.
const VISITOR_STOCKS: ReadonlySet<string> = new Set([...ALL_STRATEGY_SYMBOLS, ...POPULAR_STOCK_SYMBOLS]);
export const visitorMayOpenStock = (symbol: string): boolean => VISITOR_STOCKS.has(symbol.trim().toUpperCase());

// Their search: the popular list by ticker or name, compared as plain text (invariant 2).
export const searchVisitorStocks = (query: string): Stock[] => {
    const wanted = query.trim().toLowerCase();
    return popularStocks().filter((stock) => stock.symbol.toLowerCase().startsWith(wanted) || stock.name.toLowerCase().includes(wanted));
};
