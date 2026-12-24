// The games as functions: Omaha's two-and-three against a brute force over every way to make five
// cards from exactly two hole cards and exactly three board cards, its named traps (a four-flush
// board, quads and a straight on the board), a shown hand read on every board equal to the value
// the engine picks winners with, the betting limit of each game, a board that plays never in PLO,
// and Triple T's throw-away by its rule over every three-card hand. Each of them reads the rules
// table (lib/poker-night/games) for the property it depends on, and is held here to the tests' own
// table: chicken, the id held back, bets pot limit, makes a hand as PLO does and runs three boards.

import {describe, expect, it} from 'vitest';
import {rankOf, type Card} from '@/lib/poker/cards';
import {evaluateCards} from '@/lib/poker/evaluator';
import {bestOmaha, describeHand} from '@/lib/poker-night/hand-name';
import {autoDiscard, bestHand, handValue, limitOf, modeChanged, modeOf, nextModeOf, playsBoardFor, readShown} from '@/lib/poker-night/variants';
import {mulberry32} from '@/lib/random';
import {cards} from './fixtures';
import {OWN_BOARDS, OWN_GAMES, OWN_IDS} from './own-games';

// Every five of exactly two hole cards and exactly three board cards, the highest value.
const bruteOmaha = (hole: readonly Card[], board: readonly Card[]): number => {
    let top = -1;
    for (let a = 0; a < hole.length; a++) for (let b = a + 1; b < hole.length; b++) {
        for (let c = 0; c < board.length; c++) for (let d = c + 1; d < board.length; d++) for (let e = d + 1; e < board.length; e++) {
            top = Math.max(top, evaluateCards([hole[a], hole[b], board[c], board[d], board[e]]));
        }
    }
    return top;
};

const deal = (random: () => number, n: number): Card[] => {
    const deck = Array.from({length: 52}, (_, c) => c);
    for (let i = 51; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck.slice(0, n);
};

describe('Omaha: exactly two hole cards and exactly three from the board', () => {
    it('matches a brute force over every two-and-three, on the flop, the turn and the river', () => {
        const random = mulberry32(7);
        for (let k = 0; k < 20_000; k++) {
            const boardSize = 3 + (k % 3);
            const cs = deal(random, 4 + boardSize);
            const hole = cs.slice(0, 4);
            const board = cs.slice(4);
            const best = bestOmaha(hole, board);
            expect(best.value).toBe(bruteOmaha(hole, board));
            // The five that play: three from the board in its order, then two of the hole.
            expect(best.cards.slice(0, 3).every((c) => board.includes(c))).toBe(true);
            expect(best.cards.slice(3).every((c) => hole.includes(c))).toBe(true);
            expect(evaluateCards(best.cards)).toBe(best.value);
            expect(handValue('plo', hole, board)).toBe(best.value);
        }
    });

    it('makes no flush from one suited hole card on a four-flush board, no quads from the board\'s, no straight from the board\'s', () => {
        // Four hearts on the board, one in the hand: a pair of aces, not a flush.
        expect(describeHand(handValue('plo', cards('AhAc7s3d'), cards('Kh9h6h2hJc'))).category).toBe(1);
        expect(describeHand(handValue('holdem', cards('AhAc'), cards('Kh9h6h2hJc'))).category).toBe(5);
        // Quads on the board are no quads: three of its nines and the pair in hand, a full house.
        expect(describeHand(handValue('plo', cards('KcKd2c3d'), cards('9h9c9d9s5h'))).category).toBe(6);
        // A straight on the board needs two hole cards that keep it.
        expect(describeHand(handValue('plo', cards('2c2d3h3s'), cards('5h6c7d8s9h'))).category).toBeLessThan(4);
    });

    it('refuses fewer than three board cards', () => {
        expect(() => bestOmaha(cards('AhAcKdKs'), cards('2c3d'))).toThrow(RangeError);
    });
});

describe('a shown hand, read', () => {
    it('reads every board as the engine values it, and nothing before the flop or of a hand that never threw one away', () => {
        const random = mulberry32(11);
        for (let k = 0; k < 2000; k++) {
            const cs = deal(random, 4 + 15);
            const boards = [cs.slice(4, 9), cs.slice(9, 14), cs.slice(14, 19)].slice(0, 1 + (k % 3));
            const plo = readShown('plo', boards, {seat: 3, cards: cs.slice(0, 4)});
            expect(plo.reads.map((r) => r.value)).toEqual(boards.map((b) => handValue('plo', cs.slice(0, 4), b)));
            const holdem = readShown('holdem', [boards[0]], {seat: 1, cards: cs.slice(0, 2)});
            expect(holdem.reads[0].value).toBe(handValue('holdem', cs.slice(0, 2), boards[0]));
            expect(holdem.reads[0].best).toEqual(bestHand('holdem', cs.slice(0, 2), boards[0]).cards);
        }
        expect(readShown('holdem', [cards('2c3d')], {seat: 0, cards: cards('AhAd')}).reads).toEqual([]);
        expect(readShown('triple-t', [cards('2c3d4h5s9c')], {seat: 0, cards: cards('AhAdKc')}).reads).toEqual([]);
        expect(readShown('triple-t', [cards('2c3d4h5s9c')], {seat: 0, cards: cards('AhAd')}).reads).toHaveLength(1);
    });

    it('bets pot limit in PLO alone, and never plays the board there', () => {
        expect([limitOf('holdem'), limitOf('plo'), limitOf('triple-t')]).toEqual(['no-limit', 'pot-limit', 'no-limit']);
        const board = cards('AsKsQsJsTs');
        expect(playsBoardFor('holdem', board, evaluateCards(board))).toBe(true);
        expect(playsBoardFor('plo', board, evaluateCards(board))).toBe(false);
    });

    it('names the game in play: the hand\'s own, else what the config deals next', () => {
        expect(modeOf(null, {variant: 'plo', boards: 2})).toEqual({variant: 'plo', boards: 2});
        expect(modeOf({variant: 'holdem', boards: [[]]}, {variant: 'plo', boards: 2})).toEqual({variant: 'holdem', boards: 1});
        // More than one board is PLO's alone, whatever a config holds.
        expect(nextModeOf({variant: 'holdem', boards: 2})).toEqual({variant: 'holdem', boards: 1});
    });

    it('reads every game off the rules table: its limit, how its hand is made, the cards a shown hand reads with, the boards it deals next', () => {
        const hole = cards('AhAc7s3d');
        const board = cards('Kh9h6h2hJc');
        const royal = cards('AsKsQsJsTs');
        for (const id of OWN_IDS) {
            const own = OWN_GAMES[id];
            expect(limitOf(id), id).toBe(own.limit);
            // Two-and-three: Omaha's value and its five, and the board never plays alone. Any five:
            // the strongest five of the cards held and the board together.
            const held = hole.slice(0, own.held);
            const omaha = own.handRule === 'two-and-three';
            expect(handValue(id, held, board), id).toBe(omaha ? bruteOmaha(held, board) : evaluateCards([...board, ...held]));
            expect(bestHand(id, held, board).value, id).toBe(handValue(id, held, board));
            expect(playsBoardFor(id, royal, evaluateCards(royal)), id).toBe(!omaha);
            // A shown hand reads only with the cards its game holds at the end.
            expect(readShown(id, [board], {seat: 0, cards: held}).reads, id).toHaveLength(1);
            expect(readShown(id, [board], {seat: 0, cards: hole.slice(0, own.held === 2 ? 3 : 2)}).reads, id).toEqual([]);
            expect(([1, 2, 3] as const).map((boards) => nextModeOf({variant: id, boards})), id)
                .toEqual(OWN_BOARDS[id].map((boards) => ({variant: id, boards})));
        }
    });

    it('plays chicken by its row: pot limit, exactly two of its four cards with exactly three of one board, three boards from the next hand', () => {
        expect(limitOf('chicken')).toBe('pot-limit');
        // One heart in hand on four hearts makes no flush: a pair of aces, as in PLO.
        const hole = cards('AhAc7s3d');
        const board = cards('Kh9h6h2hJc');
        expect(describeHand(handValue('chicken', hole, board)).category).toBe(1);
        expect(handValue('chicken', hole, board)).toBe(bruteOmaha(hole, board));
        expect(bestHand('chicken', hole, board)).toEqual(bestOmaha(hole, board));
        const random = mulberry32(13);
        for (let k = 0; k < 2000; k++) {
            const cs = deal(random, 4 + 3 + (k % 3));
            expect(handValue('chicken', cs.slice(0, 4), cs.slice(4))).toBe(bruteOmaha(cs.slice(0, 4), cs.slice(4)));
        }
        // Three boards, whatever count a config holds or a host left behind.
        expect(nextModeOf({variant: 'chicken', boards: 1})).toEqual({variant: 'chicken', boards: 3});
        expect(nextModeOf({variant: 'chicken', boards: 3})).toEqual({variant: 'chicken', boards: 3});
        expect(modeOf(null, {variant: 'chicken', boards: 2})).toEqual({variant: 'chicken', boards: 3});
        // PLO keeps the count picked for it.
        expect(nextModeOf({variant: 'plo', boards: 2})).toEqual({variant: 'plo', boards: 2});
        const done = {variant: 'plo' as const, boards: [[], [], []], phase: 'complete'};
        expect(modeChanged(done, {variant: 'chicken', boards: 3})).toBe(true);
        expect(modeChanged({...done, variant: 'chicken' as const}, {variant: 'chicken', boards: 1})).toBe(false);
    });

    it('says the next deal changes the game only between hands, when the host picked another', () => {
        const done = {variant: 'holdem' as const, boards: [[]], phase: 'complete'};
        expect(modeChanged(done, {variant: 'plo', boards: 1})).toBe(true);
        expect(modeChanged(done, {variant: 'holdem', boards: 1})).toBe(false);
        expect(modeChanged({...done, phase: 'betting'}, {variant: 'plo', boards: 1})).toBe(false);
        expect(modeChanged(null, {variant: 'plo', boards: 1})).toBe(false);
        expect(modeChanged({variant: 'plo', boards: [[]], phase: 'complete'}, {variant: 'plo', boards: 2})).toBe(true);
    });
});

describe('Triple T\'s throw-away for a player out of time', () => {
    it('throws the odd one out of a pair, the last dealt of three alike, else the lowest — over every three cards', () => {
        let checked = 0;
        for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) {
            const hole = [a, b, c];
            const r = hole.map(rankOf);
            const thrown = autoDiscard(hole);
            if (r[0] === r[1] && r[1] === r[2]) expect(thrown).toBe(c);
            else if (r[0] === r[1]) expect(thrown).toBe(c);
            else if (r[0] === r[2]) expect(thrown).toBe(b);
            else if (r[1] === r[2]) expect(thrown).toBe(a);
            else expect(rankOf(thrown)).toBe(Math.min(...r));
            checked++;
        }
        expect(checked).toBe(22_100);
        expect(() => autoDiscard(cards('AhAd'))).toThrow(RangeError);
    });
});
