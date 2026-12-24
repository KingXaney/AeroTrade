// Where /look opens: Home, or the page its ?to= names. Only a page of the app's own registry
// (lib/shell/navigation.ts) or the office, matched whole, so the door never leads off the site.

import {NAV_PAGES} from "@/lib/shell/navigation";

const PAGES: ReadonlySet<string> = new Set([...NAV_PAGES.map((page) => page.href), '/agent-world/office']);

export const lookTarget = (to: string | null | undefined): string => (typeof to === 'string' && PAGES.has(to) ? to : '/');

export const lookHref = (to?: string): string => (to && lookTarget(to) === to && to !== '/' ? `/look?to=${to}` : '/look');
