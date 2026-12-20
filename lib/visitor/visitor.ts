// The visitor: anyone who pressed "Take a look" on the front page (docs/specs/2026-12-20-take-a-look.md).
// Not an account — no row in better-auth, no password, no session — but a fixed reader that the
// pages are drawn for, on a sample account (lib/visitor/sample-store.ts). Who may be handed it is
// lib/auth/session.getReader's rule: pages read it, actions never do, so a visitor opens
// everything and changes nothing stored. Import-free, so proxy.ts and the client files read it too.

// The cookie /look sets. It proves nothing, and needs to prove nothing: forging it opens what the
// button opens.
export const VISITOR_COOKIE = 'aero-look';
export const VISITOR_COOKIE_VALUE = '1';
// Half a day: a visitor who comes back tomorrow sees the front page again.
export const VISITOR_COOKIE_MAX_AGE = 12 * 60 * 60;

// A `system:` owner, like the strategies' and the pickers': lib/account/delete-store never deletes
// under one, and no sign-up can be given it.
export const VISITOR_ID = 'system:visitor';

// No email on purpose: every gate that reads one (the owner's, the broker's) finds nobody.
export const VISITOR = {id: VISITOR_ID, name: '', email: ''} as const;

export const isVisitor = (userId: string | null | undefined): boolean => userId === VISITOR_ID;

export const hasVisitorCookie = (value: string | null | undefined): boolean => value === VISITOR_COOKIE_VALUE;
