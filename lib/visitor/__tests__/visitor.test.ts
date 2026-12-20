import {describe, expect, it} from 'vitest';
import {isBrokerOwner} from '@/lib/broker/config';
import {isLabOwner, seesOwnerParts} from '@/lib/lab/owner';
import {VISITOR, VISITOR_ID, hasVisitorCookie, isVisitor} from '@/lib/visitor/visitor';

const env = {LAB_OWNER_EMAILS: 'owner@example.com', BROKER_OWNER_EMAILS: 'owner@example.com'};

describe('the visitor', () => {
    it('is a system owner, so no sign-up can be it and no deletion can reach it', () => {
        expect(VISITOR_ID.startsWith('system:')).toBe(true);
        expect(isVisitor(VISITOR.id)).toBe(true);
        for (const id of [null, undefined, '', 'user-1', 'system:strategies']) expect(isVisitor(id)).toBe(false);
    });

    it('is shown the owner\'s parts and is never the owner', () => {
        expect(seesOwnerParts(VISITOR, env)).toBe(true);
        expect(isLabOwner(VISITOR.email, env)).toBe(false);
        expect(isBrokerOwner(VISITOR.email, env)).toBe(false);
        // Not even where the list is empty or malformed, and an empty email could match an empty entry.
        for (const list of ['', ',', ' , ']) {
            expect(isLabOwner(VISITOR.email, {LAB_OWNER_EMAILS: list})).toBe(false);
            expect(isBrokerOwner(VISITOR.email, {BROKER_OWNER_EMAILS: list, LAB_OWNER_EMAILS: list})).toBe(false);
        }
    });

    it('changes nothing for an account: the owner sees those parts, nobody else does', () => {
        expect(seesOwnerParts({id: 'u1', email: 'owner@example.com'}, env)).toBe(true);
        expect(seesOwnerParts({id: 'u2', email: 'someone@example.com'}, env)).toBe(false);
    });

    it('reads its cookie whole', () => {
        expect(hasVisitorCookie('1')).toBe(true);
        for (const value of [undefined, null, '', '0', 'true', '11']) expect(hasVisitorCookie(value)).toBe(false);
    });
});
