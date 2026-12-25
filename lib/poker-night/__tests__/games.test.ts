// The rules table (lib/poker-night/games.ts) against the tests' own (./own-games, typed by hand):
// a row for every id a state may name and no other, each row equal to the tests'; the row of the id
// held back, chicken, said out in full; every row's ranges inside the table's limits and every deal
// inside one deck, the cards kept back counted; the table frozen whole, and the config's card counts
// with it; the seats a row names, held equal to the seat counts the config's check takes for that
// game (the check reads the table's limits, and no code a row's seats yet); and the one rule for a
// board count — a count outside a game's range becomes the nearest in it — with the small readers
// beside it.

import {describe, expect, it} from 'vitest';
import {cardsNeeded, DEFAULT_CONFIG, GameConfigSchema, HOLE_CARDS, PLAYING_CARDS, TABLE_LIMITS, VARIANTS} from '@/lib/poker-night/config';
import {boardsFor, cardsFor, GAMES, holdsExtra, offersBoards, type GameRules} from '@/lib/poker-night/games';
import {OWN_BOARDS, OWN_GAMES, OWN_IDS} from './own-games';

describe('the rules table', () => {
    it('is the tests\' own table, row for row: one row for every id a state may name, in their order', () => {
        expect([...VARIANTS]).toEqual([...OWN_IDS]);
        expect(Object.keys(GAMES)).toEqual([...OWN_IDS]);
        expect(GAMES).toEqual(OWN_GAMES);
    });

    it('says chicken in full: four cards, exactly two of them with three of a board, pot limit, three boards, one part for the hand strongest on any board', () => {
        expect(GAMES.chicken).toEqual({
            dealt: 4, held: 4, handRule: 'two-and-three', limit: 'pot-limit', boards: {min: 3, max: 3},
            parts: ['any-board'], step: null, keptBack: 0, seats: {min: 2, max: 9},
        });
        // PLO's row but for the boards and the pot's parts: three boards and no fewer, and one part
        // where PLO pays one a board.
        const {boards: ploBoards, parts: ploParts, ...plo} = GAMES.plo;
        const {boards, parts, ...chicken} = GAMES.chicken;
        expect(chicken).toEqual(plo);
        expect([ploBoards, ploParts]).toEqual([{min: 1, max: 3}, ['each-board']]);
        expect([boards, parts]).toEqual([{min: 3, max: 3}, ['any-board']]);
    });

    it('is what the config\'s card counts are read from', () => {
        for (const id of OWN_IDS) {
            expect([HOLE_CARDS[id], PLAYING_CARDS[id]], id).toEqual([OWN_GAMES[id].dealt, OWN_GAMES[id].held]);
        }
        expect(HOLE_CARDS).toEqual({holdem: 2, plo: 4, 'triple-t': 3, chicken: 4});
        expect(PLAYING_CARDS).toEqual({holdem: 2, plo: 4, 'triple-t': 2, chicken: 4});
    });

    it('keeps every row inside the table\'s limits and every deal inside one deck', () => {
        const most: number[] = [];
        for (const id of OWN_IDS) {
            const rules = GAMES[id];
            expect(rules.boards.min, id).toBeGreaterThanOrEqual(TABLE_LIMITS.boards.min);
            expect(rules.boards.max, id).toBeLessThanOrEqual(TABLE_LIMITS.boards.max);
            expect(rules.boards.min, id).toBeLessThanOrEqual(rules.boards.max);
            expect(rules.seats.min, id).toBeGreaterThanOrEqual(TABLE_LIMITS.seats.min);
            expect(rules.seats.max, id).toBeLessThanOrEqual(TABLE_LIMITS.seats.max);
            expect(rules.seats.min, id).toBeLessThanOrEqual(rules.seats.max);
            expect(rules.parts.length, id).toBeGreaterThan(0);
            expect(rules.keptBack, id).toBeGreaterThanOrEqual(0);
            // A hand ends with no more cards than it was dealt, and with fewer only where a step
            // of the hand takes them: Triple T's throw-away.
            expect(rules.held, id).toBeLessThanOrEqual(rules.dealt);
            expect(rules.held < rules.dealt, id).toBe(rules.step === 'throw-away');
            most.push(cardsNeeded({variant: id, seats: rules.seats.max, boards: rules.boards.max}));
        }
        // Every seat's cards and five a board, at each game's most seats and boards.
        expect(most).toEqual([2 * 9 + 5, 4 * 9 + 15, 3 * 9 + 5, 4 * 9 + 15]);
        expect(Math.max(...most)).toBeLessThanOrEqual(52);
    });

    it('is frozen whole: the table, every row, and each row\'s boards, parts and seats', () => {
        expect(Object.isFrozen(GAMES)).toBe(true);
        for (const id of OWN_IDS) {
            const rules = GAMES[id];
            expect([rules, rules.boards, rules.parts, rules.seats].map((held) => Object.isFrozen(held)), id).toEqual([true, true, true, true]);
        }
        // Nothing a row holds is left open, a column the table gains later included.
        const open: string[] = [];
        const walk = (value: unknown, path: string): void => {
            if (typeof value !== 'object' || value === null) return;
            if (!Object.isFrozen(value)) open.push(path);
            for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
        };
        walk(GAMES, 'GAMES');
        expect(open).toEqual([]);
        // So a write throws wherever it lands, and the table is what it was.
        const writes: (() => void)[] = [
            () => { (GAMES as Record<string, unknown>).holdem = GAMES.plo; },
            () => { (GAMES.holdem as {dealt: number}).dealt = 4; },
            () => { (GAMES.plo.boards as {max: number}).max = 1; },
            () => { (GAMES.chicken.parts as string[]).push('each-board'); },
            () => { (GAMES['triple-t'].seats as {max: number}).max = 8; },
        ];
        for (const write of writes) expect(write).toThrow(TypeError);
        expect(GAMES).toEqual(OWN_GAMES);
    });

    it('keeps the config\'s card counts frozen with it', () => {
        expect([Object.isFrozen(HOLE_CARDS), Object.isFrozen(PLAYING_CARDS)]).toEqual([true, true]);
        expect(() => { (HOLE_CARDS as Record<string, number>).plo = 2; }).toThrow(TypeError);
        expect(() => { (PLAYING_CARDS as Record<string, number>)['triple-t'] = 3; }).toThrow(TypeError);
        expect([HOLE_CARDS.plo, PLAYING_CARDS['triple-t']]).toEqual([4, 2]);
    });
});

describe('the seats a row names', () => {
    // Every seat count the table's limits allow, and those of them inside a range.
    const SEATS = Array.from({length: TABLE_LIMITS.seats.max - TABLE_LIMITS.seats.min + 1}, (_, i) => TABLE_LIMITS.seats.min + i);
    const within = (range: {min: number; max: number}): number[] => SEATS.filter((seats) => seats >= range.min && seats <= range.max);
    const takes = (id: (typeof OWN_IDS)[number], boards: number, seats: number): boolean =>
        GameConfigSchema.safeParse({...DEFAULT_CONFIG, variant: id, boards, seats}).success;

    it('are what the config\'s check takes for that game: of the table\'s seat counts, exactly the row\'s', () => {
        expect(SEATS).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
        for (const id of OWN_IDS) {
            // On every board count the game runs, the rest of the config the defaults.
            for (const boards of [...new Set(OWN_BOARDS[id])]) {
                const taken = SEATS.filter((seats) => takes(id, boards, seats));
                // The row the code reads and the tests' own: the check takes the seats both name,
                // no more and no fewer. A row that seats fewer than the table fails here until the
                // check reads it.
                expect(taken, `${id} on ${boards}`).toEqual(within(GAMES[id].seats));
                expect(taken, `${id} on ${boards}`).toEqual(within(OWN_GAMES[id].seats));
                // A count outside the table's limits is no game's.
                expect([takes(id, boards, TABLE_LIMITS.seats.min - 1), takes(id, boards, TABLE_LIMITS.seats.max + 1)], `${id} on ${boards}`).toEqual([false, false]);
            }
        }
    });

    it('are the table\'s own limits for every game so far, two to nine: the check has nothing else to read yet', () => {
        expect(TABLE_LIMITS.seats).toEqual({min: 2, max: 9});
        expect(OWN_IDS.map((id) => OWN_GAMES[id].seats)).toEqual([{min: 2, max: 9}, {min: 2, max: 9}, {min: 2, max: 9}, {min: 2, max: 9}]);
    });
});

describe('the cards a deal takes', () => {
    it('counts every seat\'s cards, five a board and the cards kept back', () => {
        expect(cardsFor(GAMES.holdem, 9, 1)).toBe(2 * 9 + 5);
        expect(cardsFor(GAMES.plo, 9, 3)).toBe(4 * 9 + 15);
        for (const id of OWN_IDS) {
            for (const boards of [1, 2, 3] as const) {
                for (let seats = 2; seats <= 9; seats++) {
                    expect(cardsNeeded({variant: id, seats, boards}), `${id} ${seats} ${boards}`).toBe(cardsFor(GAMES[id], seats, boards));
                    expect(cardsFor(GAMES[id], seats, boards), `${id} ${seats} ${boards}`).toBe(OWN_GAMES[id].dealt * seats + 5 * boards);
                }
            }
        }
        // No game keeps cards back today. A row that did would count them: five cards each at
        // eight seats, one board and five kept back are 50, and a ninth seat is past the deck.
        const keeping: GameRules = {...OWN_GAMES.plo, dealt: 5, held: 5, boards: {min: 1, max: 1}, keptBack: 5, seats: {min: 2, max: 8}};
        expect(cardsFor(keeping, 8, 1)).toBe(50);
        expect(cardsFor(keeping, 9, 1)).toBe(55);
        expect(OWN_IDS.map((id) => GAMES[id].keptBack)).toEqual([0, 0, 0, 0]);
    });
});

describe('the one rule for a board count', () => {
    it('keeps a count inside the game\'s range and takes any other to the nearest in it', () => {
        for (const id of OWN_IDS) {
            expect(([1, 2, 3] as const).map((asked) => boardsFor(id, asked)), id).toEqual([...OWN_BOARDS[id]]);
        }
        // PLO keeps what was picked; a one-board game is one board; chicken is three.
        expect(boardsFor('plo', 2)).toBe(2);
        expect(boardsFor('holdem', 3)).toBe(1);
        expect(boardsFor('triple-t', 2)).toBe(1);
        expect(boardsFor('chicken', 1)).toBe(3);
    });

    it('offers a choice of boards only where the range holds more than one count: PLO alone', () => {
        expect(OWN_IDS.filter((id) => offersBoards(id))).toEqual(['plo']);
        for (const id of OWN_IDS) expect(offersBoards(id), id).toBe(OWN_GAMES[id].boards.min < OWN_GAMES[id].boards.max);
    });

    it('knows a hand that still holds more cards than its game plays: Triple T\'s three, before the throw-away', () => {
        expect([holdsExtra('triple-t', 3), holdsExtra('triple-t', 2)]).toEqual([true, false]);
        expect([holdsExtra('holdem', 2), holdsExtra('plo', 4), holdsExtra('chicken', 4)]).toEqual([false, false, false]);
    });
});
