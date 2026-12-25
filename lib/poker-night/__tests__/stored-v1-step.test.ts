// Version 1's step, held by expectation.
//
// fixtures-v1.test.ts steps every version 1 baseline to today's version and holds what comes out to
// the step's own answer (migrate.v1ToV2 of the file, the number moved on): whatever the step does to
// a field, that comparison agrees with it. A step that kept a ledger event's time in milliseconds,
// rounded it where it should cut it, moved a request's time to seconds or dropped the deadline of
// the seat on the clock passed every test, as a review's one-token changes to the reader showed;
// so did one that emptied the order a paid hand was shown in, and a reader that lost almost any
// field of a PokerHand row written before version 2. Here what the reader must make of a stored
// version 1 state, and of such a row, is said from the files' own values, with no call to a step:
//
// - a ledger event's time, stored as milliseconds since the table was made, comes out as the whole
//   seconds that have passed — cut, never rounded: version 2 on reads it as seconds
//   (lib/poker-night/ledger), and the views say when a buy landed from it;
// - a request keeps its time as it is, milliseconds on the clock: the engine holds a request
//   REQUESTS.CHANGE_MS from that time before its player may change it or take it back;
// - the hand keeps its clock — the deadline of the seat it waits for, the next street's time in a
//   run-out — so a table read across the deploy times out and runs out when it would have;
// - every field the step has no word for comes out as stored: the table's, the hand's and, of a
//   hand that is over, its result's — when it ended and how, the refund, the order the hands were
//   shown in, each seat's net and the length of the reveal;
// - what the step does have words for comes out as the stored value in version 2's words, and
//   nothing else is added or lost: the config's numbers with the policy read and the game last,
//   each seat with leaveAfter off, the hand's one board as a run and a board, each pot paid in one
//   part with its amount and the seats that could win it, each shown hand as its cards, and the
//   lists version 2 added, empty;
// - a row written before version 2 reads as today's the same way: every field as stored, its one
//   board as a list of one, each player with no card thrown away and seen by nobody, each pot in
//   one part, each shown hand as its cards.
//
// The files are the version 1 baselines (state-v1.json, state-v1-showdown.json and the thirty-nine
// states of state-v1-corpus.json) and the one row of summary-v1.json. Between them the states keep
// ledger times a whole number of seconds, under half a second past one and half a second or more
// past one, requests, deadlines, run-outs and seventeen hands that are over, and each test counts
// the ones it stood on.
//
// What the files cannot tell is read from copies. A comparison with the files passes a reader that
// writes, at some place, the one value every file keeps there (a table unlocked, a pause of five
// seconds, a log with no line dropped), one that keeps the first winner of a pot alone or works
// its share out again from the pot (each pot the files keep was won by one seat, which took all
// of it), and one that takes a field for another the files keep equal (the row's hand is number 1
// with the button at seat 1). So a file is read again with those values moved — a copy no table
// wrote, which the reader takes all the same: it checks a state's shape, never its sums — and
// held to the same expectations; the test that reads a copy says what it moves, and for the
// states one test holds the copies to the files: every place the forty-one keep at one value is
// another in a copy. A ledger time before the table was made is read from a copy too.

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {nextDue} from '@/lib/poker-night/clock';
import {STATE_VERSION, TIMING} from '@/lib/poker-night/config';
import {migrateState, migrateSummary} from '@/lib/poker-night/migrate';
import type {HandSummary, TableState} from '@/lib/poker-night/types';
import {deepFreeze, T0} from './fixtures';

const read = <T>(name: string): T => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')) as T;

// A version 1 state as the files keep it: the fields these tests read by name, and the rest.
type Event = [at: number, kind: number, amount: number];
type Fields = Record<string, unknown>;
type OldPot = {amount: number; eligible: number[]; winners: number[]; shares: number[]};
type OldShown = {seat: number; cards: number[]; value: number | null; best: number[]};
type OldResult = Fields & {showdown: boolean; refund: unknown; showOrder: number[]; revealMs: number; pots: OldPot[]; hands: OldShown[]};
type OldHand = Fields & {
    phase: string; actor: number | null; deadline: number | null; nextStreetAt: number | null; deck: number[]; board: number[]; logDropped: number;
    seats: (Fields & {pre: unknown})[]; result: OldResult | null;
};
type OldSeat = Fields & {pid: string; sitOutNext: boolean};
type Old = Fields & {
    v: number; turn: number; hostPid: string; createdAt: number; settings: Fields; config: Fields & {rebuys: string; pauseSeconds: number};
    seats: (OldSeat | null)[]; ledger: (Fields & {pid: string; events: Event[]})[]; requests: Fields[]; hand: OldHand | null;
};
type Named = {kind: string; state: Old};

const CORPUS: Named[] = read<{states: Named[]}>('state-v1-corpus.json').states.map(({kind, state}, k) => ({kind: `state-v1-corpus.json ${k} (${kind})`, state}));
const FLOP: Named = {kind: 'state-v1.json', state: read<Old>('state-v1.json')};
const SHOWDOWN: Named = {kind: 'state-v1-showdown.json', state: read<Old>('state-v1-showdown.json')};
const ALL: Named[] = [FLOP, SHOWDOWN, ...CORPUS];
// The corpus's first state of a kind.
const first = (kind: string): Named => CORPUS.find((entry) => entry.kind.endsWith(`(${kind})`))!;

// A copy of a file with something moved, under a name that says what.
const moved = (from: Named, what: string, change: (state: Old) => void): Named => {
    const state = structuredClone(from.state);
    change(state);
    return {kind: `${from.kind}, ${what}`, state};
};

// What the reader makes of a stored state: today's version, from a copy frozen all the way down, so
// a step that wrote into what it was handed would throw here.
const stepped = ({kind, state}: Named): TableState => {
    expect(state.v, kind).toBe(1);
    const out = migrateState(deepFreeze(structuredClone(state)));
    expect(out, kind).not.toBeNull();
    expect(out!.v, kind).toBe(STATE_VERSION);
    return out!;
};

// A plain copy of a field of the state handed back, to compare with what the file holds.
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

// Every value a list of stored things keeps, by its place — the way to it with each index taken
// out, so every seat's stack is one place: a number, a flag or a text (a null and an empty list
// say nothing). And the places the list keeps at one value alone, with that value.
const valuesAt = (list: unknown[]): Map<string, Set<unknown>> => {
    const seen = new Map<string, Set<unknown>>();
    const walk = (value: unknown, place: string): void => {
        if (Array.isArray(value)) value.forEach((item) => walk(item, `${place}[]`));
        else if (typeof value === 'object' && value !== null) Object.entries(value).forEach(([key, inner]) => walk(inner, place === '' ? key : `${place}.${key}`));
        else if (value !== null) seen.set(place, (seen.get(place) ?? new Set<unknown>()).add(value));
    };
    list.forEach((one) => walk(one, ''));
    return seen;
};
const oneValued = (list: unknown[]): Record<string, unknown> =>
    Object.fromEntries([...valuesAt(list)].filter(([, values]) => values.size === 1).map(([place, values]) => [place, [...values][0]]));

// A stored pot and a stored shown hand as version 2 on keeps them: the pot paid in one part — its
// winners and its shares the one list of each — with its amount and the seats that could win it as
// they were, and the hand as its seat and its cards, the value and the five that play left to be
// read from them.
const inOnePart = ({amount, eligible, winners, shares}: OldPot): unknown => ({amount, eligible, winners: [winners], shares: [shares]});
const asItsCards = ({seat, cards}: OldShown): unknown => ({seat, cards});

describe('version 1\'s step, by what the files hold', () => {
    it('reads every baseline', () => {
        expect(ALL).toHaveLength(41);
        for (const entry of ALL) stepped(entry);
    });

    it('cuts each ledger event\'s time from milliseconds to whole seconds, and keeps its kind, its amount and the row it is in', () => {
        const times = {none: 0, whole: 0, underHalf: 0, halfOrMore: 0};
        for (const entry of ALL) {
            const out = stepped(entry);
            expect(out.ledger, entry.kind).toHaveLength(entry.state.ledger.length);
            entry.state.ledger.forEach(({events, ...row}, r) => {
                const {events: outEvents, ...outRow} = out.ledger[r];
                expect(outRow, `${entry.kind}, ${row.pid}'s row`).toEqual(row);
                expect(outEvents, `${entry.kind}, ${row.pid}'s events`).toEqual(events.map(([ms, kind, amount]) => [Math.floor(ms / 1000), kind, amount]));
                for (const [ms] of events) times[ms === 0 ? 'none' : ms % 1000 === 0 ? 'whole' : ms % 1000 < 500 ? 'underHalf' : 'halfOrMore']++;
            });
        }
        // The times the files keep: at the table's making; a whole number of seconds after it; and
        // past a whole second by under half of one (where rounding up would add a second) and by
        // half or more (where rounding to the nearest would too).
        expect(times).toEqual({none: 186, whole: 3, underHalf: 122, halfOrMore: 93});
    });

    it('cuts them as written out for one table: 40,570 ms is second 40, 111,466 is 111, 128,863 is 128', () => {
        // The night that closed: seven players, each one's events as [time, kind, amount].
        const closed = first('closed');
        expect(closed.state.ledger.map((row) => row.events)).toEqual([
            [[0, 0, 100], [128_863, 3, 10]],
            [[0, 0, 62], [111_466, 4, 13]],
            [[0, 0, 55], [115_444, 3, 265]],
            [[0, 0, 36], [126_034, 4, 36]],
            [[0, 0, 30], [124_899, 2, 19], [128_863, 3, 49]],
            [[0, 0, 83], [128_863, 3, 51]],
            [[0, 0, 39], [40_570, 3, 0], [121_064, 1, 84], [128_863, 3, 84]],
        ]);
        expect(stepped(closed).ledger.map((row) => row.events)).toEqual([
            [[0, 0, 100], [128, 3, 10]],
            [[0, 0, 62], [111, 4, 13]],
            [[0, 0, 55], [115, 3, 265]],
            [[0, 0, 36], [126, 4, 36]],
            [[0, 0, 30], [124, 2, 19], [128, 3, 49]],
            [[0, 0, 83], [128, 3, 51]],
            [[0, 0, 39], [40, 3, 0], [121, 1, 84], [128, 3, 84]],
        ]);
    });

    it('cuts a time before the table was made the same way, down: a millisecond before it is second −1, as the ledger writes one today', () => {
        // The shape takes a time below zero — a request stamped by a clock a little behind the one
        // that made the table — and no file keeps one, so the flop state's first row is given four
        // times around the table's making. lib/poker-night/ledger writes a second as the floor of
        // the milliseconds since then, whatever their sign, and the step says the stored ones the
        // same: toward the second before, never toward zero.
        expect(ALL.flatMap(({state}) => state.ledger.flatMap((row) => row.events.map(([ms]) => ms))).every((ms) => ms >= 0)).toBe(true);
        const early = moved(FLOP, 'with ledger times before the table was made', (state) => {
            state.ledger[0].events = [[-1500, 0, 2000], [-1000, 1, 50], [-1, 1, 50], [999, 2, 50]];
        });
        expect(stepped(early).ledger[0].events).toEqual([[-2, 0, 2000], [-1, 1, 50], [-1, 1, 50], [0, 2, 50]]);
    });

    it('keeps each request as it was made: its player, its amount and its time, milliseconds on the clock', () => {
        let requests = 0;
        for (const entry of ALL) {
            const out = stepped(entry);
            expect(plain(out.requests), entry.kind).toEqual(entry.state.requests);
            requests += out.requests.length;
            // A time on the clock, never a count of seconds: the table was made at T0.
            for (const request of out.requests) expect(request.at, entry.kind).toBeGreaterThanOrEqual(T0);
        }
        // Four of the files keep a request waiting for the host, one each.
        expect(ALL.filter(({state}) => state.requests.length > 0).map(({kind}) => kind)).toEqual([
            'state-v1.json', 'state-v1-corpus.json 18 (requests)', 'state-v1-corpus.json 26 (busted)', 'state-v1-corpus.json 27 (requests)',
        ]);
        expect(requests).toBe(4);
        expect(stepped(FLOP).requests).toEqual([{pid: 'p3', amount: 100, at: 1_790_000_000_000}]);
        expect(stepped(first('requests')).requests).toEqual([{pid: 'p2', amount: 13, at: 1_790_000_173_457}]);
    });

    it('keeps the hand\'s clock: the deadline of the seat it waits for and the next street\'s time, so the table times out and runs out when it would have', () => {
        let deadlines = 0;
        let streets = 0;
        for (const entry of ALL) {
            const hand = entry.state.hand;
            const out = stepped(entry);
            if (hand === null) {
                expect(out.hand, entry.kind).toBeNull();
                continue;
            }
            expect(out.hand!.deadline, entry.kind).toBe(hand.deadline);
            expect(out.hand!.nextStreetAt, entry.kind).toBe(hand.nextStreetAt);
            if (hand.deadline !== null) deadlines++;
            if (hand.nextStreetAt !== null) streets++;
        }
        // Twenty of the files keep a seat on the clock, three a run-out waiting for its next street.
        expect([deadlines, streets]).toEqual([20, 3]);
        // The hand on the flop: seat 3 has until thirty seconds after the table was made, and the
        // clock gives the turn its grace from there.
        expect(FLOP.state.hand).toMatchObject({phase: 'betting', actor: 3, deadline: 1_790_000_030_000, nextStreetAt: null});
        const flop = stepped(FLOP);
        expect(flop.hand).toMatchObject({phase: 'betting', actor: 3, deadline: 1_790_000_030_000, nextStreetAt: null});
        expect(nextDue(flop)).toEqual({kind: 'timeout', at: 1_790_000_030_000 + TIMING.TURN_GRACE_MS, turn: FLOP.state.turn});
        // A run-out: nobody on the clock, the next street at its time.
        const runout = first('runout');
        expect(runout.state.hand).toMatchObject({phase: 'runout', actor: null, deadline: null, nextStreetAt: 1_790_000_037_140});
        const running = stepped(runout);
        expect(running.hand).toMatchObject({phase: 'runout', actor: null, deadline: null, nextStreetAt: 1_790_000_037_140});
        expect(nextDue(running)).toEqual({kind: 'street', at: 1_790_000_037_140});
    });

    // Every key a version 1 state holds: the ones the step says anew — changed, or copied under a
    // new shape — and the ones it hands on as they are. The same for a hand, and for the result of
    // a hand that is over.
    const SAID = ['v', 'config', 'seats', 'ledger', 'requests', 'hand'];
    const KEPT = ['status', 'closing', 'configV', 'hostPid', 'settings', 'lastBigBlind', 'button', 'handNo', 'turn', 'nextHandAt', 'createdAt'];
    const HAND_SAID = ['deck', 'board', 'result'];
    const HAND_KEPT = [
        'no', 'startedAt', 'button', 'smallBlindSeat', 'bigBlindSeat', 'smallBlind', 'bigBlind', 'ante', 'seats', 'street', 'phase', 'currentBet', 'increment',
        'lastAggressor', 'actor', 'deadline', 'nextStreetAt', 'log', 'logDropped',
    ];
    const RESULT_SAID = ['pots', 'hands'];
    const RESULT_KEPT = ['completedAt', 'showdown', 'refund', 'showOrder', 'nets', 'revealMs'];

    // The two copies (the top of this file says why). The flop state with what every file keeps at
    // one value moved: another host, a table made a minute sooner, a pause of seven seconds,
    // another look, throwables off and the table locked, a seat sitting out from the next hand,
    // three log lines dropped, and at three seats of the hand the three choices ahead of a turn
    // the files do not keep (theirs are 'call-any'). And the showdown, shown to friends, with its
    // first pot split between two seats, their shares unequal so that the order of both lists
    // shows, and its second paying a chip less than it holds, so that a share is seen to be the one
    // stored.
    const MOVED_FLOP = moved(FLOP, 'with what every file keeps at one value moved', (state) => {
        state.hostPid = 'p1';
        state.createdAt = T0 - 60_000;
        state.config.pauseSeconds = 7;
        Object.assign(state.settings, {scene: 'neon-city', felt: 'teal', throwables: false, locked: true});
        state.seats.find((seat) => seat !== null)!.sitOutNext = true;
        state.hand!.logDropped = 3;
        state.hand!.seats[0].pre = {kind: 'call', amount: 100, atBet: 100};
        state.hand!.seats[1].pre = {kind: 'check-fold', atBet: 100};
        state.hand!.seats[3].pre = {kind: 'check', atBet: 100};
    });
    const MOVED_SHOWDOWN = moved(SHOWDOWN, 'shown to friends, with its first pot split between two seats and its second a chip short', (state) => {
        state.settings.showToFriends = true;
        Object.assign(state.hand!.result!.pots[0], {winners: [1, 2], shares: [2001, 1999]});
        state.hand!.result!.pots[1].shares = [2999];
    });
    const COPIES = [MOVED_FLOP, MOVED_SHOWDOWN];

    // The state handed back for a file, as plain values, with the fields the tests below read.
    type Today = Fields & {
        config: Fields; seats: unknown[]; noAsks: unknown; askCooldowns: unknown;
        hand: (Fields & {result: (Fields & {pots: unknown; hands: unknown}) | null}) | null;
    };
    const today = (entry: Named): Today => plain(stepped(entry)) as Today;

    it('leaves every field it has no word for as stored: the table\'s, the hand\'s, and the result\'s of a hand that is over', () => {
        // One file: every key it holds is one of the two lists above, and each one handed on comes
        // out as the file has it.
        const kept = (entry: Named): void => {
            const {state, kind} = entry;
            const out = today(entry);
            expect(Object.keys(state).sort(), kind).toEqual([...SAID, ...KEPT].sort());
            for (const key of KEPT) expect(out[key], `${kind}: ${key}`).toEqual(state[key]);
            if (state.hand === null) return;
            expect(Object.keys(state.hand).sort(), kind).toEqual([...HAND_SAID, ...HAND_KEPT].sort());
            for (const key of HAND_KEPT) expect(out.hand![key], `${kind}: the hand's ${key}`).toEqual(state.hand[key]);
            const result = state.hand.result;
            if (result === null) {
                expect(out.hand!.result, kind).toBeNull();
                return;
            }
            expect(Object.keys(result).sort(), kind).toEqual([...RESULT_SAID, ...RESULT_KEPT].sort());
            for (const key of RESULT_KEPT) expect(out.hand!.result![key], `${kind}: the result's ${key}`).toEqual(result[key]);
        };
        for (const entry of ALL) kept(entry);
        // Forty hands, seventeen of them over: seven at a showdown and ten without one, ten with an
        // uncalled bet handed back, seven with hands shown in an order, fifteen with a reveal to wait for.
        const results = ALL.flatMap(({state}) => (state.hand?.result ? [state.hand.result] : []));
        expect([ALL.filter(({state}) => state.hand !== null).length, results.length]).toEqual([40, 17]);
        expect([
            results.filter((result) => result.showdown).length, results.filter((result) => result.refund !== null).length,
            results.filter((result) => result.showOrder.length > 0).length, results.filter((result) => result.revealMs > 0).length,
        ]).toEqual([7, 10, 7, 15]);
        // And the copies: what no file moves comes out as the copy has it.
        for (const copy of COPIES) kept(copy);
        expect(today(MOVED_FLOP)).toMatchObject({
            hostPid: 'p1', createdAt: 1_789_999_940_000,
            settings: {name: FLOP.state.settings.name, scene: 'neon-city', felt: 'teal', throwables: false, locked: true, showToFriends: false},
            hand: {logDropped: 3, seats: [{pre: {kind: 'call', amount: 100, atBet: 100}}, {pre: {kind: 'check-fold', atBet: 100}}, {pre: null}, {pre: {kind: 'check', atBet: 100}}]},
        });
        expect(today(MOVED_SHOWDOWN).settings).toMatchObject({locked: false, showToFriends: true});
    });

    it('keeps a paid hand\'s result as written out for the showdown: when it ended, the refund, each pot with the seats that could win it, the order of the show, each seat\'s net and the reveal', () => {
        // Three pots at a showdown, the uncalled 2,000 handed back to seat 0, and five hands shown,
        // the folded seat 4's last. The stored value of each shown hand and the five cards that
        // play are not kept: version 2 on reads them from the cards.
        expect(SHOWDOWN.state.hand!.result!.hands.map((hand) => Object.keys(hand))).toEqual(Array.from({length: 5}, () => ['seat', 'cards', 'value', 'best']));
        expect(today(SHOWDOWN).hand!.result).toEqual({
            completedAt: 1_790_000_004_500,
            showdown: true,
            refund: {seat: 0, amount: 2000},
            pots: [
                {amount: 4000, eligible: [2, 3, 0, 1], winners: [[1]], shares: [[4000]]},
                {amount: 3000, eligible: [2, 3, 0], winners: [[2]], shares: [[3000]]},
                {amount: 2000, eligible: [3, 0], winners: [[3]], shares: [[2000]]},
            ],
            hands: [{seat: 2, cards: [46, 45]}, {seat: 3, cards: [42, 41]}, {seat: 0, cards: [8, 9]}, {seat: 1, cards: [50, 49]}, {seat: 4, cards: [31, 27]}],
            showOrder: [2, 3, 0, 1],
            nets: [{seat: 2, net: 1000}, {seat: 3, net: -1000}, {seat: 4, net: 0}, {seat: 0, net: -3000}, {seat: 1, net: 3000}],
            revealMs: 5400,
        });
    });

    it('says the rest in version 2\'s words and adds nothing else: the policy and the game in the config, leaveAfter at each seat, the one board as a run and a board, each pot in one part, each shown hand as its cards', () => {
        // Version 1's three policies as version 2 reads them: 'auto', rebuys at once, is 'approve'.
        const POLICY: Record<string, string> = {off: 'off', auto: 'approve', approve: 'approve'};
        const anew = (entry: Named): void => {
            const {state, kind} = entry;
            const out = today(entry);
            // The table: the two lists version 2 added, empty, and no key gone.
            expect(Object.keys(out).sort(), kind).toEqual([...SAID, ...KEPT, 'noAsks', 'askCooldowns'].sort());
            expect([out.noAsks, out.askCooldowns], kind).toEqual([[], []]);
            // The config: each number as stored and where it stood, the policy read, the game last
            // (a config's key order is part of the engine's sameJson check).
            const {rebuys, ...numbers} = state.config;
            expect(out.config, kind).toEqual({...numbers, rebuys: POLICY[rebuys], variant: 'holdem', boards: 1});
            expect(Object.keys(out.config), kind).toEqual([...Object.keys(state.config), 'variant', 'boards']);
            // Each seat as stored, with leaveAfter off; an empty seat stays empty.
            expect(out.seats, kind).toEqual(state.seats.map((seat) => (seat === null ? null : {...seat, leaveAfter: false})));
            const hand = state.hand;
            if (hand === null) {
                expect(out.hand, kind).toBeNull();
                return;
            }
            // The hand: its game, its run as the one run and its board as the one board, no card
            // thrown away and no ask; `board` is the one key gone.
            expect(Object.keys(out.hand!).sort(), kind).toEqual([...HAND_KEPT, 'deck', 'result', 'boards', 'variant', 'discards', 'asks'].sort());
            expect([out.hand!.variant, out.hand!.deck, out.hand!.boards, out.hand!.discards, out.hand!.asks], kind).toEqual(['holdem', [hand.deck], [hand.board], [], []]);
            if (hand.result === null) return;
            // Its result: each pot in one part, each shown hand as its cards, and no key more.
            expect(Object.keys(out.hand!.result!).sort(), kind).toEqual([...RESULT_SAID, ...RESULT_KEPT].sort());
            expect(out.hand!.result!.pots, kind).toEqual(hand.result.pots.map(inOnePart));
            expect(out.hand!.result!.hands, kind).toEqual(hand.result.hands.map(asItsCards));
        };
        for (const entry of [...ALL, ...COPIES]) anew(entry);
        // The copies: a pause of seven seconds and a seat sitting out from the next hand come out
        // so; a pot split between two keeps both winners and both shares, in their order; and a
        // share is the one stored, whatever its pot holds.
        expect(today(MOVED_FLOP).config).toMatchObject({pauseSeconds: 7, rebuys: 'approve', variant: 'holdem', boards: 1});
        expect(today(MOVED_FLOP).seats[0]).toMatchObject({pid: 'p0', sitOutNext: true, leaveAfter: false});
        expect(today(MOVED_SHOWDOWN).hand!.result!.pots).toEqual([
            {amount: 4000, eligible: [2, 3, 0, 1], winners: [[1, 2]], shares: [[2001, 1999]]},
            {amount: 3000, eligible: [2, 3, 0], winners: [[2]], shares: [[2999]]},
            {amount: 2000, eligible: [3, 0], winners: [[3]], shares: [[2000]]},
        ]);
        // What the files hold of each: every policy, 161 seats taken and 112 empty, forty runs and
        // boards from none out to the river, twenty-two paid pots and twenty-six shown hands.
        const policies = ALL.map(({state}) => state.config.rebuys);
        expect(Object.keys(POLICY).map((policy) => policies.filter((rebuys) => rebuys === policy).length)).toEqual([21, 11, 9]);
        const seats = ALL.flatMap(({state}) => state.seats);
        expect([seats.filter((seat) => seat !== null).length, seats.filter((seat) => seat === null).length]).toEqual([161, 112]);
        const hands = ALL.flatMap(({state}) => (state.hand === null ? [] : [state.hand]));
        expect([...new Set(hands.map((hand) => hand.board.length))].sort()).toEqual([0, 3, 4, 5]);
        expect(hands.every((hand) => hand.deck.length === 5)).toBe(true);
        const results = hands.flatMap((hand) => (hand.result === null ? [] : [hand.result]));
        expect([results.flatMap((result) => result.pots).length, results.flatMap((result) => result.hands).length]).toEqual([22, 26]);
    });

    it('holds the two copies to the files: every place the files keep at one value is another in a copy, and each pot the files keep was won by one seat, which took all of it', () => {
        const files = ALL.map(({state}) => state);
        // The places the forty-one files keep at one value alone, with that value.
        const one = oneValued(files);
        expect(one).toEqual({
            v: 1, hostPid: 'p0', createdAt: 1_790_000_000_000, 'config.pauseSeconds': 5,
            'settings.scene': 'casino-classic', 'settings.felt': 'emerald', 'settings.throwables': true, 'settings.locked': false, 'settings.showToFriends': false,
            'seats[].sitOutNext': false, 'hand.logDropped': 0, 'hand.seats[].pre.kind': 'call-any',
        });
        // Each is another in a copy, but the number a state is labelled.
        const copies = valuesAt(COPIES.map(({state}) => state));
        for (const [place, value] of Object.entries(one)) expect([...(copies.get(place) ?? [])].some((other) => other !== value), place).toBe(place !== 'v');
        // No file keeps the amount of a call set ahead of a turn; a copy does.
        expect([valuesAt(files).has('hand.seats[].pre.amount'), [...(copies.get('hand.seats[].pre.amount') ?? [])]]).toEqual([false, [100]]);
        // And each of the twenty-two pots the files keep has one winner, whose share is the pot.
        const pots = ALL.flatMap(({state}) => state.hand?.result?.pots ?? []);
        expect(pots.map((pot) => [pot.winners.length, pot.shares.length, pot.shares[0] === pot.amount])).toEqual(Array.from({length: 22}, () => [1, 1, true]));
    });
});

// The step of a PokerHand row is migrate.migrateSummary's own: a row carries no version, and one
// written before version 2 is told by holding no `boards`.
describe('a PokerHand row written before version 2, by what the file holds', () => {
    type OldRow = Fields & {
        no: number; button: number; ante: number; truncated: boolean; board: number[]; players: (Fields & {pid: string; shown: boolean})[];
        log: (Fields & {timeout: boolean; auto: boolean})[]; pots: OldPot[]; hands: OldShown[];
    };
    const ROW = read<OldRow>('summary-v1.json');

    // Every key the row holds: the ones the reader says anew, and the ones it hands on.
    const SAID = ['board', 'players', 'pots', 'hands'];
    const KEPT = ['no', 'startedAt', 'completedAt', 'button', 'smallBlind', 'bigBlind', 'ante', 'log', 'truncated'];

    // What the reader makes of a row, from a copy frozen all the way down.
    const readRow = (row: OldRow, what: string): HandSummary => {
        expect(row, what).not.toHaveProperty('boards');
        const out = migrateSummary(deepFreeze(structuredClone(row)));
        expect(out, what).not.toBeNull();
        return out!;
    };

    // A row read as today's, said from the row itself: every field the reader hands on as stored;
    // the game every hand was then; the one board as a list of one; each player as stored, with no
    // card thrown away and seen by nobody; each pot in one part; each shown hand as its cards; and
    // no key more.
    const held = (row: OldRow, what: string): void => {
        const out = plain(readRow(row, what)) as Fields;
        expect(Object.keys(row).sort(), what).toEqual([...SAID, ...KEPT].sort());
        expect(Object.keys(out).sort(), what).toEqual([...KEPT, 'variant', 'boards', 'players', 'pots', 'hands'].sort());
        for (const key of KEPT) expect(out[key], `${what}: ${key}`).toEqual(row[key]);
        expect([out.variant, out.boards], what).toEqual(['holdem', [row.board]]);
        expect(out.players, what).toEqual(row.players.map((player) => ({...player, discard: null, seenBy: []})));
        expect(out.pots, what).toEqual(row.pots.map(inOnePart));
        expect(out.hands, what).toEqual(row.hands.map(asItsCards));
    };

    it('reads the row as written out: the showdown of three pots, every number where it was', () => {
        const out = readRow(ROW, 'summary-v1.json');
        const {log, ...rest} = out;
        expect(rest).toEqual({
            no: 1, startedAt: 1_790_000_000_000, completedAt: 1_790_000_004_500, variant: 'holdem', button: 1, smallBlind: 10, bigBlind: 20, ante: 0,
            boards: [[0, 21, 15, 6, 36]],
            players: [
                {seat: 2, pid: 'p2', startStack: 2000, net: 1000, hole: [46, 45], shown: true, discard: null, seenBy: []},
                {seat: 3, pid: 'p3', startStack: 3000, net: -1000, hole: [42, 41], shown: true, discard: null, seenBy: []},
                {seat: 4, pid: 'p4', startStack: 2000, net: 0, hole: [31, 27], shown: true, discard: null, seenBy: []},
                {seat: 0, pid: 'p0', startStack: 5000, net: -3000, hole: [8, 9], shown: true, discard: null, seenBy: []},
                {seat: 1, pid: 'p1', startStack: 1000, net: 3000, hole: [50, 49], shown: true, discard: null, seenBy: []},
            ],
            truncated: false,
            pots: [
                {amount: 4000, eligible: [2, 3, 0, 1], winners: [[1]], shares: [[4000]]},
                {amount: 3000, eligible: [2, 3, 0], winners: [[2]], shares: [[3000]]},
                {amount: 2000, eligible: [3, 0], winners: [[3]], shares: [[2000]]},
            ],
            hands: [{seat: 2, cards: [46, 45]}, {seat: 3, cards: [42, 41]}, {seat: 0, cards: [8, 9]}, {seat: 1, cards: [50, 49]}, {seat: 4, cards: [31, 27]}],
        });
        // Its log, line for line: the blinds, the fold, the four all in, the refund and the hand
        // shown in the pause, each at its time on the clock.
        expect(log.map((line) => [line.seat, line.street, line.kind, line.amount, line.to, line.allIn, line.at])).toEqual([
            [2, 'preflop', 'small-blind', 10, 10, false, 1_790_000_000_000],
            [3, 'preflop', 'big-blind', 20, 20, false, 1_790_000_000_000],
            [4, 'preflop', 'fold', 0, 0, false, 1_790_000_000_000],
            [0, 'preflop', 'raise', 5000, 5000, true, 1_790_000_000_000],
            [1, 'preflop', 'call', 1000, 1000, true, 1_790_000_000_000],
            [2, 'preflop', 'call', 1990, 2000, true, 1_790_000_000_000],
            [3, 'preflop', 'call', 2980, 3000, true, 1_790_000_000_000],
            [0, 'preflop', 'refund', 2000, 3000, false, 1_790_000_000_000],
            [4, 'river', 'show', 0, 0, false, 1_790_000_010_400],
        ]);
        expect(log.every((line) => !line.timeout && !line.auto)).toBe(true);
    });

    it('reads every field of the row as the file has it, and says its board, its players, its pots and its shown hands in today\'s words', () => {
        held(ROW, 'summary-v1.json');
    });

    it('reads a copy of the row with what the one file cannot tell moved: its number apart from the button\'s seat, an ante, a log cut short, a hand not shown, a line by the clock and one set ahead, a pot split between two and one a chip short', () => {
        // The file's hand was number 1 with the button at seat 1, had no ante, kept its whole log
        // and ended with every hand shown, no line of it the clock's or set ahead of a turn, and
        // each pot won by one seat, which took all of it: the file alone cannot tell a reader that
        // hands those on from one that writes them so, takes the number for the seat, keeps a
        // pot's first winner alone or works its share out again from the pot.
        expect([ROW.no, ROW.button, ROW.ante, ROW.truncated]).toEqual([1, 1, 0, false]);
        expect(ROW.players.map((player) => player.shown)).toEqual([true, true, true, true, true]);
        expect(ROW.log.map((line) => [line.timeout, line.auto])).toEqual(Array.from({length: 9}, () => [false, false]));
        expect(ROW.pots.map((pot) => [pot.winners.length, pot.shares.length, pot.shares[0] === pot.amount])).toEqual([[1, 1, true], [1, 1, true], [1, 1, true]]);
        const row = structuredClone(ROW);
        row.no = 7;
        row.ante = 5;
        row.truncated = true;
        row.players[2].shown = false;
        // The fold, by the clock; the first call, set ahead of its turn.
        row.log[2].timeout = true;
        row.log[4].auto = true;
        Object.assign(row.pots[0], {winners: [1, 2], shares: [2001, 1999]});
        row.pots[1].shares = [2999];
        // No two of the numbers at the copy's top are the same, so none can stand for another.
        expect(new Set(['no', 'startedAt', 'completedAt', 'button', 'smallBlind', 'bigBlind', 'ante'].map((key) => row[key])).size).toBe(7);
        const what = 'summary-v1.json, a copy with what the file cannot tell moved';
        held(row, what);
        const out = readRow(row, what);
        expect([out.no, out.button, out.ante, out.truncated]).toEqual([7, 1, 5, true]);
        expect(out.players.map((player) => [player.pid, player.shown])).toEqual([['p2', true], ['p3', true], ['p4', false], ['p0', true], ['p1', true]]);
        expect(out.log.map((line) => [line.kind, line.timeout, line.auto])).toEqual([
            ['small-blind', false, false], ['big-blind', false, false], ['fold', true, false], ['raise', false, false], ['call', false, true],
            ['call', false, false], ['call', false, false], ['refund', false, false], ['show', false, false],
        ]);
        expect(out.pots).toEqual([
            {amount: 4000, eligible: [2, 3, 0, 1], winners: [[1, 2]], shares: [[2001, 1999]]},
            {amount: 3000, eligible: [2, 3, 0], winners: [[2]], shares: [[2999]]},
            {amount: 2000, eligible: [3, 0], winners: [[3]], shares: [[2000]]},
        ]);
    });
});
