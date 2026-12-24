import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { takeToken, type Bucket } from "@/lib/agent-world/bucket";
import { clientIpFrom } from "@/lib/auth/limits";
import { VISITOR_COOKIE, hasVisitorCookie } from "@/lib/visitor/visitor";

// Cheap pre-render gate: no session cookie, no app. The (root) layout re-checks the
// session server-side, so this only saves a render — it is not the security boundary.
//
// The front door is the one exception. A visitor with no cookie who asks for "/" is shown the
// landing page there (a rewrite, so the address stays "/" and a signed-in reader gets Home at
// the same one); any other page of the app sends them to sign in. A visitor who pressed "Take a
// look" (app/look) has a cookie of their own and is let through to every page, Home included.
// They have no account to count against, so each address is braked here: a person reading, prefetches
// and all, never meets it; a loop does. Per server instance, as lib/agent-world/bucket says.
const visitors = new Map<string, Bucket>();
const VISITOR_RATE = {rate: 4, burst: 120};

export function proxy(request: NextRequest) {
    if (hasVisitorCookie(request.cookies.get(VISITOR_COOKIE)?.value)) {
        return takeToken(visitors, clientIpFrom(request.headers) ?? '', Date.now(), VISITOR_RATE)
            ? NextResponse.next()
            : new NextResponse('Too many requests. Wait a moment, then reload.', { status: 429, headers: { 'Retry-After': '30' } });
    }
    if (getSessionCookie(request)) return NextResponse.next();
    if (request.nextUrl.pathname === '/') return NextResponse.rewrite(new URL("/welcome", request.url));
    return NextResponse.redirect(new URL("/sign-in", request.url));
}

export const config = {
    matcher: [
        // forgot-password and reset-password are public by design: the emailed reset link
        // is opened logged out, and bouncing it to /sign-in would drop the token. icon.svg is
        // app/icon.svg's tab icon, which the logged-out pages need too. welcome is the landing
        // page under its own address. play/ is a poker night table (/play/CODE), opened by guests
        // with no account; it keeps its slash so /play, /players and /playground stay gated.
        // unsubscribe is the daily brief's footer link, opened from a mail client, signed out.
        // look is the visitor's door and look/leave the way out; look(?:/|$) keeps /lookup gated.
        '/((?!api|_next/static|_next/image|icon.svg|sign-in|sign-up|forgot-password|reset-password|unsubscribe|welcome|assets|play/|look(?:/|$)).*)',
    ],
};
