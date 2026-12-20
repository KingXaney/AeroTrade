'use server';

import {revalidatePath} from "next/cache";
import {SIGN_IN_NEEDED} from "@/lib/learn/copy/look";
import PaperAccount from "@/database/models/paper-account.model";
import {connectToDatabase} from "@/database/mongoose";
import {MAX_PAPER_ACCOUNTS} from "@/lib/trading/config";
import {getCurrentUserId} from "@/lib/auth/session";
import {getAccountsForUser, getOwnedAccount} from "@/lib/trading/accounts";
import {clearActiveAccountCookie, setActiveAccountCookie} from "@/lib/trading/active-cookie";
import {PAPER_STARTING_BALANCE, STARTING_BALANCE_ERROR, resolveStartingBalance} from "@/lib/trading/starting-balance";
import {deleteOwnedAccount, restartAccount, seedDayZeroSnapshot} from "@/lib/trading/lifecycle";
import type {ActionResult} from '@/lib/actions/types';

const ACCOUNT_NAME_MAX_LENGTH = 40;

const revalidateAccountPaths = () => {
    revalidatePath('/');
    revalidatePath('/dashboard');
    revalidatePath('/trade');
    revalidatePath('/portfolio');
    revalidatePath('/friends');
};

const validateName = (name: string): string | null => {
    const clean = name.trim();
    if (clean.length === 0) return null;
    if (clean.length > ACCOUNT_NAME_MAX_LENGTH) return null;
    return clean;
};


const isDuplicateKeyError = (error: unknown): boolean =>
    typeof error === 'object' && error !== null && (error as {code?: number}).code === 11000;

// Pre-migration databases still carry the old ONE-account-per-user unique index
// (userId_1). A second-account create then throws E11000 on {userId} alone —
// distinguishable from a real duplicate NAME, whose index key is {userId, name}.
const isLegacySingleAccountIndexError = (error: unknown): boolean => {
    if (!isDuplicateKeyError(error)) return false;
    const e = error as {keyPattern?: Record<string, unknown>; message?: string};
    if (e.keyPattern) return 'userId' in e.keyPattern && !('name' in e.keyPattern);
    return /index:\s*userId_1\b/.test(e.message ?? '');
};

// Self-heal: dropping the legacy index is exactly what scripts/migrate-multi-account.mjs
// does — doing it lazily here removes the deploy-order dependency on the script.
const dropLegacySingleAccountIndex = async (): Promise<boolean> => {
    try {
        const mongoose = await connectToDatabase();
        await mongoose.connection.db?.collection('paperaccounts').dropIndex('userId_1');
        console.warn('Dropped legacy userId_1 unique index (lazy migration)');
        return true;
    } catch (error) {
        console.error('Could not drop legacy userId_1 index:', error);
        return false;
    }
};

// Create a new paper account (default or custom starting balance) and make it active.
export const createPaperAccount = async (
    {name, startingBalance}: {name: string; startingBalance?: number},
): Promise<ActionResult & {accountId?: string}> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};

        const clean = validateName(name);
        if (!clean) return {success: false, message: `Name must be 1–${ACCOUNT_NAME_MAX_LENGTH} characters`};

        const balance = resolveStartingBalance(startingBalance);
        if (balance === null) {
            return {success: false, message: STARTING_BALANCE_ERROR};
        }

        const accounts = await getAccountsForUser(userId);
        if (accounts.length >= MAX_PAPER_ACCOUNTS) {
            return {success: false, message: `You can have at most ${MAX_PAPER_ACCOUNTS} accounts`};
        }
        if (accounts.some((a) => (a.name || '').toLowerCase() === clean.toLowerCase())) {
            return {success: false, message: `You already have an account named "${clean}"`};
        }

        const insertAndActivate = async (): Promise<ActionResult & {accountId?: string}> => {
            const created = await PaperAccount.create({
                userId,
                name: clean,
                cash: balance,
                startingBalance: balance,
                inceptionAt: new Date(),
                positions: [],
            });
            await seedDayZeroSnapshot(created);
            await setActiveAccountCookie(String(created._id));
            revalidateAccountPaths();
            return {success: true, message: `Created "${clean}" with $${balance.toLocaleString('en-US')}`, accountId: String(created._id)};
        };

        try {
            return await insertAndActivate();
        } catch (error) {
            if (isLegacySingleAccountIndexError(error) && await dropLegacySingleAccountIndex()) {
                return await insertAndActivate();
            }
            throw error;
        }
    } catch (error) {
        if (isLegacySingleAccountIndexError(error)) {
            console.error('Legacy single-account index still blocking creates:', error);
            return {success: false, message: 'A database migration is pending — run `npm run migrate:accounts`, then try again'};
        }
        if (isDuplicateKeyError(error)) {
            return {success: false, message: 'You already have an account with that name'};
        }
        console.error('Error creating account:', error);
        return {success: false, message: 'Could not create the account'};
    }
};

export const renamePaperAccount = async ({accountId, name}: {accountId: string; name: string}): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};

        const clean = validateName(name);
        if (!clean) return {success: false, message: `Name must be 1–${ACCOUNT_NAME_MAX_LENGTH} characters`};

        const account = await getOwnedAccount(userId, accountId);
        if (!account) return {success: false, message: 'Account not found'};

        // Mirror create's case-insensitive duplicate guard (the unique index is
        // case-sensitive); exclude this account so case-only self-renames still work.
        const accounts = await getAccountsForUser(userId);
        const duplicate = accounts.some((a) =>
            String(a._id) !== String(account._id) && (a.name || '').toLowerCase() === clean.toLowerCase());
        if (duplicate) {
            return {success: false, message: `You already have an account named "${clean}"`};
        }

        await PaperAccount.updateOne({_id: account._id, userId}, {$set: {name: clean}});
        revalidateAccountPaths();
        return {success: true, message: `Renamed to "${clean}"`};
    } catch (error) {
        if (isDuplicateKeyError(error)) {
            return {success: false, message: 'You already have an account with that name'};
        }
        console.error('Error renaming account:', error);
        return {success: false, message: 'Could not rename the account'};
    }
};

// Reset one paper account: back to starting cash, no positions, cleared trade log
// and performance history, with inception re-anchored to now. Preserves the account's
// own starting balance unless a new one is passed.
export const resetPaperAccount = async (accountId: string, startingBalance?: number): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};

        const account = await getOwnedAccount(userId, accountId);
        if (!account) return {success: false, message: 'Account not found'};

        const balance = startingBalance === undefined
            ? (account.startingBalance || PAPER_STARTING_BALANCE)
            : resolveStartingBalance(startingBalance);
        if (balance === null) return {success: false, message: STARTING_BALANCE_ERROR};

        await restartAccount(userId, account, balance, {sweepLegacyTrades: true});

        revalidateAccountPaths();
        return {success: true, message: `${account.name || 'Account'} reset to $${balance.toLocaleString('en-US')}`};
    } catch (error) {
        console.error('Error resetting account:', error);
        return {success: false, message: 'Reset failed'};
    }
};

// Delete a paper account and everything scoped to it (lib/trading/lifecycle).
export const deletePaperAccount = async (accountId: string): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};

        const {deletedId, ...result} = await deleteOwnedAccount(userId, accountId);
        if (!deletedId) return result;

        await clearActiveAccountCookie(deletedId);

        revalidateAccountPaths();
        return result;
    } catch (error) {
        console.error('Error deleting account:', error);
        return {success: false, message: 'Could not delete the account'};
    }
};
