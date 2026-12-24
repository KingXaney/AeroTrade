// A live hand always has something due. Nothing wakes a poker night table on a timer: the lazy clock
// (lib/poker-night/clock) applies whatever nextDue names when a request arrives, and the clock
// leader's tick is armed for its time. So a live hand the clock names nothing for is a table stopped
// until it idles out twelve hours later — nobody on the clock, no tick armed, no deal — and no other
// check notices, since each passes on a hand that merely waits. A phase the clock does not know
// would leave every hand that enters it there.
//
// So every state is held to this (fixtures.checkInvariants, simulate.test's checkState): asked of
// the clock's own function, never of a copy of its rules, and then held to the tests' own table of
// what each phase is owed — so a phase the clock forgets, or names the wrong thing for, fails at the
// step that enters it. always-due.test.ts holds the check itself to biting.
//
// The check has no exception, and the states that look like one are none (the test holds it to
// biting at a paused, a closing and a closed table in every phase, so an exception written in for
// any of them fails there):
// - a table paused, or closing once its host ended it, plays its live hand out on the same clock;
// - a closed table holds no live hand — the host's end waits for the hand to complete and a close by
//   force calls it off first (engine.forceClose) — so one that did would be holding chips for good;
// - a hand between a street's end and whoever acts next is inside one step of the reducer, and no
//   state is ever read there.

import {nextDue} from '@/lib/poker-night/clock';
import {TIMING} from '@/lib/poker-night/config';
import {isLive} from '@/lib/poker-night/seats';
import type {Due, Hand, TableState} from '@/lib/poker-night/types';

// The tests' own table, typed by hand: what the clock owes a hand in each phase it is live in. The
// betting and Triple T's throw-away end on the hand's deadline (a timeout, once the grace is past);
// an all-in run-out turns its next street; a deal is never owed a live hand. Keyed by every live
// phase, so one a later game adds does not compile until it says here what it is owed.
type LivePhase = Exclude<Hand['phase'], 'complete'>;
type Owed = Exclude<Due['kind'], 'start'>;
export const OWN_DUE: Readonly<Record<LivePhase, Owed>> = {discard: 'timeout', betting: 'timeout', runout: 'street'};

const WHEN: Readonly<Record<Owed, string>> = {timeout: 'its deadline plus the grace', street: 'its run-out\'s next street'};

// What is wrong with what is due while a hand is live, or null: nothing is due (the table would
// stall), or not what the hand's phase is owed — another kind, another time, a timeout for another
// turn (which the engine refuses as stale: the same stall). `due` is the clock's own answer unless
// a test hands in another to see the check bite.
export const dueProblem = (s: TableState, due?: Due | null): string | null => {
    const hand = s.hand;
    if (!isLive(hand)) return null;
    const named = due === undefined ? nextDue(s) : due;
    // The table by both its fields: one closing once its host ended it still reads 'playing' (or 'paused').
    const tableIs = s.closing ? `${s.status}, closing` : s.status;
    const where = `(phase ${hand.phase}, actor ${hand.actor}, deadline ${hand.deadline}, next street ${hand.nextStreetAt}, table ${tableIs})`;
    if (named === null) return `a live hand with nothing due ${where}`;
    // Read as a table that may lack a row: a state's phase is whatever was stored, not what the type says.
    const rows: Readonly<Partial<Record<Hand['phase'], Owed>>> = OWN_DUE;
    const owed = rows[hand.phase];
    if (owed === undefined) return `a live hand with a ${named.kind} due in a phase the tests' own table does not know ${where}`;
    if (named.kind !== owed) return `a live hand with a ${named.kind} due where its phase is owed a ${owed} ${where}`;
    const at = owed === 'timeout' ? (hand.deadline === null ? null : hand.deadline + TIMING.TURN_GRACE_MS) : hand.nextStreetAt;
    if (named.at !== at) return `a live hand's ${owed} due at ${named.at}, not at ${WHEN[owed]}, ${at} ${where}`;
    if (named.kind === 'timeout' && named.turn !== s.turn) return `a live hand's timeout due for turn ${named.turn}, not the table's, ${s.turn} ${where}`;
    return null;
};
