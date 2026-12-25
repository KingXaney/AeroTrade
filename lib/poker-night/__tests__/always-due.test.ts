// A live hand always has something due (./always-due), the check fixtures.checkInvariants and
// simulate.test's checkState hold every state to. Here: it passes in every phase a hand is live in,
// at a paused table and at a closing one, and at every state of seeded nights of each game — the
// shared generator's, whose Triple T nights no other test holds to the table's invariants; and it
// bites. A live hand put into a phase the clock does not name, a hand whose deadline or next street
// went missing — in every phase at a paused table and at a closing one as at any other, so neither
// can be written into the check as an exception — a closed table still holding a live hand, and a
// clock that names another kind, another time or another turn than the phase is owed each fail, with
// a message that says which.
//
// And the engine takes what is due: the step the clock names is handed to the reducer at its own
// time, as clock.advance sends it. A hand whose step is thrown on fails — the actor already folded,
// already all in, a seat not dealt in, its seat emptied, and one live hand of a single card, which
// every other check passes until the last move before its showdown — and so does a step refused,
// answered with the state it was given, or answered with another in which the same step is still due
// (the reducer's untouched copy, what a step that stops early leaves), the message saying which. And
// a table that is stopping is stepped on from there — closing, paused or both, an all-in's run-out
// street by street and the betting turn by turn, to the hand's end, every invariant held at each
// step: the stopping tables above are checked on a state made before the stop, and a table that
// stalled on the first step after it would pass them.

import {describe, expect, it} from 'vitest';
import {nextDue} from '@/lib/poker-night/clock';
import {TIMING} from '@/lib/poker-night/config';
import {forceClose} from '@/lib/poker-night/engine';
import {isLive} from '@/lib/poker-night/seats';
import type {Due, Hand, TableState, Variant} from '@/lib/poker-night/types';
import {dueProblem, OWN_DUE} from './always-due';
import {A, F, checkInvariants, deal, host, moves, nowOf, ok, randomNight, table} from './fixtures';
import {advance} from '@/lib/poker-night/clock';
import {FULL_DECK} from '@/lib/poker-night/deck';
import {reduce} from '@/lib/poker-night/engine';
import type {HandSeat, Reduced, TableAction} from '@/lib/poker-night/types';
import {C, X} from './fixtures';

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

// The other half of the check: what is due is taken. The clock names a step for each hand below as
// it would for any — the right kind, at the right time, for the table's turn — so the check that
// only asked the clock passed every one, and a table holding one would never move again.
describe('the step that is due', () => {
    // The same table with one player's row in the hand changed in place.
    const withRow = (s: TableState, seat: number, change: Partial<HandSeat>): TableState =>
        withHand(s, {seats: s.hand!.seats.map((p) => (p.seat === seat ? {...p, ...change} : p))});
    // What the clock names is right by the tests' own table: handed in as a test's own answer it is
    // held to the table alone, which is all the check asked before it took the step.
    const namedRight = (s: TableState): void => {
        const due = nextDue(s);
        expect(due).not.toBeNull();
        expect(dueProblem(s, due)).toBeNull();
    };
    const source = {deck: () => [...FULL_DECK], draw: () => 0};

    it('is handed to the reducer as the clock sends it — the turn\'s timeout at the deadline plus the grace, the next street at its time — and is taken', () => {
        for (const {phase, make} of LIVE) {
            const s = make();
            const sent: TableAction[] = [];
            const made: Reduced[] = [];
            expect(dueProblem(s, undefined, (state, action) => {
                sent.push(action);
                made.push(reduce(state, action));
                return made[made.length - 1];
            }), phase).toBeNull();
            expect(sent, phase).toEqual([
                phase === 'runout' ? {type: 'deal-street', at: s.hand!.nextStreetAt} : {type: 'timeout', turn: s.turn, at: s.hand!.deadline! + GRACE},
            ]);
            // The clock's own step at that moment is the same one: one step, to the same state.
            const taken = ok(made[0], phase);
            expect(taken, phase).not.toBe(s);
            const ran = advance(s, sent[0].at, source);
            expect([ran.steps, ran.state], phase).toEqual([1, taken]);
            // A millisecond earlier the engine refuses it: the step is tried at the first moment the
            // clock would send it, where a guard off by one shows.
            expect(reduce(s, {...sent[0], at: sent[0].at - 1}), phase).toEqual({ok: false, reason: 'not-due'});
        }
    });

    it('is not tried for a test\'s own answer, for a hand that is over or for a table with none', () => {
        const never = (): never => {
            throw new Error('the step was applied');
        };
        const s = betting();
        expect(dueProblem(s, nextDue(s), never)).toBeNull();
        expect(dueProblem(moves(s, F, F), undefined, never)).toBeNull();
        expect(dueProblem(three(), undefined, never)).toBeNull();
    });

    it('fails a hand whose timeout the engine throws on: the actor already folded, already all in, a seat not dealt in, the actor\'s seat emptied', () => {
        const s = betting();
        expect(s.hand!.actor).toBe(2);
        const stuck: readonly [string, TableState, number][] = [
            ['already folded', withRow(s, 2, {folded: true}), 2],
            ['already all in', withRow(s, 2, {allIn: true}), 2],
            ['a seat not dealt in', withHand(s, {actor: 7}), 7],
            ['its seat emptied', {...s, seats: s.seats.map((seat, i) => (i === 2 ? null : seat))}, 2],
        ];
        for (const [what, state, actor] of stuck) {
            namedRight(state);
            // The clock itself dies on the step, whoever runs it.
            expect(() => advance(state, nextDue(state)!.at, source), what).toThrow();
            expect(dueProblem(state), what).toMatch(new RegExp(`^a live hand's timeout is due and the engine throws on it, .+ \\(phase betting, actor ${actor}, deadline ${s.hand!.deadline}, next street null, table playing\\)$`));
        }
    });

    it('fails a hand every other check passes: PLO with one live hand of a single card, at the last move before its showdown', () => {
        // A hand no step of the engine makes: on the flop, nobody owing, the small blind holds one card.
        // Nothing reads a hand's value until the showdown, so it is checked down — and the showdown throws.
        const flop = moves(deal(three({variant: 'plo'})), C, C, X);
        let s = withRow(flop, 0, {hole: flop.hand!.seats.find((p) => p.seat === 0)!.hole.slice(0, 1)});
        for (let checks = 0; checks < 8; checks++) {
            // Every invariant holds, the step that is due among them: a check that ends nothing.
            checkInvariants(s);
            s = moves(s, X);
        }
        expect([s.hand!.street, s.hand!.phase, s.hand!.actor]).toEqual(['river', 'betting', 2]);
        // The last to act on the river: the timeout checks for them, and the showdown it opens throws.
        namedRight(s);
        expect(() => moves(s, X)).toThrow();
        expect(() => checkInvariants(s)).toThrow(/^a live hand's timeout is due and the engine throws on it, .+ \(phase betting, actor 2, /);
    });

    // Today's reducer refuses no step the clock names for a state of whole times — its guards are the
    // clock's conditions over again — and answers none with the state it was given: the hands above
    // are thrown on. So each way a step can fail to be taken is shown with a reducer handed in.
    it('fails, in every phase, a step thrown on, refused or answered with the state as it was, the message saying which', () => {
        for (const {phase, make} of LIVE) {
            const s = make();
            const owed = OWN_DUE[phase as keyof typeof OWN_DUE];
            const told = (how: string) => new RegExp(`^a live hand's ${owed} is due and the engine ${how} \\(phase ${phase}, .*, table playing\\)$`);
            expect(dueProblem(s), phase).toBeNull();
            expect(dueProblem(s, undefined, () => {
                throw new Error('no such step');
            }), phase).toMatch(told('throws on it, no such step'));
            expect(dueProblem(s, undefined, () => ({ok: false, reason: 'stale'})), phase).toMatch(told('refuses it, stale'));
            expect(dueProblem(s, undefined, (state) => ({ok: true, state, hands: [], ledgerDirty: false, kicked: null})), phase).toMatch(told('hands back the state it was given'));
        }
    });

    // The reducer hands back the state it was given only where a step says it changes nothing. A step
    // that stops early without a word is answered with the reducer's untouched copy: another object,
    // so the test above passes it, and the same table, so the step is due again at once and the hand
    // never moves. What tells a step taken is the clock, asked of the state the step made.
    it('fails, in every phase, a step answered with a copy of the state as it was, or with one changed where the clock does not look: the same step is still due', () => {
        const answer = (state: TableState): Reduced => ({ok: true, state, hands: [], ledgerDirty: false, kicked: null});
        for (const {phase, make} of LIVE) {
            const s = make();
            const owed = OWN_DUE[phase as keyof typeof OWN_DUE];
            const named = nextDue(s)!;
            const left = new RegExp(`^a live hand's ${owed} is due and the engine leaves the same step due \\(phase ${phase}, .*, table playing\\)$`);
            const problem = (made: TableState) => dueProblem(s, undefined, () => answer(made));
            // The untouched copy: the state in every field, and not the state.
            const copy = structuredClone(s);
            expect(copy, phase).toEqual(s);
            expect(copy, phase).not.toBe(s);
            expect(problem(copy), phase).toMatch(left);
            // Changed, and the hand where it was: nothing the clock reads moved.
            expect(problem({...copy, configV: copy.configV + 1}), phase).toMatch(left);
            expect(problem(withHand(copy, {logDropped: copy.hand!.logDropped + 1})), phase).toMatch(left);

            // A step is its kind, its time and, for a timeout, its turn: an answer that moved any one
            // of them took it. The time, a millisecond on:
            const later = owed === 'timeout' ? {deadline: copy.hand!.deadline! + 1} : {nextStreetAt: copy.hand!.nextStreetAt! + 1};
            expect(problem(withHand(copy, later)), phase).toBeNull();
            // The turn — which no street has, so a run-out with only its turn moved is where it was:
            const turned = problem({...copy, turn: copy.turn + 1});
            if (owed === 'timeout') expect(turned, phase).toBeNull();
            else expect(turned, phase).toMatch(left);
            // The kind, at the same time: where a timeout was due, a run-out whose street is due at
            // that moment; where a street was, a turn whose timeout is.
            const [closed, then]: [Partial<Hand>, Due] = owed === 'timeout'
                ? [{phase: 'runout', actor: null, deadline: null, nextStreetAt: named.at}, {kind: 'street', at: named.at}]
                : [{phase: 'betting', actor: 2, deadline: named.at - GRACE, nextStreetAt: null}, {kind: 'timeout', at: named.at, turn: s.turn}];
            expect(nextDue(withHand(copy, closed)), phase).toEqual(then);
            expect(problem(withHand(copy, closed)), phase).toBeNull();
            // And a hand the step ended: whatever comes due next is the table's, never that step.
            expect(problem(withHand(copy, {phase: 'complete', actor: null, deadline: null, nextStreetAt: null})), phase).toBeNull();
        }
    });
});

// A table that is stopping, stepped on from the stop to the hand's end. The host's end and the
// host's pause both wait for the hand in play, and the tests above hold that on a state made before
// the stop; here the hand is taken forward at the stopping table — the run-out of an all-in street
// by street, the betting turn by turn — with every invariant held at each step, so a table that
// would stall on a step taken after the stop fails at that step. A table can be both — paused, then
// ended by its host — and that one is stepped on as well: a stall that needs both, a step that stops
// only at a table paused and closing, is met at neither of the other two.
describe('a live hand at a stopping table, stepped to its end', () => {
    // Stacks of two big blinds, so going all in is open under PLO's pot limit too.
    const short = (config = {}): TableState => table({0: 40, 1: 40, 2: 40}, {config, lastBigBlind: 0});
    const STOPS: readonly {said: string; stop: (s: TableState) => TableState; status: TableState['status']; closing: boolean; ends: TableState['status']}[] = [
        {said: 'closing', stop: (s) => ok(host(s, {op: 'end'})), status: 'playing', closing: true, ends: 'closed'},
        {said: 'paused', stop: (s) => ok(host(s, {op: 'pause'})), status: 'paused', closing: false, ends: 'paused'},
        // The host's end outlasts the pause: the table closes as the hand completes.
        {said: 'paused and closing', stop: (s) => ok(host(ok(host(s, {op: 'pause'})), {op: 'end'})), status: 'paused', closing: true, ends: 'closed'},
    ];
    const GAMES: readonly {game: string; config: {variant?: Variant; boards?: 1 | 2 | 3}; boards: number}[] = [
        {game: 'Texas hold\'em', config: {}, boards: 1},
        {game: 'PLO on three boards', config: {variant: 'plo', boards: 3}, boards: 3},
    ];
    for (const {said, stop, status, closing, ends} of STOPS) {
        for (const {game, config, boards} of GAMES) {
            it(`runs an all-in out street by street at a ${said} table, something due and taken at every step (${game})`, () => {
                let s = stop(moves(deal(short(config)), A, A, A));
                expect([s.status, s.closing, s.hand!.phase, s.hand!.boards.length]).toEqual([status, closing, 'runout', boards]);
                let streets = 0;
                while (s.hand!.phase === 'runout' && streets < 6) {
                    checkInvariants(s);
                    s = ok(reduce(s, {type: 'deal-street', at: s.hand!.nextStreetAt!}), 'deal-street');
                    streets++;
                }
                checkInvariants(s);
                // The flop, the turn and the river with its showdown: the hand is over, and the table
                // is what its host asked for.
                expect([streets, s.hand!.phase, s.status]).toEqual([3, 'complete', ends]);
                expect(nextDue(s)).toBeNull();
            });

            it(`plays the betting on turn by turn at a ${said} table, something due and taken at every step (${game})`, () => {
                let s = stop(deal(three(config)));
                expect([s.status, s.closing, s.hand!.phase, s.hand!.boards.length]).toEqual([status, closing, 'betting', boards]);
                // Two calls and a check before the flop, then three checks a street.
                for (const move of [C, C, X, X, X, X, X, X, X, X, X, X]) {
                    checkInvariants(s);
                    expect(s.hand!.phase).toBe('betting');
                    s = moves(s, move);
                }
                checkInvariants(s);
                expect([s.hand!.phase, s.hand!.result!.showdown, s.status]).toEqual(['complete', true, ends]);
                expect(nextDue(s)).toBeNull();
            });
        }
    }
});
