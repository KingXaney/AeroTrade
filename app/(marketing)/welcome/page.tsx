import type {Metadata} from "next";
import Link from "next/link";
import Image from "next/image";
import {LANDING_COPY, LANDING_INSIDE, type InsideCard} from "@/lib/learn/copy/landing";
import {lookHref} from "@/lib/visitor/door";
import MomentumTerrain from "@/components/landing/MomentumTerrain";
import ThemeDemo from "@/components/landing/ThemeDemo";
import WhatTheseMean from "@/components/learn/WhatTheseMean";
import {TERRAIN_COPY, TERRAIN_TERMS} from "@/lib/learn/copy/terrain";
import MicroLabel from "@/components/primitives/MicroLabel";
import Panel from "@/components/primitives/Panel";
import {actionButton} from "@/components/primitives/ActionButton";
import {cn} from "@/lib/utils";

// The front door. proxy.ts shows this page at "/" to a visitor with no session (a rewrite, so
// the address stays "/"); a signed-in reader gets Home there instead. It reads nothing — no
// session, no database — so it renders the same for everyone and cannot fail on a missing key.
// The hero's momentum terrain (components/landing/MomentumTerrain) is the one thing on the page
// with data behind it, and it fetches app/api/landing/surface itself after the page has painted;
// the page is the same page without it.
//
// Every sentence is lib/learn/copy/landing.ts (the terrain's, lib/learn/copy/terrain.ts). "Take a
// look" and every picture open the app itself on a sample account, with no sign-up
// (docs/specs/2026-12-20-take-a-look.md): app/look sets a cookie, so each is a plain link, never
// next/link, whose prefetch would start the visit on sight. The pictures are the real app on that
// account (scripts/qa/look-shots.mjs), never a drawing of one.

export const metadata: Metadata = {
    // Absolute: it already names the app, so the layout's template must not add it again.
    title: {absolute: LANDING_COPY.metaTitle},
    description: LANDING_COPY.metaDescription,
};

const Logo = () => (
    <Link href="/" className="flex items-center gap-2">
        <span className="material-symbols-outlined text-brand-strong" style={{fontVariationSettings: "'FILL' 1"}}>terminal</span>
        <span className="font-heading text-xl font-semibold tracking-tighter text-brand">AeroTrade</span>
    </Link>
);

const BIG = 'inline-flex w-auto items-center justify-center px-6';
const H2 = 'font-heading text-2xl font-semibold tracking-tight text-fg md:text-3xl';

const Look = ({className}: {className?: string}) => (
    <a href={lookHref()} className={actionButton({variant: 'strong', size: 'block', className: cn(BIG, '[box-shadow:var(--glow)]', className)})} data-landing-look>
        {LANDING_COPY.look}
    </a>
);

// A picture of one page, and the way into it. `lead` is the wide one, with its words beside it.
const Screen = ({card, lead = false}: {card: InsideCard; lead?: boolean}) => (
    <a href={lookHref(card.href)} data-landing-screen={card.href}
       className={cn('group block rounded-(--panel-radius) outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand', lead && 'lg:grid lg:grid-cols-5 lg:items-center lg:gap-8')}>
        <span className={cn('block overflow-hidden rounded-(--panel-radius) border border-line-strong/30 bg-surface-1 transition-colors group-hover:border-brand/50', lead && 'lg:col-span-3')}>
            <Image src={card.image} alt={card.alt} width={1440} height={900} priority={false}
                   sizes={lead ? '(min-width: 1024px) 690px, 100vw' : '(min-width: 1024px) 370px, (min-width: 640px) 50vw, 100vw'} className="h-auto w-full"/>
        </span>
        <span className={cn('mt-3 block', lead && 'lg:col-span-2 lg:mt-0')}>
            <span role="heading" aria-level={3} className={cn('block font-heading font-semibold text-fg group-hover:text-brand', lead ? 'text-xl md:text-2xl' : 'text-base')}>{card.title}</span>
            <span className={cn('mt-1 block leading-relaxed text-fg-muted', lead ? 'text-base' : 'text-sm')}>{card.body}</span>
        </span>
    </a>
);

const Welcome = () => (
    <div className="min-h-screen text-fg-soft" data-landing>
        <header className="header">
            {/* px-6, the page's own sides below: the logo lines up with the hero, not the app's rail. */}
            <div className="header-wrapper mx-auto max-w-6xl px-6">
                <Logo/>
                <nav aria-label="Account" className="flex items-center gap-2">
                    <Link href="/sign-in" className={actionButton({variant: 'secondary', size: 'md'})}>{LANDING_COPY.signIn}</Link>
                    <a href={lookHref()} className={actionButton({size: 'md', className: 'hidden sm:inline-block'})}>{LANDING_COPY.look}</a>
                </nav>
            </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-20 px-6 pb-20 pt-(--content-pt)">
            {/* Hero */}
            <section className="grid items-center gap-10 lg:grid-cols-5" aria-labelledby="landing-title">
                <div className="lg:col-span-2">
                    <MicroLabel tone="brand">{LANDING_COPY.eyebrow}</MicroLabel>
                    <h1 id="landing-title" className="mt-3 font-heading text-4xl font-semibold leading-tight tracking-tight text-fg md:text-5xl">
                        {LANDING_COPY.title}
                    </h1>
                    <p className="mt-5 max-w-xl text-base leading-relaxed text-fg-soft">{LANDING_COPY.subtitle}</p>
                    <div className="mt-8 flex flex-wrap items-center gap-3">
                        <Look/>
                        <Link href="/sign-up" className={actionButton({variant: 'secondary', size: 'block', className: BIG})} data-landing-cta>
                            {LANDING_COPY.signUp}
                        </Link>
                    </div>
                    <p className="mt-3 text-sm text-fg-muted">{LANDING_COPY.lookNote}</p>
                </div>

                {/* The terrain: SPY's momentum over the last year, from the app's own stored closes. Its
                    definitions are the page's, so the client component bundles no glossary. */}
                <div className="lg:col-span-3" data-landing-terrain>
                    <MomentumTerrain>
                        <WhatTheseMean keys={TERRAIN_TERMS} ask={false}>
                            <p className="text-xs leading-relaxed text-fg-muted" data-terrain-method>{TERRAIN_COPY.method}</p>
                        </WhatTheseMean>
                    </MomentumTerrain>
                </div>
            </section>

            {/* The app itself, in pictures that open it */}
            <section aria-labelledby="landing-inside" data-landing-inside>
                <h2 id="landing-inside" className={H2}>{LANDING_INSIDE.heading}</h2>
                <p className="mt-2 max-w-2xl text-base leading-relaxed text-fg-muted">{LANDING_INSIDE.body}</p>
                <div className="mt-8 space-y-10">
                    {LANDING_INSIDE.lead.map((card) => <Screen key={card.href} card={card} lead/>)}
                    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                        {LANDING_INSIDE.cards.map((card) => <Screen key={card.href} card={card}/>)}
                    </div>
                </div>
                <p className="mt-8 max-w-2xl text-sm leading-relaxed text-fg-muted" data-landing-note>{LANDING_INSIDE.note}</p>
            </section>

            {/* What an account has, then how it starts */}
            <section aria-labelledby="landing-pillars">
                <h2 id="landing-pillars" className={H2}>{LANDING_COPY.pillarsHeading}</h2>
                <div className="mt-6 grid gap-4 lg:grid-cols-3">
                    {LANDING_COPY.pillars.map((pillar) => (
                        <Panel key={pillar.id} as="article" pad={6} id={`landing-${pillar.id}`}>
                            <h3 className="flex items-center gap-2.5 font-heading text-base font-semibold text-fg">
                                <span className="material-symbols-outlined text-xl text-brand" aria-hidden="true">{pillar.icon}</span>
                                {pillar.title}
                            </h3>
                            <ul className="mt-4 space-y-3">
                                {pillar.points.map((point) => (
                                    <li key={point} className="text-sm leading-relaxed text-fg-soft">{point}</li>
                                ))}
                            </ul>
                        </Panel>
                    ))}
                </div>
            </section>

            <section aria-labelledby="landing-steps">
                <h2 id="landing-steps" className={H2}>{LANDING_COPY.stepsHeading}</h2>
                <ol className="mt-6 grid gap-8 md:grid-cols-3">
                    {LANDING_COPY.steps.map((step, i) => (
                        <li key={step.title} className="border-t border-line-strong/30 pt-4">
                            <MicroLabel tone="brand">{`0${i + 1}`}</MicroLabel>
                            <h3 className="mt-2 font-heading text-base font-semibold text-fg">{step.title}</h3>
                            <p className="mt-1 text-sm leading-relaxed text-fg-muted">{step.body}</p>
                        </li>
                    ))}
                </ol>
            </section>

            {/* Themes */}
            <section aria-labelledby="landing-themes" className="grid items-center gap-6 border-t border-line-strong/20 pt-10 lg:grid-cols-2">
                <div>
                    <h2 id="landing-themes" className="font-heading text-xl font-semibold text-fg">{LANDING_COPY.themesHeading}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-fg-muted">{LANDING_COPY.themesBody}</p>
                </div>
                <ThemeDemo label={LANDING_COPY.themesGroup}/>
            </section>

            {/* Closing */}
            <section className="text-center" aria-labelledby="landing-closing">
                <h2 id="landing-closing" className={H2}>{LANDING_COPY.closingTitle}</h2>
                <p className="mt-2 text-base text-fg-soft">{LANDING_COPY.closingBody}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <Look/>
                    <Link href="/sign-up" className={actionButton({variant: 'secondary', size: 'block', className: BIG})}>{LANDING_COPY.signUp}</Link>
                </div>
            </section>
        </main>

        <footer className="border-t border-line-strong/20">
            <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-xs leading-relaxed text-fg-muted md:flex-row md:items-start md:justify-between">
                <p className="max-w-xl" data-landing-disclaimer>{LANDING_COPY.disclaimer}</p>
                <p className="flex shrink-0 flex-wrap gap-x-4 gap-y-1">
                    <span>{LANDING_COPY.credit}</span>
                    <a href={LANDING_COPY.sourceHref} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">{LANDING_COPY.source}</a>
                </p>
            </div>
        </footer>
    </div>
);

export default Welcome;
