// A live hand always has something due (./always-due), the check fixtures.checkInvariants and
// simulate.test's checkState hold every state to. Here: it passes in every phase a hand is live in,
// at a paused table and at a closing one, and at every state of seeded nights of each game — the
// shared generator's, whose Triple T nights no other test holds to the table's invariants; and it
// bites. A live hand put into a phase the clock does not name, a hand whose deadline or next street
// went missing — in every phase at a paused table and at a closing one as at any other, so neither
// can be written into the check as an exception — a closed table still holding a live hand, and a
// clock that names another kind, another time or another turn than the phase is owed each fail, with
// a message that says which.

import {describe, expect, it} from 'vitest';
import {nextDue} from '@/lib/poker-night/clock';
import {TIMING} from '@/lib/poker-night/config';
import {forceClose} from '@/lib/poker-night/engine';
import {isLive} from '@/lib/poker-night/seats';
import type {Due, Hand, TableState, Variant} from '@/lib/poker-night/types';
import {dueProblem, OWN_DUE} from './always-due';
import {A, F, checkInvariants, deal, host, moves, nowOf, ok, randomNight, table} from './fixtures';

const GRACE = TIMING.TURN_GRACE_MS;

// Three players, blinds 10/20: seat 2, the button, is first to act.
const three = (config = {}): TableState => table({0: 1000, 1: 1000, 2: 1000}, {config, lastBigBlind: 0});
const betting = (): TableState => deal(three());
const throwAway = (): TableState => deal(three({variant: 'triple-t'}));
const runOut = (): TableState => moves(deal(three()), A, A, A);

// A state in each phase a hand is live in, with what its hand loses for nothing to be due. The first
// test holds the list to the phases of the tests' own table, so a phase added there needs its row
// here, and every test that walks the list then meets it — at a paused and at a closing table too.
const LIVE: readonly {phase: Hand['phase']; make: () => TableState; loses: Partial<Hand>}[] = [
    {phase: 'betting', make: betting, loses: {deadline: null}},
    {phase: 'discard', make: throwAway, loses: {deadline: null}},
    {phase: 'runout', make: runOut, loses: {nextStreetAt: null}},
];

// The tables that are stopping and still hold their live hand, each with how the check's message
// says it: the host's pause and the host's end both wait for the hand in play, which the same clock
// runs to its end.
const STOPPING: readonly {said: string; status: TableState['status']; closing: boolean; of: (s: TableState) => TableState}[] = [
    {said: 'paused', status: 'paused', closing: false, of: (s) => ok(host(s, {op: 'pause'}))},
    {said: 'playing, closing', status: 'playing', closing: true, of: (s) => ok(host(s, {op: 'end'}))},
    {said: 'paused, closing', status: 'paused', closing: true, of: (s) => ok(host(ok(host(s, {op: 'pause'})), {op: 'end'}))},
];

// The same table with its hand changed in place: a state no step of the engine makes.
const withHand = (s: TableState, change: Partial<Hand>): TableState => ({...s, hand: {...s.hand!, ...change}});
// A phase no game has, so neither the clock nor the tests' table knows it: what a phase a later game
// adds looks like until the clock is taught it.
const UNKNOWN = 'no-such-phase' as Hand['phase'];

describe('a live hand', () => {
    it('always has something due, of the kind its phase is owed: its deadline\'s timeout while it is bet or thrown away, the next street while it runs out', () => {
        for (const {phase, make} of LIVE) {
            const s = make();
            expect(s.hand!.phase).toBe(phase);
            expect(dueProblem(s), phase).toBeNull();
            checkInvariants(s);
        }
        // Every phase the tests' own table names is one of these: a phase added there is met here.
        expect(LIVE.map(({phase}) => phase).sort()).toEqual(Object.keys(OWN_DUE).sort());
    });

    it('has it in every phase at a paused table and at one closing once its host ended it, and no closed table holds a live hand', () => {
        for (const {phase, make} of LIVE) {
            const s = make();
            for (const {said, status, closing, of} of STOPPING) {
                const stopping = of(s);
                expect([stopping.status, stopping.closing, stopping.hand!.phase], `${phase}, ${said}`).toEqual([status, closing, phase]);
                // The host's word stopped no clock: what was due is due.
                expect(nextDue(stopping), `${phase}, ${said}`).toEqual(nextDue(s));
                checkInvariants(stopping);
            }
        }
        // The host's end waits for the hand: the table closes as it completes.
        const s = betting();
        const ended = moves(ok(host(s, {op: 'end'})), F, F);
        expect([ended.status, ended.hand!.phase]).toEqual(['closed', 'complete']);
        // A close by force calls the hand off first.
        const forced = forceClose(s, nowOf(s));
        expect([forced.status, forced.hand!.phase]).toEqual(['closed', 'complete']);
        checkInvariants(forced);
    });

    it('has it at every state of seeded nights of each game, every phase met', () => {
        const nights: [Variant, number][] = [['holdem', 12], ['plo', 6], ['triple-t', 6]];
        const met: Record<string, number> = {};
        for (const [variant, seeds] of nights) {
            for (let seed = 1; seed <= seeds; seed++) {
                for (const {state} of randomNight(seed, 500, variant)) {
                    if (!isLive(state.hand)) continue;
                    expect(dueProblem(state), `${variant}, seed ${seed}`).toBeNull();
                    met[state.hand.phase] = (met[state.hand.phase] ?? 0) + 1;
                }
            }
        }
        expect(Object.keys(met).sort()).toEqual(Object.keys(OWN_DUE).sort());
    });
});

describe('the check', () => {
    it('fails a live hand in a phase the clock does not name', () => {
        const s = betting();
        checkInvariants(s);
        expect(() => checkInvariants(withHand(s, {phase: UNKNOWN}))).toThrow(/^a live hand with nothing due \(phase no-such-phase, /);
    });

    it('fails a betting hand with no deadline', () => {
        const s = betting();
        checkInvariants(s);
        expect(() => checkInvariants(withHand(s, {deadline: null}))).toThrow(/^a live hand with nothing due \(phase betting, actor 2, deadline null, /);
    });

    it('fails a throw-away with no deadline, a run-out with no next street and a closed table still holding a live hand', () => {
        expect(() => checkInvariants(withHand(throwAway(), {deadline: null}))).toThrow(/^a live hand with nothing due \(phase discard, actor null, deadline null, /);
        expect(() => checkInvariants(withHand(runOut(), {nextStreetAt: null}))).toThrow(/^a live hand with nothing due \(phase runout, .* next street null, /);
        expect(() => checkInvariants({...betting(), status: 'closed'})).toThrow(/^a live hand with nothing due \(phase betting, .* table closed\)$/);
    });

    // The exception that would hide a stalled table: "it is paused" or "it is closing" reads like a
    // reason for nothing to be due, and neither is one — the hand in play is still played out.
    it('fails in every phase at a paused, a closing and a closed table as at any other, the message saying which: none is an exception', () => {
        const nothingDue = (phase: string, table: string) => new RegExp(`^a live hand with nothing due \\(phase ${phase}, .*, table ${table}\\)$`);
        for (const {phase, make, loses} of LIVE) {
            for (const {said, of} of STOPPING) {
                const stopping = of(make());
                checkInvariants(stopping);
                expect(() => checkInvariants(withHand(stopping, loses)), `${phase}, ${said}`).toThrow(nothingDue(phase, said));
                expect(() => checkInvariants(withHand(stopping, {phase: UNKNOWN})), `${phase}, ${said}`).toThrow(nothingDue('no-such-phase', said));
            }
            // Nor is a closed table, whatever phase its hand was left in: nothing wakes one.
            expect(() => checkInvariants({...make(), status: 'closed'}), `${phase}, closed`).toThrow(nothingDue(phase, 'closed'));
        }
    });

    it('fails a clock that names another kind, another time or another turn than the phase is owed', () => {
        const s = betting();
        const deadline = s.hand!.deadline!;
        const due: Due = {kind: 'timeout', at: deadline + GRACE, turn: s.turn};
        expect(nextDue(s)).toEqual(due);
        expect(dueProblem(s, due)).toBeNull();
        expect(dueProblem(s, {kind: 'street', at: due.at})).toContain('a live hand with a street due where its phase is owed a timeout (phase betting, ');
        expect(dueProblem(s, {kind: 'start', at: due.at})).toContain('a live hand with a start due where its phase is owed a timeout (');
        expect(dueProblem(s, {...due, at: deadline})).toContain(`a live hand's timeout due at ${deadline}, not at its deadline plus the grace, ${deadline + GRACE} (`);
        expect(dueProblem(s, {...due, turn: s.turn - 1})).toContain(`a live hand's timeout due for turn ${s.turn - 1}, not the table's, ${s.turn} (`);
        const r = runOut();
        const street = r.hand!.nextStreetAt!;
        expect(dueProblem(r, {kind: 'street', at: street})).toBeNull();
        expect(dueProblem(r, {kind: 'timeout', at: street, turn: r.turn})).toContain('a live hand with a timeout due where its phase is owed a street (phase runout, ');
        expect(dueProblem(r, {kind: 'street', at: street + 1})).toContain(`a live hand's street due at ${street + 1}, not at its run-out's next street, ${street} (`);
        // And whatever a clock names in a phase the tests' own table has no row for.
        expect(dueProblem(withHand(s, {phase: UNKNOWN}), due)).toContain('a live hand with a timeout due in a phase the tests\' own table does not know (phase no-such-phase, ');
    });

    it('says nothing of a hand that is over or of a table with none, whatever is due', () => {
        const over = moves(betting(), F, F);
        expect(over.hand!.phase).toBe('complete');
        for (const s of [over, three()]) {
            for (const due of [undefined, null, {kind: 'street', at: 0} as const]) expect(dueProblem(s, due)).toBeNull();
        }
    });
});
