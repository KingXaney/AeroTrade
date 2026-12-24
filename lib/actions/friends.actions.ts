'use server';

import {revalidatePath} from "next/cache";
import {SIGN_IN_NEEDED} from "@/lib/learn/copy/look";
import {Types} from "mongoose";
import {connectToDatabase} from "@/database/mongoose";
import Friendship from "@/database/models/friendship.model";
import {getCurrentUserId} from "@/lib/auth/session";
import {pendingRequestsFull, withinFriendRequestLimit} from "@/lib/friends/limits";
import {findUserByEmail} from "@/lib/friends/store";
import {FRIEND_REQUEST_COPY} from "@/lib/learn/copy/friends";
import {takeRateLimit} from "@/lib/rate-limit";
import type {ActionResult} from '@/lib/actions/types';

// The friends' writes, each for the signed-in user. The reads are lib/friends/store.ts.

// A request looks the address up among the accounts, and what follows says whether one is
// registered there (the answers below, then the Sent list on /friends). So every call is counted
// per reader by the hour, and refused while the reader's own requests waiting for an answer are
// at their cap (lib/friends/limits.ts) — both before the lookup, so neither refusal says anything
// about the address. A request that was sent is answered without the name the address is
// registered under.
export const sendFriendRequest = async (email: string): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};
        if (!(await withinFriendRequestLimit(userId, takeRateLimit))) return {success: false, message: FRIEND_REQUEST_COPY.tooFast};

        await connectToDatabase();
        const pending = await Friendship.countDocuments({requesterId: userId, status: 'pending'});
        if (pendingRequestsFull(pending)) return {success: false, message: FRIEND_REQUEST_COPY.pendingFull};

        const target = await findUserByEmail(email);
        if (!target) return {success: false, message: 'No user found with that email'};
        if (target.id === userId) return {success: false, message: "You can't add yourself"};

        const existing = await Friendship.findOne({
            $or: [
                {requesterId: userId, addresseeId: target.id},
                {requesterId: target.id, addresseeId: userId},
            ],
        }).lean();
        if (existing) {
            return {
                success: false,
                message: existing.status === 'accepted' ? 'You are already friends' : 'A request is already pending',
            };
        }

        await Friendship.create({requesterId: userId, addresseeId: target.id, status: 'pending'});
        revalidatePath('/friends');
        return {success: true, message: FRIEND_REQUEST_COPY.sent};
    } catch (error) {
        console.error('Error sending friend request:', error);
        return {success: false, message: 'Could not send request'};
    }
};

export const respondToFriendRequest = async (friendshipId: string, accept: boolean): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};
        if (!Types.ObjectId.isValid(friendshipId)) return {success: false, message: 'Invalid request'};

        await connectToDatabase();
        const link = await Friendship.findById(friendshipId);
        if (!link || link.addresseeId !== userId || link.status !== 'pending') {
            return {success: false, message: 'Request not found'};
        }

        if (accept) {
            link.status = 'accepted';
            await link.save();
        } else {
            await link.deleteOne();
        }
        revalidatePath('/friends');
        return {success: true, message: accept ? 'Friend added' : 'Request declined'};
    } catch (error) {
        console.error('Error responding to friend request:', error);
        return {success: false, message: 'Could not update request'};
    }
};

export const removeFriend = async (friendshipId: string): Promise<ActionResult> => {
    try {
        const userId = await getCurrentUserId();
        if (!userId) return {success: false, message: SIGN_IN_NEEDED};
        if (!Types.ObjectId.isValid(friendshipId)) return {success: false, message: 'Invalid request'};

        await connectToDatabase();
        const link = await Friendship.findById(friendshipId);
        if (!link || (link.requesterId !== userId && link.addresseeId !== userId)) {
            return {success: false, message: 'Friend not found'};
        }
        await link.deleteOne();
        revalidatePath('/friends');
        return {success: true, message: 'Friend removed'};
    } catch (error) {
        console.error('Error removing friend:', error);
        return {success: false, message: 'Could not remove friend'};
    }
};
