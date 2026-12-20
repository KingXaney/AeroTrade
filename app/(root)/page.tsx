import type {Metadata} from "next";
import {cache, Suspense} from "react";
import Link from "next/link";
import {redirect} from "next/navigation";
import {getReader} from "@/lib/auth/session";
import {getHomeView} from "@/lib/home/page-store";
import {seesOwnerParts} from "@/lib/lab/owner";
import {getMomentumSurface} from "@/lib/landing/surface-store";
import {getLearnFacts} from "@/lib/learn/facts-store";
import {getTodaysLesson} from "@/lib/learn/lesson-store";
import {deriveMoments} from "@/lib/learn/moments";
import {HOME_COPY} from "@/lib/learn/copy/home";
import {LOOK_COPY} from "@/lib/learn/copy/look";
import {isVisitor} from "@/lib/visitor/visitor";
import {NEWS_COPY} from "@/lib/learn/copy/news";
import {TERRAIN_COPY, TERRAIN_TERMS} from "@/lib/learn/copy/terrain";
import {pokerNightEnabled} from "@/lib/poker-night/env";
import {homeChipOf} from "@/lib/poker-night/lobby";
import {getHomePokerNight} from "@/lib/poker-night/lobby-store";
import MomentumTerrain from "@/components/landing/MomentumTerrain";
import WhatTheseMean from "@/components/learn/WhatTheseMean";
import MarketStatus from "@/components/stocks/MarketStatus";
import VisitorTour from "@/components/visitor/VisitorTour";
import StreakChip from "@/components/games/StreakChip";
import HomeAccounts from "@/components/home/HomeAccounts";
import HomePokerNight from "@/components/home/HomePokerNight";
import PokerNightChip from "@/components/home/PokerNightChip";
import TopicsOverview from "@/components/dashboard/widgets/topics/TopicsOverview";
import TopicBriefsList from "@/components/dashboard/widgets/topics/TopicBriefsList";
import TopicsWidgetEmpty from "@/components/dashboard/widgets/topics/TopicsWidgetEmpty";
import GettingStarted from "@/components/dashboard/widgets/learn/GettingStarted";
import TodaysLesson from "@/components/dashboard/widgets/learn/TodaysLesson";
import WidgetSkeleton from "@/components/primitives/Skeleton";
import MicroLabel from "@/components/primitives/MicroLabel";
import RowCard from "@/components/primitives/RowCard";
import PageTitle from "@/components/primitives/PageTitle";
import Panel, {panelPad} from "@/components/primitives/Panel";
import SectionHeading from "@/components/primitives/SectionHeading";
import {actionButton} from "@/components/primitives/ActionButton";
import {cn} from "@/lib/utils";

// The browser tab's title; app/layout.tsx appends the app's name.
export const metadata: Metadata = {title: "Home"};

// Home shows the briefing's first points; the news page has all of them.
const HOME_BRIEFING_POINTS = 3;

type HomeProps = {
    searchParams: Promise<{customize?: string}>;
};

// Read under Suspense, so the page paints before the lesson: a first from the account wins and
// never reads the day's concept at all (as on the dashboard widget).
const LessonAsync = async ({userId, owner}: {userId: string; owner: boolean}) => {
    const facts = await getLearnFacts(userId, owner);
    const moment = deriveMoments(facts, facts.today)[0];
    if (moment) return <TodaysLesson moment={moment}/>;
    return <TodaysLesson lesson={await getTodaysLesson(userId)}/>;
};

// Poker night's tables, streamed after the page paints: the ones the reader holds a seat at or
// hosts, then friends' open ones (lib/poker-night/lobby-store.getHomePokerNight), drawn only when
// there is a row — a box with nothing to say is not drawn, and the chip in the title is the way in
// that is always there. Declared here, not under components/: poker night's server guard keeps its
// stores out of every component. One read per request (React's cache) for the chip and the panel; a
// failed read draws nothing — the chip stays the lobby's — and never takes Home down.
const readHomePokerNight = cache((userId: string) => getHomePokerNight(userId).catch((error: unknown) => {
    console.error('Home poker night failed:', error instanceof Error ? error.message : String(error));
    return null;
}));

const PokerNightAsync = async ({userId}: {userId: string}) => {
    const view = await readHomePokerNight(userId);
    return view ? <HomePokerNight view={view}/> : null;
};

// The chip at the top: the lobby's until the read lands, then — while the reader holds a seat — the
// way straight back to that table (lib/poker-night/lobby.homeChipOf), so a reader who closed the
// table's tab is one tap from it, not two screens.
const PokerNightChipAsync = async ({userId}: {userId: string}) => (
    <PokerNightChip rejoin={homeChipOf(await readHomePokerNight(userId))}/>
);

// Home: who you are and where the market is; what you own beside one thing to look at next; the
// year's momentum terrain; what changed in what you follow; the first week or a lesson; and, when
// there is one, a poker night table to go back to. The reader's own figures come first. Nothing
// here is a setting. The widget grid this page used to be is /dashboard.
//
// The terrain is the landing page's (components/landing/MomentumTerrain) drawn as a strip, read
// here on the server through the same store, so its section exists only when there is a surface to
// draw and the client draws it at once; its Expand button swaps the strip for the full panel in
// place. The definitions beneath it keep their Ask links, since the chat is mounted.
const Home = async ({searchParams}: HomeProps) => {
    const user = await getReader();
    if (!user) redirect('/sign-in');
    // Old links to the dashboard's edit mode (/?customize=1) keep working.
    if ((await searchParams).customize === '1') redirect('/dashboard?customize=1');

    const owner = seesOwnerParts(user);
    const visitor = isVisitor(user.id);
    const [view, terrain] = await Promise.all([getHomeView(user.id, owner), getMomentumSurface()]);
    const {step} = view;
    // The box beside the topics: the market briefing, else the topics' own briefs, else the
    // Today's lesson, with the glossary a link away.
    const hasBriefing = view.briefing !== null || view.hasBriefs;
    // With the kill switch on, poker night is neither a chip nor a panel.
    const pokerNight = pokerNightEnabled();

    return (
        <div className="space-y-4" data-home>
            <PageTitle
                title={visitor ? LOOK_COPY.greeting : HOME_COPY.greeting(user.name)}
                subtitle={HOME_COPY.subtitle}
                actions={(
                    <div className="flex flex-wrap items-center gap-3">
                        <StreakChip {...view.streak} href={owner ? '/learn' : '/games'}/>
                        {pokerNight && (
                            <Suspense fallback={<PokerNightChip/>}>
                                <PokerNightChipAsync userId={user.id}/>
                            </Suspense>
                        )}
                        <MarketStatus status={view.market}/>
                    </div>
                )}
            />

            {/* The reader's accounts are the page's headline panel: a band of light crosses it as it
                arrives (Panel's sheen, one per view). */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Panel id="home-accounts" aria-labelledby="home-accounts-heading" sheen>
                    {/* A panel's header row (its heading, a link or a count) sits as far above the
                        body as a SectionHeading alone does (its md spacing), in every box here. */}
                    <div className="mb-3 flex items-center justify-between gap-3">
                        <SectionHeading id="home-accounts-heading" spacing="none">{HOME_COPY.accountsHeading}</SectionHeading>
                        <Link href="/portfolio" className="label-type text-xs text-brand hover:underline">{HOME_COPY.portfolioLink} →</Link>
                    </div>
                    <HomeAccounts accounts={view.accounts}/>
                </Panel>

                {visitor ? (
                    <Panel id="home-tour" aria-labelledby="home-tour-heading">
                        <SectionHeading id="home-tour-heading">{LOOK_COPY.tourHeading}</SectionHeading>
                        <VisitorTour/>
                    </Panel>
                ) : (
                    <Panel id="home-next-step" aria-labelledby="home-step-heading" className="flex flex-col">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <SectionHeading id="home-step-heading" spacing="none">{HOME_COPY.nextStepHeading}</SectionHeading>
                            {step.progress && <MicroLabel>{step.progress}</MicroLabel>}
                        </div>
                        <h3 className="font-heading text-xl font-semibold text-fg">{step.title}</h3>
                        <p className="mt-2 text-sm leading-relaxed text-fg-soft">{step.body}</p>
                        <div className="mt-auto pt-4">
                            <Link href={step.href} className={actionButton({size: 'md'})} data-home-step>{step.cta}</Link>
                        </div>
                    </Panel>
                )}
            </div>

            {/* A strip under the reader's own figures, frameless like the landing hero: the canvas is
                transparent, so the surface sits on the page's own background rather than in a
                panel's lighter box. It is inset as a panel's content is — a default Panel's padding
                and its 1px border, unseen — so its heading, controls and reading start where the
                panels' above and below it do. The heading shares its line with the strip's Expand
                button. */}
            {terrain && (
                <section id="home-terrain" aria-labelledby="home-terrain-heading" data-home-terrain
                         className={cn(panelPad(5), 'border-x border-transparent py-0')}>
                    <MomentumTerrain
                        initial={terrain}
                        eyebrow={false}
                        size="strip"
                        heading={<SectionHeading id="home-terrain-heading" spacing="none">{TERRAIN_COPY.eyebrow}</SectionHeading>}
                    >
                        <WhatTheseMean keys={TERRAIN_TERMS}>
                            <p className="text-xs leading-relaxed text-fg-muted" data-terrain-method>{TERRAIN_COPY.method}</p>
                        </WhatTheseMean>
                    </MomentumTerrain>
                </section>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Panel id="home-topics" aria-labelledby="home-topics-heading">
                    <SectionHeading id="home-topics-heading">{HOME_COPY.topicsHeading}</SectionHeading>
                    {view.topics.topics.length > 0 ? <TopicsOverview overview={view.topics} span={6}/> : <TopicsWidgetEmpty/>}
                </Panel>

                {/* A box with nothing to say is not shown: until there is a briefing, today's lesson
                    takes this place beside the topics. */}
                {view.briefing ? (
                    <Panel id="home-briefing" aria-labelledby="home-briefing-heading">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <SectionHeading id="home-briefing-heading" spacing="none">{HOME_COPY.briefingHeading}</SectionHeading>
                            <Link href="/news" className="label-type text-xs text-brand hover:underline">{HOME_COPY.newsLink} →</Link>
                        </div>
                        {/* Model output: text nodes only, under the caveat every summary carries. */}
                        {view.briefing.headline && <p className="mb-3 font-heading text-base font-semibold leading-snug text-fg">{view.briefing.headline}</p>}
                        <ul className="space-y-2">
                            {view.briefing.bullets.slice(0, HOME_BRIEFING_POINTS).map((bullet) => (
                                <RowCard as="li" key={bullet.text} tone="brand" className="text-sm leading-relaxed text-fg">
                                    {bullet.text}
                                    <span className="mt-1 block font-mono text-[11px] text-fg-muted">{bullet.sources.map((s) => s.source).filter(Boolean).join(' · ')}</span>
                                </RowCard>
                            ))}
                        </ul>
                        <MicroLabel as="p" className="mt-3">
                            {NEWS_COPY.briefingCaveat(view.briefing.date)}
                            {view.briefing.bullets.length > HOME_BRIEFING_POINTS ? ` · ${HOME_COPY.morePoints(view.briefing.bullets.length - HOME_BRIEFING_POINTS)}` : ''}
                        </MicroLabel>
                    </Panel>
                ) : view.hasBriefs ? (
                    <Panel id="home-briefing" aria-labelledby="home-briefing-heading">
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <SectionHeading id="home-briefing-heading" spacing="none">{HOME_COPY.briefingHeading}</SectionHeading>
                            <Link href="/news" className="label-type text-xs text-brand hover:underline">{HOME_COPY.newsLink} →</Link>
                        </div>
                        <p className="mb-3 text-xs text-fg-muted">{HOME_COPY.briefingNote}</p>
                        <TopicBriefsList overview={view.topics}/>
                    </Panel>
                ) : (
                    <Panel id="home-learn" aria-labelledby="home-learn-heading">
                        <LearnBox userId={user.id} owner={owner}/>
                    </Panel>
                )}
            </div>

            {view.missions ? (
                <Panel id="home-first-week" aria-labelledby="home-first-week-heading">
                    <SectionHeading id="home-first-week-heading">{HOME_COPY.firstWeekHeading}</SectionHeading>
                    <GettingStarted missions={view.missions}/>
                </Panel>
            ) : hasBriefing && (
                <Panel id="home-learn" aria-labelledby="home-learn-heading">
                    <LearnBox userId={user.id} owner={owner}/>
                </Panel>
            )}

            {pokerNight && (
                <Suspense fallback={null}>
                    <PokerNightAsync userId={user.id}/>
                </Suspense>
            )}
        </div>
    );
};

const LearnBox = ({userId, owner}: {userId: string; owner: boolean}) => (
    <>
        <div className="mb-3 flex items-center justify-between gap-3">
            <SectionHeading id="home-learn-heading" spacing="none">{HOME_COPY.learnHeading}</SectionHeading>
            <Link href="/glossary" className="label-type text-xs text-brand hover:underline">{HOME_COPY.learnLink} →</Link>
        </div>
        <Suspense fallback={<WidgetSkeleton height={160} rows={3}/>}>
            <LessonAsync userId={userId} owner={owner}/>
        </Suspense>
    </>
);

export default Home;
