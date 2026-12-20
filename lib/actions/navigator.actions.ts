'use server';

import {revalidatePath} from "next/cache";
import {OWNER_ONLY} from "@/lib/learn/copy/look";
import AiNavigator from "@/database/models/ai-navigator.model";
import {connectToDatabase} from "@/database/mongoose";
import {getOwnerUserId} from "@/lib/auth/session";
import {createPaperAccount} from "@/lib/actions/accounts.actions";
import {getAccountsForUser, getOwnedAccount} from "@/lib/trading/accounts";
import {getPortfolio} from "@/lib/trading/valuation";
import {STARTING_BALANCE_ERROR, resolveStartingBalance} from "@/lib/trading/starting-balance";
import {restartAccount} from "@/lib/trading/lifecycle";
import {executeOrder} from "@/lib/trading/orders";
import {getFreshQuote} from "@/lib/prices/quote-store";
import {AI_NAVIGATOR_ACCOUNT_NAME} from "@/lib/navigator/config";
import {inngest} from "@/lib/jobs/client";
import {JOBS} from "@/lib/jobs/registry";
import type {ActionResult} from '@/lib/actions/types';
import type {SuggestionAction} from '@/lib/navigator/types';

// The AI Navigator is the owner's alone (lib/lab/owner.ts): getOwnerUserId reads anyone else as
// signed out, so every action below refuses them.

const revalidateNavigatorPaths = () => {
    revalidatePath('/brain');
    revalidatePath('/');
    revalidatePath('/dashboard');
    revalidatePath('/portfolio');
};

// Opt in: the AI gets its own dedicated paper account, created (or reclaimed on
// re-enrollment) through the normal account flow so caps/seeding all apply. The
// user picks how much the AI starts with (default $100k).
export const enrollAiNavigator = async (
    {startingBalance}: {startingBalance?: number} = {},
): Promise<ActionResult> => {
    try {
        const userId = await getOwnerUserId();
        if (!userId) return {success: false, message: OWNER_ONLY};

        await connectToDatabase();
        const existing = await AiNavigator.findOne({userId});
        if (existing) return {success: false, message: 'AI Navigator is already enrolled'};

        // Reuse a previously created "AI Navigator" account (unenroll keeps it), else create.
        const accounts = await getAccountsForUser(userId);
        const reusable = accounts.find((a) => (a.name || '').toLowerCase() === AI_NAVIGATOR_ACCOUNT_NAME.toLowerCase());
        if (reusable && reusable.positions.length > 0) {
            // Never silently adopt an account with holdings — the AI would gain the
            // authority to liquidate positions the user placed there manually.
            return {
                success: false,
                message: 'Your "AI Navigator" account still has holdings. Empty it (or rename it) before re-enrolling.',
            };
        }
        let accountId = reusable ? String(reusable._id) : undefined;
        if (accountId && reusable && startingBalance !== undefined) {
            // Re-enrollment with a chosen balance: the reclaimed account is empty
            // (guarded above), so restart it cleanly at the requested amount. No legacy-trade
            // sweep: this account was created after the migration, so those rows are not its.
            const balance = resolveStartingBalance(startingBalance);
            if (balance === null) return {success: false, message: STARTING_BALANCE_ERROR};
            await restartAccount(userId, reusable, balance);
        }
        if (!accountId) {
            const created = await createPaperAccount({name: AI_NAVIGATOR_ACCOUNT_NAME, startingBalance});
            if (!created.success || !created.accountId) {
                return {success: false, message: created.message || 'Could not create the AI account'};
            }
            accountId = created.accountId;
        }

        await AiNavigator.create({userId, accountId, status: 'active', enrolledAt: new Date()});

        // Kick off the one-time bootstrap so the account starts with holdings now
        // instead of waiting for Monday. Failure to enqueue must not fail enrollment.
        let bootstrapQueued = false;
        try {
            await inngest.send({name: JOBS.navigatorBootstrap.event, data: {userId}});
            bootstrapQueued = true;
        } catch (error) {
            console.error('Could not queue navigator bootstrap:', error);
        }

        revalidateNavigatorPaths();
        return {
            success: true,
            message: bootstrapQueued
                ? 'AI Navigator enrolled — building your starting portfolio now, check back in a few minutes'
                : 'AI Navigator enrolled — first decisions arrive with the next weekly run',
        };
    } catch (error) {
        console.error('Error enrolling navigator:', error);
        return {success: false, message: 'Could not enroll the AI Navigator'};
    }
};

const setNavigatorStatus = async (status: 'active' | 'paused'): Promise<ActionResult> => {
    try {
        const userId = await getOwnerUserId();
        if (!userId) return {success: false, message: OWNER_ONLY};

        await connectToDatabase();
        const updated = await AiNavigator.updateOne({userId}, {$set: {status}});
        if (updated.matchedCount === 0) return {success: false, message: 'Not enrolled'};

        revalidateNavigatorPaths();
        return {success: true, message: status === 'paused' ? 'AI Navigator paused — it will not trade' : 'AI Navigator resumed'};
    } catch (error) {
        console.error('Error updating navigator status:', error);
        return {success: false, message: 'Could not update the AI Navigator'};
    }
};

export const pauseAiNavigator = async (): Promise<ActionResult> => setNavigatorStatus('paused');
export const resumeAiNavigator = async (): Promise<ActionResult> => setNavigatorStatus('active');

// Manual "Run AI now": trades if this week's budget is still unclaimed (the weekly
// run happening early), otherwise produces a badged preview analysis — so it's
// always safe to press for a health check or a point-in-time read.
export const runAiNavigatorNow = async (): Promise<ActionResult> => {
    try {
        const userId = await getOwnerUserId();
        if (!userId) return {success: false, message: OWNER_ONLY};

        await connectToDatabase();
        const doc = await AiNavigator.findOne({userId});
        if (!doc) return {success: false, message: 'Not enrolled'};
        if (doc.status !== 'active') return {success: false, message: 'AI Navigator is paused — resume it first'};

        await inngest.send({name: JOBS.navigatorBootstrap.event, data: {userId}});
        return {success: true, message: 'AI run queued — results appear under Weekly Decisions in a few minutes'};
    } catch (error) {
        console.error('Error queueing manual navigator run:', error);
        return {success: false, message: 'Could not queue the run — is the job queue reachable?'};
    }
};

// Unenroll keeps the paper account (least destructive) — delete it via the normal
// account management flow if desired.
export const unenrollAiNavigator = async (): Promise<ActionResult> => {
    try {
        const userId = await getOwnerUserId();
        if (!userId) return {success: false, message: OWNER_ONLY};

        await connectToDatabase();
        const deleted = await AiNavigator.deleteOne({userId});
        if (deleted.deletedCount === 0) return {success: false, message: 'Not enrolled'};

        revalidateNavigatorPaths();
        return {success: true, message: 'AI Navigator unenrolled — the paper account was kept'};
    } catch (error) {
        console.error('Error unenrolling navigator:', error);
        return {success: false, message: 'Could not unenroll the AI Navigator'};
    }
};

// One-click advisory apply: size the suggested target weight against the chosen
// account and execute through the exact same path the AI trader uses.
export const applySuggestion = async (
    {symbol, action, targetWeight, accountId}: {symbol: string; action: SuggestionAction; targetWeight: number; accountId: string},
): Promise<ActionResult> => {
    try {
        const userId = await getOwnerUserId();
        if (!userId) return {success: false, message: OWNER_ONLY};
        if (action === 'hold') return {success: false, message: 'Nothing to apply for a hold'};

        const account = await getOwnedAccount(userId, accountId);
        if (!account) return {success: false, message: 'Account not found'};

        const portfolio = await getPortfolio(userId, accountId);
        const held = portfolio.positions.find((p) => p.symbol.toUpperCase() === symbol.toUpperCase());

        if (action === 'sell') {
            if (!held) return {success: false, message: `You don't hold ${symbol} in this account`};
            const targetValue = targetWeight * portfolio.totalValue;
            const sellValue = Math.max(0, held.marketValue - targetValue);
            const price = held.currentPrice;
            if (typeof price !== 'number' || !(price > 0)) return {success: false, message: `No live price for ${symbol}`};
            const quantity = targetWeight <= 0 ? held.quantity : Math.min(held.quantity, Math.floor(sellValue / price));
            if (quantity < 1) return {success: false, message: 'Position is already at or below the suggested weight'};
            const result = await executeOrder(userId, {accountId, symbol, side: 'sell', quantity, source: 'ai-suggestion'});
            if (result.success) revalidateNavigatorPaths();
            return {success: result.success, message: result.message};
        }

        const quote = await getFreshQuote(symbol.toUpperCase());
        const price = quote.c;
        if (typeof price !== 'number' || !(price > 0)) return {success: false, message: `No live price for ${symbol}`};
        const currentValue = held?.marketValue ?? 0;
        const buyValue = targetWeight * portfolio.totalValue - currentValue;
        const quantity = Math.floor(buyValue / price);
        if (quantity < 1) return {success: false, message: 'Position is already at or above the suggested weight'};

        const result = await executeOrder(userId, {accountId, symbol, side: 'buy', quantity, source: 'ai-suggestion'});
        if (result.success) revalidateNavigatorPaths();
        return {success: result.success, message: result.message};
    } catch (error) {
        console.error('Error applying suggestion:', error);
        return {success: false, message: 'Could not apply the suggestion'};
    }
};
