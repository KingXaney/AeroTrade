// The hand log as the drawer prints it: the moves in order with each street led by its cards (a
// run-out's streets too), a raise read as its total, the clock's moves said so; then the shown hands
// with their names, a hand that plays the board, and each pot's winners — one pot plainly, several by
// number, a split share by share, an uncontested pot as everyone else folding; the viewer's own
// cards when they were never shown, and a hand shown to the viewer alone; a seat the room no longer
// knows by its number.

import {describe, expect, it} from 'vitest';
import {HAND_COPY, LOG_COPY, TABLE_COPY} from '@/lib/learn/copy/poker-night';
import {reduce} from '@/lib/poker-night/engine';
import {currentHandLog, historyHandLog, seatNamer} from '@/lib/poker-night/hand-log';
import type {HandSummary, TableState} from '@/lib/poker-night/types';
import type {People} from '@/lib/poker-night/view-types';
import {handLogView, historyView, publicView} from '@/lib/poker-night/views';
import {A, C, F, R, X, actBy, actorPid, cards, deal, moves, ok, pidOf, runOut, table} from './fixtures';
import type {LogHand} from '@/lib/poker-night/hand-log';
import {FOLDED_ON_RIVER, played, SIDE_POT_APART, THIRD_BOARD, THIRD_BOARD_WINS, TIED_ODD_CHIP} from './chicken-hands';
import {storedFoldRows} from './stored-folds';
import type {HandResultView} from '@/lib/poker-night/view-types';
import {FOLDED_BEFORE_FLOP} from './chicken-hands';

const FSI = String.fromCodePoint(0x2068);
const PDI = String.fromCodePoint(0x2069);
const plain = (text: string) => text.split(FSI).join('').split(PDI).join('');

const people = (n: number): People => Object.fromEntries(Array.from({length: n}, (_, i) => [pidOf(i), {name: `P${i}`, avatar: 'v1:fox:tangerine:none:none'}]));

// The move that completes the hand, with the summary history keeps.
const finish = (s: TableState, ...list: Parameters<typeof moves>[1][]): {state: TableState; summary: HandSummary} => {
    let state = s;
    for (const move of list) {
        const r = reduce(state, actBy(state, actorPid(state), move));
        if (!r.ok) throw new Error(r.reason);
        state = r.state;
        if (r.hands.length > 0) return {state, summary: r.hands[0]};
    }
    throw new Error('the hand did not complete');
};

const three = () => table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0});

describe('the current hand', () => {
    it('prints each move in order, the streets led by their cards, a raise as its total', () => {
        let s = deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}, board: '2c5d9hJs3c'});
        s = moves(s, R(60), C, C, X, X, X);
        const view = publicView(s);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        const log = currentHandLog(s.hand!.no, handLogView(s), view.hand!, null, nameOf);
        const text = log.lines.map((l) => plain(l.text));
        expect(log.title).toBe('Hand 1');
        expect(text.slice(0, 2).every((t) => /posts the (small|big) blind/.test(t))).toBe(true);
        expect(text.slice(2, 5)).toEqual(['P2 raises to 60.', 'P0 calls 50.', 'P1 calls 40.']);
        expect(text).toContain(`Flop: ${HAND_COPY.cardsShort(cards('2c5d9h'))}`);
        // The turn card is out, with no move on it yet.
        expect(log.lines.filter((l) => l.kind === 'street').map((l) => plain(l.text))).toEqual([`Flop: ${HAND_COPY.cardsShort(cards('2c5d9h'))}`, `Turn: ${HAND_COPY.cardsShort(cards('Js'))}`]);
        expect(text.indexOf(`Flop: ${HAND_COPY.cardsShort(cards('2c5d9h'))}`)).toBeLessThan(text.findIndex((t) => t.endsWith('checks.')));
        expect(new Set(log.lines.map((l) => l.key)).size).toBe(log.lines.length);
    });

    it('shows a run-out\'s streets with no move of their own, then the result', () => {
        let s = deal(table({0: 500, 1: 500}, {lastBigBlind: 0}), {holes: {0: 'AhAd', 1: 'KcKd'}, board: '2c5d9hJs3c'});
        s = moves(s, A, C);
        s = runOut(s);
        const view = publicView(s);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(2));
        const log = currentHandLog(s.hand!.no, handLogView(s), view.hand!, view.hand!.result, nameOf);
        const streets = log.lines.filter((l) => l.kind === 'street').map((l) => plain(l.text));
        expect(streets).toEqual([
            `Flop: ${HAND_COPY.cardsShort(cards('2c5d9h'))}`, `Turn: ${HAND_COPY.cardsShort(cards('Js'))}`, `River: ${HAND_COPY.cardsShort(cards('3c'))}`,
        ]);
        expect(log.lines.filter((l) => l.kind === 'show')).toHaveLength(2);
        const result = log.lines.filter((l) => l.kind === 'result').map((l) => plain(l.text));
        expect(result).toEqual([`${plain(nameOf(0))} wins 1,000 with a pair of aces.`]);
    });

    it('reads a seat the room let go of as its seat', () => {
        expect(seatNamer(() => null, {})(2)).toBe(TABLE_COPY.seat(2));
        expect(seatNamer(() => 'gone', {})(4)).toBe(TABLE_COPY.seat(4));
    });
});

describe('a hand from history', () => {
    it('says everyone else folded for an uncontested pot, and the viewer\'s own unshown cards', () => {
        const s = deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}, board: '2c5d9hJs3c'});
        const opener = s.hand!.actor!;
        const {summary} = finish(s, R(100), F, F);
        const log = historyHandLog(historyView(summary, pidOf(opener)), people(3), pidOf(opener));
        const text = log.lines.map((l) => plain(l.text));
        expect(log.blinds).toBe(LOG_COPY.blinds(10, 20, 0));
        expect(text).toContain(`P${opener} gets back 80 uncalled.`);
        expect(text).toContain(`Everyone else folded: P${opener} takes 50.`);
        expect(text[text.length - 1]).toMatch(/^You held /);
        expect(log.lines.filter((l) => l.kind === 'show')).toHaveLength(0);
    });

    it('names the shown hands, the board player, and splits a pot share by share', () => {
        let s = deal(table({0: 1000, 1: 1000}, {lastBigBlind: 0}), {holes: {0: '2h3d', 1: '4c5s'}, board: 'AhKhQhJhTh'});
        s = moves(s, C, X, X, X, X, X);
        const {summary} = finish(s, X, X, X);
        const log = historyHandLog(historyView(summary, null), people(2), null);
        const text = log.lines.map((l) => plain(l.text));
        expect(text.filter((t) => t.includes('shows'))).toHaveLength(2);
        expect(text.filter((t) => t.endsWith('plays the board.'))).toHaveLength(2);
        expect(text).toContain('Split pot: P1 takes 20, P0 takes 20.');
        expect(text.some((t) => t.includes('royal flush'))).toBe(true);
        expect(text.some((t) => t.startsWith('You held'))).toBe(false);
    });

    it('says what was shown to the viewer alone, to them and to nobody else', () => {
        // Seats 2 and 0 fold to seat 1, which seat 2 asks to see, and is shown alone.
        let s = moves(deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}}), F, F);
        const at = s.hand!.result!.completedAt;
        s = ok(reduce(s, {type: 'ask', by: 'p2', to: 'p1', at: at + 100}));
        const r = reduce(s, {type: 'reply', by: 'p1', to: 'p2', show: 'one', at: at + 200});
        if (!r.ok) throw new Error(r.reason);
        const summary = r.hands[0];
        const mine = historyHandLog(historyView(summary, 'p2'), people(3), 'p2').lines.map((l) => plain(l.text));
        expect(mine).toContain(`Shown to you: P1 held ${HAND_COPY.cardsShort(cards('7c2d'))}.`);
        const theirs = historyHandLog(historyView(summary, 'p0'), people(3), 'p0').lines.map((l) => plain(l.text));
        expect(theirs.some((t) => t.includes('Shown to you'))).toBe(false);
        expect(historyView(summary, 'p0').players.find((p) => p.pid === 'p1')!.hole).toBeNull();
    });

    it('numbers the pots when there are side pots, the main pot first', () => {
        // Everyone all in or calling: a main pot for the short stack and a side pot for the rest.
        const s = moves(deal(table({0: 300, 1: 1000, 2: 1000}, {lastBigBlind: 0}), {holes: {0: 'AhAd', 1: 'KcKd', 2: 'QcQd'}, board: '2c5d9hJs3c'}), A, A, C);
        const done = runOut(s);
        expect(done.hand!.result!.pots.length).toBeGreaterThan(1);
        const view = publicView(done);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        const lines = currentHandLog(done.hand!.no, handLogView(done), view.hand!, view.hand!.result, nameOf).lines
            .filter((l) => l.kind === 'result').map((l) => plain(l.text));
        expect(lines[0]).toMatch(/from the main pot/);
        expect(lines[1]).toMatch(/from side pot 1/);
    });
});

describe('a hand shown to the viewer alone', () => {
    it('is said in the hand just ended from the view, and in its history row before the row has it', () => {
        let s = moves(deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}}), F, F);
        const at = s.hand!.result!.completedAt;
        s = ok(reduce(s, {type: 'ask', by: 'p2', to: 'p1', at: at + 100}));
        const r = reduce(s, {type: 'reply', by: 'p1', to: 'p2', show: 'one', at: at + 200});
        if (!r.ok) throw new Error(r.reason);
        const view = publicView(r.state);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        const seen = [{seat: 1, cards: cards('7c2d')}];
        const now = currentHandLog(1, handLogView(r.state), view.hand!, view.hand!.result, nameOf, seen).lines.map((l) => plain(l.text));
        expect(now).toContain(`Shown to you: P1 held ${HAND_COPY.cardsShort(cards('7c2d'))}.`);
        expect(currentHandLog(1, handLogView(r.state), view.hand!, view.hand!.result, nameOf).lines.some((l) => l.text.includes('Shown to you'))).toBe(false);
        // The history row written as the hand completed (before the answer) holds no hole: the view brings it.
        const early = historyHandLog(historyView(r.hands[0], null), people(3), 'p2', seen);
        expect(early.lines.filter((l) => l.text.includes('Shown to you'))).toHaveLength(1);
        const twice = historyHandLog(historyView(r.hands[0], 'p2'), people(3), 'p2', seen);
        expect(twice.lines.filter((l) => l.text.includes('Shown to you'))).toHaveLength(1);
    });
});

describe('PLO on three boards', () => {
    const HOLES = {0: 'JsTs4h5h', 1: '9c9d8h7h', 2: '6c6d2s3s'};
    const BOARDS = ['AsKsQs2d3c', '9h9s4c4d5c', '8d8c7d7c2h'];
    const plo = () => table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0, config: {variant: 'plo', boards: 3}});

    it('prints each street board by board, what each shown hand makes on each, and each board\'s share of the pot', () => {
        const s = deal(plo(), {holes: HOLES, boards: BOARDS});
        const {state, summary} = finish(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const view = publicView(state);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        const log = currentHandLog(state.hand!.no, handLogView(state), view.hand!, view.hand!.result, nameOf);
        const streets = log.lines.filter((l) => l.kind === 'street').map((l) => plain(l.text));
        expect(streets).toEqual((['flop', 'turn', 'river'] as const).flatMap((street) => BOARDS.map((board, k) => {
            const [from, to] = {flop: [0, 3], turn: [3, 4], river: [4, 5]}[street];
            return LOG_COPY.street(street, HAND_COPY.cardsShort(cards(board).slice(from, to)), k);
        })));
        const shows = log.lines.filter((l) => l.kind === 'show').map((l) => plain(l.text));
        expect(shows.find((t) => t.startsWith('P0'))).toBe(`P0 shows ${HAND_COPY.cardsShort(cards(HOLES[0]))}: on board 1 a royal flush; on board 2 a full house, fours full of fives; on board 3 a pair of eights.`);
        const results = log.lines.filter((l) => l.kind === 'result').map((l) => plain(l.text));
        expect(results).toEqual([
            'Board 1: P0 wins 20 with a royal flush.',
            'Board 2: P1 wins 20 with four of a kind, nines.',
            'Board 3: P1 wins 20 with a full house, eights full of sevens.',
        ]);
        expect(log.lines.some((l) => l.kind === 'note' && plain(l.text).includes('plays the board'))).toBe(false);
        expect(new Set(log.lines.map((l) => l.key)).size).toBe(log.lines.length);
        // History reads the same.
        const past = historyHandLog(historyView(summary, pidOf(0)), people(3), pidOf(0));
        expect(past.lines.filter((l) => l.kind === 'result').map((l) => plain(l.text))).toEqual(results);
        expect(past.lines.filter((l) => l.kind === 'street')).toHaveLength(9);
    });
});

// PLO on two boards and on three, the pot won by a fold. A pot won without a showdown is stored as
// one part, the whole pot, whatever its game pays at a showdown (variants.paidAs): its line names no
// board and keeps the one part's key — and still does once the winner turns the cards up, when the
// line becomes "wins … with …". Read as its game's own parts instead, the one stored part would be
// board 1's share, "Board 1:" over chips no board was played for. The cards are chicken-hands'
// THIRD_BOARD, dealt as the PLO they are.
describe('PLO on two boards and on three, the pot won by a fold', () => {
    const plo = (boards: 2 | 3) => deal(
        table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0, config: {variant: 'plo', boards}}),
        {holes: THIRD_BOARD.holes, boards: THIRD_BOARD.boards.slice(0, boards)},
    );
    const logOf = (state: TableState): LogHand => {
        const view = publicView(state);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        return currentHandLog(state.hand!.no, handLogView(state), view.hand!, view.hand!.result, nameOf);
    };
    const resultsOf = (log: LogHand) => log.lines.filter((l) => l.kind === 'result').map((l) => ({key: l.key, text: plain(l.text)}));
    // The moves to the fold that ends the hand, who is left, the chips they take once the uncalled bet
    // is back, and what their cards are said to make once shown: the read for the first part of the
    // game's pot, in PLO board 1 (9h 9s 4c, then 4d and 5c: seat 0's 4h 5h make two pair on the flop
    // and fours full of fives by the river) — nothing before the flop. Board 3, where the same cards
    // make a royal flush, is not asked: the chicken hand above reads that one.
    const SCENES = [
        {said: 'on the river', script: FOLDED_ON_RIVER.script, winner: 0, amount: 60, phrase: 'a full house, fours full of fives', line: 'P0 wins 60 with a full house, fours full of fives.'},
        {said: 'on the flop', script: [C, C, X, R(40), F, F], winner: 0, amount: 60, phrase: 'two pair, nines and fours', line: 'P0 wins 60 with two pair, nines and fours.'},
        {said: 'before the flop', script: FOLDED_BEFORE_FLOP.script, winner: 1, amount: 20, phrase: null, line: 'P1 wins 20.'},
    ];

    it('says the fold under the one part\'s key: one pot, one part, whatever the boards', () => {
        for (const boards of [2, 3] as const) {
            for (const {said, script, winner, amount} of SCENES) {
                const what = `${boards} boards, folded ${said}`;
                const {state, summary} = finish(plo(boards), ...script);
                expect(state.hand!.boards, what).toHaveLength(boards);
                expect(state.hand!.result!.pots.map((pot) => pot.winners), what).toEqual([[[winner]]]);
                const line = {key: '1:pot:0', text: `Everyone else folded: P${winner} takes ${amount}.`};
                expect(resultsOf(logOf(state)), what).toEqual([line]);
                expect(resultsOf(historyHandLog(historyView(summary, null), people(3), null)), what).toEqual([line]);
            }
        }
    });

    it('says the winner who then shows in one line that names no board, under the same key', () => {
        for (const boards of [2, 3] as const) {
            for (const {said, script, winner, amount, phrase, line} of SCENES) {
                const what = `${boards} boards, folded ${said}`;
                const {state} = finish(plo(boards), ...script);
                const r = reduce(state, {type: 'show', by: pidOf(winner), at: state.hand!.result!.completedAt + 500});
                if (!r.ok) throw new Error(r.reason);
                const shown = logOf(r.state);
                // The words first, so a board named is what fails; then the key the line is drawn under.
                const result = shown.lines.filter((l) => l.kind === 'result');
                expect(result.map((l) => l.text), what).toEqual([LOG_COPY.wins(`P${winner}`, amount, phrase, null, null)]);
                expect(result.map((l) => plain(l.text)), what).toEqual([line]);
                expect(result.map((l) => l.key), what).toEqual(['1:pot:0']);
                expect(new Set(shown.lines.map((l) => l.key)).size, what).toBe(shown.lines.length);
                // The history row the show wrote reads the same.
                expect(resultsOf(historyHandLog(historyView(r.hands[0], null), people(3), null)), what).toEqual([{key: '1:pot:0', text: line}]);
            }
        }
    });
});

// A board's share of no chips has no line. A pot splits evenly between its boards, the odd chips to
// the first (pots.splitBoards), so a pot of fewer chips than boards leaves the last of them nothing:
// such a board still has its strongest hand — a winner, of nothing — and the log does not say so.
describe('a board\'s share of no chips', () => {
    const resultsOf = (log: LogHand) => log.lines.filter((l) => l.kind === 'result').map((l) => ({key: l.key, text: plain(l.text)}));

    it('has no line: a pot of one chip shown down on three boards is said once, for board 1', () => {
        // Board 1 is seat 0's (a royal flush); boards 2 and 3 are seat 1's (four nines, eights full).
        const HOLES = {0: 'JsTs4h5h', 1: '9c9d8h7h'};
        const BOARDS = ['AsKsQs2d3c', '9h9s4c4d5c', '8d8c7d7c2h'];
        // The smallest case, built by hand as reveal.test builds it: one chip over three boards is 1, 0
        // and 0. (No table pays a pot of one chip — a chip nobody matched goes back, so two seats are
        // in every pot — which is why the next test plays the case a night can reach.)
        const result: HandResultView = {
            completedAt: 0, showdown: true, refund: null, revealMs: 7200, gone: [], nets: [],
            pots: [{amount: 1, winners: [[0], [1], [1]]}],
            hands: [{seat: 0, cards: cards(HOLES[0])}, {seat: 1, cards: cards(HOLES[1])}],
        };
        const nameOf = seatNamer((seat) => pidOf(seat), people(3));
        const log = currentHandLog(4, [], {variant: 'plo', boards: BOARDS.map(cards)}, result, nameOf);
        expect(resultsOf(log)).toEqual([{key: '4:pot:0:0', text: 'Board 1: P0 wins 1 with a royal flush.'}]);
        // The boards with nothing are still read for the shown hands: only their pay-out line is left out.
        expect(log.lines.filter((l) => l.kind === 'show').map((l) => plain(l.text)).find((t) => t.startsWith('P1')))
            .toBe(`P1 shows ${HAND_COPY.cardsShort(cards(HOLES[1]))}: on board 1 a pair of nines; on board 2 four of a kind, nines; on board 3 a full house, eights full of sevens.`);
    });

    it('has no line in a side pot either: two chips on three boards are board 1\'s line and board 2\'s', () => {
        // Stacks of 31, 31 and 30 all in before the flop: a main pot of 90 every seat may win, 30 a
        // board, and a side pot of the two chips seats 0 and 1 had over seat 2 — 1, 1 and 0.
        // Seat 2 is strongest on every board (a royal flush, four nines, aces full of kings): the main
        // pot, board by board. Of the other two, seat 0 is the stronger on board 1 (three queens
        // against three jacks) and board 2 (queens and nines against jacks and nines), seat 1 on board
        // 3 (aces and kings against aces and queens): the side pot's two chips to seat 0, and to seat
        // 1 board 3's share of it, which is nothing.
        const HOLES = {0: 'QhQd7h3s', 1: 'JhJdKd8h', 2: 'AsKs9h9d'};
        const BOARDS = ['QsJsTs3d2c', '9s9c4h4d7c', 'AhAdKh6c5c'];
        let s = deal(table({0: 31, 1: 31, 2: 30}, {lastBigBlind: 0, config: {variant: 'plo', boards: 3}}), {holes: HOLES, boards: BOARDS});
        s = moves(s, A, A, A);
        let summary: HandSummary | null = null;
        while (s.hand!.phase === 'runout') {
            const r = reduce(s, {type: 'deal-street', at: s.hand!.nextStreetAt!});
            if (!r.ok) throw new Error(r.reason);
            s = r.state;
            summary = r.hands[0] ?? summary;
        }
        expect(s.hand!.result!.pots).toEqual([
            {amount: 90, eligible: [0, 1, 2], winners: [[2], [2], [2]], shares: [[30], [30], [30]]},
            {amount: 2, eligible: [0, 1], winners: [[0], [0], [1]], shares: [[1], [1], [0]]},
        ]);
        const view = publicView(s);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        const log = currentHandLog(s.hand!.no, handLogView(s), view.hand!, view.hand!.result, nameOf);
        // Seat 1 showed its cards and won board 3's share of the side pot: no line says it won.
        const lines = [
            {key: '1:pot:0:0', text: 'Board 1: P2 wins 30 from the main pot with a royal flush.'},
            {key: '1:pot:0:1', text: 'Board 2: P2 wins 30 from the main pot with four of a kind, nines.'},
            {key: '1:pot:0:2', text: 'Board 3: P2 wins 30 from the main pot with a full house, aces full of kings.'},
            {key: '1:pot:1:0', text: 'Board 1: P0 wins 1 from side pot 1 with three of a kind, queens.'},
            {key: '1:pot:1:1', text: 'Board 2: P0 wins 1 from side pot 1 with two pair, queens and nines.'},
        ];
        expect(resultsOf(log)).toEqual(lines);
        expect(log.lines.filter((l) => l.kind === 'show').map((l) => l.seat).sort()).toEqual([0, 1, 2]);
        expect(log.lines.some((l) => l.kind === 'result' && l.seat === 1)).toBe(false);
        // History reads the same.
        expect(resultsOf(historyHandLog(historyView(summary!, null), people(3), null))).toEqual(lines);
    });
});

// Triple T (P7): a throw-away is a line naming no card; the reader's own card thrown away is said to
// them alone, in the hand in play and in their history of it.
describe('Triple T', () => {
    it('says each throw without its card, and the reader\'s own card thrown away to them alone', () => {
        let s = deal(table({0: 1000, 1: 1000, 2: 1000}, {lastBigBlind: 0, config: {variant: 'triple-t'}}), {holes: {0: 'AhKd7c', 1: 'QsQd2h', 2: '9c8c3s'}});
        for (const [seat, card] of [[0, '7c'], [1, '2h'], [2, '3s']] as const) {
            s = ok(reduce(s, {type: 'discard', by: pidOf(seat), turn: s.turn, card: cards(card)[0], at: s.hand!.startedAt}));
        }
        const nameOf = seatNamer((seat) => pidOf(seat), people(3));
        const mode = {variant: s.hand!.variant, boards: s.hand!.boards};
        const now = currentHandLog(s.hand!.no, handLogView(s), mode, null, nameOf, [], {card: cards('7c')[0], seat: 0});
        const text = now.lines.map((l) => plain(l.text));
        expect(text.filter((t) => t.endsWith('throws away a card.'))).toEqual(['P0 throws away a card.', 'P1 throws away a card.', 'P2 throws away a card.']);
        expect(text).toContain(LOG_COPY.youThrew(HAND_COPY.cardShort(cards('7c')[0])));
        expect(text.join(' ')).not.toContain(HAND_COPY.cardShort(cards('2h')[0]));
        const {summary} = finish(s, F, F);
        const mine = historyHandLog(historyView(summary, pidOf(0)), people(3), pidOf(0)).lines.map((l) => plain(l.text));
        expect(mine).toContain(LOG_COPY.youThrew(HAND_COPY.cardShort(cards('7c')[0])));
        const theirs = historyHandLog(historyView(summary, pidOf(1)), people(3), pidOf(1)).lines.map((l) => plain(l.text));
        expect(theirs).toContain(LOG_COPY.youThrew(HAND_COPY.cardShort(cards('2h')[0])));
        expect(theirs.join(' ')).not.toContain(HAND_COPY.cardShort(cards('7c')[0]));
        const watcher = historyHandLog(historyView(summary, null), people(3), null).lines.map((l) => plain(l.text));
        expect(watcher.join(' ')).not.toMatch(/threw away/);
    });
});

// A chicken hand as a rollback leaves it (chicken-hands): three boards, each pot one part. A shown
// hand still says what it makes on each board; each pot's winner is said once — the whole pot, with
// the hand that won it — in the words a one-board game's log uses, no board named.
describe('a pot paid whole to the best of any board', () => {
    const logOf = (state: TableState): LogHand => {
        const view = publicView(state);
        const nameOf = seatNamer((seat) => view.seats[seat]?.pid ?? null, people(3));
        return currentHandLog(state.hand!.no, handLogView(state), view.hand!, view.hand!.result, nameOf);
    };
    const said = (log: LogHand, kind: string): string[] => log.lines.filter((l) => l.kind === kind).map((l) => plain(l.text));

    it("says what each shown hand makes on each board, and the pot's winner once with the hand that won", () => {
        const {state, summary} = finish(THIRD_BOARD_WINS.start(), ...THIRD_BOARD_WINS.script);
        const log = logOf(state);
        // The streets and the shown hands read board by board, as on any three boards.
        expect(said(log, 'street')).toHaveLength(9);
        expect(said(log, 'show').find((t) => t.startsWith('P0')))
            .toBe(`P0 shows ${HAND_COPY.cardsShort(cards(THIRD_BOARD.holes[0]))}: on board 1 a full house, fours full of fives; on board 2 a pair of eights; on board 3 a royal flush.`);
        // One line for the pot and no board named: seat 0 lost boards 1 and 2 and takes it whole.
        expect(said(log, 'result')).toEqual(['P0 wins 60 with a royal flush.']);
        expect(log.lines.some((l) => l.kind === 'note' && plain(l.text).includes('plays the board'))).toBe(false);
        expect(new Set(log.lines.map((l) => l.key)).size).toBe(log.lines.length);
        // History reads the same.
        const past = historyHandLog(historyView(summary, pidOf(1)), people(3), pidOf(1));
        expect(said(past, 'result')).toEqual(['P0 wins 60 with a royal flush.']);
        expect(said(past, 'show')).toEqual(said(log, 'show'));
        expect(said(past, 'street')).toHaveLength(9);
    });

    it("numbers the pots and says each pot's winner once, a side pot won on another board than the main pot", () => {
        const log = logOf(played(SIDE_POT_APART));
        expect(said(log, 'result')).toEqual([
            'P0 wins 300 from the main pot with a royal flush.',
            'P1 wins 400 from side pot 1 with four of a kind, nines.',
        ]);
        expect(new Set(log.lines.map((l) => l.key)).size).toBe(log.lines.length);
    });

    it('splits a tied pot share by share in one line', () => {
        const {state, summary} = finish(TIED_ODD_CHIP.start(), ...TIED_ODD_CHIP.script);
        expect(said(logOf(state), 'result')).toEqual(['Split pot: P0 takes 4, P1 takes 3.']);
        expect(said(historyHandLog(historyView(summary, null), people(3), null), 'result')).toEqual(['Split pot: P0 takes 4, P1 takes 3.']);
    });

    it('says a pot won by a fold once, whatever the boards — in chicken, and in the stored rows of three boards', () => {
        const {state, summary} = finish(FOLDED_ON_RIVER.start(), ...FOLDED_ON_RIVER.script);
        expect(said(logOf(state), 'result')).toEqual(['Everyone else folded: P0 takes 60.']);
        expect(said(historyHandLog(historyView(summary, null), people(3), null), 'result')).toEqual(['Everyone else folded: P0 takes 60.']);
        // The winner shows: the hand named for the pot is its one part's, the best of any board.
        const shown = ok(reduce(state, {type: 'show', by: pidOf(0), at: state.hand!.result!.completedAt + 500}));
        expect(said(logOf(shown), 'result')).toEqual(['P0 wins 60 with a royal flush.']);
        // Two rows a table of state version 2 wrote: three boards, one pot of one part, nothing shown.
        const rows = storedFoldRows().map((row) => historyHandLog(historyView(row, null), people(3), null));
        expect(rows.map((log) => said(log, 'result'))).toEqual([['Everyone else folded: P2 takes 50.'], ['Everyone else folded: P0 takes 140.']]);
        for (const log of rows) expect(new Set(log.lines.map((l) => l.key)).size).toBe(log.lines.length);
    });
});
