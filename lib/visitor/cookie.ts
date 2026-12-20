// The visitor's cookie, written by /look and cleared by /look/leave and by signing in, up or out.
// Server-only (next/headers): a route handler or a server action.

import {cookies} from "next/headers";
import {VISITOR_COOKIE, VISITOR_COOKIE_MAX_AGE, VISITOR_COOKIE_VALUE} from "@/lib/visitor/visitor";

export const setVisitorCookie = async (): Promise<void> => {
    (await cookies()).set(VISITOR_COOKIE, VISITOR_COOKIE_VALUE, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: VISITOR_COOKIE_MAX_AGE,
    });
};

export const clearVisitorCookie = async (): Promise<void> => { (await cookies()).delete(VISITOR_COOKIE); };
