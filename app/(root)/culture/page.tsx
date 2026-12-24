import type {Metadata} from "next";
import {requireOwner} from "@/lib/auth/session";
import {getCultureBrandsView, getCultureFollowsView, getCulturePicksView, getCultureSystemView} from "@/lib/culture/page-store";
import BrandBoard from "@/components/culture/BrandBoard";
import BrandEvidence from "@/components/culture/BrandEvidence";
import BrandLinks from "@/components/culture/BrandLinks";
import CultureLegend from "@/components/culture/CultureLegend";
import CultureSystem from "@/components/culture/CultureSystem";
import PickerColumn from "@/components/culture/PickerColumn";
import PickerComparison from "@/components/culture/PickerComparison";
import SignalCheck from "@/components/culture/SignalCheck";
import RisingBrands from "@/components/culture/RisingBrands";
import SuggestedBrands from "@/components/culture/SuggestedBrands";
import {viewsFor} from "@/lib/visitor/redact";
import Panel from "@/components/primitives/Panel";
import PageTitle from "@/components/primitives/PageTitle";
import SectionHeading from "@/components/primitives/SectionHeading";
import Tabs from "@/components/primitives/Tabs";
import {CULTURE_COPY, CULTURE_PICKS_COPY} from "@/lib/learn/copy/culture";

// The browser tab's title; app/layout.tsx appends the app's name.
export const metadata: Metadata = {title: "Culture Brain"};

// Three views, one at a time in the URL, each reading only its own data:
//   brands — what younger consumers are giving attention to (the board, the rising list, a
//            brand's evidence)
//   picks  — what the two pickers did about it, side by side (records, decisions, holdings)
//   system — whether the machinery ran (counters, freshness, the jobs' stamps, suggestions)
// Every read is global — the brain and its accounts belong to no reader — but one: the reader's
// own enrolments with the pickers (the accounts of theirs a picker trades), read with the session's
// user id on the pickers view. The page composes lib/culture/page-store's reads and nothing else.
const VIEW_IDS = ['brands', 'picks', 'system'] as const;
type ViewId = (typeof VIEW_IDS)[number];
const isView = (value: unknown): value is ViewId => typeof value === 'string' && (VIEW_IDS as readonly string[]).includes(value);

const tabsOf = (views: readonly ViewId[]) => views.map((id) => ({id, label: CULTURE_COPY.views[id], href: id === 'brands' ? '/culture' : `/culture?view=${id}`}));

type CulturePageProps = {
    searchParams: Promise<{brand?: string; view?: string}>;
};

const BrandsView = async ({brandId}: {brandId: string | null}) => {
    const view = await getCultureBrandsView(brandId);
    return (
        <>
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <Panel id="brand-board" className="xl:col-span-2">
                    <SectionHeading>{CULTURE_COPY.boardHeading}</SectionHeading>
                    <BrandBoard groups={view.groups} marks={view.marks} thesisThreshold={view.thesisThreshold} unpricedWeek={view.unpricedWeek} />
                </Panel>
                <Panel id="rising-brands">
                    <SectionHeading>{CULTURE_COPY.risingHeading}</SectionHeading>
                    <RisingBrands rows={view.rising} />
                </Panel>
            </div>

            {/* Only with a line to draw: an unlinked dot says nothing the board does not. */}
            {view.graph.edges.length > 0 && (
                <Panel id="brand-links">
                    <SectionHeading>{CULTURE_COPY.linksHeading}</SectionHeading>
                    <BrandLinks graph={view.graph} />
                </Panel>
            )}

            {/* Evidence drill-down for ?brand= */}
            {view.evidence && (
                <Panel id="evidence">
                    <SectionHeading>{CULTURE_COPY.evidenceHeading}</SectionHeading>
                    <BrandEvidence brand={view.evidence.brand} items={view.evidence.items} days={view.evidence.days} />
                </Panel>
            )}
        </>
    );
};

const PicksView = async ({userId}: {userId: string}) => {
    const [view, follows] = await Promise.all([getCulturePicksView(), getCultureFollowsView(userId)]);
    return (
        <>
            <PickerComparison rows={view.comparison} simulated={view.backtest} />
            <p className="text-sm text-fg-soft max-w-3xl" data-picks-lead>{CULTURE_PICKS_COPY.lead}</p>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                {view.pickers.map((picker) => (
                    <PickerColumn key={picker.id} picker={picker} follow={follows.find((follow) => follow.profile === picker.id) ?? null} />
                ))}
            </div>
            {/* What each signal said against what followed: only once a backtest measured some. */}
            {view.backtest?.signals && <SignalCheck table={view.backtest.signals} />}
        </>
    );
};

// Is the machinery actually running?
const SystemView = async () => {
    const view = await getCultureSystemView();
    return (
        <>
            <CultureSystem view={view} />
            <Panel id="suggested-brands">
                <SectionHeading>{CULTURE_COPY.suggestionsHeading}</SectionHeading>
                <SuggestedBrands rows={view.suggestions} />
            </Panel>
        </>
    );
};

const CulturePage = async ({searchParams}: CulturePageProps) => {
    // The owner's, and a visitor's to look at (lib/lab/owner.ts): any other account is sent Home.
    const {id: userId} = await requireOwner();

    const {brand, view: viewParam} = await searchParams;
    // An evidence link (?brand=) always means the brands view, whatever else the URL says.
    // Whether the jobs ran is the owner's to see, with the jobs' own words (lib/visitor/redact.ts).
    const views = viewsFor(VIEW_IDS, userId);
    const view: ViewId = !brand && isView(viewParam) && views.includes(viewParam) ? viewParam : 'brands';

    return (
        <div className="space-y-4">
            <PageTitle title="Culture Brain" subtitle={CULTURE_COPY.pageSubtitle} />
            <Tabs tabs={tabsOf(views)} active={view} label="Culture Brain views" />

            {view === 'brands' && <BrandsView brandId={brand ?? null} />}
            {view === 'picks' && <PicksView userId={userId} />}
            {view === 'system' && <SystemView />}

            {/* How attention is built and scored: reference for every view, collapsed. */}
            <CultureLegend />
        </div>
    );
};

export default CulturePage;
