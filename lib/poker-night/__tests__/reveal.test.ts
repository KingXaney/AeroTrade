// A finished hand as the table shows it: the winners with their totals over every pot, each shown
// hand's name and whether it plays the board, the winners' five cards that play lit and every other
// card dimmed — and nothing lit or dimmed for a pot nobody contested.

import {describe, expect, it} from 'vitest';
import {nextDueAt} from '@/lib/poker-night/clock';
import {bestFive} from '@/lib/poker-night/hand-name';
import {ACTION_COPY, HAND_COPY, isolate, TABLE_COPY} from '@/lib/learn/copy/poker-night';
import {reduce} from '@/lib/poker-night/engine';
import {bannerLines, bannerShows, cardLook, liftBoardOf, playerAt, resultLook, scoopOf, streetTags, viewerSeatIn} from '@/lib/poker-night/reveal';
import {bestHand} from '@/lib/poker-night/variants';
import type {TableState} from '@/lib/poker-night/types';
import {clockLeaderOf, wireView} from '@/lib/poker-night/views';
import {A, C, F, R, X, cards, deal, moves, nowOf, ok, runOut, table} from './fixtures';
import type {ResultLook} from '@/lib/poker-night/reveal';
import {expectTypeOf} from 'vitest';
import {FOLDED_ON_RIVER, played, SAME_ON_TWO, SAME_ON_TWO_WINS, SIDE_POT_APART, THIRD_BOARD, THIRD_BOARD_WINS, TIED_ODD_CHIP} from './chicken-hands';
import {storedFolds} from './stored-folds';

const view = (s: TableState) => wireView(s, {
    code: 'K7QXM4', seq: 1, serverNow: nowOf(s), nextDueAt: nextDueAt(s), clockLeader: clockLeaderOf(s, {}), presence: {}, watchers: 0, realtimeOk: true, peopleV: 1,
});
const three = (stacks: [number, number, number] = [1000, 1000, 1000], config = {}) => table({0: stacks[0], 1: stacks[1], 2: stacks[2]}, {config, lastBigBlind: 0});

describe('a showdown', () => {
    it('names the winner and lights the five cards that play, dimming the rest', () => {
        let s = deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}, board: '2c5d9hJs3c'});
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const look = resultLook(view(s).hand)!;
        expect(look.showdown).toBe(true);
        expect(look.winners).toEqual([{seat: 2, amount: 60, description: {category: 1, ranks: [10, 9, 7, 3]}, playsBoard: false}]);
        const board = cards('2c5d9hJs3c');
        const best = bestFive([...board, ...cards('QsQd')], cards('QsQd')).cards;
        expect([...look.playing].sort()).toEqual([...best].sort());
        for (const card of best) expect(cardLook(look, card)).toBe('win');
        for (const card of cards('AhKh 2c 3c')) expect(cardLook(look, card)).toBe('dim');
        expect(look.shown.map((h) => h.seat).sort()).toEqual([0, 1, 2]);
        expect(look.shown.find((h) => h.seat === 0)!.winner).toBe(false);
    });

    it('totals each winner over the side pots and the main pot, the most chips first', () => {
        let s = deal(three([100, 200, 300], {smallBlind: 1, bigBlind: 2, buyInMin: 2, buyInMax: 1000}), {holes: {0: 'AhAd', 1: 'KhKd', 2: 'QhQd'}, board: '2c7d9s3s4c'});
        s = runOut(moves(s, A, A, A));
        const look = resultLook(view(s).hand)!;
        expect(look.winners.map((w) => [w.seat, w.amount])).toEqual([[0, 300], [1, 200]]);
        expect(look.winners[0].description).toEqual({category: 1, ranks: [12, 7, 5, 2]});
        // Both winners' five cards light up.
        expect(look.playing).toEqual(expect.arrayContaining(cards('AhAd KhKd')));
        expect(cardLook(look, cards('Qh')[0])).toBe('dim');
    });

    it('in PLO, lights exactly two of the winner\'s four with three from the board, and never says the board plays', () => {
        // A royal flush on the board: in Texas hold'em everyone plays it; in PLO each hand plays two of its own.
        let s = deal(three([1000, 1000, 1000], {variant: 'plo'}), {holes: {0: 'AhAc7s3d', 1: 'KcQd8s4c', 2: 'Th8h5d5c'}, board: 'Kh9h6h2hJc'});
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const look = resultLook(view(s).hand)!;
        expect(look.winners).toEqual([{seat: 2, amount: 60, description: expect.objectContaining({category: 5}), playsBoard: false}]);
        expect(look.playing.filter((c) => cards('Th8h5d5c').includes(c)).sort()).toEqual(cards('Th8h').sort());
        expect(look.playing.filter((c) => cards('Kh9h6h2hJc').includes(c))).toHaveLength(3);
        for (const card of cards('5d5c')) expect(cardLook(look, card)).toBe('dim');
        // The ace of hearts alone makes no flush: a pair of aces.
        expect(look.shown.find((h) => h.seat === 0)!.description).toMatchObject({category: 1, ranks: [12, 11, 9, 7]});
        let board = deal(three([1000, 1000, 1000], {variant: 'plo'}), {holes: {0: '2h3d4c5s', 1: '2c3s4d5h', 2: '6c7d8h9s'}, board: 'AsKsQsJsTs'});
        board = moves(board, C, C, X, X, X, X, X, X, X, X, X, X);
        expect(resultLook(view(board).hand)!.shown.every((h) => !h.playsBoard)).toBe(true);
    });

    it('says when the board plays', () => {
        let s = deal(three(), {holes: {0: '2h3d', 1: '2c3s', 2: '4h5d'}, board: 'AsKsQsJsTs'});
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const look = resultLook(view(s).hand)!;
        expect(look.winners.every((w) => w.playsBoard)).toBe(true);
        expect(look.winners.map((w) => w.seat).sort()).toEqual([0, 1, 2]);
    });
});

describe('no showdown', () => {
    it('lights and dims nothing for an uncontested pot', () => {
        let s = deal(three(), {board: '2c7d9s3s4c'});
        s = moves(s, F, F);
        const look = resultLook(view(s).hand)!;
        expect(look.showdown).toBe(false);
        expect(look.winners.map((w) => w.seat)).toEqual([1]);
        expect(look.playing).toEqual([]);
        expect(cardLook(look, cards('2c')[0])).toBeNull();
    });

    it('shows the banner once the hand is complete, for that hand only', () => {
        let s = deal(three(), {board: '2c7d9s3s4c'});
        s = moves(s, F, F);
        const hand = view(s).hand!;
        const look = resultLook(hand);
        expect(bannerShows(hand, look)).toBe(true);
        expect(bannerShows({...hand, no: hand.no + 1}, look)).toBe(false);
        expect(bannerShows({...hand, phase: 'betting'}, look)).toBe(false);
        expect(bannerShows(hand, null)).toBe(false);
        expect(bannerShows(null, look)).toBe(false);
    });

    it('is nothing while the hand is being played', () => {
        expect(resultLook(view(deal(three())).hand)).toBeNull();
        expect(resultLook(null)).toBeNull();
        expect(cardLook(null, 0)).toBeNull();
    });
});

describe("the banner's words", () => {
    it('says "You win" to the viewer, names everyone else (their seat before the people arrive) and the hand', () => {
        let s = deal(three(), {holes: {0: 'AhKh', 1: '7c2d', 2: 'QsQd'}, board: '2c5d9hJs3c'});
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const look = resultLook(view(s).hand)!;
        const pair = HAND_COPY.label({category: 1, ranks: [10, 9, 7, 3]});
        expect(bannerLines(look, () => 'Ana', 2)).toEqual([{
            key: 'seat:2', seat: 2, board: null, mine: true, head: TABLE_COPY.bannerYou(60), short: {lead: TABLE_COPY.bannerShortYou, name: '', tail: ''}, hand: pair,
        }]);
        expect(bannerLines(look, () => 'Ana', 0)).toEqual([{
            key: 'seat:2', seat: 2, board: null, mine: false, head: TABLE_COPY.banner('Ana', 60), short: {lead: '', name: isolate('Ana'), tail: TABLE_COPY.bannerShortWins}, hand: pair,
        }]);
        expect(bannerLines(look, () => null, null)[0].head).toBe(TABLE_COPY.banner(TABLE_COPY.seat(2), 60));
    });

    it('never tells someone who took the winner\u2019s seat in the pause that they won', () => {
        let s = deal(three());
        // The big blind leaves owing nothing, stays in the hand away, and wins it uncontested.
        s = ok(reduce(s, {type: 'leave', by: 'p1', at: nowOf(s)}));
        s = moves(s, F, F);
        expect(s.hand!.phase).toBe('complete');
        s = ok(reduce(s, {type: 'sit', by: 'p7', seat: 1, buyIn: s.config.buyInMax, at: nowOf(s)}));
        const v = view(s);
        const look = resultLook(v.hand)!;
        expect(look.winners.map((w) => w.seat)).toEqual([1]);
        const nameOf = (seat: number) => (playerAt(v, seat) === 'p1' ? 'Ana' : 'Bo');
        // The newcomer at seat 1 played nothing: the banner names the player who won.
        expect(viewerSeatIn(v, 1, 'p7')).toBeNull();
        expect(bannerLines(look, nameOf, viewerSeatIn(v, 1, 'p7'))[0]).toMatchObject({mine: false, head: TABLE_COPY.banner('Ana', look.winners[0].amount)});
        // A player still in the seat they played keeps it; a watcher has none.
        expect(viewerSeatIn(v, 0, 'p0')).toBe(0);
        expect(viewerSeatIn(v, null, 'w1')).toBeNull();
        // Before anyone moved, the winner reading their own banner is told they won.
        let w = deal(three());
        w = moves(w, F, F);
        const wv = view(w);
        expect(bannerLines(resultLook(wv.hand)!, () => 'Bo', viewerSeatIn(wv, 1, 'p1'))[0].mine).toBe(true);
    });

    it('says when the board plays, names at most three winners, and no hand for an uncontested pot', () => {
        let s = deal(three(), {holes: {0: '2h3d', 1: '2c3s', 2: '4h5d'}, board: 'AsKsQsJsTs'});
        s = moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
        const lines = bannerLines(resultLook(view(s).hand)!, () => 'Bo', null);
        expect(lines).toHaveLength(3);
        for (const line of lines) expect(line.hand).toBe(`${HAND_COPY.label({category: 8, ranks: [12]})} · ${HAND_COPY.playsBoard}`);
        const winners = [0, 1, 2, 3].map((seat) => ({seat, amount: 10, description: null, playsBoard: false}));
        const many = {handNo: 1, showdown: true, shown: [], playing: [], winners, boards: [{index: 0, winners, playing: []}], byBoard: false};
        expect(bannerLines(many, () => 'Bo', null).map((l) => l.seat)).toEqual([0, 1, 2]);
        let t = deal(three(), {board: '2c7d9s3s4c'});
        t = moves(t, F, F);
        expect(bannerLines(resultLook(view(t).hand)!, () => 'Bo', null)[0].hand).toBeNull();
    });
});

// ── PLO on two and three boards (P6) ──

// Three players check a three-board PLO hand down: the pot of 60 splits 20 a board.
const threeBoards = (holes: Record<number, string>, boards: string[]): TableState => {
    const s = deal(three([1000, 1000, 1000], {variant: 'plo', boards: boards.length as 2 | 3}), {holes, boards});
    return moves(s, C, C, X, X, X, X, X, X, X, X, X, X);
};
// Seat 0 makes a royal flush on board 1, seat 1 four nines on board 2 and a full house on board 3.
const SPLIT = {holes: {0: 'JsTs4h5h', 1: '9c9d8h7h', 2: '6c6d2s3s'}, boards: ['AsKsQs2d3c', '9h9s4c4d5c', '8d8c7d7c2h']};
// Seat 0 makes three aces, three kings and three aces: every board.
const SCOOP = {holes: {0: 'AsAhKsKh', 1: '2c2d7h8h', 2: '3c3s9c9d'}, boards: ['Ad7c8d9s2h', 'Kd6c3h4c9h', 'Ac5d6hTsJc']};

describe('two and three boards', () => {
    it("names each board's winners and lights each board's cards that play for them, the hole cards with the first board they play on", () => {
        const s = threeBoards(SPLIT.holes, SPLIT.boards);
        const look = resultLook(view(s).hand)!;
        expect(look.boards.map((b) => b.winners.map((w) => [w.seat, w.amount]))).toEqual([[[0, 20]], [[1, 20]], [[1, 20]]]);
        expect(look.winners.map((w) => [w.seat, w.amount])).toEqual([[1, 40], [0, 20]]);
        expect(look.boards.map((b) => b.winners[0].description?.category)).toEqual([8, 7, 6]);
        // Each board's lit cards: its winner's five cards that play there (PLO's two and three).
        SPLIT.boards.forEach((board, k) => {
            const seat = [0, 1, 1][k];
            const best = bestHand('plo', cards(SPLIT.holes[seat as 0 | 1]), cards(board)).cards;
            expect([...look.boards[k].playing].sort()).toEqual([...best].sort());
            for (const card of cards(board)) expect(cardLook(look, card), `${board}`).toBe(best.includes(card) ? 'win' : 'dim');
        });
        expect(look.playing.sort()).toEqual([...new Set(look.boards.flatMap((b) => b.playing))].sort());
        // A hole card lights with the first board it plays on; one that plays on none, with the first.
        expect(cards('JsTs9c9d8h7h').map((c) => liftBoardOf(look, c))).toEqual([0, 0, 1, 1, 2, 2]);
        expect(liftBoardOf(look, cards('6c')[0])).toBe(0);
        expect(cardLook(look, cards('6c')[0])).toBe('dim');
        // Each shown hand read on every board.
        expect(look.shown.every((h) => h.reads.length === 3)).toBe(true);
        expect(scoopOf(look)).toBeNull();
    });

    it('says a board a line in the banner, with the hand on it, and one line when one player wins every board', () => {
        const s = threeBoards(SPLIT.holes, SPLIT.boards);
        const lines = bannerLines(resultLook(view(s).hand)!, (seat) => ['Ana', 'Ben', 'Cy'][seat], 1);
        expect(lines.map((l) => [l.key, l.seat, l.board, l.mine, l.head])).toEqual([
            ['board:0', 0, 0, false, TABLE_COPY.bannerBoard(0, 'Ana', 20)],
            ['board:1', 1, 1, true, TABLE_COPY.bannerBoardYou(1, 20)],
            ['board:2', 1, 2, true, TABLE_COPY.bannerBoardYou(2, 20)],
        ]);
        // Cut short, without the chips: the board's name whole, then whoever won it.
        expect(lines.map((l) => l.short)).toEqual([
            {lead: TABLE_COPY.bannerShortBoard(0), name: isolate('Ana'), tail: ''},
            {lead: TABLE_COPY.bannerShortBoard(1), name: 'you', tail: ''},
            {lead: TABLE_COPY.bannerShortBoard(2), name: 'you', tail: ''},
        ]);
        expect(lines.map((l) => l.hand)).toEqual([
            HAND_COPY.label({category: 8, ranks: [12]}), HAND_COPY.label({category: 7, ranks: [7, 3]}), HAND_COPY.label({category: 6, ranks: [6, 5]}),
        ]);
        const scoop = threeBoards(SCOOP.holes, SCOOP.boards);
        const look = resultLook(view(scoop).hand)!;
        expect(scoopOf(look)).toBe(0);
        expect(bannerLines(look, () => 'Ana', 0)).toEqual([{
            key: 'all:0', seat: 0, board: null, mine: true, head: TABLE_COPY.bannerScoopYou(60), short: {lead: TABLE_COPY.bannerShortEveryYou, name: '', tail: ''}, hand: null,
        }]);
        expect(bannerLines(look, () => 'Ana', null)[0].short).toEqual({lead: '', name: isolate('Ana'), tail: TABLE_COPY.bannerShortEvery});
        expect(bannerLines(look, () => 'Ana', null)[0].head).toBe(TABLE_COPY.bannerScoop('Ana', 60));
        // Two boards: the same, a line each.
        const two = threeBoards(SPLIT.holes, SPLIT.boards.slice(0, 2));
        expect(bannerLines(resultLook(view(two).hand)!, () => 'Bo', null).map((l) => l.board)).toEqual([0, 1]);
    });

    it("never says one line when someone else won a side pot, and names a board's chips player by player", () => {
        const board = (seat: number, amount: number) => ({seat, amount});
        // Ana won the main pot on every board; Ben the side pot on every board.
        const hand = {
            no: 4, variant: 'plo' as const, boards: SPLIT.boards.map(cards),
            result: {
                completedAt: 0, showdown: true, refund: null, revealMs: 7200, gone: [], nets: [],
                pots: [{amount: 300, winners: [[0], [0], [0]]}, {amount: 90, winners: [[1], [1], [1]]}],
                hands: [{seat: 0, cards: cards(SPLIT.holes[0])}, {seat: 1, cards: cards(SPLIT.holes[1])}],
            },
        };
        const look = resultLook(hand)!;
        expect(look.boards.map((b) => b.winners.map((w) => [w.seat, w.amount]))).toEqual([[board(0, 100), board(1, 30)], [board(0, 100), board(1, 30)], [board(0, 100), board(1, 30)]].map((b) => b.map((w) => [w.seat, w.amount])));
        expect(scoopOf(look)).toBeNull();
        const lines = bannerLines(look, (seat) => ['Ana', 'Ben'][seat], 1);
        expect(lines.map((l) => l.head)).toEqual([0, 1, 2].map((k) => TABLE_COPY.bannerBoardSplit(k, [{name: 'Ana', amount: 100}, {name: null, amount: 30}])));
        expect(lines.every((l) => !l.mine && l.seat === 0)).toBe(true);
        // A share of no chips (a pot of one chip over three boards) names nobody on its board.
        const odd = resultLook({...hand, result: {...hand.result, pots: [{amount: 1, winners: [[0], [1], [1]]}]}})!;
        expect(odd.boards.map((b) => b.winners.map((w) => w.seat))).toEqual([[0], [], []]);
        expect(bannerLines(odd, () => 'Ana', null)).toHaveLength(1);
    });

    // The pot of one chip above, over three boards, as a hand of its own: board 1's share is the chip,
    // seat 0's; boards 2 and 3 hold none, and seat 1, strongest on both, is their winner of nothing.
    const oneChip = (): ResultLook => resultLook({
        no: 4, variant: 'plo' as const, boards: SPLIT.boards.map(cards),
        result: {
            completedAt: 0, showdown: true, refund: null, revealMs: 7200, gone: [], nets: [],
            pots: [{amount: 1, winners: [[0], [1], [1]]}],
            hands: [{seat: 0, cards: cards(SPLIT.holes[0])}, {seat: 1, cards: cards(SPLIT.holes[1])}],
        },
    })!;

    it('lights no card on a board whose share was no chips', () => {
        const look = oneChip();
        expect(look.byBoard).toBe(true);
        // Board 1 lights the five cards of seat 0's royal flush; a board nobody won a chip on lights none.
        expect(look.boards.map((b) => b.playing.length)).toEqual([5, 0, 0]);
        expect([...look.boards[0].playing].sort()).toEqual([...bestHand('plo', cards(SPLIT.holes[0]), cards(SPLIT.boards[0])).cards].sort());
        expect(look.playing).toEqual(look.boards[0].playing);
        // So seat 1's four nines and full house stay dim, with the boards that made them.
        for (const card of cards(`${SPLIT.holes[1]} ${SPLIT.boards[1]} ${SPLIT.boards[2]}`)) expect(cardLook(look, card)).toBe('dim');
    });

    it('lists over every pot only who won chips: two shares of nothing are no win', () => {
        expect(oneChip().winners.map((w) => [w.seat, w.amount])).toEqual([[0, 1]]);
    });
});

describe('the moves of the street', () => {
    const tags = (st: TableState) => Object.fromEntries([...streetTags(view(st).hand)].map(([seat, t]) => [seat, t.text]));
    const actor = (st: TableState) => st.hand!.actor!;

    it("keeps each seat's last check, call, bet or raise for the street, a raise or an all-in by its total — never a blind, an ante or a fold", () => {
        let s = deal(three([1000, 1000, 1000], {ante: 5}));
        // The antes and the blinds carry no tag.
        expect(tags(s)).toEqual({});
        const raiser = actor(s);
        s = moves(s, R(60));
        const caller = actor(s);
        s = moves(s, C);
        const t = tags(s);
        expect(t[raiser]).toBe(ACTION_COPY.tag('raise', 60, false));
        expect(t[caller]).toMatch(/^Call /);
        expect(Object.keys(t)).toHaveLength(2);
        // The big blind folds: the plate says Folded, and the flop starts with none.
        const folder = actor(s);
        const before = moves(s, R(200));
        expect(tags(before)[folder]).toBe(ACTION_COPY.tag('raise', 200, false));
        s = moves(s, F);
        expect(folder in tags(s)).toBe(false);
    });

    it('starts each street with none, and has none once the hand is complete', () => {
        let s = deal(three(), {board: '2c7d9s3s4c'});
        s = moves(s, C, C, X);
        expect(view(s).hand!.street).toBe('flop');
        expect(tags(s)).toEqual({});
        const checker = actor(s);
        s = moves(s, X);
        const better = actor(s);
        s = moves(s, R(40));
        expect(tags(s)).toEqual({[checker]: ACTION_COPY.tag('check', 0, false), [better]: ACTION_COPY.tag('bet', 40, false)});
        // The checker calls: the later move is the one kept.
        s = moves(s, F, C);
        expect(view(s).hand!.street).toBe('turn');
        expect(tags(s)).toEqual({});
        s = moves(s, X, A, C);
        s = runOut(s);
        expect(view(s).hand!.phase).toBe('complete');
        expect(streetTags(view(s).hand).size).toBe(0);
        expect(streetTags(null).size).toBe(0);
    });

    it('says an all-in by its total', () => {
        let s = deal(three([300, 300, 300]));
        const short = actor(s);
        s = moves(s, A);
        expect(streetTags(view(s).hand).get(short)).toMatchObject({allIn: true, amount: 300, text: ACTION_COPY.tag('raise', 300, true)});
    });
});

// ── a pot paid whole to the best of any board ──
//
// Chicken hands as a rollback leaves them (chicken-hands): three boards, each pot one part. The
// result is said as a one-board game says it — a line a winner, no board named — and the cards that
// play light on the board that made the winning hand, and only there; board by board (what the
// boards sheet draws), a winner is listed under that board, never always the first.
describe('a pot paid whole to the best of any board', () => {
    const names = (seat: number) => ['Ana', 'Ben', 'Cy'][seat];
    const listed = (look: ResultLook) => look.boards.map((b) => b.winners.map((w) => [w.seat, w.amount]));
    const ROYAL = {category: 8, ranks: [12]};

    it("says one line for the pot's winner, in a one-board game's words, with the hand that won", () => {
        const look = resultLook(view(played(THIRD_BOARD_WINS)).hand)!;
        expect(look.showdown).toBe(true);
        // Seat 0 made a full house on board 1 and a pair on board 2: the hand named is the one that won.
        expect(look.winners).toEqual([{seat: 0, amount: 60, description: ROYAL, playsBoard: false}]);
        expect(scoopOf(look)).toBeNull();
        expect(bannerLines(look, names, 1)).toEqual([{
            key: 'seat:0', seat: 0, board: null, mine: false, head: TABLE_COPY.banner('Ana', 60), short: {lead: '', name: isolate('Ana'), tail: TABLE_COPY.bannerShortWins}, hand: HAND_COPY.label(ROYAL),
        }]);
        expect(bannerLines(look, names, 0)).toEqual([{
            key: 'seat:0', seat: 0, board: null, mine: true, head: TABLE_COPY.bannerYou(60), short: {lead: TABLE_COPY.bannerShortYou, name: '', tail: ''}, hand: HAND_COPY.label(ROYAL),
        }]);
        for (const line of bannerLines(look, names, 1)) expect(`${line.head} ${line.short.lead}${line.short.tail}`).not.toMatch(/board/i);
    });

    it("lights the winner's five on the board that made them, and only there", () => {
        const look = resultLook(view(played(THIRD_BOARD_WINS)).hand)!;
        const [first, second] = THIRD_BOARD.boards.map(cards);
        // Board 3's ace, king and queen of spades with the jack and ten held.
        const royal = cards('AsKsQsJsTs');
        expect([...look.playing].sort()).toEqual([...royal].sort());
        for (const card of royal) expect(cardLook(look, card)).toBe('win');
        // Every other card dims: boards 1 and 2 whole (seat 0's full house on board 1 with them), the
        // rest of board 3, the winner's other two cards and every other hand.
        const rest = [...first, ...second, ...cards('2d3c'), ...cards('4h5h'), ...cards(THIRD_BOARD.holes[1]), ...cards(THIRD_BOARD.holes[2])];
        for (const card of rest) expect(cardLook(look, card)).toBe('dim');
        expect(look.boards.map((b) => [...b.playing].sort())).toEqual([[], [], [...royal].sort()]);
        // The two held light with board 3's lift; a card that plays nowhere dims with the first.
        expect(cards('JsTs').map((c) => liftBoardOf(look, c))).toEqual([2, 2]);
        expect(liftBoardOf(look, cards('4h')[0])).toBe(0);
        // The pot's winner is listed under the board that made the hand.
        expect(listed(look)).toEqual([[], [], [[0, 60]]]);
        expect(look.boards[2].winners[0].description).toEqual(ROYAL);
        // Each shown hand still reads on every board.
        expect(look.shown.map((h) => [h.seat, h.winner, h.reads.length])).toEqual([[0, true, 3], [1, false, 3], [2, false, 3]]);
    });

    it('takes the first of two boards that make the same hand as the board that made it', () => {
        const look = resultLook(view(played(SAME_ON_TWO_WINS)).hand)!;
        const aces = {category: 3, ranks: [12, 11, 10]};
        expect(look.winners).toEqual([{seat: 0, amount: 60, description: aces, playsBoard: false}]);
        expect(listed(look)).toEqual([[], [[0, 60]], []]);
        // Board 2's ace, king and queen with the two aces held; board 3 makes the very same hand and none of it lights.
        expect([...look.playing].sort()).toEqual(cards('AsKcQdAhAd').sort());
        for (const card of cards(SAME_ON_TWO.boards[2])) expect(cardLook(look, card)).toBe('dim');
        expect(cards('AhAd').map((c) => liftBoardOf(look, c))).toEqual([1, 1]);
        expect(bannerLines(look, names, null).map((l) => [l.key, l.board, l.head, l.hand])).toEqual([['seat:0', null, TABLE_COPY.banner('Ana', 60), HAND_COPY.label(aces)]]);
    });

    it('lists tied winners each under the board that made their hand, and says a line each', () => {
        const look = resultLook(view(played(TIED_ODD_CHIP)).hand)!;
        const straight = {category: 4, ranks: [12]};
        expect(look.winners).toEqual([
            {seat: 0, amount: 4, description: straight, playsBoard: false}, {seat: 1, amount: 3, description: straight, playsBoard: false},
        ]);
        expect(listed(look)).toEqual([[[0, 4]], [], [[1, 3]]]);
        // Seat 0's five on board 1 and seat 1's on board 3; nothing of board 2.
        expect([...look.boards[0].playing].sort()).toEqual(cards('QsJdTcAhKd').sort());
        expect(look.boards[1].playing).toEqual([]);
        expect([...look.boards[2].playing].sort()).toEqual(cards('AsKhTdQcJh').sort());
        expect([...look.playing].sort()).toEqual(cards('QsJdTcAhKd AsKhTdQcJh').sort());
        expect(cards('AhKdQcJh').map((c) => liftBoardOf(look, c))).toEqual([0, 0, 2, 2]);
        expect(scoopOf(look)).toBeNull();
        expect(bannerLines(look, names, 1).map((l) => [l.key, l.seat, l.board, l.mine, l.head])).toEqual([
            ['seat:0', 0, null, false, TABLE_COPY.banner('Ana', 4)],
            ['seat:1', 1, null, true, TABLE_COPY.bannerYou(3)],
        ]);
    });

    it('totals a main pot and a side pot won by different players on different boards, a line a winner', () => {
        const look = resultLook(view(played(SIDE_POT_APART)).hand)!;
        const nines = {category: 7, ranks: [7, 3]};
        expect(look.winners).toEqual([{seat: 1, amount: 400, description: nines, playsBoard: false}, {seat: 0, amount: 300, description: ROYAL, playsBoard: false}]);
        // The side pot's winner under board 1 (four nines), the main pot's under board 3 (the royal flush).
        expect(listed(look)).toEqual([[[1, 400]], [], [[0, 300]]]);
        expect([...look.boards[0].playing].sort()).toEqual(cards('9h9s5c9c9d').sort());
        expect(look.boards[1].playing).toEqual([]);
        expect([...look.boards[2].playing].sort()).toEqual(cards('AsKsQsJsTs').sort());
        expect(scoopOf(look)).toBeNull();
        expect(bannerLines(look, names, null).map((l) => [l.key, l.board, l.head, l.hand])).toEqual([
            ['seat:1', null, TABLE_COPY.banner('Ben', 400), HAND_COPY.label(nines)],
            ['seat:0', null, TABLE_COPY.banner('Ana', 300), HAND_COPY.label(ROYAL)],
        ]);
    });

    it('names no board for a pot won by a fold — in chicken, and on the stored tables of two and three boards', () => {
        const late = resultLook(view(played(FOLDED_ON_RIVER)).hand)!;
        expect(late.showdown).toBe(false);
        expect(late.winners).toEqual([{seat: 0, amount: 60, description: null, playsBoard: false}]);
        expect(late.playing).toEqual([]);
        expect(listed(late)).toEqual([[[0, 60]]]);
        expect(bannerLines(late, names, null).map((l) => [l.key, l.board, l.hand])).toEqual([['seat:0', null, null]]);
        for (const {kind, state} of storedFolds()) {
            const look = resultLook(view(state).hand)!;
            const [pot] = state.hand!.result!.pots;
            const [winner] = pot.winners[0];
            expect(look.showdown, kind).toBe(false);
            expect(look.winners.map((w) => [w.seat, w.amount]), kind).toEqual([[winner, pot.amount]]);
            // One entry, the whole pot's: no board is named and nothing lights.
            expect(listed(look), kind).toEqual([[[winner, pot.amount]]]);
            expect(look.playing, kind).toEqual([]);
            expect(scoopOf(look), kind).toBeNull();
            expect(bannerLines(look, names, null).map((l) => [l.key, l.board]), kind).toEqual([[`seat:${winner}`, null]]);
        }
    });

    it("names a hand its winner shows after a fold by the pot's one part: the best of any board, where PLO's whole pot keeps the first board's", () => {
        let s = played(FOLDED_ON_RIVER);
        s = ok(reduce(s, {type: 'show', by: 'p0', at: nowOf(s)}));
        const look = resultLook(view(s).hand)!;
        expect(look.showdown).toBe(false);
        // A full house on board 1 and a royal flush on board 3: the pot's one part is the best of them.
        expect(look.winners).toEqual([{seat: 0, amount: 60, description: ROYAL, playsBoard: false}]);
        expect(look.playing).toEqual([]);
        expect(listed(look)).toEqual([[[0, 60]]]);
        expect(bannerLines(look, names, null).map((l) => [l.key, l.board, l.hand])).toEqual([['seat:0', null, HAND_COPY.label(ROYAL)]]);
        // The same cards as PLO: one stored part beside three boards is the whole pot, named as it
        // always was by what the hand makes on the first board.
        let plo = deal(three([1000, 1000, 1000], {variant: 'plo', boards: 3}), THIRD_BOARD);
        plo = moves(plo, C, C, X, X, X, X, X, X, X, R(40), F, F);
        plo = ok(reduce(plo, {type: 'show', by: 'p0', at: nowOf(plo)}));
        expect(resultLook(view(plo).hand)!.winners).toEqual([{seat: 0, amount: 60, description: {category: 6, ranks: [2, 3]}, playsBoard: false}]);
    });

    it('always says whether the pots were paid board by board: a look that left it out does not compile', () => {
        // Held by the typecheck: the banner says a line a board, or one line for a scoop, only where
        // the look says so, and nothing guesses it from how many boards or parts there are.
        expectTypeOf<ResultLook['byBoard']>().toEqualTypeOf<boolean>();
    });
});
