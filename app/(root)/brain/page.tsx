import type {Metadata} from "next";
import {requireOwner} from "@/lib/auth/session";
import {getActiveTheses, getBrainGraph, getBrainSystemStatus, getEntityEvidence, getSinceThesis, getTopEntities} from "@/lib/brain/store";
import {glossNavigatorReasons} from "@/lib/learn/reasons";
import type {SuggestionSetView} from "@/lib/navigator/store";
import {getLatestSecondOpinion, isSecondOpinionConfigured} from "@/lib/brain/opinion";
import {getLatestSuggestions, getNavigatorStatus} from "@/lib/navigator/store";
import {getTopicsForUser} from "@/lib/topics/store";
import {getPortfoliosForUser} from "@/lib/trading/valuation";
import {toApplyAccounts} from "@/lib/trading/active-account";
import ActiveTheses from "@/components/brain/ActiveTheses";
import BrainLegend from "@/components/brain/BrainLegend";
import BrainGraph from "@/components/brain/BrainGraph";
import EvidenceList from "@/components/brain/EvidenceList";
import NarrativeLeaderboard from "@/components/brain/NarrativeLeaderboard";
import NavigatorCard from "@/components/navigator/NavigatorCard";
import SecondOpinionCard from "@/components/brain/SecondOpinionCard";
import SuggestionPanel from "@/components/navigator/SuggestionPanel";
import NavigatorSignalCheck from "@/components/navigator/NavigatorSignalCheck";
import {getNavigatorSignalCheck} from "@/lib/navigator/signal-store";
import SystemStatus from "@/components/jobs/SystemStatus";
import LimitsPanel from "@/components/limits/LimitsPanel";
import {getLimitsView} from "@/lib/limits/store";
import {isVisitor} from "@/lib/visitor/visitor";
import {viewsFor} from "@/lib/visitor/redact";
import Panel from "@/components/primitives/Panel";
import PageTitle from "@/components/primitives/PageTitle";
import SectionHeading from "@/components/primitives/SectionHeading";
import Tabs from "@/components/primitives/Tabs";
import {BRAIN_COPY} from "@/lib/learn/copy/brain";

// The browser tab's title; app/layout.tsx appends the app's name.
export const metadata: Metadata = {title: "News Brain"};

// Each decision's reasons decoded here, on the server, so the client panel renders clauses
// without bundling the grammar.
const withGloss = (set: SuggestionSetView | null) => set && {
    ...set,
    items: set.items.map((item) => ({...item, gloss: glossNavigatorReasons(item.reasons)})),
};

// The page was seven purposes stacked on one scroll, with job schedules above the first
// narrative. It is three views now, one at a time in the URL, and each reads only its own data:
//   narratives — what the news is paying attention to (theses, the graph, evidence, the board)
//   navigator  — what the AI did about it (enrolment, the week's decisions, the second opinion)
//   system     — whether the machinery ran (pipeline counters, every job's last stamp)
const VIEW_IDS = ['narratives', 'navigator', 'system'] as const;
type ViewId = (typeof VIEW_IDS)[number];
const isView = (value: unknown): value is ViewId => typeof value === 'string' && (VIEW_IDS as readonly string[]).includes(value);

const tabsOf = (views: readonly ViewId[]) => views.map((id) => ({id, label: BRAIN_COPY.views[id], href: id === 'narratives' ? '/brain' : `/brain?view=${id}`}));

type BrainPageProps = {
    searchParams: Promise<{entity?: string; view?: string}>;
};

const NarrativesView = async ({userId, entity}: {userId: string; entity?: string}) => {
    const [theses, topEntities, graph, topics] = await Promise.all([
        getActiveTheses(),
        getTopEntities(),
        getBrainGraph(),
        getTopicsForUser(userId),
    ]);
    // Lets a narrative row show "following" when a topic of the same name exists.
    const followedByName = Object.fromEntries(topics.map((t) => [t.name.toLowerCase(), {id: t.id, slug: t.slug}]));
    // A second read that waits on the theses: "since thesis" needs their keys and dates.
    const [evidence, sinceThesis] = await Promise.all([
        entity ? getEntityEvidence(entity) : null,
        getSinceThesis(theses),
    ]);

    return (
        <>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {/* Active theses — the centerpiece */}
                <Panel>
                    <SectionHeading>
                        Active Theses
                    </SectionHeading>
                    <ActiveTheses theses={theses} followedByName={followedByName} sinceThesis={sinceThesis} definitions />
                </Panel>

                <Panel>
                    <SectionHeading>
                        Knowledge Graph
                    </SectionHeading>
                    <BrainGraph nodes={graph.nodes} edges={graph.edges} />
                </Panel>
            </div>

            {/* Evidence drill-down for ?entity= */}
            {entity && evidence && (
                <Panel id="evidence">
                    <SectionHeading>
                        Evidence
                    </SectionHeading>
                    <EvidenceList entityKey={entity} items={evidence} />
                </Panel>
            )}

            <Panel>
                <SectionHeading>
                    Narrative Leaderboard
                </SectionHeading>
                <NarrativeLeaderboard entities={topEntities} followedByName={followedByName} />
            </Panel>
        </>
    );
};

const NavigatorView = async ({userId}: {userId: string}) => {
    const [navigatorStatus, suggestions, portfolios, secondOpinion, signalCheck] = await Promise.all([
        getNavigatorStatus(userId),
        getLatestSuggestions(userId),
        getPortfoliosForUser(userId),
        getLatestSecondOpinion(userId),
        getNavigatorSignalCheck(),
    ]);

    return (
        <>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <NavigatorCard status={navigatorStatus} />
                <Panel>
                    <SectionHeading>
                        Weekly Decisions
                    </SectionHeading>
                    <SuggestionPanel userSet={withGloss(suggestions.user)} globalSet={withGloss(suggestions.global)} accounts={toApplyAccounts(portfolios)} />
                </Panel>
            </div>

            {/* Claude's critique of the brain's current picture. Each reader's own, asked for with their
                own press, so a visitor (lib/visitor/visitor.ts) has none to read and nothing to ask. */}
            {!isVisitor(userId) && <SecondOpinionCard configured={isSecondOpinionConfigured()} opinion={secondOpinion} />}

            {/* Each term against what followed (research log R1) */}
            <NavigatorSignalCheck view={signalCheck} />
        </>
    );
};

// Is the machinery actually running?
// Whether the jobs ran, then whether anything they call refused them (the limits tracker).
const SystemView = async () => {
    const [status, limits] = await Promise.all([getBrainSystemStatus(), getLimitsView()]);
    return (
        <>
            <SystemStatus status={status} />
            <LimitsPanel rows={limits} />
        </>
    );
};

const BrainPage = async ({searchParams}: BrainPageProps) => {
    // The owner's, and a visitor's to look at (lib/lab/owner.ts): any other account is sent Home.
    const {id: userId} = await requireOwner();

    const {entity, view: viewParam} = await searchParams;
    // An evidence link (?entity=) always means the narratives view, whatever else the URL says.
    // Whether the jobs ran is the owner's to see, with the jobs' own words (lib/visitor/redact.ts).
    const views = viewsFor(VIEW_IDS, userId);
    const view: ViewId = !entity && isView(viewParam) && views.includes(viewParam) ? viewParam : 'narratives';

    return (
        <div className="space-y-4">
            <PageTitle
                title="News Brain"
                subtitle={BRAIN_COPY.pageSubtitle}
            />
            <Tabs tabs={tabsOf(views)} active={view} label="News Brain views"/>

            {view === 'narratives' && <NarrativesView userId={userId} entity={entity}/>}
            {view === 'navigator' && <NavigatorView userId={userId}/>}
            {view === 'system' && <SystemView/>}

            {/* How the weights and the scores are made: reference for every view, collapsed. */}
            <BrainLegend />
        </div>
    );
};

export default BrainPage;
