// Every sentence on the public landing page (app/(marketing)/welcome/page.tsx) and beside the
// sign-in form (components/auth/AuthShell.tsx). It describes what the app does and promises
// nothing about money: the test holds each line to the 'copy' tier of lib/learn/banned.ts.
//
// LANDING_COPY describes only what every account can open. The strategies, both brains (the AI
// Navigator among them), the trading agent world and the lab are the owner's alone
// (lib/lab/owner.ts), so no line of it names them: the front door never offers a page a new account
// will not have. LANDING_INSIDE is the other half: what "Take a look" opens, which is everything
// (lib/visitor/visitor.ts), and it says which parts are only there.
//
// Every number is read from the constant the app itself uses, so the page cannot claim six
// topics after a seventh is added, and nothing here is a testimonial, a user count or a
// return figure — there is none to quote.

import {LOOK_COPY} from "@/lib/learn/copy/look";
import {glossaryKeysFor} from "@/lib/learn/where";
import {PALETTE_IDS} from "@/lib/theme/palettes";
import {DEFAULT_TOPIC_NAMES} from "@/lib/topics/starters";
import {PAPER_STARTING_BALANCE} from "@/lib/trading/starting-balance";

const dollars = (amount: number): string => `$${amount.toLocaleString('en-US')}`;

// The glossary as an account that is not the owner's sees it: the page reads no session, so it
// counts the terms /glossary renders for anyone.
const GLOSSARY_TERMS = glossaryKeysFor({owner: false}).length;

export type LandingPillar = {
    id: 'news' | 'learn' | 'practise';
    icon: string;       // Material Symbols name
    title: string;
    points: readonly string[];
};

export const LANDING_COPY = {
    metaTitle: 'AeroTrade — keep up with the markets, and learn how they work',
    // The landing page's description, and — through app/layout.tsx — every other page's that
    // sets none of its own: the sign-in and sign-up pages are public too, so the app is described
    // once, here, by what every account can open.
    metaDescription: `Follow finance and technology news by topic, learn what the numbers mean, and practise with ${dollars(PAPER_STARTING_BALANCE)} of paper money. No real money is involved.`,

    signIn: 'Sign in',
    signUp: 'Create a free account',
    look: LOOK_COPY.button,
    lookNote: 'No sign-up. It opens the whole app on a sample account.',

    eyebrow: 'News, lessons and paper trading in one place',
    title: 'Markets move fast. Keep up, and learn how they work.',
    subtitle: `AeroTrade reads the day's finance and technology news for you, explains what every number means, and gives you ${dollars(PAPER_STARTING_BALANCE)} of paper money to practise with. No real money is involved.`,

    pillarsHeading: 'What a free account gives you',
    pillars: [
        {
            id: 'news',
            icon: 'feed',
            title: 'Keep up with what is changing',
            points: [
                `A new account starts with ${DEFAULT_TOPIC_NAMES.length} topics, among them ${DEFAULT_TOPIC_NAMES.slice(0, 3).join(', ')}.`,
                'Scheduled jobs read finance news, feeds and company filings each day, and one briefing each morning sums up the main stories, every point linked to its sources.',
                'A daily email covers the market, your topics and one lesson.',
            ],
        },
        {
            id: 'learn',
            icon: 'school',
            title: 'Learn how the market works',
            points: [
                'One short lesson each day, drawn from that day\'s news and trades.',
                `One glossary of ${GLOSSARY_TERMS} terms, each defined in plain words beside the number it explains.`,
                'A quant puzzle every day, games to practise on, and a poker night for play chips that friends join by link.',
            ],
        },
        {
            id: 'practise',
            icon: 'candlestick_chart',
            title: 'Practise with paper money',
            points: [
                'Every paper account is measured against the S&P 500, dividends included, from its own first day.',
                'Cash earns interest at the Treasury bill rate, and each holding is paid its real dividends.',
                'Compare accounts with friends on a leaderboard.',
            ],
        },
    ] as const satisfies readonly LandingPillar[],

    stepsHeading: 'How it starts',
    steps: [
        {title: 'Create an account', body: 'A name, an email and a password. A paper account and a first set of topics are ready when you arrive.'},
        {title: 'Follow topics and place a paper trade', body: 'The first-week list shows where each thing is, with a one-minute lesson behind every step.'},
        {title: 'Read what changed each day', body: 'Home shows your accounts, what moved in your topics and one thing to look at next.'},
    ] as const,


    themesHeading: 'Make it look like yours',
    themesBody: `${PALETTE_IDS.length} colour palettes, saved to your account. Try one here.`,
    // The group of palette buttons (components/landing/ThemeDemo), for a screen reader.
    themesGroup: 'Preview a palette',

    closingTitle: 'See it for yourself',
    closingBody: 'Look around first, or start with paper money of your own. Nothing here uses real money.',

    disclaimer: 'AeroTrade is for learning. It describes markets and never gives financial advice. Paper accounts hold no real money.',
    credit: 'Built by Xinnan Huang',
    source: 'Source code on GitHub',
    sourceHref: 'https://github.com/KingXaney/AeroTrade',
} as const;

// The screens on the front page: each a picture of the real app on the sample account
// (scripts/qa/look-shots.mjs takes them), and a link that opens that page (lib/visitor/door.ts).
export type InsideCard = {href: string; image: string; title: string; body: string; alt: string};

export const LANDING_INSIDE = {
    heading: 'What is inside',
    body: 'Real screens, real market data, and a sample account. Press one to open it.',
    // Said once, under the cards: which of them a free account does not have.
    note: 'Strategies, the agents\u2019 office, the lab, and the brains that read the news and what people buy run on the owner\u2019s account. A look around shows them all; a free account has the rest.',
    lead: [
        {
            href: '/portfolio', image: '/assets/landing/portfolio.webp', title: 'A portfolio that explains itself',
            body: 'Holdings, interest and dividends, measured against the S&P 500 from the first day. Every figure has its definition beside it.',
            alt: 'The portfolio page: account value, total return, two accounts compared, and a chart against the S&P 500.',
        },
    ],
    cards: [
        {
            href: '/strategies', image: '/assets/landing/strategies.webp', title: 'Eight trading strategies',
            body: 'Published rules, each trading its own paper account every weekday, with the reason for every order.',
            alt: 'A strategy\u2019s signal board: each stock it watches, its reading, and what the rule does with it.',
        },
        {
            href: '/trade', image: '/assets/landing/trade.webp', title: 'A trade desk',
            body: 'Charts, a market scan, and an order ticket that shows what an order costs before it is placed.',
            alt: 'The trade desk: a ticker tape, a price chart and the paper order ticket.',
        },
        {
            href: '/agent-world/office', image: '/assets/landing/office.webp', title: 'A trading desk of AI agents',
            body: 'Analysts, researchers and a risk desk argue over a trade, drawn as a 3D office.',
            alt: 'The agents\u2019 office: a 3D floor with a desk for each AI agent.',
        },
        {
            href: '/poker', image: '/assets/landing/poker.webp', title: 'A poker solver',
            body: 'Equity, push or fold and river play at equilibrium, worked out in your browser.',
            alt: 'The poker solver: two grids of starting hands and the share of the pot each takes.',
        },
        {
            href: '/learn', image: '/assets/landing/lab.webp', title: 'A study lab',
            body: 'Short units in machine learning and quantitative finance, with quizzes and review cards.',
            alt: 'The lab: today\u2019s list, a streak, and today\u2019s unit.',
        },
        {
            href: '/topics', image: '/assets/landing/topics.webp', title: 'News by topic',
            body: 'Follow any subject and its headlines arrive from every source the app reads.',
            alt: 'The topics page: followed topics beside their newest headlines.',
        },
    ],
} as const satisfies {heading: string; body: string; note: string; lead: readonly InsideCard[]; cards: readonly InsideCard[]};
