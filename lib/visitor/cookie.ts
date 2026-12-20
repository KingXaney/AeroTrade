// The visitor's cookie, written by /look and cleared by /look/leave and by signing in, up or out.
// Server-only (next/headers): a route handler or a server action.

import {cookies} from "next/headers";
import {VISITOR_COOKIE, VISITOR_COOKIE_MAX_AGE, VISITOR_COOKIE_VALUE, hasVisitorCookie} from "@/lib/visitor/visitor";

export const setVisitorCookie = async (): Promise<void> => {
    (await cookies()).set(VISITOR_COOKIE, VISITOR_COOKIE_VALUE, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: VISITOR_COOKIE_MAX_AGE,
    });
};

// For the actions that do something for a visitor without storing anything: a palette in their own
// browser, a price or a name the app already holds. Asked only once nobody is signed in;
// lib/visitor/__tests__/reader-guard.test.ts lists who may ask.
export const isVisiting = async (): Promise<boolean> => hasVisitorCookie((await cookies()).get(VISITOR_COOKIE)?.value);

export const clearVisitorCookie = async (): Promise<void> => { (await cookies()).delete(VISITOR_COOKIE); };
