// Server-only data loaders for the dashboard widgets. Never imported by tests:
// every loader reads the database or a market-data feed (scripts/qa covers them).

import {isVisitor} from "@/lib/visitor/visitor";
import {cache} from "react";
import {getPortfoliosForUser} from "@/lib/trading/valuation";
import {getTradeHistory} from "@/lib/trading/ledger";
import {getAccountAnalytics, getComparisonStats} from "@/lib/trading/analytics-store";
import {getCachedWatchlistSymbols} from "@/lib/stocks/watchlist-store";
import {getCachedTopicsOverview, getMergedTopicFeed} from "@/lib/topics/store";
import {getStocksWithData} from "@/lib/stocks/stock-data-store";
import {getNewsFeed} from "@/lib/news/feed-store";
import {NEWS_WIDGET_LIMIT} from "@/lib/news/config";
import {getLeaderboard} from "@/lib/friends/store";
import {getActiveTheses, getBrainGraph, getBrainSystemStatus, getTopEntities, type BrainSystemStatus} from "@/lib/brain/store";
import {getLatestSuggestions, getNavigatorStatus} from "@/lib/navigator/store";
import {getLatestSecondOpinion, type SecondOpinionView} from "@/lib/brain/opinion";
import type {LatestSuggestions} from "@/lib/dashboard/select";
import {pickActiveAccount, type ComparisonStat} from "@/lib/trading/active-account";
import type {DataKey} from "@/lib/dashboard/catalog";
import {getStrategyWidgetRows} from "@/lib/strategies/page-store";
import type {StrategyLeaderboardRow} from "@/lib/strategies/views";
import {getLearnFacts, getOnboardingFacts} from "@/lib/learn/facts-store";
import type {LearnFacts, OnboardingFacts} from "@/lib/learn/facts";
import {getTodaysLesson} from "@/lib/learn/lesson-store";
import {getDailyPuzzleCard, type DailyPuzzleCardView} from "@/lib/games/store";
import {getCulturePicksSummary, getRisingBrands, type CulturePicksSummary} from "@/lib/culture/page-store";
import type {BrandRow} from "@/lib/culture/page-view";
import type {Lesson} from "@/lib/learn/lesson";
import type {BrainEntitySummary} from '@/lib/brain/types';
import type {LeaderboardEntry} from '@/lib/friends/types';
import type {NavigatorStatus} from '@/lib/navigator/types';
import type {MarketNewsArticle} from '@/lib/news/types';
import type {StockWithData} from '@/lib/stocks/types';
import type {MergedTopicArticle, TopicsOverview} from '@/lib/topics/types';
import type {AccountAnalytics, AccountWithPortfolio, PaperTradeRecord} from '@/lib/trading/types';

// Followed strategies first, then the top of the ranking.
const STRATEGY_WIDGET_LIMIT = 5;

export type LoaderCtx = {
    userId: string;
    owner: boolean;                // the app's owner (lib/lab/owner.isLabOwner), from the session
    preferredAccountId?: string;   // ?account= ?? ACTIVE_ACCOUNT_COOKIE
};

const MOVERS_SYMBOL_CAP = 8;   // 3 Finnhub calls per symbol — keep the fan-out bounded
const RECENT_TRADES_LIMIT = 8;
const TOP_ENTITIES_PER_TYPE = 5;
const GRAPH_NODE_LIMIT = 16;
const TOPICS_LATEST_LIMIT = 6;
const BRAND_ATTENTION_LIMIT = 8;

export type DashboardData = Partial<{
    portfolios: AccountWithPortfolio[];
    watchlistSymbols: string[];
    movers: StockWithData[];
    leaderboard: LeaderboardEntry[];
    theses: BrainEntitySummary[];
    suggestions: LatestSuggestions;
    activeAccount: AccountWithPortfolio;
    analytics: AccountAnalytics | null;
    trades: PaperTradeRecord[];
    comparisonStats: Record<string, ComparisonStat>;
    navigatorStatus: NavigatorStatus;
    topEntities: Awaited<ReturnType<typeof getTopEntities>>;
    brainGraph: Awaited<ReturnType<typeof getBrainGraph>>;
    brainStatus: BrainSystemStatus;
    secondOpinion: SecondOpinionView | null;
    news: MarketNewsArticle[];
    strategies: StrategyLeaderboardRow[];
    topicsOverview: TopicsOverview;
    topicsLatest: MergedTopicArticle[];
    onboardingFacts: OnboardingFacts;
    learnFacts: LearnFacts;
    lesson: Lesson;
    dailyPuzzle: DailyPuzzleCardView;
    culturePicks: CulturePicksSummary;
    brandAttention: BrandRow[];
}>;

type Loader<K extends DataKey> = (ctx: LoaderCtx) => Promise<DashboardData[K]>;

// cache() memoises per request by argument identity — pass primitives only.
// getPortfoliosForUser and the watchlist symbols are cached at their source.
const cActive = cache(async (userId: string, preferred: string | undefined) =>
    pickActiveAccount(await getPortfoliosForUser(userId), preferred));
const cAnalytics = cache(async (userId: string, preferred: string | undefined) => {
    const active = await cActive(userId, preferred);
    return active ? getAccountAnalytics(userId, active.account.id) : null;
});
const cLeaderboard = cache((userId: string) => getLeaderboard(userId));
const cTheses = cache(() => getActiveTheses());
const cSuggestions = cache((userId: string) => getLatestSuggestions(userId));

// Each loader fetches its own dependencies through the cached wrappers, so any
// subset can run in one Promise.all without double-fetching.
export const LOADERS: {[K in DataKey]: Loader<K>} = {
    portfolios: ({userId}) => getPortfoliosForUser(userId),
    watchlistSymbols: ({userId}) => getCachedWatchlistSymbols(userId),
    movers: async ({userId}) => getStocksWithData((await getCachedWatchlistSymbols(userId)).slice(0, MOVERS_SYMBOL_CAP)),
    // The user's feed (Google News top stories by default); the watchlist only joins in
    // when the preference asks for it, through the same per-request cache.
    news: async ({userId}) => (await getNewsFeed(userId, {limit: NEWS_WIDGET_LIMIT})).articles,
    leaderboard: ({userId}) => cLeaderboard(userId),
    theses: () => cTheses(),
    suggestions: ({userId}) => cSuggestions(userId),
    activeAccount: ({userId, preferredAccountId}) => cActive(userId, preferredAccountId),
    analytics: ({userId, preferredAccountId}) => cAnalytics(userId, preferredAccountId),
    trades: async ({userId, preferredAccountId}) => {
        const active = await cActive(userId, preferredAccountId);
        return active ? getTradeHistory(userId, active.account.id, RECENT_TRADES_LIMIT) : [];
    },
    comparisonStats: async ({userId}) => {
        const all = await getPortfoliosForUser(userId);
        return getComparisonStats(userId, Object.fromEntries(all.map((x) => [x.account.id, x.summary.totalValue])));
    },
    navigatorStatus: ({userId}) => getNavigatorStatus(userId),
    topEntities: () => getTopEntities(TOP_ENTITIES_PER_TYPE),
    brainGraph: () => getBrainGraph(GRAPH_NODE_LIMIT),
    // The jobs' own messages are the owner's to read (lib/visitor/redact.ts).
    brainStatus: async ({userId}) => {
        const status = await getBrainSystemStatus();
        return isVisitor(userId) ? {...status, jobs: []} : status;
    },
    strategies: ({userId}) => getStrategyWidgetRows(userId, STRATEGY_WIDGET_LIMIT),
    secondOpinion: ({userId}) => getLatestSecondOpinion(userId),
    topicsOverview: ({userId}) => getCachedTopicsOverview(userId),
    topicsLatest: ({userId}) => getMergedTopicFeed(userId, {limit: TOPICS_LATEST_LIMIT}),
    // cache()-shared with the page, which reads it for widget availability: the checklist costs no read.
    onboardingFacts: ({userId, owner}) => getOnboardingFacts(userId, owner),
    // The onboarding half is the same cached read; the lesson reads are Today's lesson's alone.
    learnFacts: ({userId, owner}) => getLearnFacts(userId, owner),
    // Lazy: awaited under Suspense only when no moment wins (components/dashboard/widgets/registry.tsx).
    lesson: ({userId}) => getTodaysLesson(userId),
    // Lazy: today's puzzle row and the solved days, two indexed reads.
    dailyPuzzle: ({userId}) => getDailyPuzzleCard(userId),
    // Global reads — the culture brain and its accounts belong to no reader — plus the reader's
    // own enrolled accounts on the pickers tile.
    culturePicks: ({userId}) => getCulturePicksSummary(userId),
    brandAttention: () => getRisingBrands(BRAND_ATTENTION_LIMIT),
};

type LoadedDashboard = {data: DashboardData; failed: Set<DataKey>};

// One parallel pass over the eager keys. A failing loader never rejects the
// page: it lands in `failed` and only its widgets render an error state.
export const loadDashboardData = async (keys: readonly DataKey[], ctx: LoaderCtx): Promise<LoadedDashboard> => {
    const failed = new Set<DataKey>();
    const entries = await Promise.all(keys.map(async (key) => {
        try {
            const value = await LOADERS[key](ctx);
            return [key, value] as const;
        } catch (error) {
            console.error(`Dashboard loader "${key}" failed:`, error);
            failed.add(key);
            return [key, undefined] as const;
        }
    }));
    return {data: Object.fromEntries(entries) as DashboardData, failed};
};
