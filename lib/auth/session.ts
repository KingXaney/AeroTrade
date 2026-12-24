// The one way the app reads who is signed in. Server-only: it reads the request's headers and
// reaches lib/auth/server.ts, whose top-level await needs a database — tests mock this module.
// Not 'use server': these take nothing from a caller, but they are not client endpoints either.

import {cookies, headers} from "next/headers";
import {redirect} from "next/navigation";
import {auth} from "@/lib/auth/server";
import {isLabOwner, seesOwnerParts} from "@/lib/lab/owner";
import {VISITOR, VISITOR_COOKIE, hasVisitorCookie} from "@/lib/visitor/visitor";
import type {User} from '@/lib/auth/types';

// The signed-in user as the (root) layout hands it to the shell, or null when signed out.
// A failed session read throws, as better-auth's does: a page fails rather than signing out.
export const getSessionUser = async (): Promise<User | null> => {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session?.user) return null;
    return {id: session.user.id, name: session.user.name, email: session.user.email};
};

// Who a page is drawn for: the signed-in user, else a visitor who pressed "Take a look"
// (lib/visitor/visitor.ts), else null. For pages and layouts, and the few routes that only read —
// never for an action: the functions below answer "signed out" to a visitor, which is what keeps
// the sample account from being changed. lib/visitor/__tests__/reader-guard.test.ts lists who may
// call this and the require* functions.
export const getReader = async (): Promise<User | null> => {
    const user = await getSessionUser();
    if (user) return user;
    return hasVisitorCookie((await cookies()).get(VISITOR_COOKIE)?.value) ? {...VISITOR} : null;
};

// For actions and routes: a failed session read is logged and reads as signed out.
export const getCurrentUserId = async (): Promise<string | null> => {
    try {
        const session = await auth.api.getSession({headers: await headers()});
        return session?.user?.id ?? null;
    } catch (error) {
        console.error('Error reading session:', error);
        return null;
    }
};

// For actions that gate on who the person is (the owner's lab): the user with their email, or
// null — a failed read logged and read as signed out, as getCurrentUserId does.
export const getCurrentUser = async (): Promise<User | null> => {
    try {
        return await getSessionUser();
    } catch (error) {
        console.error('Error reading session:', error);
        return null;
    }
};

// For pages: the reader's id — a signed-in user's, or the visitor's — or a redirect to /sign-in.
export const requireUserId = async (): Promise<string> => (await requireUser()).id;

// For pages that show the owner more than anyone else (lib/lab/owner.seesOwnerParts): the reader
// with their email, or a redirect to /sign-in. A failed session read is logged and reads as signed
// out.
export const requireUser = async (): Promise<User> => {
    const user = await getReader().catch((error: unknown) => {
        console.error('Error reading session:', error);
        return null;
    });
    if (!user) redirect('/sign-in');
    return user;
};

// For the owner's own pages — both brains, the trading agent world, the strategies: the owner or a
// visitor, a redirect to /sign-in when signed out, or Home for any other account, where nothing
// links to them.
export const requireOwner = async (): Promise<User> => {
    const user = await requireUser();
    if (!seesOwnerParts(user)) redirect('/');
    return user;
};

// For the owner's actions and routes: the owner's id, or null — signed out and anyone else alike,
// since no page offers those actions to anyone but the owner.
export const getOwnerUserId = async (): Promise<string | null> => {
    const user = await getCurrentUser();
    return user && isLabOwner(user.email) ? user.id : null;
};
