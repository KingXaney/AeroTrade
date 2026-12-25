// A live hand always has something due, and the engine takes it. Nothing wakes a poker night table
// on a timer: the lazy clock (lib/poker-night/clock) applies whatever nextDue names when a request
// arrives, and the clock leader's tick is armed for its time. So a live hand the clock names nothing
// for is a table stopped until it idles out twelve hours later — nobody on the clock, no tick armed,
// no deal — and no other check notices, since each passes on a hand that merely waits. A phase the
// clock does not know would leave every hand that enters it there.
//
// A step the clock names and the engine does not take is the same table. clock.advance stops without
// a word at a step the reducer refuses, and a step the reducer throws on fails every request that
// runs the clock — the tick, a move, a join — so the hand stays where it is, with something due for
// good. Today the clock's conditions repeat the reducer's guards by hand, and older checks happen to
// fail the states that part them; a phase a later game adds — a draw — brings a due step of its own,
// where neither is given.
//
// So every state is held to both (fixtures.checkInvariants, simulate.test's checkState). What is due
// is asked of the clock's own function, never of a copy of its rules, and held to the tests' own
// table of what each phase is owed — so a phase the clock forgets, or names the wrong thing for,
// fails at the step that enters it. Then the step named is handed to the engine's own reducer at its
// own time, as the action clock.advance sends for it, and it must be taken: not thrown on, not
// refused, not answered with the state it was handed, and no longer due once it is answered. The
// reducer hands back the state it was given only where a step says it changes nothing; a step that
// stops early without a word is answered with its untouched copy — another object, the same table —
// so what tells a step taken is the clock: asked of the state the step made, it must not name that
// step again, the same kind at the same time for the same turn. One it does name is sent again at
// once and at every request after, and the hand never moves. The reducer writes nothing into what it
// is given, so the check changes no state: what the step made is asked that one thing and let go.
// always-due.test.ts holds the check itself to biting.
//
// The check has no exception, and the states that look like one are none (the test holds it to
// biting at a paused, a closing and a closed table in every phase, so an exception written in for
// any of them fails there):
// - a table paused, closing once its host ended it, or both, plays its live hand out on the same
//   clock (the test steps each on from the stop, street by street and turn by turn, to the hand's
//   end);
// - a closed table holds no live hand — the host's end waits for the hand to complete and a close by
//   force calls it off first (engine.forceClose) — so one that did would be holding chips for good;
// - a hand between a street's end and whoever acts next is inside one step of the reducer, and no
//   state is ever read there.

import {nextDue} from '@/lib/poker-night/clock';
import {TIMING} from '@/lib/poker-night/config';
import {reduce} from '@/lib/poker-night/engine';
import {isLive} from '@/lib/poker-night/seats';
import type {Due, Hand, Reduced, TableAction, TableState} from '@/lib/poker-night/types';

// The tests' own table, typed by hand: what the clock owes a hand in each phase it is live in. The
// betting and Triple T's throw-away end on the hand's deadline (a timeout, once the grace is past);
// an all-in run-out turns its next street; a deal is never owed a live hand. Keyed by every live
// phase, so one a later game adds does not compile until it says here what it is owed.
type LivePhase = Exclude<Hand['phase'], 'complete'>;
type Owed = Exclude<Due['kind'], 'start'>;
export const OWN_DUE: Readonly<Record<LivePhase, Owed>> = {discard: 'timeout', betting: 'timeout', runout: 'street'};

const WHEN: Readonly<Record<Owed, string>> = {timeout: 'its deadline plus the grace', street: 'its run-out\'s next street'};

// Whether two steps the clock names are one: the same kind at the same time and, a timeout, for the
// same turn.
const sameDue = (a: Due, b: Due): boolean => a.kind === b.kind && a.at === b.at && (a.kind !== 'timeout' || b.kind !== 'timeout' || a.turn === b.turn);

// What is wrong with what is due while a hand is live, or null: nothing is due (the table would
// stall); or not what the hand's phase is owed — another kind, another time, a timeout for another
// turn (which the engine refuses as stale: the same stall); or due and not taken — handed to the
// reducer at its own time, the step is thrown on, refused, answered with the state it was given, or
// answered with a state in which the same step is still due.
// `due` is the clock's own answer unless a test hands in another to see the check bite, and such an
// answer is held to the table alone: the step applied is only ever the clock's own. `take` is the
// engine's own reducer unless a test hands in another, to see that half bite too.
export const dueProblem = (s: TableState, due?: Due | null, take: (s: TableState, action: TableAction) => Reduced = reduce): string | null => {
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
    if (due !== undefined) return null;
    // The clock's own answer is then taken: the action clock.advance sends for it (a timeout for the
    // turn, or the next street; a deal is never owed a live hand, and was refused above), at the
    // step's own time — the first moment the clock sends it, where a guard a millisecond off shows.
    // (A time that is no whole millisecond is refused there, as the reducer refuses every action at
    // one: no step of the engine makes such a time and no stored state holds one.)
    const sent: TableAction = named.kind === 'timeout' ? {type: 'timeout', turn: named.turn, at: named.at} : {type: 'deal-street', at: named.at};
    let out: Reduced;
    try {
        out = take(s, sent);
    } catch (error) {
        return `a live hand's ${owed} is due and the engine throws on it, ${error instanceof Error ? error.message : String(error)} ${where}`;
    }
    if (!out.ok) return `a live hand's ${owed} is due and the engine refuses it, ${out.reason} ${where}`;
    if (out.state === s) return `a live hand's ${owed} is due and the engine hands back the state it was given ${where}`;
    // Another object is not yet a step taken: the reducer answers a step that stopped early with its
    // untouched copy. A step taken is no longer due — a timeout moved the turn on or closed the
    // betting, a street timed the next one later or ended the hand — so the clock, asked of the state
    // the step made, must not name it again.
    const again = nextDue(out.state);
    if (again !== null && sameDue(again, named)) return `a live hand's ${owed} is due and the engine leaves the same step due ${where}`;
    return null;
};
