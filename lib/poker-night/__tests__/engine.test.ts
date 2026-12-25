// The engine on stacked decks: a walk, a check-down, an odd chip split, three all-ins with side pots
// won by different players, the run-out's streets, a short big blind and an all-in ante; players
// leaving or being removed mid-hand (facing a bet they fold, otherwise they stay in, away, and are
// cashed out at the end with whatever they won); posting to play; the blinds moving past busted
// seats; timeouts, away and sitting out; every rebuy policy, and the host approving every buy but
// their own once the first hand is dealt; the host's operations; showing cards; leaving after this
// hand; asking to see a hand; the reveal timing the next deal; no-ops handing back the same state;
// and seeded random nights that keep every invariant without ever mutating their input.

import {describe, expect, it, vi} from 'vitest';
import {legalFor, readEntry, snapshotFromState} from '@/lib/poker-night/betting';
import {coolingDown} from '@/lib/poker-night/asks';
import {ASKS, REQUESTS, TABLE_LIMITS, TIMING} from '@/lib/poker-night/config';
import {createTable, forceClose, reduce} from '@/lib/poker-night/engine';
import {conservation, ledgerEvents, ledgerRow} from '@/lib/poker-night/ledger';
import {isLive} from '@/lib/poker-night/seats';
import type {HandEntry, TableAction, TableState} from '@/lib/poker-night/types';
import {readShown} from '@/lib/poker-night/variants';
import {
    A, C, F, R, X, actBy, approveOf, cards, checkInvariants, deal, deepFreeze, host, moves, nowOf, ok, pidOf, play, randomNight, runOut, table, T0,
} from './fixtures';
import type {Card} from '@/lib/poker/cards';
import {evaluateCards} from '@/lib/poker/evaluator';
import {advance, nextDue} from '@/lib/poker-night/clock';
import {FULL_DECK, shuffleWith} from '@/lib/poker-night/deck';
import {splitPot} from '@/lib/poker-night/pots';
import {mulberry32} from '@/lib/random';
import {
    asChicken, FOLDED_BEFORE_FLOP, FOLDED_ON_RIVER, SAME_ON_TWO_WINS, SIDE_POT_APART, THIRD_BOARD, THIRD_BOARD_WINS, TIED_ODD_CHIP, type ChickenScript,
} from './chicken-hands';
import {dealChicken} from './chicken-hands';

// Its sweeps run thousands of layouts or hands: ample on a laptop, slower on a CI runner.
vi.setConfig({testTimeout: 30_000});

const entries = (s: TableState): HandEntry[] => s.hand!.log.map((e) => readEntry(s.hand!, e));
const said = (s: TableState) => entries(s).map((e) => `${e.seat}:${e.kind}${e.amount ? ` ${e.amount}` : ''}${e.auto ? ' (auto)' : ''}${e.timeout ? ' (timeout)' : ''}`);
const stacks = (s: TableState) => s.seats.map((seat) => seat?.stack ?? null);
const events = (s: TableState, seat: number) => ledgerEvents(s, ledgerRow(s, pidOf(seat))!).map((e) => [e.kind, e.amount]);
const by = (s: TableState, type: 'leave' | 'sit-out' | 'sit-in' | 'show', seat: number): TableAction => ({type, by: pidOf(seat), at: nowOf(s)});
const buy = (s: TableState, seat: number, amount: number): TableAction => ({type: 'buy', by: pidOf(seat), amount, at: nowOf(s)});
const timeoutOf = (s: TableState): Extract<TableAction, {type: 'timeout'}> => ({type: 'timeout', turn: s.turn, at: s.hand!.deadline! + TIMING.TURN_GRACE_MS});
// A buy's request answered by the host at once (every buy but the host's waits once a hand is dealt).
const approved = (s: TableState, seat: number): TableState => ok(host(s, approveOf(s, pidOf(seat))));
// What a shown hand makes on the hand's first board.
const readOf = (s: TableState, seat: number) => readShown(s.hand!.variant, s.hand!.boards, s.hand!.result!.hands.find((h) => h.seat === seat)!).reads[0];

// Three players, blinds 10/20: seat 0 the small blind, 1 the big blind, 2 the button (first to act).
const three = (stacks3: [number, number, number] = [1000, 1000, 1000], config = {}) =>
    table({0: stacks3[0], 1: stacks3[1], 2: stacks3[2]}, {config, lastBigBlind: 0});

const SMALL = {smallBlind: 1, bigBlind: 2, buyInMin: 2, buyInMax: 1000};

describe('hands to the end', () => {
    it('a walk: the big blind takes the blinds and gets its uncalled excess back, nothing shown', () => {
        let s = deal(three());
        expect(s.hand!.actor).toBe(2);
        s = moves(s, F, F);
        const result = s.hand!.result!;
        expect(result).toMatchObject({showdown: false, refund: {seat: 1, amount: 10}, hands: [], revealMs: 1500});
        expect(result.pots).toEqual([{amount: 20, eligible: [1], winners: [[1]], shares: [[20]]}]);
        expect(result.nets).toEqual([{seat: 0, net: -10}, {seat: 1, net: 10}, {seat: 2, net: 0}]);
        expect(stacks(s)).toEqual([990, 1010, 1000, null, null, null, null, null]);
        expect(s.hand!.seats.some((p) => p.shown)).toBe(false);
        expect(said(s)).toEqual(['0:small-blind 10', '1:big-blind 20', '2:fold', '0:fold', '1:refund 10']);
        expect(s.nextHandAt).toBe(result.completedAt + 5000);
        checkInvariants(s);
    });

    it('a check-down: every live hand shows, from the first seat left of the button', () => {
        let s = deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}, board: '2c5d9hJs3c'});
        s = moves(s, C, C, X);
        for (const street of ['flop', 'turn', 'river']) {
            expect(s.hand!.street).toBe(street);
            s = moves(s, X, X, X);
        }
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        expect(result.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[2]], shares: [[60]]}]);
        expect(result.showOrder).toEqual([0, 1, 2]);
        expect(result.hands.map((h) => h.seat)).toEqual([0, 1, 2]);
        expect(result.hands.every((h) => h.cards.length === 2 && readOf(s, h.seat).best.length === 5)).toBe(true);
        expect(stacks(s).slice(0, 3)).toEqual([980, 980, 1040]);
        expect(result.revealMs).toBe(3000);
    });

    it('splits a pot with an odd chip, the extra chip to the first winner left of the button', () => {
        let s = deal(three([100, 100, 100], {...SMALL, ante: 1}), {holes: {0: '2c3c', 1: '2d3d', 2: '2h3h'}, board: 'AsKsQsJsTs'});
        s = moves(s, F, C, X, X, X, X, X, X, X);
        expect(s.hand!.result!.pots).toEqual([{amount: 7, eligible: [0, 1], winners: [[0, 1]], shares: [[4, 3]]}]);
        expect(stacks(s).slice(0, 3)).toEqual([101, 100, 99]);
    });

    it('three all-ins: the uncalled top comes back, the main and side pots go to different players, the board runs out', () => {
        let s = deal(three([100, 200, 300], SMALL), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}, board: '2c7d9s3s4c'});
        s = moves(s, A, A, A);
        const hand = s.hand!;
        expect(hand.phase).toBe('runout');
        expect(hand.boards).toEqual([[]]);
        expect(hand.seats.every((p) => p.shown)).toBe(true);
        const t = nowOf(s);
        expect(hand.nextStreetAt).toBe(t);
        // Each street on the clock, 1.5 s apart.
        s = ok(reduce(s, {type: 'deal-street', at: t}));
        expect([s.hand!.street, s.hand!.boards[0].length, s.hand!.nextStreetAt]).toEqual(['flop', 3, t + 1500]);
        expect(reduce(s, {type: 'deal-street', at: t + 1499})).toEqual({ok: false, reason: 'not-due'});
        s = ok(reduce(s, {type: 'deal-street', at: t + 1500}));
        expect([s.hand!.street, s.hand!.boards[0].length]).toEqual(['turn', 4]);
        s = ok(reduce(s, {type: 'deal-street', at: t + 3000}));
        const result = s.hand!.result!;
        expect(s.hand!.phase).toBe('complete');
        expect(result.refund).toEqual({seat: 2, amount: 100});
        expect(result.pots).toEqual([
            {amount: 300, eligible: [0, 1, 2], winners: [[0]], shares: [[300]]},
            {amount: 200, eligible: [1, 2], winners: [[1]], shares: [[200]]},
        ]);
        expect(stacks(s).slice(0, 3)).toEqual([300, 200, 100]);
        expect(result.revealMs).toBe(4200);
        expect(s.nextHandAt).toBe(t + 3000 + 5000);
        checkInvariants(s);
    });

    it('times the next deal by the reveal when it outlasts the pause', () => {
        let s = deal(three([100, 200, 300], {...SMALL, pauseSeconds: 3}), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}, board: '2c7d9s3s4c'});
        s = runOut(moves(s, A, A, A));
        expect(s.nextHandAt).toBe(s.hand!.result!.completedAt + 4200);
    });

    it('a buy that brings back a second player keeps the pause and the reveal, then a short delay once they are over', () => {
        const board = '3h4h9cJdQc';
        const buyAt = (s: TableState, seat: number, after: number): TableAction =>
            ({type: 'buy', by: pidOf(seat), amount: 1000, at: s.hand!.result!.completedAt + after});
        // Heads-up with the longest pause: the loser busts, so no deal is timed until they buy again.
        let s = deal(table({0: 500, 1: 1000}, {config: {buyInMin: 100, buyInMax: 2000, pauseSeconds: 15}, lastBigBlind: 0}), {holes: {0: '7c2d', 1: 'AsAd'}, board});
        s = runOut(moves(s, A, C));
        const done = s.hand!.result!.completedAt;
        expect(s.nextHandAt).toBeNull();
        // The host's own buys land at once (seat 0 is the host).
        expect(play(s, buyAt(s, 0, 100)).nextHandAt).toBe(done + 15_000);
        expect(play(s, buyAt(s, 0, 60_000)).nextHandAt).toBe(done + 60_000 + TIMING.START_DELAY_MS);
        // Bought while paused and resumed straight away: the same floor.
        const paused = play(ok(host(s, {op: 'pause'}, done + 50)), buyAt(s, 0, 100));
        expect(paused.nextHandAt).toBeNull();
        expect(ok(host(paused, {op: 'resume'}, done + 200)).nextHandAt).toBe(done + 15_000);
        // Two pots, a 4.2-second reveal over a 3-second pause, and two players bust.
        s = deal(three([300, 600, 1000], {buyInMin: 100, buyInMax: 2000, pauseSeconds: 3}), {holes: {0: '7c2d', 1: 'KsKd', 2: 'AsAd'}, board});
        s = runOut(moves(s, A, A, A));
        const result = s.hand!.result!;
        expect(result.revealMs).toBe(4200);
        expect(s.nextHandAt).toBeNull();
        s = play(s, buyAt(s, 0, 200));
        expect(s.nextHandAt).toBe(result.completedAt + 4200);
        checkInvariants(s);
    });

    it('a short big blind: the others still owe the full blind, and the excess forms a side pot', () => {
        let s = deal(table({0: 1000, 1: 1000, 2: 15}, {lastBigBlind: 1}), {holes: {0: 'KhKd', 1: 'QhQd', 2: 'AhAd'}, board: '2c7d9s3s4c'});
        expect(s.hand!.currentBet).toBe(20);
        expect(s.hand!.seats.find((p) => p.seat === 2)).toMatchObject({committed: 15, allIn: true});
        s = moves(s, C, C);
        expect(s.hand!.street).toBe('flop');
        s = moves(s, X, X, X, X, X, X);
        expect(s.hand!.result!.pots).toEqual([
            {amount: 45, eligible: [1, 2, 0], winners: [[2]], shares: [[45]]},
            {amount: 10, eligible: [1, 0], winners: [[0]], shares: [[10]]},
        ]);
        expect(stacks(s).slice(0, 3)).toEqual([990, 980, 45]);
    });

    it('an ante that puts a player all in: they play for the antes only', () => {
        let s = deal(table({0: 5, 1: 1000, 2: 1000}, {config: {ante: 5}, lastBigBlind: 1}), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}, board: '2c7d9s3s4c'});
        expect(said(s)).toEqual(['1:ante 5', '2:ante 5', '0:ante 5', '1:small-blind 10', '2:big-blind 20']);
        expect(entries(s)[2].allIn).toBe(true);
        expect(s.hand!.actor).toBe(1);
        s = moves(s, C, X, X, X, X, X, X, X);
        expect(s.hand!.result!.pots).toEqual([
            {amount: 15, eligible: [1, 2, 0], winners: [[0]], shares: [[15]]},
            {amount: 40, eligible: [1, 2], winners: [[1]], shares: [[40]]},
        ]);
        expect(stacks(s).slice(0, 3)).toEqual([15, 1015, 975]);
        checkInvariants(s);
    });
});

describe('leaving and removal mid-hand', () => {
    it('facing a bet: folds at once, out of turn, and is cashed out when the hand ends', () => {
        let s = deal(three());
        s = moves(s, R(60));
        expect(s.hand!.actor).toBe(0);
        s = play(s, by(s, 'leave', 1));
        expect(s.hand!.seats.find((p) => p.seat === 1)!.folded).toBe(true);
        expect(s.seats[1]).toMatchObject({leaving: true, away: true});
        expect(s.hand!.actor).toBe(0);
        s = moves(s, C, X, X, X, X, X, X);
        expect(s.hand!.phase).toBe('complete');
        expect(s.seats[1]).toBeNull();
        expect(ledgerRow(s, 'p1')!.cashedOut).toBe(980);
        expect(events(s, 1).slice(-1)).toEqual([['cash-out', 980]]);
        checkInvariants(s);
    });

    it('not facing a bet: stays in, away — the clock checks while free and folds to a bet — then is cashed out', () => {
        let s = moves(deal(three()), C, C, X);
        expect(s.hand!.street).toBe('flop');
        expect(s.hand!.actor).toBe(0);
        s = play(s, by(s, 'leave', 1));
        expect(s.hand!.seats.find((p) => p.seat === 1)!.folded).toBe(false);
        s = moves(s, X);
        // Seat 1 checked for itself; the button bets, seat 0 calls, seat 1 folds for itself.
        expect(s.hand!.actor).toBe(2);
        s = moves(s, R(100), C);
        expect(said(s).slice(-5)).toEqual(['0:check', '1:check (auto)', '2:bet 100', '0:call 100', '1:fold (auto)']);
        expect(s.hand!.street).toBe('turn');
        s = moves(s, X, X, X, X);
        expect(s.seats[1]).toBeNull();
        expect(ledgerRow(s, 'p1')!.cashedOut).toBe(980);
    });

    it('the actor leaving when checking is free checks at once', () => {
        let s = moves(deal(three()), C, C, X);
        s = play(s, by(s, 'leave', 0));
        expect(said(s).slice(-1)).toEqual(['0:check (auto)']);
        expect(s.hand!.actor).toBe(1);
    });

    it('an all-in player who leaves stays in the hand and is cashed out with what they won', () => {
        let s = deal(three([1000, 1000, 300]), {holes: {0: 'KhKd', 1: 'QhQd', 2: 'AhAd'}, board: '2c7d9s3s4c'});
        s = moves(s, A, C, C);
        expect(s.hand!.street).toBe('flop');
        s = play(s, by(s, 'leave', 2));
        expect(s.hand!.seats.find((p) => p.seat === 2)).toMatchObject({folded: false, allIn: true});
        s = moves(s, X, X, X, X, X, X);
        expect(s.hand!.result!.pots[0]).toEqual({amount: 900, eligible: [0, 1, 2], winners: [[2]], shares: [[900]]});
        expect(s.seats[2]).toBeNull();
        expect(events(s, 2).slice(-1)).toEqual([['cash-out', 900]]);
        checkInvariants(s);
    });

    it('a bettor removed before the callers act stays in: the others fold, the bet comes back, the ledger says removed', () => {
        let s = moves(deal(three()), C, C, X, X);
        expect(s.hand!.actor).toBe(1);
        s = moves(s, R(500));
        const r = host(s, {op: 'kick', pid: 'p1'});
        expect(r.ok && r.kicked).toBe('p1');
        s = ok(r);
        expect(s.seats[1]).toMatchObject({leaving: true, away: true, removed: true});
        expect(s.hand!.seats.find((p) => p.seat === 1)!.folded).toBe(false);
        s = moves(s, F, F);
        const result = s.hand!.result!;
        expect(result.refund).toEqual({seat: 1, amount: 500});
        expect(result.pots).toEqual([{amount: 60, eligible: [1], winners: [[1]], shares: [[60]]}]);
        expect(s.seats[1]).toBeNull();
        expect(events(s, 1).slice(-1)).toEqual([['removed', 1040]]);
        checkInvariants(s);
    });

    it('a buy waiting on a leaving seat is dropped, not bought and cashed out', () => {
        let s = deal(three([1000, 1000, 1000], {buyInMin: 200, buyInMax: 2000}));
        s = approved(play(s, buy(s, 2, 500)), 2);
        expect(s.seats[2]!.pendingBuy).toBe(500);
        s = play(s, by(s, 'leave', 2));
        expect(s.seats[2]!.pendingBuy).toBe(0);
        s = moves(s, C, X);
        s = moves(s, X, X, X, X, X, X);
        expect(events(s, 2)).toEqual([['buy-in', 1000], ['cash-out', 1000]]);
        expect(ledgerRow(s, 'p2')).toMatchObject({bought: 1000, cashedOut: 1000, buys: 0});
    });

    it('a buy waiting when the host ends is dropped, and no request is approved once the table is closing', () => {
        let s = deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000}));
        s = approved(play(s, buy(s, 2, 500)), 2);
        expect(s.seats[2]!.pendingBuy).toBe(500);
        s = ok(host(s, {op: 'end'}));
        expect(s.seats[2]!.pendingBuy).toBe(0);
        s = moves(s, F, F);
        expect(s.status).toBe('closed');
        expect(events(s, 2)).toEqual([['buy-in', 1000], ['cash-out', 1000]]);
        expect(ledgerRow(s, 'p2')).toMatchObject({bought: 1000, cashedOut: 1000, buys: 0});

        let a = deal(three([1000, 1000, 1000], {rebuys: 'approve', buyInMin: 100, buyInMax: 2000}));
        a = play(a, buy(a, 2, 500));
        expect(a.requests).toHaveLength(1);
        a = ok(host(a, {op: 'end'}));
        expect(a.requests).toEqual([]);
        expect(host(a, approveOf(a, 'p2'))).toEqual({ok: false, reason: 'not-now'});
        a = moves(a, F, F);
        expect(a.status).toBe('closed');
        expect(events(a, 2)).toEqual([['buy-in', 1000], ['cash-out', 1000]]);
        expect(ledgerRow(a, 'p2')).toMatchObject({bought: 1000, cashedOut: 1000, buys: 0});
    });
});

describe('posting to play', () => {
    // A seat taken with 2,000, the host approving the chips once a hand has been dealt.
    const seatFour = (s: TableState, seat: number, pid = pidOf(seat)): TableState => {
        const sat = play(s, {type: 'sit', by: pid, seat, buyIn: 2000, at: nowOf(s)});
        return sat.requests.some((r) => r.pid === pid) ? ok(host(sat, approveOf(sat, pid))) : sat;
    };
    const posts = (s: TableState) => said(s).filter((line) => /blind|post|ante/.test(line));

    it('a player who sat down during a hand posts a big blind when dealt in, and keeps the option', () => {
        let s = deal(three([2000, 2000, 2000]));
        s = seatFour(s, 3);
        expect(s.seats[3]).toMatchObject({owesPost: true, stack: 2000});
        s = moves(s, F, F);
        s = deal(s);
        expect([s.hand!.button, s.hand!.smallBlindSeat, s.hand!.bigBlindSeat]).toEqual([0, 1, 2]);
        expect(posts(s)).toEqual(['1:small-blind 10', '2:big-blind 20', '3:post 20']);
        expect(s.seats[3]!.owesPost).toBe(false);
        expect(s.hand!.seats.find((p) => p.seat === 3)!.actedAtBet).toBeNull();
    });

    it('landing in the big blind posts just the big blind', () => {
        let s = deal(table({0: 2000, 1: 2000, 2: 2000}, {lastBigBlind: 1}));
        s = seatFour(s, 3);
        s = moves(s, F, F);
        s = deal(s);
        expect(s.hand!.bigBlindSeat).toBe(3);
        expect(posts(s)).toEqual(['2:small-blind 10', '3:big-blind 20']);
    });

    it('landing in the small blind posts a full big blind instead', () => {
        let s = deal(table({0: 2000, 1: 2000, 2: 2000, 3: 2000}, {lastBigBlind: 1}));
        s = moves(s, F, F, F);
        s = play(s, by(s, 'leave', 2));
        s = seatFour(s, 2, 'p9');
        s = deal(s);
        expect([s.hand!.smallBlindSeat, s.hand!.bigBlindSeat]).toEqual([2, 3]);
        expect(posts(s)).toEqual(['2:post 20', '3:big-blind 20']);
    });

    it('a fresh start posts nothing extra; a sit-out taken back before the deal owes nothing', () => {
        let s = createTable({hostPid: 'p0', at: T0});
        for (const seat of [0, 1, 2]) s = seatFour(s, seat);
        s = ok(host(s, {op: 'start'}));
        expect(s.nextHandAt).toBe(T0 + TIMING.START_DELAY_MS);
        s = deal(s);
        expect(posts(s).length).toBe(2);
        expect(s.seats.slice(0, 3).every((seat) => !seat!.owesPost)).toBe(true);
        s = play(s, by(s, 'sit-out', 1));
        expect(s.seats[1]).toMatchObject({sitOutNext: true, sittingOut: false});
        s = play(s, by(s, 'sit-in', 1));
        while (s.hand!.phase === 'betting') s = moves(s, F);
        s = deal(s);
        expect(posts(s).length).toBe(2);
        expect(s.hand!.seats.length).toBe(3);
    });
});

describe('the blinds past busted seats', () => {
    it('skips a busted big blind, and the rebuy that missed a hand posts from the button', () => {
        let s = deal(table({0: 2000, 1: 2000, 2: 500, 3: 2000}, {config: {buyInMax: 2000}, lastBigBlind: 1}), {holes: {0: 'AhAd', 2: '7c2d'}, board: 'KsQsJd5h4c'});
        // Seat 3 folds, the button (0) puts seat 2 all in; the small blind folds.
        s = moves(s, F, R(500), F, C);
        s = runOut(s);
        expect(s.seats[2]!.stack).toBe(0);
        s = deal(s);
        expect([s.hand!.button, s.hand!.smallBlindSeat, s.hand!.bigBlindSeat]).toEqual([0, 1, 3]);
        expect(s.seats[2]!.owesPost).toBe(true);
        s = moves(s, F, F);
        s = approved(play(s, buy(s, 2, 2000)), 2);
        expect(events(s, 2).slice(-1)).toEqual([['rebuy', 2000]]);
        s = deal(s);
        expect([s.hand!.button, s.hand!.smallBlindSeat, s.hand!.bigBlindSeat]).toEqual([2, 3, 0]);
        expect(said(s).filter((line) => line.includes('post'))).toEqual(['2:post 20']);
    });
});

describe('timeouts and away', () => {
    it('checks or folds when time runs out; enough in a row and the player is away, then sat out until back', () => {
        let s = deal(three(), {});
        expect(s.hand!.actor).toBe(2);
        expect(reduce(s, {...timeoutOf(s), at: s.hand!.deadline! + TIMING.TURN_GRACE_MS - 1})).toEqual({ok: false, reason: 'not-due'});
        expect(reduce(s, {...timeoutOf(s), turn: s.turn - 1})).toEqual({ok: false, reason: 'stale'});
        s = play(s, timeoutOf(s));
        expect(said(s).slice(-1)).toEqual(['2:fold (timeout)']);
        expect(s.seats[2]!.timeouts).toBe(1);
        s = moves(s, F);
        s = deal(s);
        // Seat 2 is the big blind now. Seat 1's time runs out (a fold), then seat 2's (a check, its
        // second in a row): away, as sitOutAfter is 2.
        s = moves(s, C);
        expect(s.hand!.actor).toBe(1);
        s = play(s, timeoutOf(s));
        expect(s.seats[1]!.timeouts).toBe(1);
        expect(s.hand!.actor).toBe(2);
        s = play(s, timeoutOf(s));
        expect(s.seats[2]).toMatchObject({timeouts: 2, away: true});
        // Away: it checks for itself at once on the flop, and on every street after, with nobody waiting on it.
        expect(said(s).slice(-2)).toEqual(['2:check (timeout)', '2:check (auto)']);
        s = moves(s, X, X);
        expect(said(s).slice(-2)).toEqual(['0:check', '2:check (auto)']);
        while (s.hand!.phase === 'betting') s = moves(s, X);
        s = deal(s);
        expect(s.seats[2]).toMatchObject({sittingOut: true, away: true});
        expect(s.hand!.seats.map((p) => p.seat)).not.toContain(2);
        s = play(s, by(s, 'sit-in', 2));
        expect(s.seats[2]).toMatchObject({sittingOut: false, away: false, timeouts: 0, owesPost: true});
    });

    it('a move of their own resets the count', () => {
        let s = deal(three());
        s = play(s, timeoutOf(s));
        expect(s.seats[2]!.timeouts).toBe(1);
        s = moves(s, F);
        s = deal(s);
        s = moves(s, C, C, X);
        expect(s.seats[2]!.timeouts).toBe(0);
    });
});

describe('rebuys', () => {
    it('off: no buys and no sitting down again; a busted seat is cashed out at the end of the hand', () => {
        let s = deal(three([1000, 1000, 500], {rebuys: 'off', buyInMax: 2000}), {holes: {0: 'AhAd', 2: '7c2d'}, board: 'KsQsJd5h4c'});
        expect(reduce(s, buy(s, 0, 100))).toEqual({ok: false, reason: 'rebuys-off'});
        s = moves(s, A, C, F);
        s = runOut(s);
        expect(s.seats[2]).toBeNull();
        expect(events(s, 2)).toEqual([['buy-in', 500], ['cash-out', 0]]);
        expect(reduce(s, {type: 'sit', by: 'p2', seat: 2, buyIn: 1000, at: nowOf(s)})).toEqual({ok: false, reason: 'rebuys-off'});
    });

    it('on: before the first hand a buy lands at once; after it, one approved mid-hand waits as pending, clamped to the cap when it lands', () => {
        let s = three([1000, 300, 1000], {buyInMin: 200, buyInMax: 2000});
        s = play(s, buy(s, 2, 500));
        expect(s.seats[2]!.stack).toBe(1500);
        expect(events(s, 2).slice(-1)).toEqual([['top-up', 500]]);
        expect(reduce(s, buy(s, 2, 501))).toEqual({ok: false, reason: 'over-cap'});
        s = deal(s, {holes: {0: 'AhAd', 1: '7c2d', 2: '8c3d'}, board: 'KsQsJd5h4c'});
        s = play(s, buy(s, 1, 1000));
        expect(s.seats[1]).toMatchObject({stack: 280, pendingBuy: 0});
        expect(s.requests).toMatchObject([{pid: 'p1', amount: 1000}]);
        s = approved(s, 1);
        expect(s.seats[1]).toMatchObject({stack: 280, pendingBuy: 1000});
        expect(ledgerRow(s, 'p1')!.bought).toBe(300);
        // The host's own buy needs nobody: pending at once.
        s = play(s, buy(s, 0, 1000));
        expect(s.seats[0]!.pendingBuy).toBe(1000);
        s = moves(s, F, R(300), C);
        s = runOut(s);
        // Seat 0 won 600 (990 − 290 + 600 = 1,300): its pending 1,000 lands only up to the cap.
        expect(s.seats[0]!.stack).toBe(2000);
        expect(events(s, 0).slice(-1)).toEqual([['top-up', 700]]);
        // Seat 1 lost it all: its 1,000 lands as a rebuy.
        expect(s.seats[1]).toMatchObject({stack: 1000, pendingBuy: 0});
        expect(events(s, 1).slice(-1)).toEqual([['rebuy', 1000]]);
        checkInvariants(s);
    });

    it('on: once a hand is dealt, a request the host approves or declines; the host\'s own buys need nobody', () => {
        let s = {...three([1000, 1000, 1000], {rebuys: 'approve', buyInMin: 200, buyInMax: 2000}), handNo: 1};
        s = play(s, buy(s, 1, 300));
        // Another amount takes its place once the request has stood REQUESTS.CHANGE_MS.
        s = play(s, {type: 'buy', by: 'p1', amount: 400, at: nowOf(s) + REQUESTS.CHANGE_MS});
        expect(s.requests).toMatchObject([{pid: 'p1', amount: 400}]);
        expect(s.seats[1]!.stack).toBe(1000);
        expect(reduce(s, {type: 'host', by: 'p2', op: approveOf(s, 'p1'), at: nowOf(s)})).toEqual({ok: false, reason: 'not-host'});
        s = ok(host(s, approveOf(s, 'p1')));
        expect(s.requests).toEqual([]);
        expect(s.seats[1]!.stack).toBe(1400);
        expect(host(s, approveOf(s, 'p1'))).toEqual({ok: false, reason: 'no-request'});
        s = play(s, buy(s, 2, 100));
        s = ok(host(s, {op: 'deny', pid: 'p2'}));
        expect(s.requests).toEqual([]);
        s = play(s, buy(s, 0, 100));
        expect(s.seats[0]!.stack).toBe(1100);
        // Sitting down again asks too: seated with nothing until the host approves.
        s = play(s, by(s, 'leave', 2));
        s = play(s, {type: 'sit', by: 'p2', seat: 5, buyIn: 1500, at: nowOf(s)});
        expect(s.seats[5]).toMatchObject({stack: 0, owesPost: true});
        expect(s.requests).toMatchObject([{pid: 'p2', amount: 1500}]);
        s = ok(host(s, approveOf(s, 'p2')));
        expect(s.seats[5]!.stack).toBe(1500);
        expect(events(s, 2)).toEqual([['buy-in', 1000], ['cash-out', 1000], ['rebuy', 1500]]);
    });

    it('stops at the rebuy limit and holds a buy between the minimum and the cap', () => {
        let s = three([1000, 1000, 1000], {buyInMin: 800, buyInMax: 2000, maxRebuys: 2});
        expect(reduce(s, buy(s, 0, 0))).toEqual({ok: false, reason: 'bad-amount'});
        expect(reduce(s, buy(s, 0, 1.5))).toEqual({ok: false, reason: 'bad-amount'});
        s = play(s, buy(s, 0, 100), buy(s, 0, 100));
        expect(reduce(s, buy(s, 0, 100))).toEqual({ok: false, reason: 'rebuy-cap'});
        s.seats[1]!.stack = 0;
        s.ledger.find((r) => r.pid === 'p1')!.bought = 0;
        expect(reduce(s, buy(s, 1, 700))).toEqual({ok: false, reason: 'below-buy-in'});
        expect(reduce(s, buy(s, 9, 700))).toEqual({ok: false, reason: 'not-seated'});
    });
});

describe('the host', () => {
    it('refuses every operation from anyone else', () => {
        const s = three();
        for (const op of [{op: 'pause'}, {op: 'end'}, {op: 'config', patch: {turnSeconds: 60}}, {op: 'kick', pid: 'p2'}] as const) {
            expect(reduce(s, {type: 'host', by: 'p1', op, at: T0})).toEqual({ok: false, reason: 'not-host'});
        }
    });

    it('pauses (the hand plays on, no new one is dealt) and resumes after a short delay', () => {
        let s = deal(three());
        s = ok(host(s, {op: 'pause'}));
        expect(s.status).toBe('paused');
        s = moves(s, F, F);
        const at = s.hand!.result!.completedAt;
        expect(reduce(s, {type: 'start-hand', deck: [], draw: 0, at})).toEqual({ok: false, reason: 'bad-deck'});
        expect(host(s, {op: 'pause'})).toEqual({ok: false, reason: 'not-now'});
        s = ok(host(s, {op: 'resume'}, at + 60_000));
        expect(s.status).toBe('playing');
        expect(s.nextHandAt).toBe(at + 60_000 + TIMING.START_DELAY_MS);
    });

    it('ends: at once between hands, or when the live hand completes, everyone cashed out', () => {
        let s = deal(three());
        s = ok(host(s, {op: 'end'}));
        expect(s).toMatchObject({closing: true, status: 'playing'});
        const again = host(s, {op: 'end'});
        expect(again.ok && again.state).toBe(s);
        s = moves(s, F, F);
        expect(s.status).toBe('closed');
        expect(s.seats.every((seat) => seat === null)).toBe(true);
        expect(conservation(s)).toMatchObject({stacks: 0, cashedOut: 3000, ok: true});
        expect(reduce(s, by(s, 'sit-in', 0))).toEqual({ok: false, reason: 'closed'});
        const quiet = ok(host(three(), {op: 'end'}));
        expect(quiet.status).toBe('closed');
    });

    it('changes the config from the next hand, refusing one out of limits or a new seat count', () => {
        let s = deal(three());
        expect(host(s, {op: 'config', patch: {bigBlind: 5}})).toEqual({ok: false, reason: 'bad-config'});
        expect(host(s, {op: 'config', patch: {seats: 9} as never})).toEqual({ok: false, reason: 'bad-config'});
        expect(host(s, {op: 'config', patch: {turnSeconds: 10}})).toEqual({ok: false, reason: 'bad-config'});
        s = ok(host(s, {op: 'config', patch: {smallBlind: 25, bigBlind: 50}}));
        expect(s.configV).toBe(2);
        expect(s.hand!.bigBlind).toBe(20);
        const same = host(s, {op: 'config', patch: {bigBlind: 50}});
        expect(same.ok && same.state).toBe(s);
        s = moves(s, F, F);
        s = deal(s);
        expect(s.hand!.bigBlind).toBe(50);
        expect(said(s).slice(0, 2)).toEqual(['1:small-blind 25', '2:big-blind 50']);
    });

    it('refuses a config that names no game the table has rules for, as any other bad config: a refusal, never a throw', () => {
        const s = deal(three());
        for (const patch of [{variant: 'stud'}, {variant: 'stud', boards: 2}, {variant: 'toString'}]) {
            expect(host(s, {op: 'config', patch: patch as never}), JSON.stringify(patch)).toEqual({ok: false, reason: 'bad-config'});
        }
    });

    it('changes the room settings at once', () => {
        let s = deal(three());
        s = ok(host(s, {op: 'settings', patch: {scene: 'deep-space', name: 'Friday'}}));
        expect(s.settings).toMatchObject({scene: 'deep-space', name: 'Friday', felt: 'emerald'});
        expect(host(s, {op: 'settings', patch: {scene: 'moon' as never}})).toEqual({ok: false, reason: 'bad-config'});
        const same = host(s, {op: 'settings', patch: {name: 'Friday'}});
        expect(same.ok && same.state).toBe(s);
    });

    it('removes a player between hands at once, a watcher by name only, and never themself', () => {
        let s = three();
        s = play(s, buy(s, 1, 0 + 1000));
        const r = host(s, {op: 'kick', pid: 'p1'});
        expect(r.ok && r.kicked).toBe('p1');
        s = ok(r);
        expect(s.seats[1]).toBeNull();
        expect(events(s, 1).slice(-1)).toEqual([['removed', 2000]]);
        const watcher = host(s, {op: 'kick', pid: 'w1'});
        expect(watcher.ok && watcher.state === s && watcher.kicked).toBe('w1');
        expect(host(s, {op: 'kick', pid: 'p0'})).toEqual({ok: false, reason: 'illegal'});
    });

    it('sits a player out: from the next deal while they are in the hand, at once between hands', () => {
        let s = deal(three());
        // In the hand in play the seat plays on, and is left out of the next deal.
        s = ok(host(s, {op: 'sit-out', pid: 'p2'}));
        expect(s.seats[2]).toMatchObject({sitOutNext: true, sittingOut: false, away: false});
        const again = host(s, {op: 'sit-out', pid: 'p2'});
        expect(again.ok && again.state).toBe(s);
        s = moves(s, C, F, F);
        expect(s.hand!.phase).toBe('complete');
        expect(s.seats[2]!.stack).toBe(1030);
        s = deal(s);
        expect(s.hand!.seats.map((p) => p.seat)).toEqual([0, 1]);
        expect(s.seats[2]).toMatchObject({sittingOut: true, sitOutNext: false, away: false});
        // Back with the player's own "I'm back" (sit-in), and dealt in from the hand after.
        s = play(s, by(s, 'sit-in', 2));
        expect(s.seats[2]).toMatchObject({sittingOut: false, sitOutNext: false});
    });

    it('sits a player out between hands at once, and never deals them in for them', () => {
        let s = three();
        s = ok(host(s, {op: 'sit-out', pid: 'p1'}));
        expect(s.seats[1]).toMatchObject({sittingOut: true, sitOutNext: false});
        const same = host(s, {op: 'sit-out', pid: 'p1'});
        expect(same.ok && same.state).toBe(s);
        s = play(s, by(s, 'sit-in', 1));
        expect(s.seats[1]!.sittingOut).toBe(false);
    });

    it('never sits out the host, a player without a seat or one leaving, and only the host may', () => {
        const s = deal(three());
        expect(host(s, {op: 'sit-out', pid: 'p0'})).toEqual({ok: false, reason: 'illegal'});
        expect(host(s, {op: 'sit-out', pid: 'p7'})).toEqual({ok: false, reason: 'not-seated'});
        expect(reduce(s, {type: 'host', by: 'p1', op: {op: 'sit-out', pid: 'p2'}, at: nowOf(s)})).toEqual({ok: false, reason: 'not-host'});
        const leaving = play(s, by(s, 'leave', 1));
        expect(host(leaving, {op: 'sit-out', pid: 'p1'})).toEqual({ok: false, reason: 'not-now'});
    });

    it("leaves a player's own sit-out as it is: the host's op only ever sits out, never deals in", () => {
        let s = deal(three());
        // The player asks mid-hand; the host, seeing nothing of it, asks too: a no-op that changes nothing.
        s = play(s, by(s, 'sit-out', 2));
        expect(s.seats[2]!.sitOutNext).toBe(true);
        const host1 = host(s, {op: 'sit-out', pid: 'p2'});
        expect(host1.ok && host1.state).toBe(s);
        // An old take-back's 'on: false' (the action route refuses it now) would be read as one more sit-out.
        const takeBack = host(s, {op: 'sit-out', pid: 'p2', on: false} as never);
        expect(takeBack.ok && takeBack.state).toBe(s);
        s = moves(s, C, F, F);
        s = deal(s);
        expect(s.hand!.seats.map((p) => p.seat)).toEqual([0, 1]);
        expect(s.seats[2]).toMatchObject({sittingOut: true, sitOutNext: false});
    });

    it('closes a table by force, calling off the live hand: every chip in it goes back', () => {
        let s = deal(three());
        s = moves(s, R(100), C);
        const closed = forceClose(deepFreeze(s), nowOf(s));
        expect(closed.status).toBe('closed');
        expect(said(closed).slice(-1)).toEqual(['-1:void 220']);
        expect(conservation(closed)).toMatchObject({cashedOut: 3000, ok: true});
        expect(closed.ledger.map((r) => r.cashedOut)).toEqual([1000, 1000, 1000]);
        expect(forceClose(closed, nowOf(s))).toBe(closed);
    });
});

describe('showing cards', () => {
    it('lets any dealt player show in the pause, folded or not, once, and records it for history', () => {
        let s = deal(three(), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}});
        expect(reduce(s, by(s, 'show', 0))).toEqual({ok: false, reason: 'not-now'});
        s = moves(s, F, F);
        const r = reduce(s, by(s, 'show', 2));
        expect(r.ok && r.hands.length).toBe(1);
        s = ok(r);
        expect(s.hand!.result!.hands).toEqual([{seat: 2, cards: [42, 41]}]);
        expect(said(s).slice(-1)).toEqual(['2:show']);
        const again = reduce(s, by(s, 'show', 2));
        expect(again.ok && again.state).toBe(s);
        s = play(s, by(s, 'show', 1));
        expect(s.hand!.seats.filter((p) => p.shown).map((p) => p.seat)).toEqual([1, 2]);
        expect(reduce(s, {type: 'show', by: 'p7', at: nowOf(s)})).toEqual({ok: false, reason: 'not-seated'});
    });

    it('lets a player who folded show after a showdown, read on the whole board', () => {
        let s = deal(three(), {holes: {0: 'AhAd', 1: 'KhKd', 2: '7c2d'}, board: 'As7d2c9h3s'});
        s = moves(s, F, C, X);
        s = moves(s, X, X, X, X, X, X);
        expect(s.hand!.result!.showdown).toBe(true);
        expect(s.hand!.result!.hands.map((h) => h.seat)).not.toContain(2);
        s = play(s, by(s, 'show', 2));
        const shown = s.hand!.result!.hands.find((h) => h.seat === 2)!;
        expect(shown.cards).toEqual(cards('7c2d'));
        expect(readOf(s, 2).best).toHaveLength(5);
        expect(s.hand!.seats.find((p) => p.seat === 2)).toMatchObject({folded: true, shown: true});
    });
});

describe('no-ops', () => {
    it('hand back the very state they were given', () => {
        const s = deepFreeze(deal(three()));
        const same = (action: TableAction) => {
            const r = reduce(s, action);
            expect(r.ok && r.state).toBe(s);
        };
        same(by(s, 'sit-in', 0));
        same({type: 'pre', by: 'p1', pre: null, at: nowOf(s)});
        const out = ok(reduce(s, by(s, 'sit-out', 0)));
        expect(ok(reduce(out, by(out, 'sit-out', 0)))).toBe(out);
        const leaving = ok(reduce(s, by(s, 'leave', 0)));
        expect(ok(reduce(leaving, by(leaving, 'leave', 0)))).toBe(leaving);
    });

    it('never mutate their input, refused or not', () => {
        const s = deepFreeze(deal(three()));
        expect(reduce(s, actBy(s, 'p0', C)).ok).toBe(false);
        expect(reduce(s, actBy(s, 'p2', R(60))).ok).toBe(true);
        expect(reduce(s, {type: 'host', by: 'p0', op: {op: 'kick', pid: 'p2'}, at: nowOf(s)}).ok).toBe(true);
    });
});

describe('seeded nights', () => {
    it('keep every invariant, refuse no legal move, and replay to the same state', () => {
        let hands = 0;
        for (let seed = 1; seed <= 40; seed++) {
            let last: TableState | null = null;
            for (const {state, action, refused} of randomNight(seed, 800)) {
                if (action !== 'clock' && action.type === 'act') expect(refused, `seed ${seed}`).toBeNull();
                checkInvariants(state);
                last = state;
            }
            hands += last!.handNo;
            const replay = [...randomNight(seed, 800)].pop()!.state;
            expect(replay).toEqual(last);
        }
        expect(hands).toBeGreaterThan(300);
    });

    it('do the same in PLO: four cards each, pot limit, no legal move refused', () => {
        let hands = 0;
        let capped = 0;
        for (let seed = 1; seed <= 20; seed++) {
            let last: TableState | null = null;
            for (const {state, action, refused} of randomNight(seed, 800, 'plo')) {
                if (action !== 'clock' && action.type === 'act') expect(refused, `seed ${seed}`).toBeNull();
                checkInvariants(state);
                if (state.hand) {
                    expect(state.hand.variant).toBe('plo');
                    expect(state.hand.seats.every((p) => p.hole.length === 4)).toBe(true);
                }
                if (isLive(state.hand) && state.hand.phase === 'betting') {
                    const legal = legalFor(snapshotFromState(state), state.hand.actor!)!;
                    const p = state.hand.seats.find((q) => q.seat === state.hand!.actor)!;
                    if (legal.raise && legal.raise.max < p.streetBet + state.seats[p.seat]!.stack) capped++;
                }
                last = state;
            }
            hands += last!.handNo;
            expect([...randomNight(seed, 800, 'plo')].pop()!.state).toEqual(last);
        }
        expect(hands).toBeGreaterThan(150);
        expect(capped).toBeGreaterThan(100);
    });
});

describe('leaving after this hand', () => {
    const leaveAfter = (s: TableState, seat: number, on = true, at = nowOf(s)): TableAction => ({type: 'leave-after', by: pidOf(seat), on, at});

    it('plays the hand out as usual — not away, moves and pre-actions as ever — and cashes out once as it completes', () => {
        let s = deal(three(), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}, board: '2c7d9s3s4c'});
        s = play(s, leaveAfter(s, 2));
        expect(s.seats[2]).toMatchObject({leaveAfter: true, leaving: false, away: false});
        expect(s.hand!.seats.find((p) => p.seat === 2)!.folded).toBe(false);
        s = moves(s, C, C, X);
        // On the flop seat 0 acts first; seat 2's pre-action checks for it when its turn comes.
        s = play(s, {type: 'pre', by: 'p2', pre: {kind: 'check'}, at: nowOf(s)});
        expect(s.hand!.seats.find((p) => p.seat === 2)!.pre).toMatchObject({kind: 'check'});
        s = moves(s, X, X);
        expect(said(s).slice(-1)).toEqual(['2:check (auto)']);
        while (s.hand!.phase === 'betting') s = moves(s, X);
        expect(s.hand!.phase).toBe('complete');
        expect(s.seats[2]).toBeNull();
        expect(events(s, 2).filter(([kind]) => kind === 'cash-out')).toHaveLength(1);
        expect(said(s).filter((line) => line.startsWith('2:fold'))).toEqual([]);
        checkInvariants(s);
    });

    it('can be taken back until the hand completes, and is a no-op when nothing changes', () => {
        let s = deal(three());
        s = play(s, leaveAfter(s, 2));
        const again = reduce(s, leaveAfter(s, 2));
        expect(again.ok && again.state).toBe(s);
        s = play(s, leaveAfter(s, 2, false));
        expect(s.seats[2]!.leaveAfter).toBe(false);
        const off = reduce(s, leaveAfter(s, 2, false));
        expect(off.ok && off.state).toBe(s);
        s = moves(s, F, F);
        expect(s.seats[2]).not.toBeNull();
    });

    it('between hands, or not dealt in, is leaving now', () => {
        let s = three();
        s = play(s, leaveAfter(s, 1));
        expect(s.seats[1]).toBeNull();
        expect(events(s, 1).slice(-1)).toEqual([['cash-out', 1000]]);
        // Sat down during a hand, so not dealt into it: leaves at once, the request with it.
        let t = deal(three());
        t = play(t, {type: 'sit', by: 'p4', seat: 4, buyIn: 2000, at: nowOf(t)});
        expect(t.requests.map((r) => r.pid)).toEqual(['p4']);
        t = play(t, {type: 'leave-after', by: 'p4', on: true, at: nowOf(t)});
        expect(t.seats[4]).toBeNull();
        expect(t.requests).toEqual([]);
        // Off with nothing to take back: a no-op; off for one leaving now: not now.
        const fresh = three();
        const quiet = reduce(fresh, leaveAfter(fresh, 1, false));
        expect(quiet.ok && quiet.state).toBe(fresh);
        let leaving = deal(three());
        leaving = play(leaving, by(leaving, 'leave', 2));
        expect(reduce(leaving, leaveAfter(leaving, 2, false))).toEqual({ok: false, reason: 'not-now'});
        const same = reduce(leaving, leaveAfter(leaving, 2));
        expect(same.ok && same.state).toBe(leaving);
        expect(reduce(fresh, {type: 'leave-after', by: 'p7', on: true, at: T0})).toEqual({ok: false, reason: 'not-seated'});
    });

    it('gives way to a removal, and to leaving now', () => {
        let s = deal(three());
        s = play(s, leaveAfter(s, 2));
        s = ok(host(s, {op: 'kick', pid: 'p2'}));
        expect(s.seats[2]).toMatchObject({leaving: true, removed: true, leaveAfter: false});
        s = moves(s, F);
        expect(s.seats[2]).toBeNull();
        expect(events(s, 2).slice(-1)).toEqual([['removed', 1000]]);
        let t = deal(three());
        t = play(t, leaveAfter(t, 1), by(t, 'leave', 1));
        expect(t.seats[1]).toMatchObject({leaving: true, leaveAfter: false});
    });

    it('drops a buy waiting for the hand, refuses a new one and the host\'s approval, and takes back a request', () => {
        let s = deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000}));
        s = approved(play(s, buy(s, 2, 500)), 2);
        s = play(s, buy(s, 2, 100));
        expect(s.requests.map((r) => r.pid)).toEqual(['p2']);
        s = play(s, leaveAfter(s, 2));
        expect(s.requests).toEqual([]);
        expect(s.seats[2]!.pendingBuy).toBe(500);
        expect(reduce(s, buy(s, 2, 100))).toEqual({ok: false, reason: 'not-now'});
        // The host's own buy too.
        let h = deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000}));
        h = play(h, leaveAfter(h, 0));
        expect(reduce(h, buy(h, 0, 100))).toEqual({ok: false, reason: 'not-now'});
        s = moves(s, F, F);
        expect(s.seats[2]).toBeNull();
        expect(ledgerRow(s, 'p2')).toMatchObject({bought: 1000, cashedOut: 1000, buys: 0});
        // A request approved once the leave is set: not now.
        let a = deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000}));
        a = play(a, buy(a, 1, 100));
        a = {...a, seats: a.seats.map((seat) => (seat?.pid === 'p1' ? {...seat, leaveAfter: true} : seat))};
        expect(host(a, approveOf(a, 'p1'))).toEqual({ok: false, reason: 'not-now'});
    });

    it('is never set with a sit-out: each takes the other\'s place, and the host\'s sit-out leaves it be', () => {
        let s = deal(three());
        s = play(s, by(s, 'sit-out', 2));
        expect(s.seats[2]).toMatchObject({sitOutNext: true, leaveAfter: false});
        s = play(s, leaveAfter(s, 2));
        expect(s.seats[2]).toMatchObject({sitOutNext: false, leaveAfter: true});
        const hostOut = host(s, {op: 'sit-out', pid: 'p2'});
        expect(hostOut.ok && hostOut.state).toBe(s);
        s = play(s, by(s, 'sit-out', 2));
        expect(s.seats[2]).toMatchObject({sitOutNext: true, leaveAfter: false});
    });

    it('sent just as a deal lands: the new hand is played out — no fold, nothing forfeited', () => {
        let s = moves(deal(three()), F, F);
        s = deal(s);
        // The small blind's leave arrives after the deal.
        const sb = s.hand!.smallBlindSeat;
        s = play(s, leaveAfter(s, sb));
        expect(s.seats[sb]).toMatchObject({leaveAfter: true, leaving: false, away: false});
        expect(said(s).filter((line) => line.endsWith('fold'))).toEqual([]);
        expect(s.hand!.seats.find((p) => p.seat === sb)!.folded).toBe(false);
        checkInvariants(s);
    });
});

describe('buys once the first hand is dealt', () => {
    const sitAt = (s: TableState, pid: string, seat: number, buyIn = 1500): TableAction => ({type: 'sit', by: pid, seat, buyIn, at: nowOf(s)});
    const RANGE = {buyInMin: 1000, buyInMax: 2000};

    it('before it, every seat and buy lands at once, whatever the policy', () => {
        let s = createTable({hostPid: 'p0', config: {...table({}).config, ...RANGE}, at: T0});
        expect(s.config.rebuys).toBe('approve');
        s = play(s, sitAt(s, 'p0', 0), sitAt(s, 'p1', 1), sitAt(s, 'p2', 2));
        expect(s.seats.slice(0, 3).map((seat) => seat!.stack)).toEqual([1500, 1500, 1500]);
        s = play(s, {type: 'buy', by: 'p1', amount: 500, at: T0}, {type: 'leave', by: 'p2', at: T0}, sitAt(s, 'p2', 2, 1000));
        expect(s.seats[1]!.stack).toBe(2000);
        expect(events(s, 2)).toEqual([['buy-in', 1500], ['cash-out', 1500], ['rebuy', 1000]]);
        expect(s.requests).toEqual([]);
    });

    it('a newcomer sits with nothing, is not dealt in, and their first chips land as a buy-in once the host approves', () => {
        let s = moves(deal(three([1000, 1000, 1000], RANGE)), F, F);
        s = play(s, sitAt(s, 'p5', 5));
        expect(s.seats[5]).toMatchObject({stack: 0, owesPost: true});
        expect(s.requests).toMatchObject([{pid: 'p5', amount: 1500}]);
        expect(ledgerRow(s, 'p5')).toBeNull();
        s = deal(s);
        expect(s.hand!.seats.map((p) => p.seat)).not.toContain(5);
        s = approved(s, 5);
        expect(s.seats[5]!.stack).toBe(1500);
        expect(events(s, 5)).toEqual([['buy-in', 1500]]);
        expect(ledgerRow(s, 'p5')).toMatchObject({bought: 1500, buys: 0});
        checkInvariants(s);
    });

    it('the host\'s own seat and buys need nobody; a declined newcomer keeps the seat, and leaving takes no row', () => {
        let s = moves(deal(three([1000, 1000, 1000], RANGE)), F, F);
        s = play(s, by(s, 'leave', 0), sitAt(s, 'p0', 0, 1200));
        expect(s.seats[0]!.stack).toBe(1200);
        s = play(s, sitAt(s, 'p6', 6));
        s = ok(host(s, {op: 'deny', pid: 'p6'}));
        expect(s.seats[6]).toMatchObject({stack: 0});
        expect(s.requests).toEqual([]);
        s = play(s, {type: 'leave', by: 'p6', at: nowOf(s)});
        expect(s.seats[6]).toBeNull();
        expect(ledgerRow(s, 'p6')).toBeNull();
        checkInvariants(s);
    });

    it('with rebuys off: a newcomer\'s first chips still wait for the host, keep their seat at the hand\'s end, and a re-sit is refused', () => {
        let s = deal(three([1000, 1000, 1000], {rebuys: 'off', ...RANGE}));
        s = play(s, sitAt(s, 'p5', 5));
        expect(s.requests.map((r) => r.pid)).toEqual(['p5']);
        s = moves(s, F, F);
        expect(s.seats[5]).toMatchObject({stack: 0});
        s = approved(s, 5);
        expect(s.seats[5]!.stack).toBe(1500);
        s = play(s, by(s, 'leave', 2));
        expect(reduce(s, sitAt(s, 'p2', 2))).toEqual({ok: false, reason: 'rebuys-off'});
    });

    it('the host\'s yes names the amount it says yes to: a request changed since is refused (stale), and the one waiting now lands', () => {
        let s = moves(deal(three([1000, 1000, 1000], RANGE)), F, F);
        s = play(s, sitAt(s, 'p5', 5));
        const seen = approveOf(s, 'p5');
        expect(seen.amount).toBe(1500);
        // The player changes it once the request has stood REQUESTS.CHANGE_MS.
        s = play(s, {type: 'buy', by: 'p5', amount: 1200, at: nowOf(s) + REQUESTS.CHANGE_MS});
        expect(s.requests).toMatchObject([{pid: 'p5', amount: 1200}]);
        expect(host(s, seen)).toEqual({ok: false, reason: 'stale'});
        s = ok(host(s, approveOf(s, 'p5')));
        expect(s.seats[5]).toMatchObject({stack: 1200});
        expect(s.requests).toEqual([]);
        expect(events(s, 5)).toEqual([['buy-in', 1200]]);
        checkInvariants(s);
    });

    it('holds a request REQUESTS.CHANGE_MS before its player may change it or take it back (request-wait); the same request again changes nothing', () => {
        let s = moves(deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000})), F, F);
        const t0 = nowOf(s);
        s = play(s, {type: 'buy', by: 'p2', amount: 300, at: t0});
        expect(s.requests).toEqual([{pid: 'p2', amount: 300, at: t0}]);
        const again = reduce(s, {type: 'buy', by: 'p2', amount: 300, at: t0 + 10});
        expect(again.ok && again.state).toBe(s);
        expect(reduce(s, {type: 'buy', by: 'p2', amount: 400, at: t0 + REQUESTS.CHANGE_MS - 1})).toEqual({ok: false, reason: 'request-wait'});
        expect(reduce(s, {type: 'withdraw', by: 'p2', at: t0 + REQUESTS.CHANGE_MS - 1})).toEqual({ok: false, reason: 'request-wait'});
        s = play(s, {type: 'buy', by: 'p2', amount: 400, at: t0 + REQUESTS.CHANGE_MS});
        expect(s.requests).toEqual([{pid: 'p2', amount: 400, at: t0 + REQUESTS.CHANGE_MS}]);
        // The change starts the wait again; then Cancel works.
        expect(reduce(s, {type: 'withdraw', by: 'p2', at: t0 + REQUESTS.CHANGE_MS + 1})).toEqual({ok: false, reason: 'request-wait'});
        s = play(s, {type: 'withdraw', by: 'p2', at: t0 + 2 * REQUESTS.CHANGE_MS});
        expect(s.requests).toEqual([]);
        // Leaving never waits: a request goes with its player at once.
        s = play(s, {type: 'buy', by: 'p1', amount: 300, at: t0 + 2 * REQUESTS.CHANGE_MS});
        s = play(s, {type: 'leave', by: 'p1', at: t0 + 2 * REQUESTS.CHANGE_MS + 1});
        expect(s.requests).toEqual([]);
        // The host's own buys never wait on anything.
        s = play(s, {type: 'buy', by: 'p0', amount: 100, at: t0 + 2 * REQUESTS.CHANGE_MS + 2}, {type: 'buy', by: 'p0', amount: 100, at: t0 + 2 * REQUESTS.CHANGE_MS + 3});
        checkInvariants(s);
    });

    it('a player takes back their own request; with nothing waiting, no-request', () => {
        let s = moves(deal(three([1000, 1000, 1000], {buyInMin: 100, buyInMax: 2000})), F, F);
        s = play(s, buy(s, 2, 300));
        expect(s.requests.map((r) => r.pid)).toEqual(['p2']);
        s = play(s, {type: 'withdraw', by: 'p2', at: nowOf(s) + REQUESTS.CHANGE_MS});
        expect(s.requests).toEqual([]);
        expect(reduce(s, {type: 'withdraw', by: 'p2', at: nowOf(s) + REQUESTS.CHANGE_MS})).toEqual({ok: false, reason: 'no-request'});
    });
});

describe('asking to see a hand', () => {
    // Seat 2 (the button) and seat 0 (the small blind) fold: seat 1 wins the blinds unshown.
    const walked = (config = {}): TableState => moves(deal(three([1000, 1000, 1000], config), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}}), F, F);
    const at = (s: TableState, ms: number) => s.hand!.result!.completedAt + ms;
    const ask = (s: TableState, from: number, to: number, ms = 100): TableAction => ({type: 'ask', by: pidOf(from), to: pidOf(to), at: at(s, ms)});
    const reply = (s: TableState, from: number, to: number, show: 'one' | 'all' | 'none', ms = 200): TableAction =>
        ({type: 'reply', by: pidOf(from), to: pidOf(to), show, at: at(s, ms)});

    it('a folded player asks a player whose cards were not shown; one ask waits at a time', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1));
        expect(s.hand!.asks).toEqual([[2, 1, at(s, 100) - s.hand!.startedAt, 0]]);
        expect(reduce(s, ask(s, 2, 0, 150))).toEqual({ok: false, reason: 'ask-waiting'});
        const again = reduce(s, ask(s, 2, 1, 160));
        expect(again.ok && again.state).toBe(s);
        // Shown to the one who asked alone: history keeps who saw it; the table sees nothing.
        const shown = reduce(s, reply(s, 1, 2, 'one'));
        expect(shown.ok && shown.hands[0].players.find((p) => p.seat === 1)!.seenBy).toEqual(['p2']);
        s = ok(shown);
        expect(s.hand!.asks[0][3]).toBe(1);
        expect(s.hand!.result!.hands).toEqual([]);
        expect(s.hand!.seats.find((p) => p.seat === 1)!.shown).toBe(false);
        const seenAgain = reduce(s, ask(s, 2, 1, 250));
        expect(seenAgain.ok && seenAgain.state).toBe(s);
        s = play(s, ask(s, 2, 0, 300));
        s = play(s, reply(s, 0, 2, 'none', 400));
        expect(s.askCooldowns).toEqual([['p2', 'p0', 1 + 5]]);
        // Seat 1 won without folding: it may not ask.
        expect(reduce(s, ask(s, 1, 2, 500))).toEqual({ok: false, reason: 'not-now'});
        expect(reduce(s, {type: 'ask', by: 'p0', to: 'p1', at: at(s, 600)}).ok).toBe(true);
        checkInvariants(s);
    });

    it('caps a player at two asks a hand', () => {
        let s = deal(table({0: 1000, 1: 1000, 2: 1000, 3: 1000}, {lastBigBlind: 0}));
        while (s.hand!.phase === 'betting') s = moves(s, F);
        const winner = s.hand!.seats.find((p) => !p.folded)!.seat;
        const [x, y, z] = s.hand!.seats.filter((p) => p.folded).map((p) => p.seat);
        s = play(s, ask(s, x, winner), reply(s, winner, x, 'none', 150), ask(s, x, y, 200), reply(s, y, x, 'none', 250));
        expect(reduce(s, ask(s, x, z, 300))).toEqual({ok: false, reason: 'ask-limit'});
    });

    it('refuses an ask during a hand, from a player who did not fold, of a shown hand, of oneself or a stranger', () => {
        const live = deal(three());
        expect(reduce(live, {type: 'ask', by: 'p2', to: 'p1', at: nowOf(live)})).toEqual({ok: false, reason: 'not-now'});
        let s = walked();
        expect(reduce(s, ask(s, 1, 2))).toEqual({ok: false, reason: 'not-now'});
        expect(reduce(s, ask(s, 2, 2))).toEqual({ok: false, reason: 'illegal'});
        expect(reduce(s, {type: 'ask', by: 'p2', to: 'p8', at: at(s, 100)})).toEqual({ok: false, reason: 'illegal'});
        expect(reduce(s, {type: 'ask', by: 'p8', to: 'p1', at: at(s, 100)})).toEqual({ok: false, reason: 'not-now'});
        s = play(s, {type: 'show', by: 'p1', at: at(s, 50)});
        expect(reduce(s, ask(s, 2, 1))).toEqual({ok: false, reason: 'not-now'});
    });

    it('forgets the "no asks" setting of a player who leaves with no place in the hand, so the list never outgrows the seats and the hand', () => {
        let s = moves(deal(table({0: 1000, 1: 1000}, {lastBigBlind: 0})), F);
        s = play(s, {type: 'leave', by: 'p1', at: nowOf(s)});
        for (let k = 0; k < 40; k++) {
            const pid = `guest${k}`;
            // A newcomer sits (their chips wait for the host), turns asks off and leaves.
            s = play(s, {type: 'sit', by: pid, seat: 3, buyIn: 2000, at: nowOf(s)}, {type: 'allow-asks', by: pid, on: false, at: nowOf(s)});
            expect(s.noAsks).toContain(pid);
            s = play(s, {type: 'leave', by: pid, at: nowOf(s)});
        }
        expect(s.noAsks).toEqual([]);
        expect(s.nextHandAt).toBeNull();
        // A player of the hand asks are about keeps it through the pause, though they left.
        let t = walked();
        t = play(t, {type: 'allow-asks', by: 'p1', on: false, at: at(t, 10)}, {type: 'leave', by: 'p1', at: at(t, 20)});
        expect(t.noAsks).toEqual(['p1']);
        expect(reduce(t, ask(t, 2, 1, 30))).toEqual({ok: false, reason: 'asks-off'});
    });

    it('cannot ask a player who turned asks off', () => {
        let s = walked();
        s = play(s, {type: 'allow-asks', by: 'p1', on: false, at: at(s, 10)});
        expect(s.noAsks).toEqual(['p1']);
        const same = reduce(s, {type: 'allow-asks', by: 'p1', on: false, at: at(s, 20)});
        expect(same.ok && same.state).toBe(s);
        expect(reduce(s, ask(s, 2, 1))).toEqual({ok: false, reason: 'asks-off'});
        s = play(s, {type: 'allow-asks', by: 'p1', on: true, at: at(s, 30)});
        expect(s.noAsks).toEqual([]);
        expect(reduce(s, ask(s, 2, 1)).ok).toBe(true);
        expect(reduce(s, {type: 'allow-asks', by: 'p9', on: false, at: at(s, 40)})).toEqual({ok: false, reason: 'not-seated'});
    });

    it('takes an ask left unanswered for fifteen seconds as a no — at the next deal too, once its seconds are up', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1));
        expect(reduce(s, reply(s, 1, 2, 'one', 100 + 15_000))).toEqual({ok: false, reason: 'no-request'});
        // The next ask finds it expired: a no, with its cooldown, and the player may ask someone else.
        s = play(s, ask(s, 2, 0, 100 + 15_000));
        expect(s.hand!.asks.map((e) => e[3])).toEqual([4, 0]);
        expect(s.askCooldowns).toEqual([['p2', 'p1', 6]]);
        // Dealt once the second ask's seconds are up as well: a no, with its cooldown.
        s = deal(s, {at: at(s, 100 + 30_000)});
        expect(s.hand!.asks).toEqual([]);
        expect(s.askCooldowns).toEqual([['p2', 'p1', 6], ['p2', 'p0', 6]]);
    });

    it('takes an ask the next deal cuts short as a no too, so one its player lets go by cannot come back every hand', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1, 2_000));
        // The results pause is five seconds: the deal comes three seconds into the ask's fifteen —
        // as at every running table, whose pause is never longer than an ask's seconds.
        expect(s.nextHandAt).toBe(at(s, 5_000));
        expect(TABLE_LIMITS.pauseSeconds.max * 1000).toBeLessThanOrEqual(ASKS.WAIT_MS);
        s = deal(s);
        expect(s.hand!.asks).toEqual([]);
        expect(s.askCooldowns).toEqual([['p2', 'p1', 1 + ASKS.COOLDOWN_HANDS]]);
        // Through the next five hands p2 may not ask p1 again, however each one ends; then may.
        let asked = 0;
        for (;;) {
            // Everyone but seat 1 folds: seat 1 wins unshown, seat 2 folded.
            while (s.hand!.phase === 'betting') s = moves(s, s.hand!.actor === 1 ? (s.hand!.seats.find((p) => p.seat === 1)!.streetBet < s.hand!.currentBet ? C : X) : F);
            const r = reduce(s, ask(s, 2, 1));
            if (s.hand!.no <= 1 + ASKS.COOLDOWN_HANDS) expect(r, `hand ${s.hand!.no}`).toEqual({ok: false, reason: 'ask-cooldown'});
            else {
                expect(r.ok, `hand ${s.hand!.no}`).toBe(true);
                asked++;
            }
            if (s.handNo >= 8) break;
            s = deal(s);
        }
        expect(asked).toBe(2);
    });

    it('leaves no cooldown for an ask answered before the deal', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1), reply(s, 1, 2, 'one'), ask(s, 0, 1, 300), reply(s, 1, 0, 'all', 400));
        s = deal(s);
        expect(s.askCooldowns).toEqual([]);
        expect(coolingDown(s, 'p2', 'p1', s.hand!.no)).toBe(false);
    });

    it('never drops a cooldown before its five hands are up, however many no\'s the table makes: past the cap, nobody asks', () => {
        // Nine seats; everyone folds to the big blind each hand, so eight players may ask each pause.
        const nine = table(Object.fromEntries(Array.from({length: 9}, (_, i) => [i, 10_000])), {lastBigBlind: 0});
        const folded = (st: TableState) => {
            let t = deal(st);
            while (t.hand!.phase === 'betting') t = moves(t, F);
            return t;
        };
        const pauseAt = (st: TableState, ms: number) => st.hand!.result!.completedAt + ms;
        let s = folded(nine);
        const winner1 = s.hand!.seats.find((p) => !p.folded)!.pid;
        const askers = s.hand!.seats.filter((p) => p.folded).map((p) => p.pid);
        const [a, b] = askers;
        s = play(s, {type: 'ask', by: a, to: b, at: pauseAt(s, 100)}, {type: 'reply', by: b, to: a, show: 'none', at: pauseAt(s, 200)});
        expect(s.askCooldowns).toEqual([[a, b, s.hand!.no + ASKS.COOLDOWN_HANDS]]);
        // The others say no to each other until the table holds every cooldown it keeps.
        let t = 300;
        let refusedFull = false;
        for (const from of askers.slice(1)) {
            for (const to of [winner1, ...askers].filter((x) => x !== from && x !== a).slice(0, ASKS.PER_HAND)) {
                const r = reduce(s, {type: 'ask', by: from, to, at: pauseAt(s, t++)});
                if (!r.ok) {
                    expect(r.reason).toBe(s.askCooldowns.length >= ASKS.COOLDOWNS_KEPT ? 'asks-full' : r.reason);
                    if (r.reason === 'asks-full') refusedFull = true;
                    continue;
                }
                s = play(r.state, {type: 'reply', by: to, to: from, show: 'none', at: pauseAt(r.state, t++)});
            }
        }
        expect(refusedFull).toBe(true);
        expect(s.askCooldowns).toHaveLength(ASKS.COOLDOWNS_KEPT);
        // a's cooldown on b is still there, and a's second ask of b this pause is refused for it.
        expect(s.askCooldowns.some(([x, y]) => x === a && y === b)).toBe(true);
        expect(reduce(s, {type: 'ask', by: a, to: b, at: pauseAt(s, t++)})).toEqual({ok: false, reason: 'ask-cooldown'});
        // Through the five hands after, a may never ask b; the table's other asks wait for room.
        for (let k = 0; k < ASKS.COOLDOWN_HANDS; k++) {
            s = folded(s);
            const me = s.hand!.seats.find((p) => p.pid === a)!;
            const them = s.hand!.seats.find((p) => p.pid === b)!;
            if (me.folded && !them.shown) expect(reduce(s, {type: 'ask', by: a, to: b, at: pauseAt(s, 100)}), `hand ${s.hand!.no}`).toEqual({ok: false, reason: 'ask-cooldown'});
            expect(s.askCooldowns.length).toBeLessThanOrEqual(ASKS.COOLDOWNS_KEPT);
            checkInvariants(s);
        }
        // Then it runs out with the rest.
        s = folded(s);
        expect(s.askCooldowns).toEqual([]);
    });

    it('keeps a player from asking the same player again for five hands after a no', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1), reply(s, 1, 2, 'none'));
        expect(s.askCooldowns).toEqual([['p2', 'p1', 6]]);
        let asked = 0;
        while (s.handNo < 8) {
            s = deal(s);
            // Everyone but seat 1 folds: seat 1 wins unshown, seat 2 folded.
            while (s.hand!.phase === 'betting') s = moves(s, s.hand!.actor === 1 ? (s.hand!.seats.find((p) => p.seat === 1)!.streetBet < s.hand!.currentBet ? C : X) : F);
            const r = reduce(s, ask(s, 2, 1));
            if (s.hand!.no <= 6) expect(r, `hand ${s.hand!.no}`).toEqual({ok: false, reason: 'ask-cooldown'});
            else {
                expect(r.ok, `hand ${s.hand!.no}`).toBe(true);
                asked++;
            }
        }
        expect(asked).toBe(2);
        expect(s.askCooldowns).toEqual([]);
    });

    it('a show answers every ask waiting for it, and "show everyone" from an ask is a show', () => {
        let s = walked();
        s = play(s, ask(s, 2, 1), {type: 'ask', by: 'p0', to: 'p1', at: at(s, 120)});
        const r = reduce(s, reply(s, 1, 2, 'all'));
        expect(r.ok && r.hands).toHaveLength(1);
        s = ok(r);
        expect(s.hand!.asks.map((e) => e[3])).toEqual([2, 2]);
        expect(s.hand!.result!.hands).toEqual([{seat: 1, cards: cards('KhKd')}]);
        expect(said(s).slice(-1)).toEqual(['1:show']);
        let t = walked();
        t = play(t, ask(t, 2, 1), {type: 'show', by: 'p1', at: at(t, 150)});
        expect(t.hand!.asks[0][3]).toBe(2);
        expect(reduce(t, reply(t, 1, 2, 'one'))).toEqual({ok: false, reason: 'no-request'});
    });
});

describe('PLO', () => {
    const plo = (stacks3: [number, number, number] = [1000, 1000, 1000]) => three(stacks3, {variant: 'plo'});

    it('deals four cards each and one five-card run, and copies the game into the hand', () => {
        const s = deal(plo());
        expect(s.hand!.variant).toBe('plo');
        expect(s.hand!.seats.map((p) => p.hole.length)).toEqual([4, 4, 4]);
        expect(s.hand!.deck.map((run) => run.length)).toEqual([5]);
        expect(s.hand!.boards).toEqual([[]]);
        checkInvariants(s);
    });

    it('plays exactly two hole cards with three from the board: one heart in hand makes no flush on four', () => {
        let s = deal(plo(), {holes: {0: 'AhAc7s3d', 1: 'KcQd8s4c', 2: 'Th8h5d5c'}, board: 'Kh9h6h2hJc'});
        s = moves(s, C, C, X);
        for (let street = 0; street < 3; street++) s = moves(s, X, X, X);
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        // Two hearts in hand make the flush; the ace of hearts alone makes none, only a pair of aces.
        expect(result.pots[0].winners).toEqual([[2]]);
        expect(readOf(s, 2).value >>> 26).toBe(5);
        expect(readOf(s, 0).value >>> 26).toBe(1);
        // The pair of aces plays with the board's three highest: three board cards in board order, then the two in hand.
        expect(readOf(s, 0).best).toEqual(cards('Kh9hJcAhAc'));
        checkInvariants(s);
    });

    it('goes back to Texas hold\'em from the next hand when the host picks it, mid-hand', () => {
        let s = deal(plo());
        s = ok(host(s, {op: 'config', patch: {variant: 'holdem'}}));
        expect(s.hand!.variant).toBe('plo');
        expect(s.config).toMatchObject({variant: 'holdem', boards: 1});
        s = moves(s, F, F);
        s = deal(s);
        expect(s.hand!.variant).toBe('holdem');
        expect(s.hand!.seats.every((p) => p.hole.length === 2)).toBe(true);
    });
});

// Triple T (P7): three cards each; once the blinds are posted everyone still in throws one away at
// the same time, on one clock, before any betting; then the hand plays as Texas hold'em.
describe('Triple T', () => {
    const GRACE = TIMING.TURN_GRACE_MS;
    const tt = (stacks3: [number, number, number] = [1000, 1000, 1000], config = {}) => three(stacks3, {variant: 'triple-t', ...config});
    const HOLES = {0: 'AhKd7c', 1: 'QsQd2h', 2: '9c8c3s'};
    const throwOf = (s: TableState, seat: number, card: string, over: {turn?: number; at?: number; by?: string} = {}): TableAction =>
        ({type: 'discard', by: over.by ?? pidOf(seat), turn: over.turn ?? s.turn, card: cards(card)[0], at: over.at ?? nowOf(s)});

    it('deals three each, posts the blinds, then opens the throw-away: nobody on the clock, one deadline, the turn moved on', () => {
        const before = tt();
        const s = deal(before, {holes: HOLES});
        expect(s.hand!.variant).toBe('triple-t');
        expect(s.hand!.phase).toBe('discard');
        expect(s.hand!.seats.map((p) => p.hole.length)).toEqual([3, 3, 3]);
        expect(s.hand!.actor).toBeNull();
        // The turn's thirty seconds, but never above twenty.
        expect(s.hand!.deadline).toBe(s.hand!.startedAt + 20_000);
        expect(s.turn).toBe(before.turn + 1);
        expect(said(s)).toEqual(['0:small-blind 10', '1:big-blind 20']);
        checkInvariants(s);
    });

    it('takes a throw from each, says only that one went, and opens the betting on the player after the big blind', () => {
        let s = deal(tt(), {holes: HOLES, board: '2c5d9hJsKc'});
        const turn = s.turn;
        s = play(s, throwOf(s, 0, '7c'));
        expect(s.hand!.phase).toBe('discard');
        expect(s.hand!.seats[0].hole).toEqual(cards('AhKd'));
        expect(s.hand!.discards).toEqual([[0, cards('7c')[0]]]);
        expect(said(s).at(-1)).toBe('0:discard');
        expect(s.hand!.log.at(-1)![2]).toBe(0);
        s = play(s, throwOf(s, 1, '2h'), throwOf(s, 2, '3s'));
        expect(s.hand!.phase).toBe('betting');
        expect(s.hand!.actor).toBe(2);
        expect(s.turn).toBe(turn + 1);
        checkInvariants(s);
        // From there, Texas hold'em with the two kept: a showdown turns up two cards each, never a third.
        s = moves(s, C, C, X);
        for (let street = 0; street < 3; street++) s = moves(s, X, X, X);
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        expect(result.hands.map((h) => h.cards.length)).toEqual([2, 2, 2]);
        expect(result.hands.flatMap((h) => h.cards)).not.toContain(cards('7c')[0]);
        // A pair of kings (the board's king with the one kept) against queens and nine high.
        expect(result.pots[0].winners).toEqual([[0]]);
        checkInvariants(s);
    });

    it('opens the betting heads-up on the button, who posted the small blind', () => {
        let s = deal(table({0: 1000, 1: 1000}, {config: {variant: 'triple-t'}, lastBigBlind: 0}), {holes: {0: 'AhKd7c', 1: 'QsQd2h'}});
        expect([s.hand!.bigBlindSeat, s.hand!.button]).toEqual([1, 0]);
        s = play(s, throwOf(s, 1, '2h'), throwOf(s, 0, '7c'));
        expect(s.hand!.phase).toBe('betting');
        expect(s.hand!.actor).toBe(0);
    });

    it('refuses a throw by a stranger, for another throw-away, of a card not held, a second time, out of time and in the betting', () => {
        let s = deal(tt(), {holes: HOLES});
        expect(reduce(s, throwOf(s, 0, '7c', {by: 'p9'}))).toEqual({ok: false, reason: 'not-seated'});
        expect(reduce(s, throwOf(s, 0, '7c', {turn: s.turn - 1}))).toEqual({ok: false, reason: 'stale'});
        expect(reduce(s, throwOf(s, 0, 'Qs'))).toEqual({ok: false, reason: 'illegal'});
        expect(reduce(s, throwOf(s, 0, '7c', {at: s.hand!.deadline! + GRACE}))).toEqual({ok: false, reason: 'stale'});
        expect(reduce(s, throwOf(s, 0, '7c', {at: s.hand!.deadline! + GRACE - 1})).ok).toBe(true);
        // Nobody acts or sets an early choice in the throw-away.
        expect(reduce(s, actBy(s, pidOf(2), C)).ok).toBe(false);
        expect(reduce(s, {type: 'pre', by: pidOf(2), pre: {kind: 'call-any'}, at: nowOf(s)})).toEqual({ok: false, reason: 'not-now'});
        s = play(s, throwOf(s, 0, '7c'));
        expect(reduce(s, throwOf(s, 0, 'Ah'))).toEqual({ok: false, reason: 'not-now'});
        s = play(s, throwOf(s, 1, '2h'), throwOf(s, 2, '3s'));
        expect(reduce(s, throwOf(s, 2, '9c'))).toEqual({ok: false, reason: 'not-now'});
        // Between hands, and a throw meant for this hand's throw-away landing in the next one's, its
        // card in the new hand too: stale, never a card thrown that nobody chose.
        const first = s.turn - 1;
        s = moves(s, F, F);
        expect(reduce(s, throwOf(s, 2, '9c'))).toEqual({ok: false, reason: 'not-now'});
        s = deal(s, {holes: {1: '7cJdJh', 2: '4s4d5c', 0: '6h6d8s'}});
        expect(s.hand!.phase).toBe('discard');
        expect(reduce(s, throwOf(s, 1, '7c', {turn: first}))).toEqual({ok: false, reason: 'stale'});
    });

    it('throws for everyone still to at the deadline (the odd one out, else the lowest) counting no timeout, and opens the betting', () => {
        let s = deal(tt([1000, 1000, 1000], {sitOutAfter: 1}), {holes: HOLES});
        s = play(s, throwOf(s, 0, '7c'));
        expect(reduce(s, {type: 'timeout', turn: s.turn, at: s.hand!.deadline! + GRACE - 1})).toEqual({ok: false, reason: 'not-due'});
        expect(reduce(s, {type: 'timeout', turn: s.turn - 1, at: s.hand!.deadline! + GRACE})).toEqual({ok: false, reason: 'stale'});
        s = play(s, {type: 'timeout', turn: s.turn, at: s.hand!.deadline! + GRACE});
        expect(s.hand!.phase).toBe('betting');
        expect(s.hand!.seats[1].hole).toEqual(cards('QsQd'));
        expect(s.hand!.seats[2].hole).toEqual(cards('9c8c'));
        expect(said(s).slice(-2)).toEqual(['1:discard (timeout)', '2:discard (timeout)']);
        // With sitOutAfter at one, a slow throw would otherwise fold the big blind it posted.
        expect(s.seats.slice(0, 3).map((x) => [x!.timeouts, x!.away])).toEqual([[0, false], [0, false], [0, false]]);
        expect(s.hand!.seats.every((p) => !p.folded)).toBe(true);
        checkInvariants(s);
    });

    it('lets a player all in from posting throw a card away too', () => {
        let s = deal(tt([1000, 15, 1000]), {holes: HOLES});
        expect(s.hand!.seats[1]).toMatchObject({allIn: true, committed: 15});
        expect(s.hand!.phase).toBe('discard');
        s = play(s, throwOf(s, 1, '2h'), throwOf(s, 0, '7c'));
        expect(s.hand!.phase).toBe('discard');
        s = play(s, throwOf(s, 2, '3s'));
        expect(s.hand!.phase).toBe('betting');
        checkInvariants(s);
    });

    it('folds a leaver who owes chips, throws for one who owes none (the big blind), and ends a hand won in the throw-away with its three cards never shown', () => {
        let s = deal(tt(), {holes: HOLES});
        s = play(s, by(s, 'leave', 0));
        expect(s.hand!.seats[0]).toMatchObject({folded: true});
        expect(s.hand!.seats[0].hole).toHaveLength(3);
        expect(s.hand!.discards).toEqual([]);
        s = play(s, by(s, 'leave', 1));
        expect(s.hand!.seats[1].folded).toBe(false);
        expect(s.hand!.seats[1].hole).toEqual(cards('QsQd'));
        expect(said(s).at(-1)).toBe('1:discard (auto)');
        expect(s.hand!.phase).toBe('discard');
        // The host removes the last one still to throw: they owe the big blind, fold, and the hand is
        // the leaver's in the big blind, uncontested.
        s = ok(host(s, {op: 'kick', pid: pidOf(2)}));
        expect(s.hand!.phase).toBe('complete');
        expect(s.hand!.result).toMatchObject({showdown: false, hands: []});
        expect(s.hand!.result!.pots[0].winners).toEqual([[1]]);
        checkInvariants(s);

        // Won in the throw-away by a player still holding three: never shown, and a show turns up all
        // three, there being no card thrown away.
        let t = deal(tt(), {holes: HOLES});
        t = play(t, by(t, 'leave', 2), by(t, 'leave', 0));
        expect(t.hand!.phase).toBe('complete');
        expect(t.hand!.seats.find((p) => p.seat === 1)!.hole).toHaveLength(3);
        t = play(t, by(t, 'show', 1));
        expect(t.hand!.result!.hands).toEqual([{seat: 1, cards: cards('QsQd2h')}]);
    });

    it('plays the throw-away and the hand on for a player who leaves after it, and cashes them out as it completes', () => {
        let s = deal(tt(), {holes: HOLES});
        s = play(s, {type: 'leave-after', by: pidOf(2), on: true, at: nowOf(s)});
        expect(s.seats[2]!.leaveAfter).toBe(true);
        expect(s.hand!.seats[2].folded).toBe(false);
        s = play(s, throwOf(s, 2, '3s'), throwOf(s, 0, '7c'), throwOf(s, 1, '2h'));
        expect(s.hand!.actor).toBe(2);
        s = moves(s, F, F);
        expect(s.seats[2]).toBeNull();
        expect(events(s, 2).at(-1)?.[0]).toBe('cash-out');
    });

    it('never touches its input, and changes nothing on a refusal', () => {
        const s = deepFreeze(deal(tt(), {holes: HOLES}));
        const r = reduce(s, throwOf(s, 0, '7c'));
        expect(r.ok && r.state).not.toBe(s);
        expect(s.hand!.seats[0].hole).toEqual(cards('AhKd7c'));
        expect(reduce(s, throwOf(s, 0, 'Qs')).ok).toBe(false);
    });
});

// Chicken as this build meets it (state version 3): no deploy deals it, so a hand of it is one a
// rollback left on a table — PLO dealt on three boards and relabelled as stored (chicken-hands). It
// bets as PLO does, and each pot is ONE part: the whole pot to the strongest hand made on any one
// board, among the seats that may win that pot. Then the table waits: the game is not open, so
// nothing deals the next hand, and the config stays as it is.
describe('chicken, a hand a rollback leaves on the table', () => {
    // Each move in turn, then the run-out's streets: every state held to the invariants.
    const playOut = ({start, script}: ChickenScript): TableState => {
        let s = start();
        checkInvariants(s);
        for (const move of script) {
            s = moves(s, move);
            checkInvariants(s);
        }
        while (isLive(s.hand) && s.hand.phase === 'runout') {
            s = ok(reduce(s, {type: 'deal-street', at: s.hand.nextStreetAt!}), 'deal-street');
            checkInvariants(s);
        }
        return s;
    };
    // The hand is over with every chip accounted for, and the table waits as it is: nothing is due,
    // the clock deals nothing however late it runs, and a deal asked for is refused.
    const waits = (s: TableState): void => {
        expect(s.hand!.phase).toBe('complete');
        expect(conservation(s).ok).toBe(true);
        expect(s.hand!.variant).toBe('chicken');
        expect(s.config).toMatchObject({variant: 'chicken', boards: 3});
        expect(s.status).toBe('playing');
        expect(s.nextHandAt).toBeNull();
        expect(nextDue(s)).toBeNull();
        const later = s.hand!.result!.completedAt + 600_000;
        const source = {deck: () => [...FULL_DECK], draw: () => 0};
        expect(advance(s, later, source)).toMatchObject({steps: 0, hands: []});
        expect(advance(s, later, source).state).toBe(s);
        expect(reduce(s, {type: 'start-hand', deck: [...FULL_DECK], draw: 0, at: later}).ok).toBe(false);
    };
    const shownOf = (s: TableState, seat: number) => readShown(s.hand!.variant, s.hand!.boards, s.hand!.result!.hands.find((h) => h.seat === seat)!);
    // What a seat's shown hand makes for the pot's one part, with the board that made it.
    const partOf = (s: TableState, seat: number) => shownOf(s, seat).parts[0];

    it('gives the whole pot to a hand that loses two boards and makes the strongest hand on the third', () => {
        const s = playOut(THIRD_BOARD_WINS);
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        // One part a pot, the pot whole: nothing is split between the boards.
        expect(result.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[0]], shares: [[60]]}]);
        expect(result.nets).toEqual([{seat: 0, net: 40}, {seat: 1, net: -20}, {seat: 2, net: -20}]);
        expect(stacks(s).slice(0, 3)).toEqual([1040, 980, 980]);
        // Every live hand shows. Seat 0's royal flush is board 3's; on boards 1 and 2 seat 1 is stronger.
        expect(result.hands.map((h) => h.seat)).toEqual([0, 1, 2]);
        expect(partOf(s, 0).board).toBe(2);
        expect(partOf(s, 0).value >>> 26).toBe(8);
        const onBoards = (seat: number) => shownOf(s, seat).reads.map((r) => r.value);
        expect(onBoards(0)[0]).toBeLessThan(onBoards(1)[0]);
        expect(onBoards(0)[1]).toBeLessThan(onBoards(1)[1]);
        // Three boards to light in turn and one part to pay: three seconds and one a board past the first.
        expect(result.revealMs).toBe(5000);
        expect(ledgerRow(s, pidOf(0))).toMatchObject({wins: 1, biggestWin: 60});
        expect(ledgerRow(s, pidOf(1))).toMatchObject({wins: 0, biggestWin: 0});
        waits(s);
    });

    it('pays the same cards board by board when the hand is PLO: the game makes the parts, not the cards', () => {
        let s = deal(three([1000, 1000, 1000], {variant: 'plo', boards: 3}), THIRD_BOARD);
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        expect(s.hand!.result!.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[1], [1], [0]], shares: [[20], [20], [20]]}]);
        expect(s.hand!.result!.revealMs).toBe(5000);
        // PLO is open: the next hand is timed.
        expect(s.nextHandAt).not.toBeNull();
        checkInvariants(s);
    });

    it('gives the pot once to a hand that makes the same best value on two boards', () => {
        const s = playOut(SAME_ON_TWO_WINS);
        const result = s.hand!.result!;
        expect(result.pots).toEqual([{amount: 60, eligible: [0, 1, 2], winners: [[0]], shares: [[60]]}]);
        expect(stacks(s).slice(0, 3)).toEqual([1040, 980, 980]);
        // Three aces on boards 2 and 3 alike: one value, and the first of them the board that made it.
        const read = shownOf(s, 0);
        expect(read.reads[1].value).toBe(read.reads[2].value);
        expect(read.parts).toEqual([{value: read.reads[1].value, best: read.reads[1].best, board: 1}]);
        waits(s);
    });

    it('splits a pot between hands tied for the best of any board, the odd chip to the first winner left of the button', () => {
        const s = playOut(TIED_ODD_CHIP);
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        // Seat 0's straight is board 1's and seat 1's the same straight on board 3: one part, two winners.
        expect(result.pots).toEqual([{amount: 7, eligible: [0, 1], winners: [[0, 1]], shares: [[4, 3]]}]);
        expect(partOf(s, 0).value).toBe(partOf(s, 1).value);
        expect([partOf(s, 0).board, partOf(s, 1).board]).toEqual([0, 2]);
        expect(stacks(s).slice(0, 3)).toEqual([101, 100, 99]);
        // The button folded what would have been a full house on board 2: it shows nothing and wins nothing.
        expect(result.hands.map((h) => h.seat)).toEqual([0, 1]);
        waits(s);
    });

    it('pays a side pot to another seat than the main pot\'s, each pot whole to the best of any board among its own seats', () => {
        const s = playOut(SIDE_POT_APART);
        const result = s.hand!.result!;
        expect(result.showdown).toBe(true);
        expect(result.refund).toBeNull();
        expect(result.pots).toEqual([
            {amount: 300, eligible: [0, 1, 2], winners: [[0]], shares: [[300]]},
            {amount: 400, eligible: [1, 2], winners: [[1]], shares: [[400]]},
        ]);
        // The main pot on board 3's royal flush; the side pot, which seat 0 may not win, on board 1's
        // four nines over board 3's flush.
        expect([0, 1, 2].map((seat) => partOf(s, seat).board)).toEqual([2, 0, 2]);
        expect(partOf(s, 1).value).toBeGreaterThan(partOf(s, 2).value);
        expect(stacks(s).slice(0, 3)).toEqual([300, 400, 200]);
        expect(result.nets).toEqual([{seat: 0, net: 200}, {seat: 1, net: 100}, {seat: 2, net: -300}]);
        // A side pot adds 1.2 seconds, the boards past the first two.
        expect(result.revealMs).toBe(3000 + 1200 + 2000);
        waits(s);
    });

    it('settles seeded hands from uneven stacks: every pot whole to the seats strongest on any one board among its own', () => {
        // Every five of exactly two cards held and exactly three of one board, counted out: the
        // highest value, by the evaluator alone.
        const twoAndThree = (hole: readonly Card[], board: readonly Card[]): number => {
            let top = -1;
            for (let a = 0; a < hole.length; a++) for (let b = a + 1; b < hole.length; b++) {
                for (let c = 0; c < 5; c++) for (let d = c + 1; d < 5; d++) for (let e = d + 1; e < 5; e++) {
                    top = Math.max(top, evaluateCards([hole[a], hole[b], board[c], board[d], board[e]]));
                }
            }
            return top;
        };
        const random = mulberry32(53);
        const upTo = (max: number): number => Math.floor(random() * max);
        let sidePots = 0;
        for (let k = 0; k < 150; k++) {
            const start = table({0: 30 + upTo(500), 1: 30 + upTo(500), 2: 30 + upTo(500), 3: 30 + upTo(500)}, {config: {variant: 'plo', boards: 3}, lastBigBlind: 0});
            let s = asChicken(ok(reduce(start, {type: 'start-hand', deck: shuffleWith(FULL_DECK, upTo), draw: 0, at: T0}), 'start-hand'));
            const bought = stacks(s).reduce<number>((sum, stack) => sum + (stack ?? 0), 0) + s.hand!.seats.reduce((sum, p) => sum + p.committed, 0);
            // Whoever is on the clock raises as far as the pot limit lets them, else calls: all in
            // from four uneven stacks, so most hands pay side pots.
            while (isLive(s.hand) && s.hand.phase === 'betting') {
                const legal = legalFor(snapshotFromState(s), s.hand.actor!)!;
                s = moves(s, legal.raise ? R(legal.raise.max) : legal.check ? X : C);
                checkInvariants(s);
            }
            s = runOut(s);
            checkInvariants(s);
            const hand = s.hand!;
            const result = hand.result!;
            expect(result.showdown).toBe(true);
            const best = new Map(hand.seats.map((p) => [p.seat, Math.max(...hand.boards.map((board) => twoAndThree(p.hole, board)))]));
            for (const pot of result.pots) {
                // One part: the seats that may win this pot and make the strongest hand on any board.
                const top = Math.max(...pot.eligible.map((seat) => best.get(seat)!));
                expect(pot.winners, `hand ${k}`).toEqual([pot.eligible.filter((seat) => best.get(seat) === top)]);
                expect(pot.shares, `hand ${k}`).toEqual([splitPot(pot.amount, pot.winners[0])]);
            }
            if (result.pots.length > 1) sidePots++;
            expect(result.pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(hand.seats.reduce((sum, p) => sum + p.committed, 0));
            expect(stacks(s).reduce<number>((sum, stack) => sum + (stack ?? 0), 0)).toBe(bought);
            expect(s.nextHandAt).toBeNull();
        }
        // The sweep met what it is for: hands of two pots and more.
        expect(sidePots).toBeGreaterThan(50);
    });

    it('stores a pot won by a fold as one part, as every game does', () => {
        const s = playOut(FOLDED_BEFORE_FLOP);
        expect(s.hand!.result).toMatchObject({showdown: false, refund: {seat: 1, amount: 10}, hands: [], revealMs: 1500});
        expect(s.hand!.result!.pots).toEqual([{amount: 20, eligible: [1], winners: [[1]], shares: [[20]]}]);
        expect(stacks(s).slice(0, 3)).toEqual([990, 1010, 1000]);
        waits(s);
        // On the river, every board full: one part still, and nothing shown.
        const late = playOut(FOLDED_ON_RIVER);
        expect(late.hand!.result).toMatchObject({showdown: false, refund: {seat: 0, amount: 40}, hands: [], revealMs: 1500});
        expect(late.hand!.result!.pots).toEqual([{amount: 60, eligible: [0], winners: [[0]], shares: [[60]]}]);
        expect(late.hand!.seats.some((p) => p.shown)).toBe(false);
        expect(stacks(late).slice(0, 3)).toEqual([1040, 980, 980]);
        waits(late);
    });

    it('is bet at the pot limit: a raise to the bet to call plus the pot after the call, a chip more refused, all in refused past it', () => {
        // Stacks of 1,000 and blinds of 10 and 20. Each turn's cap is the bet to call plus the pot once
        // the player has called it, worked out here by hand: no limit would let every one of these
        // turns go to 1,000.
        const legal = (s: TableState) => legalFor(snapshotFromState(s), s.hand!.actor!);
        const refusedPast = (s: TableState, cap: number): void => {
            const pid = pidOf(s.hand!.actor!);
            expect(reduce(s, actBy(s, pid, R(cap + 1)))).toEqual({ok: false, reason: 'bad-amount'});
            // All in is to 1,000 for every seat: past the cap, and no call of everything left.
            expect(reduce(s, actBy(s, pid, A))).toEqual({ok: false, reason: 'illegal'});
        };
        let s = dealChicken([1000, 1000, 1000], THIRD_BOARD);
        expect(s.hand!.variant).toBe('chicken');
        checkInvariants(s);
        // The button, first to act: 20 to call into a pot of 30. To 20 + (30 + 20) = 70.
        expect(s.hand!.actor).toBe(2);
        expect(legal(s)).toEqual({fold: true, check: false, call: 20, callAllIn: false, raise: {kind: 'raise', min: 40, max: 70}});
        refusedPast(s, 70);
        s = moves(s, R(70));
        checkInvariants(s);
        // The small blind, 10 in: 60 to call into a pot of 100. To 70 + (100 + 60) = 230.
        expect(s.hand!.actor).toBe(0);
        expect(legal(s)).toEqual({fold: true, check: false, call: 60, callAllIn: false, raise: {kind: 'raise', min: 120, max: 230}});
        refusedPast(s, 230);
        s = moves(s, R(230));
        checkInvariants(s);
        // The big blind, 20 in: 210 to call into a pot of 320. To 230 + (320 + 210) = 760.
        expect(s.hand!.actor).toBe(1);
        expect(legal(s)).toEqual({fold: true, check: false, call: 210, callAllIn: false, raise: {kind: 'raise', min: 390, max: 760}});
        refusedPast(s, 760);
        s = moves(s, R(760));
        checkInvariants(s);
        // The button again, 70 in: 690 to call into a pot of 1,060. The cap, 760 + (1,060 + 690) =
        // 2,510, is past its 1,000 now: all in is within the limit, the only raise left, and is taken.
        expect(s.hand!.actor).toBe(2);
        expect(legal(s)).toEqual({fold: true, check: false, call: 690, callAllIn: false, raise: {kind: 'raise', min: 1000, max: 1000}});
        expect(reduce(s, actBy(s, pidOf(2), R(1001)))).toEqual({ok: false, reason: 'bad-amount'});
        s = moves(s, A);
        expect(s.hand!.currentBet).toBe(1000);
        // Both the others call with everything: the three stacks in one pot, seat 0's on board 3's royal flush.
        s = moves(s, A, A);
        checkInvariants(s);
        s = runOut(s);
        checkInvariants(s);
        expect(s.hand!.result!.pots).toEqual([{amount: 3000, eligible: [0, 1, 2], winners: [[0]], shares: [[3000]]}]);
        expect(stacks(s).slice(0, 3)).toEqual([3000, 0, 0]);
        waits(s);
    });
});
