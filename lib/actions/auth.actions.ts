'use server';

import {auth} from "@/lib/auth/server";
import {inngest} from "@/lib/jobs/client";
import {JOBS} from "@/lib/jobs/registry";
import {cookies, headers} from "next/headers";
import {THEME_COOKIE} from "@/lib/theme/resolve";
import {syncThemeCookieForUser} from "@/lib/theme/store";
import {takeRateLimit} from "@/lib/rate-limit";
import {
    SIGN_IN_INVALID_MESSAGE,
    SIGN_IN_LIMITED_MESSAGE,
    SIGN_UP_LIMITED_MESSAGE,
    clientIpFrom,
    resolveSignUpLimit,
    signInCredentials,
    withinPasswordResetLimits,
    withinSignInLimits,
    withinSignUpLimit,
} from "@/lib/auth/limits";
import {FULL_NAME_INVALID_MESSAGE, passwordResetEmail, signUpName} from "@/lib/auth/validation";
import {SIGN_UP_PROFILE_INVALID_MESSAGE, signUpProfile} from "@/lib/auth/sign-up-profile";
import {seedDefaultTopics} from "@/lib/topics/seed";
import {clearVisitorCookie} from "@/lib/visitor/cookie";
import type {SignInFormData, SignUpFormData} from '@/lib/auth/types';

// Better-auth throws APIError-shaped objects with body.message; fall back to .message or a generic string.
const extractAuthError = (e: unknown, fallback: string): string => {
    if (e && typeof e === 'object') {
        const anyErr = e as { body?: {message?: string}; message?: string };
        return anyErr.body?.message || anyErr.message || fallback;
    }
    return fallback;
}

export const signUpWithEmail = async (input: SignUpFormData) => {
    const { email, password } = input;
    // The form only offers listed answers, so one outside its list means a direct call: refused
    // before any counter is spent, and only the checked answers reach the welcome prompt.
    const profile = signUpProfile(input);
    if (!profile) return { success: false, error: SIGN_UP_PROFILE_INVALID_MESSAGE }
    // The name heads the welcome email, mailed to an address nobody has verified, and is shown
    // wherever a name is: held to the form's own rule (lib/auth/validation.ts signUpName) before
    // any counter is spent, and only its trimmed reading reaches better-auth and the event.
    const name = signUpName(input.fullName);
    if (!name) return { success: false, error: FULL_NAME_INVALID_MESSAGE }

    try {
        // Every attempt counts, refused before better-auth is asked: a refused one creates
        // nothing, queues no welcome email and says nothing about whether the address is taken.
        const {limit, warning} = resolveSignUpLimit();
        if (warning) console.warn(warning);
        if (!(await withinSignUpLimit({ ip: clientIpFrom(await headers()) }, takeRateLimit, limit))) {
            console.warn('Sign-up rate limit reached');
            return { success: false, error: SIGN_UP_LIMITED_MESSAGE }
        }

        const response = await auth.api.signUpEmail({ body: { email, password, name } })

        if(response) {
            // Awaited, not queued: the user is redirected to the dashboard the moment this
            // returns, and the topics-first layout is the first thing they see. The welcome
            // event carries no user id, so this cannot move into that handler as it stands.
            // Never allowed to fail the sign-up — an account with no topics is recoverable
            // (the /topics safety net seeds it), an account that failed to exist is not.
            if (response.user?.id) {
                await seedDefaultTopics(response.user.id).catch((e) => console.error('Failed to seed default topics', e))
            }

            await inngest.send({
                name: JOBS.signUpEmail.event,
                data: { email, name, ...profile }
            }).catch((e) => console.error('Failed to queue welcome email', e))
        }

        await clearVisitorCookie();

        // Never better-auth's response: it carries the raw session token, and whatever an
        // action returns is serialised to the browser. The session travels in its cookie only.
        return { success: true }
    } catch (e) {
        console.error('Sign up failed', e)
        return { success: false, error: extractAuthError(e, 'Sign up failed') }
    }
}

export const signInWithEmail = async (input: SignInFormData) => {
    // Input that is not two strings gets a wrong password's answer before any counter is
    // spent, so it neither burns a client's budget nor returns a raw error's text.
    const credentials = signInCredentials(input);
    if (!credentials) return { success: false, error: SIGN_IN_INVALID_MESSAGE }
    const { email, password } = credentials;

    try {
        // Refused before better-auth is asked, so the answer cannot differ between an address
        // with an account and one without — and a correct password does not get through either.
        // The order the two counters are spent in is withinSignInLimits' (lib/auth/limits.ts).
        if (!(await withinSignInLimits({ ip: clientIpFrom(await headers()), email }, takeRateLimit))) {
            console.warn('Sign-in rate limit reached');
            return { success: false, error: SIGN_IN_LIMITED_MESSAGE }
        }

        const response = await auth.api.signInEmail({ body: { email, password } })
        await clearVisitorCookie();
        if (response?.user?.id) {
            await syncThemeCookieForUser(response.user.id).catch((e) => console.error('Theme cookie sync failed', e));
        }

        // Not the response itself: see signUpWithEmail.
        return { success: true }
    } catch (e) {
        console.error('Sign in failed', e)
        return { success: false, error: extractAuthError(e, SIGN_IN_INVALID_MESSAGE) }
    }
}

// One answer for every path — unknown address, known address, rate-limited, mailer
// down. better-auth itself throws only when the transport fails, which can only
// happen for a *known* address; letting that surface would tell a stranger which
// emails have accounts.
const RESET_REQUESTED = 'If an account exists for that address, a reset link is on its way. It expires in 30 minutes.';

export const requestPasswordReset = async (input: { email: string }): Promise<{ success: true; message: string }> => {
    // Reachable signed out, and the address becomes a counter's key: input that names no address
    // (passwordResetEmail — not a string, longer than a mailbox's can be, refused by the forms'
    // own pattern) gets the one answer before any counter is spent, so it writes nothing and
    // throws nothing.
    const email = passwordResetEmail(input);
    if (!email) return { success: true, message: RESET_REQUESTED };

    try {
        // The order the two counters are spent in is withinPasswordResetLimits' (lib/auth/limits.ts).
        if (await withinPasswordResetLimits({ ip: clientIpFrom(await headers()), email }, takeRateLimit)) {
            await auth.api.requestPasswordReset({ body: { email } });
        } else {
            console.warn('Password reset rate limit reached');
        }
    } catch (e) {
        console.error('Password reset request failed', e);
    }
    return { success: true, message: RESET_REQUESTED };
}

export const resetPassword = async ({ token, newPassword }: { token: string; newPassword: string }) => {
    try {
        await auth.api.resetPassword({ body: { token, newPassword } });
        return { success: true }
    } catch (e) {
        console.error('Password reset failed', e)
        const raw = extractAuthError(e, '');
        return { success: false, error: /token/i.test(raw) || !raw ? 'This reset link is invalid or has expired. Request a new one.' : raw }
    }
}

export const signOut = async (): Promise<{ success: true } | { success: false; error: string }> => {
    try {
        await auth.api.signOut({ headers: await headers() });
        (await cookies()).delete(THEME_COOKIE);
        await clearVisitorCookie();
        return { success: true }
    } catch (e) {
        console.error('Sign out failed', e)
        return { success: false, error: 'Sign out failed' }
    }
}